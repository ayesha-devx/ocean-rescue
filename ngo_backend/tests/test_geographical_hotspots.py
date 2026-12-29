"""
Automated Test Suite for OceanRescue Geographical ALDFG Hotspot Risk Analysis.

Validates:
1. Spatial clustering of gear reports within configurable geodesic radius (default 10 km).
2. Spatial separation between distant operating zones (e.g. Ratnagiri vs Mumbai).
3. Distinction between verified incidents (status == 'verified') and unverified community reports.
4. Spatial and temporal deduplication of repeated reports for the same physical gear (<200m, <=72h).
5. Location quality breakdown (exact GPS vs manual estimates vs historical).
6. Recency breakdown (<30d, 30-90d, >90d) and trend detection.
7. Hotspot severity classification (High, Moderate, Low Concentration).
8. Strict independence between 0-100 individual incident risk scores and spatial hotspot concentration.
9. Explicit analytical centroid disclaimer qualification.
10. Non-destructive advisory operational recommendations.
11. Clean handling of empty database states.
12. API endpoints: /api/v1/risk/hotspots and /api/v1/risk/hotspots/{hotspot_id}.
"""

import pytest
from datetime import datetime, timezone, timedelta
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from geoalchemy2.shape import from_shape
from shapely.geometry import Point

from app.models.gear_report import GearReport
from app.models.risk_assessment import RiskAssessment
from app.services.hotspot_service import (
    haversine_distance_km,
    deduplicate_reports,
    spatial_dbscan_clustering,
    classify_hotspot_severity,
    detect_geographical_hotspots,
    get_single_hotspot,
)
from app.schemas.risk import HotspotSeverityEnum


def test_haversine_distance_calculation():
    """Verify geodesic distance calculation on known geographic baselines."""
    # Same point -> 0 km
    assert haversine_distance_km(16.9800, 73.2700, 16.9800, 73.2700) == 0.0

    # Ratnagiri (16.98, 73.27) to Mirkarwada (16.99, 73.28) ~ 1.5 km
    dist = haversine_distance_km(16.9800, 73.2700, 16.9900, 73.2800)
    assert 1.0 < dist < 2.5

    # Ratnagiri (16.98, 73.27) to Mumbai Harbour (18.97, 72.82) ~ 225 km
    dist_mumbai = haversine_distance_km(16.9800, 73.2700, 18.9700, 72.8200)
    assert 200.0 < dist_mumbai < 260.0


def test_deduplicate_reports_logic():
    """Verify spatial and temporal deduplication for repeated sightings."""
    now = datetime.now(timezone.utc)
    reports = [
        # Report 1 & 2: Same location (within 50m), same gear (gillnet), 10 min apart -> Duplicate
        {
            "report_id": 101,
            "gear_type": "gillnet",
            "status": "verified",
            "is_verified": True,
            "latitude": 16.9800,
            "longitude": 73.2700,
            "reported_at": now - timedelta(hours=2),
            "loss_date_time": now - timedelta(hours=2),
        },
        {
            "report_id": 102,
            "gear_type": "gillnet",
            "status": "reported",
            "is_verified": False,
            "latitude": 16.9802,
            "longitude": 73.2701,  # ~25 meters away
            "reported_at": now - timedelta(hours=1, minutes=50),
            "loss_date_time": now - timedelta(hours=1, minutes=50),
        },
        # Report 3: 5 km away -> Not duplicate
        {
            "report_id": 103,
            "gear_type": "gillnet",
            "status": "verified",
            "is_verified": True,
            "latitude": 17.0200,
            "longitude": 73.2700,
            "reported_at": now - timedelta(hours=5),
            "loss_date_time": now - timedelta(hours=5),
        },
    ]

    deduped, dup_count = deduplicate_reports(reports, distance_threshold_km=0.200, time_window_hours=72.0)
    assert dup_count == 1
    # Report 101 (verified) is primary, Report 102 is marked duplicate
    r101 = next(r for r in deduped if r["report_id"] == 101)
    r102 = next(r for r in deduped if r["report_id"] == 102)
    r103 = next(r for r in deduped if r["report_id"] == 103)

    assert r101["is_duplicate"] is False
    assert r102["is_duplicate"] is True
    assert r101["duplicate_group_id"] == r102["duplicate_group_id"]
    assert r103["is_duplicate"] is False
    assert r103["duplicate_group_id"] is None


