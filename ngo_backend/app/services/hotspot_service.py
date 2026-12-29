"""
OceanRescue Geographical ALDFG Hotspot Risk Analysis Subsystem.

Provides spatial clustering, report deduplication, recency analysis,
and geographic concentration classification for abandoned, lost,
or discarded fishing gear (ALDFG).

CRITICAL ARCHITECTURAL CONSTRAINTS:
1. Two Separate Risk Concepts:
   - Individual Incident Risk: 0-100 multi-criteria score (5 factors: lethality,
     wildlife, drift, grounding, age) remains completely untouched.
   - Geographical Hotspot Risk: Spatial concentration of lost fishing gear
     calculated separately. Hotspot concentration is NEVER added to or merged
     into the 0-100 individual incident risk score.
2. Centroid Qualification:
   - Hotspot centroids are analytical spatial centers for operational monitoring
     and survey planning; they are NOT confirmed physical gear positions.
3. Operational Non-Destructiveness:
   - Generates advisory recommendations only (e.g. sonar sweep, patrol, verification).
   - Does NOT mutate incident statuses or automatically launch missions.
"""

from datetime import datetime, timezone, timedelta
import math
from typing import Optional, List, Dict, Any, Tuple
from collections import defaultdict, Counter

from sqlalchemy.orm import Session
from sqlalchemy import select
from geoalchemy2.functions import ST_X, ST_Y

from app.models.gear_report import GearReport
from app.models.risk_assessment import RiskAssessment
from app.schemas.risk import (
    HotspotSeverityEnum,
    HotspotContributingIncident,
    LocationQualityBreakdown,
    HotspotRecencyBreakdown,
    HotspotDetail,
    HotspotSummaryStats,
    HotspotAnalysisResponse,
)


def haversine_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """
    Calculate the great-circle distance between two points on Earth in kilometers.
    """
    R = 6371.0  # Earth mean radius in kilometers
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = (math.sin(delta_phi / 2.0) ** 2 +
         math.cos(phi1) * math.cos(phi2) *
         math.sin(delta_lambda / 2.0) ** 2)
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return round(R * c, 4)


def extract_coords(report: GearReport, db: Optional[Session] = None) -> Tuple[float, float]:
    """
    Extract (latitude, longitude) from a GearReport instance.
    Supports GeoAlchemy2 WKBElement, shapely geometry, or SQL ST_X/ST_Y.
    """
    # Direct model attributes if monkey-patched or augmented
    if hasattr(report, "_cached_lat") and hasattr(report, "_cached_lon"):
        return float(report._cached_lat), float(report._cached_lon)

    geom = getattr(report, "reported_location", None)
    if geom is None:
        return (0.0, 0.0)

    # 1. GeoAlchemy2 to_shape
    try:
        from geoalchemy2.shape import to_shape
        shape = to_shape(geom)
        return float(shape.y), float(shape.x)
    except Exception:
        pass

    # 2. Database query via ST_Y, ST_X
    if db is not None and getattr(report, "id", None) is not None:
        try:
            row = db.execute(
                select(ST_Y(GearReport.reported_location), ST_X(GearReport.reported_location))
                .where(GearReport.id == report.id)
            ).first()
            if row and row[0] is not None and row[1] is not None:
                return float(row[0]), float(row[1])
        except Exception:
            pass

    # 3. Direct WKB hex or byte inspection fallback
    try:
        from shapely import wkb
        data = getattr(geom, "data", geom)
        if isinstance(data, (bytes, bytearray)):
            pt = wkb.loads(bytes(data))
        else:
            pt = wkb.loads(bytes.fromhex(str(data)))
        return float(pt.y), float(pt.x)
    except Exception:
        pass

    return (0.0, 0.0)


def classify_recency_category(dt: Optional[datetime], now_utc: datetime) -> Tuple[str, Optional[float]]:
    """
    Classify report recency:
    - recent (< 30 days)
    - intermediate (30 - 90 days)
    - historical (> 90 days)
    """
    if dt is None:
        return ("historical", None)

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)

    elapsed_days = max(0.0, round((now_utc - dt).total_seconds() / 86400.0, 1))

    if elapsed_days < 30.0:
        return ("recent", elapsed_days)
    elif elapsed_days <= 90.0:
        return ("intermediate", elapsed_days)
    else:
        return ("historical", elapsed_days)