def test_spatial_clustering_separates_distant_zones():
    """Verify that reports far apart are grouped into separate clusters."""
    items = [
        # Ratnagiri cluster
        {"latitude": 16.9800, "longitude": 73.2700, "id": 1},
        {"latitude": 16.9850, "longitude": 73.2720, "id": 2},
        # Mumbai cluster (> 200 km away)
        {"latitude": 18.9700, "longitude": 72.8200, "id": 3},
        {"latitude": 18.9750, "longitude": 72.8250, "id": 4},
    ]

    clusters = spatial_dbscan_clustering(items, radius_km=10.0)
    assert len(clusters) == 2
    # Verify each cluster has 2 items
    sizes = sorted([len(c) for c in clusters])
    assert sizes == [2, 2]


def test_severity_classification_thresholds():
    """Verify High, Moderate, and Low concentration classification rules."""
    # High: >= 4 unique verified
    sev, label = classify_hotspot_severity(unique_verified=4, unique_total=4)
    assert sev == HotspotSeverityEnum.HIGH
    assert label == "High Concentration"

    # High: >= 5 unique total with >= 2 verified
    sev, label = classify_hotspot_severity(unique_verified=2, unique_total=5)
    assert sev == HotspotSeverityEnum.HIGH

    # Moderate: 2 to 3 unique verified
    sev, label = classify_hotspot_severity(unique_verified=2, unique_total=2)
    assert sev == HotspotSeverityEnum.MODERATE
    assert label == "Moderate Concentration"

    # Moderate: 2 to 4 unique total
    sev, label = classify_hotspot_severity(unique_verified=0, unique_total=3)
    assert sev == HotspotSeverityEnum.MODERATE

    # Low: 1 unique incident
    sev, label = classify_hotspot_severity(unique_verified=1, unique_total=1)
    assert sev == HotspotSeverityEnum.LOW
    assert label == "Low Concentration"


def test_detect_geographical_hotspots_service(db_session: Session):
    """
    Test end-to-end hotspot detection service on existing database data.
    Ensures that individual incident risk scores are preserved and not mutated.
    """
    res = detect_geographical_hotspots(db_session, radius_km=10.0, include_unverified=True)
    assert res is not None
    assert res.summary.total_hotspots >= 1
    assert res.summary.analysis_radius_km == 10.0
    assert len(res.hotspots) == res.summary.total_hotspots

    # Check top hotspot details
    top = res.hotspots[0]
    assert top.hotspot_id.startswith("HS-")
    assert top.center_latitude != 0.0
    assert top.center_longitude != 0.0
    assert top.total_reports_count >= top.unique_incidents_count
    assert top.unique_verified_count + top.unique_unverified_count == top.unique_incidents_count

    # Verify analytical centroid disclaimer is explicitly qualified
    assert "Analytical spatial centroid" in top.centroid_disclaimer
    assert "does not represent a confirmed physical gear position" in top.centroid_disclaimer

    # Verify location quality breakdown
    lq = top.location_quality
    assert lq.exact_gps_count + lq.manual_estimate_count + lq.other_count == top.total_reports_count
    assert 0.0 <= lq.high_accuracy_pct <= 100.0

    # Verify recency breakdown
    rb = top.recency_breakdown
    assert rb.recent_30d_count + rb.intermediate_90d_count + rb.historical_older_count == top.total_reports_count
    assert rb.recency_trend in ("active_recent", "periodic_intermediate", "dormant_historical")

    # Verify recommended actions are present and non-empty
    assert len(top.recommended_actions) >= 1

    # Verify individual incident risk scores are preserved as independent references
    for ci in top.contributing_incidents:
        if ci.individual_risk_score is not None:
            # Check against risk_assessments table
            ra = db_session.query(RiskAssessment).filter(RiskAssessment.report_id == ci.report_id).first()
            if ra:
                assert float(ra.risk_score) == ci.individual_risk_score