def deduplicate_reports(
    reports_data: List[Dict[str, Any]],
    distance_threshold_km: float = 0.200,
    time_window_hours: float = 72.0,
) -> Tuple[List[Dict[str, Any]], int]:
    """
    Identify duplicate submissions for the same physical gear.
    
    Criteria for duplication:
    - Geodesic distance <= distance_threshold_km (default 200m)
    - Same normalized gear type
    - Sighting time difference <= time_window_hours (if timestamps present)

    Returns:
    - Processed reports_data with `is_duplicate` and `duplicate_group_id` populated.
    - Total duplicate count.
    """
    n = len(reports_data)
    if n <= 1:
        for r in reports_data:
            r["is_duplicate"] = False
            r["duplicate_group_id"] = None
        return reports_data, 0

    # Build adjacency graph of duplicate pairs
    adj: Dict[int, List[int]] = defaultdict(list)
    for i in range(n):
        r1 = reports_data[i]
        for j in range(i + 1, n):
            r2 = reports_data[j]
            # Must match gear type
            g1 = (r1["gear_type"] or "").strip().lower()
            g2 = (r2["gear_type"] or "").strip().lower()
            if g1 != g2:
                continue

            # Must be within distance threshold (200m)
            dist = haversine_distance_km(r1["latitude"], r1["longitude"], r2["latitude"], r2["longitude"])
            if dist > distance_threshold_km:
                continue

            # Check time window if both have dates
            d1 = r1["loss_date_time"] or r1["reported_at"]
            d2 = r2["loss_date_time"] or r2["reported_at"]
            if d1 and d2:
                diff_h = abs((d1 - d2).total_seconds()) / 3600.0
                if diff_h > time_window_hours:
                    continue

            adj[i].append(j)
            adj[j].append(i)

    # Find connected components for duplicate groups
    visited = set()
    group_counter = 1
    total_duplicates = 0

    for i in range(n):
        if i in visited:
            continue

        component = []
        queue = [i]
        visited.add(i)

        while queue:
            curr = queue.pop(0)
            component.append(curr)
            for neighbor in adj[curr]:
                if neighbor not in visited:
                    visited.add(neighbor)
                    queue.append(neighbor)

        if len(component) > 1:
            # Elect primary representative:
            # 1. Prefer verified reports over unverified
            # 2. Prefer earliest report timestamp
            component.sort(
                key=lambda idx: (
                    0 if reports_data[idx]["is_verified"] else 1,
                    reports_data[idx]["reported_at"] or datetime.max.replace(tzinfo=timezone.utc),
                )
            )

            primary_idx = component[0]
            group_id = group_counter
            group_counter += 1

            reports_data[primary_idx]["is_duplicate"] = False
            reports_data[primary_idx]["duplicate_group_id"] = group_id

            for dup_idx in component[1:]:
                reports_data[dup_idx]["is_duplicate"] = True
                reports_data[dup_idx]["duplicate_group_id"] = group_id
                total_duplicates += 1
        else:
            reports_data[i]["is_duplicate"] = False
            reports_data[i]["duplicate_group_id"] = None

    return reports_data, total_duplicates


def spatial_dbscan_clustering(
    items: List[Dict[str, Any]],
    radius_km: float = 10.0,
) -> List[List[Dict[str, Any]]]:
    """
    Cluster spatial items using geodesic DBSCAN with min_samples=1.
    Guarantees every incident is assigned to a cluster.
    """
    n = len(items)
    if n == 0:
        return []

    # Precompute pairwise distance matrix
    dist_matrix = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            d = haversine_distance_km(
                items[i]["latitude"], items[i]["longitude"],
                items[j]["latitude"], items[j]["longitude"]
            )
            dist_matrix[i][j] = d
            dist_matrix[j][i] = d

    visited = set()
    clusters: List[List[Dict[str, Any]]] = []

    for i in range(n):
        if i in visited:
            continue

        cluster_indices = []
        queue = [i]
        visited.add(i)

        while queue:
            curr = queue.pop(0)
            cluster_indices.append(curr)

            # Find neighbors within radius_km
            for neighbor in range(n):
                if dist_matrix[curr][neighbor] <= radius_km:
                    if neighbor not in visited:
                        visited.add(neighbor)
                        queue.append(neighbor)

        clusters.append([items[idx] for idx in cluster_indices])

    return clusters