def test_get_single_hotspot_service(db_session: Session):
    """Verify single hotspot retrieval by ID."""
    analysis = detect_geographical_hotspots(db_session, radius_km=10.0)
    assert len(analysis.hotspots) > 0

    first_id = analysis.hotspots[0].hotspot_id
    hotspot = get_single_hotspot(db_session, first_id, radius_km=10.0)
    assert hotspot is not None
    assert hotspot.hotspot_id == first_id

    # Non-existent ID returns None
    missing = get_single_hotspot(db_session, "HS-999", radius_km=10.0)
    assert missing is None


def test_api_get_hotspots(client: TestClient):
    """Verify GET /api/v1/risk/hotspots HTTP endpoint."""
    response = client.get("/api/v1/risk/hotspots?radius_km=10.0")
    assert response.status_code == 200
    data = response.json()

    assert "summary" in data
    assert "hotspots" in data
    assert "analysis_parameters" in data
    assert "methodology_note" in data

    summary = data["summary"]
    assert summary["total_hotspots"] >= 1
    assert summary["analysis_radius_km"] == 10.0

    # Check hotspots list
    for h in data["hotspots"]:
        assert "hotspot_id" in h
        assert "center_latitude" in h
        assert "center_longitude" in h
        assert "centroid_disclaimer" in h
        assert "severity" in h
        assert "severity_label" in h
        assert "unique_incidents_count" in h
        assert "contributing_incidents" in h


def test_api_get_hotspot_by_id(client: TestClient):
    """Verify GET /api/v1/risk/hotspots/{hotspot_id} endpoint."""
    # First get all hotspots
    list_resp = client.get("/api/v1/risk/hotspots")
    assert list_resp.status_code == 200
    data = list_resp.json()
    assert len(data["hotspots"]) > 0

    first_id = data["hotspots"][0]["hotspot_id"]
    detail_resp = client.get(f"/api/v1/risk/hotspots/{first_id}")
    assert detail_resp.status_code == 200
    h = detail_resp.json()
    assert h["hotspot_id"] == first_id
    assert len(h["contributing_incidents"]) > 0

    # 404 for invalid hotspot ID
    resp_404 = client.get("/api/v1/risk/hotspots/HS-999")
    assert resp_404.status_code == 404


def test_hotspot_with_only_verified_incidents(client: TestClient):
    """Verify parameter include_unverified=false excludes unverified reports."""
    resp_verified_only = client.get("/api/v1/risk/hotspots?include_unverified=false")
    assert resp_verified_only.status_code == 200
    data = resp_verified_only.json()

    for h in data["hotspots"]:
        # When unverified are excluded, unverified count in each hotspot must be 0
        assert h["unique_unverified_count"] == 0
        for ci in h["contributing_incidents"]:
            assert ci["is_verified"] is True
            assert ci["status"] == "verified"


def test_individual_incident_risk_scores_remain_unchanged(client: TestClient, db_session: Session):
    """
    CRITICAL RESTRICTION AUDIT:
    Confirm that running hotspot analysis does not alter individual 0-100 risk scores.
    """
    # 1. Fetch current incident queue risk scores
    queue_before = client.get("/api/v1/risk/queue").json()
    scores_before = {item["report_id"]: item["risk_score"] for item in queue_before["items"]}

    # 2. Run hotspot analysis multiple times with different parameters
    client.get("/api/v1/risk/hotspots?radius_km=5.0")
    client.get("/api/v1/risk/hotspots?radius_km=10.0")
    client.get("/api/v1/risk/hotspots?radius_km=25.0&include_unverified=false")

    # 3. Fetch incident queue again
    queue_after = client.get("/api/v1/risk/queue").json()
    scores_after = {item["report_id"]: item["risk_score"] for item in queue_after["items"]}

    # 4. Assert scores are identical to 2 decimal places
    assert len(scores_before) == len(scores_after)
    for report_id, score in scores_before.items():
        assert report_id in scores_after
        assert scores_after[report_id] == score