def derive_regional_name(lat: float, lon: float, cluster_index: int) -> str:
    """
    Derive a descriptive maritime sector designation based on coastal coordinates.
    """
    if 16.0 <= lat <= 17.5 and 72.8 <= lon <= 73.8:
        region = "Ratnagiri Coastal Zone"
    elif 18.5 <= lat <= 19.5 and 72.5 <= lon <= 73.2:
        region = "Mumbai Offshore Waters"
    elif 15.0 <= lat < 16.0 and 73.2 <= lon <= 74.2:
        region = "Goa Maritime Sector"
    elif 14.0 <= lat < 15.0 and 74.0 <= lon <= 74.8:
        region = "Karwar Coastal Approach"
    elif 20.0 <= lat <= 23.0 and 69.0 <= lon <= 72.8:
        region = "Saurashtra / Gujarat Sector"
    else:
        region = f"Offshore Sector ({lat:.2f}°N, {lon:.2f}°E)"

    return f"{region} (Cluster #{cluster_index})"


def classify_hotspot_severity(unique_verified: int, unique_total: int) -> Tuple[HotspotSeverityEnum, str]:
    """
    Classify hotspot severity into High, Moderate, or Low Concentration:
    - High: >= 4 unique verified incidents OR >= 5 unique total incidents (with >= 2 verified) OR >= 8 total unique
    - Moderate: 2 to 3 unique verified incidents OR 2 to 4 total unique incidents
    - Low: 1 unique incident (isolated sighting)
    """
    if unique_verified >= 4 or (unique_total >= 5 and unique_verified >= 2) or unique_total >= 8:
        return (HotspotSeverityEnum.HIGH, "High Concentration")
    elif unique_verified >= 2 or unique_total >= 2:
        return (HotspotSeverityEnum.MODERATE, "Moderate Concentration")
    else:
        return (HotspotSeverityEnum.LOW, "Low Concentration")


def generate_recommended_actions(
    severity: HotspotSeverityEnum,
    unique_verified: int,
    unique_unverified: int,
    dominant_gear: Optional[str],
    has_recent: bool,
) -> List[str]:
    """
    Generate non-destructive, advisory operational recommendations for NGOs and authorities.
    """
    actions = []
    gear_str = dominant_gear.lower() if dominant_gear else "derelict fishing gear"

    if severity == HotspotSeverityEnum.HIGH:
        actions.append("Deploy high-resolution side-scan sonar or multibeam bathymetric mapping to identify submerged net entanglements and snagged wreckage.")
        actions.append(f"Coordinate multi-vessel salvage operation prioritizing recovery of dense {gear_str} clusters.")
        actions.append("Establish scheduled bi-weekly coastal patrol corridor with local harbor master and coastal police.")
        if unique_unverified > 0:
            actions.append(f"Dispatch field verification team to confirm {unique_unverified} unverified community sightings in this sector.")
        if has_recent:
            actions.append("Broadcast maritime navigational safety hazard bulletin to local fishing cooperatives operating in this 10 km corridor.")

    elif severity == HotspotSeverityEnum.MODERATE:
        actions.append("Conduct targeted surface vessel reconnaissance and aerial drone sweeps across the 10 km cluster radius.")
        actions.append(f"Issue precautionary advisory to regional artisanal fleets regarding suspected {gear_str} drift in this sector.")
        if unique_unverified > 0:
            actions.append(f"Prioritize field inspection of {unique_unverified} unverified reports to determine if cluster qualifies for recovery staging.")
        else:
            actions.append("Queue for opportunistic recovery during next scheduled operational deployment.")

    else:
        actions.append("Maintain passive monitoring and log additional community gear sightings within 10 km.")
        actions.append("Cross-reference with tidal and current drift forecasts during next routine patrol.")

    return actions


def detect_geographical_hotspots(
    db: Session,
    radius_km: float = 10.0,
    min_points: int = 1,
    include_unverified: bool = True,
) -> HotspotAnalysisResponse:
    """
    Execute end-to-end ALDFG Geographical Hotspot Risk Analysis.

    Steps:
    1. Query all active gear reports from `gear_reports`.
    2. Extract valid coordinates and metadata.
    3. Run spatial deduplication to avoid artificial cluster inflation.
    4. Execute geodesic spatial clustering (DBSCAN at radius_km).
    5. Calculate analytical centroids, spreads, and location uncertainty breakdowns.
    6. Derive recency breakdowns (<30d, 30-90d, >90d).
    7. Classify hotspot severity (High, Moderate, Low Concentration).
    8. Join individual 0-100 multi-criteria risk scores as reference (without modifying them).
    9. Produce operational actions and summary stats.
    """
    now_utc = datetime.now(timezone.utc)

    # 1. Query reports (exclude already recovered gear if desired, but keep reported & verified)
    query = select(GearReport).where(
        GearReport.reported_location.is_not(None)
    )
    if not include_unverified:
        query = query.where(GearReport.status == "verified")

    reports = db.execute(query).scalars().all()

    # 2. Pre-fetch individual risk assessments for fast lookup
    report_ids = [r.id for r in reports]
    risk_lookup: Dict[int, RiskAssessment] = {}
    if report_ids:
        assessments = db.execute(
            select(RiskAssessment).where(RiskAssessment.report_id.in_(report_ids))
        ).scalars().all()
        for a in assessments:
            risk_lookup[a.report_id] = a

    # 3. Transform reports into structured internal dictionaries
    parsed_reports: List[Dict[str, Any]] = []
    for r in reports:
        lat, lon = extract_coords(r, db)
        if lat == 0.0 and lon == 0.0:
            continue

        # Location quality metadata
        loc_type = (r.location_type or "").strip().lower()
        rep_method = (r.reporting_method or "").strip().lower()

        if loc_type == "exact_gps" or rep_method in ("gps_pin", "gps"):
            normalized_loc_type = "exact_gps"
            default_uncertainty = 50.0
        elif loc_type == "manual_estimate" or rep_method in ("manual_map", "manual"):
            normalized_loc_type = "manual_estimate"
            default_uncertainty = 1500.0
        else:
            normalized_loc_type = "historical"
            default_uncertainty = 500.0

        uncertainty_radius = r.location_uncertainty_radius_m
        if uncertainty_radius is None or uncertainty_radius <= 0.0:
            uncertainty_radius = default_uncertainty

        # Recency evaluation
        ref_date = r.loss_date_time or r.reported_at
        recency_cat, recency_days = classify_recency_category(ref_date, now_utc)

        # Individual risk score (if available)
        assessment = risk_lookup.get(r.id)
        ind_score = float(assessment.risk_score) if assessment else None
        ind_priority = str(assessment.priority) if assessment else None

        parsed_reports.append({
            "report_id": r.id,
            "gear_type": r.gear_type or "Unknown Gear",
            "status": r.status or "reported",
            "is_verified": (r.status == "verified"),
            "latitude": round(lat, 6),
            "longitude": round(lon, 6),
            "reported_at": r.reported_at,
            "loss_date_time": r.loss_date_time,
            "location_type": normalized_loc_type,
            "reporting_method": r.reporting_method,
            "uncertainty_radius_m": round(uncertainty_radius, 1),
            "individual_risk_score": ind_score,
            "individual_priority": ind_priority,
            "recency_category": recency_cat,
            "recency_days": recency_days,
            "raw_report": r,
        })

    # Empty state handling
    if not parsed_reports:
        return HotspotAnalysisResponse(
            summary=HotspotSummaryStats(
                total_hotspots=0,
                high_concentration_count=0,
                moderate_concentration_count=0,
                low_concentration_count=0,
                total_unique_incidents_analyzed=0,
                total_raw_reports_analyzed=0,
                verified_incidents_in_hotspots=0,
                unverified_reports_in_hotspots=0,
                analysis_radius_km=radius_km,
                generated_at=now_utc,
            ),
            hotspots=[],
            analysis_parameters={
                "radius_km": radius_km,
                "min_points": min_points,
                "include_unverified": include_unverified,
                "deduplication_threshold_m": 200,
                "deduplication_window_hours": 72,
            },
            methodology_note=(
                "Spatial DBSCAN clustering based on geodesic distance. "
                "No reports met the analysis criteria."
            ),
        )

    # 4. Perform Spatial Deduplication across raw reports
    deduped_reports, total_duplicates = deduplicate_reports(
        parsed_reports,
        distance_threshold_km=0.200,
        time_window_hours=72.0,
    )

    # 5. Execute Spatial Clustering on raw reports
    raw_clusters = spatial_dbscan_clustering(deduped_reports, radius_km=radius_km)

    # Filter by min_points if specified (e.g. min_points >= 2)
    valid_clusters = [c for c in raw_clusters if len(c) >= min_points]

    # Sort clusters descending by unique incident count, then verified count
    valid_clusters.sort(
        key=lambda c: (
            sum(1 for item in c if not item["is_duplicate"] and item["is_verified"]),
            sum(1 for item in c if not item["is_duplicate"]),
            len(c)
        ),
        reverse=True
    )

    # 6. Build HotspotDetail objects
    hotspots: List[HotspotDetail] = []
    high_count = 0
    mod_count = 0
    low_count = 0
    total_unique_all = 0
    total_raw_all = len(parsed_reports)
    total_verified_all = 0
    total_unverified_all = 0

    for idx, cluster_items in enumerate(valid_clusters, start=1):
        hotspot_id = f"HS-{idx:02d}"

        # Centroid calculation (mathematical mean)
        c_lat = sum(it["latitude"] for it in cluster_items) / len(cluster_items)
        c_lon = sum(it["longitude"] for it in cluster_items) / len(cluster_items)
        c_lat = round(c_lat, 6)
        c_lon = round(c_lon, 6)

        # Compute distances from centroid and max spread
        max_spread = 0.0
        contributing: List[HotspotContributingIncident] = []
        for it in cluster_items:
            dist_to_c = haversine_distance_km(c_lat, c_lon, it["latitude"], it["longitude"])
            if dist_to_c > max_spread:
                max_spread = dist_to_c

            contributing.append(
                HotspotContributingIncident(
                    report_id=it["report_id"],
                    gear_type=it["gear_type"],
                    status=it["status"],
                    is_verified=it["is_verified"],
                    is_duplicate=it["is_duplicate"],
                    duplicate_group_id=it["duplicate_group_id"],
                    latitude=it["latitude"],
                    longitude=it["longitude"],
                    reported_at=it["reported_at"],
                    loss_date_time=it["loss_date_time"],
                    location_type=it["location_type"],
                    reporting_method=it["reporting_method"],
                    uncertainty_radius_m=it["uncertainty_radius_m"],
                    distance_from_centroid_km=dist_to_c,
                    individual_risk_score=it["individual_risk_score"],
                    individual_priority=it["individual_priority"],
                    recency_category=it["recency_category"],
                    recency_days=it["recency_days"],
                )
            )

        # Sort contributing incidents: primary unique first, then verified, then distance from centroid
        contributing.sort(
            key=lambda ci: (
                1 if ci.is_duplicate else 0,
                0 if ci.is_verified else 1,
                ci.distance_from_centroid_km
            )
        )

        # Unique vs raw report counts
        unique_items = [it for it in cluster_items if not it["is_duplicate"]]
        unique_count = len(unique_items)
        total_reports_count = len(cluster_items)
        duplicate_count = total_reports_count - unique_count

        unique_verified = sum(1 for it in unique_items if it["is_verified"])
        unique_unverified = unique_count - unique_verified

        total_unique_all += unique_count
        total_verified_all += unique_verified
        total_unverified_all += unique_unverified

        # Severity classification
        severity, severity_label = classify_hotspot_severity(unique_verified, unique_count)
        if severity == HotspotSeverityEnum.HIGH:
            high_count += 1
        elif severity == HotspotSeverityEnum.MODERATE:
            mod_count += 1
        else:
            low_count += 1

        # Gear distribution
        gear_counter = Counter(it["gear_type"] for it in cluster_items)
        dominant_gear = gear_counter.most_common(1)[0][0] if gear_counter else None
        gear_types_represented = [g for g, _ in gear_counter.most_common()]

        # Location quality breakdown
        gps_count = sum(1 for it in cluster_items if it["location_type"] == "exact_gps")
        manual_count = sum(1 for it in cluster_items if it["location_type"] == "manual_estimate")
        other_loc_count = total_reports_count - (gps_count + manual_count)
        uncertainties = [it["uncertainty_radius_m"] for it in cluster_items]
        avg_uncertainty = round(sum(uncertainties) / len(uncertainties), 1) if uncertainties else 0.0
        min_uncertainty = round(min(uncertainties), 1) if uncertainties else 0.0
        max_uncertainty = round(max(uncertainties), 1) if uncertainties else 0.0
        high_accuracy_pct = round((gps_count / total_reports_count) * 100.0, 1)

        location_quality = LocationQualityBreakdown(
            exact_gps_count=gps_count,
            manual_estimate_count=manual_count,
            other_count=other_loc_count,
            avg_uncertainty_radius_m=avg_uncertainty,
            min_uncertainty_radius_m=min_uncertainty,
            max_uncertainty_radius_m=max_uncertainty,
            high_accuracy_pct=high_accuracy_pct,
        )

        # Recency breakdown
        recent_count = sum(1 for it in cluster_items if it["recency_category"] == "recent")
        inter_count = sum(1 for it in cluster_items if it["recency_category"] == "intermediate")
        hist_count = sum(1 for it in cluster_items if it["recency_category"] == "historical")

        all_dates = [
            it["loss_date_time"] or it["reported_at"]
            for it in cluster_items
            if (it["loss_date_time"] or it["reported_at"]) is not None
        ]
        most_recent_date = max(all_dates) if all_dates else None
        oldest_date = min(all_dates) if all_dates else None

        if recent_count > 0:
            recency_trend = "active_recent"
        elif inter_count > 0:
            recency_trend = "periodic_intermediate"
        else:
            recency_trend = "dormant_historical"

        recency_breakdown = HotspotRecencyBreakdown(
            recent_30d_count=recent_count,
            intermediate_90d_count=inter_count,
            historical_older_count=hist_count,
            most_recent_date=most_recent_date,
            oldest_date=oldest_date,
            recency_trend=recency_trend,
        )

        # Operational recommendations
        recommended_actions = generate_recommended_actions(
            severity=severity,
            unique_verified=unique_verified,
            unique_unverified=unique_unverified,
            dominant_gear=dominant_gear,
            has_recent=(recent_count > 0),
        )

        # Operational summary synthesis
        name = derive_regional_name(c_lat, c_lon, idx)
        summary_text = (
            f"{severity_label} ALDFG hotspot identified in {name}. "
            f"Comprises {unique_count} distinct physical gear incidents ({unique_verified} verified, "
            f"{unique_unverified} unverified) across {total_reports_count} total community submissions "
            f"within a {radius_km:.1f} km radius. Dominant gear: {dominant_gear or 'Mixed'}. "
            f"Location confidence: {high_accuracy_pct:.0f}% exact GPS telemetry."
        )

        hotspots.append(
            HotspotDetail(
                hotspot_id=hotspot_id,
                cluster_index=idx,
                name=name,
                center_latitude=c_lat,
                center_longitude=c_lon,
                centroid_disclaimer=(
                    "Analytical spatial centroid for regional monitoring and operational planning; "
                    "does not represent a confirmed physical gear position."
                ),
                severity=severity,
                severity_label=severity_label,
                total_reports_count=total_reports_count,
                unique_incidents_count=unique_count,
                unique_verified_count=unique_verified,
                unique_unverified_count=unique_unverified,
                duplicate_reports_count=duplicate_count,
                cluster_radius_km=radius_km,
                max_spread_km=round(max_spread, 2),
                gear_types_represented=gear_types_represented,
                dominant_gear_type=dominant_gear,
                location_quality=location_quality,
                recency_breakdown=recency_breakdown,
                recommended_actions=recommended_actions,
                operational_summary=summary_text,
                contributing_incidents=contributing,
            )
        )

    # 7. Summary metrics across all hotspots
    summary = HotspotSummaryStats(
        total_hotspots=len(hotspots),
        high_concentration_count=high_count,
        moderate_concentration_count=mod_count,
        low_concentration_count=low_count,
        total_unique_incidents_analyzed=total_unique_all,
        total_raw_reports_analyzed=total_raw_all,
        verified_incidents_in_hotspots=total_verified_all,
        unverified_reports_in_hotspots=total_unverified_all,
        analysis_radius_km=radius_km,
        generated_at=now_utc,
    )

    return HotspotAnalysisResponse(
        summary=summary,
        hotspots=hotspots,
        analysis_parameters={
            "radius_km": radius_km,
            "min_points": min_points,
            "include_unverified": include_unverified,
            "deduplication_threshold_m": 200,
            "deduplication_window_hours": 72,
        },
        methodology_note=(
            "Spatial DBSCAN clustering based on geodesic distance (10km default radius). "
            "Duplicate reports within 200m and 72 hours are merged to avoid false inflation. "
            "Centroids represent mathematical centers for regional patrol planning and must not be treated as exact gear positions."
        ),
    )


def get_single_hotspot(
    db: Session,
    hotspot_id: str,
    radius_km: float = 10.0,
    include_unverified: bool = True,
) -> Optional[HotspotDetail]:
    """
    Retrieve a single hotspot by its identifier (e.g. HS-01).
    """
    analysis = detect_geographical_hotspots(
        db=db,
        radius_km=radius_km,
        min_points=1,
        include_unverified=include_unverified,
    )
    for h in analysis.hotspots:
        if h.hotspot_id.lower() == hotspot_id.lower():
            return h
    return None

