import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Circle, Popup, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import { getGeographicalHotspots } from '../../services/riskService';

/**
 * Controller to smoothly fit map bounds or center on selected hotspot centroid
 */
function MapViewUpdater({ center, zoom, bounds }) {
  const map = useMap();
  useEffect(() => {
    if (bounds && bounds.isValid && bounds.isValid()) {
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 12 });
    } else if (center && center[0] && center[1]) {
      map.flyTo(center, zoom || 11, { duration: 1.2 });
    }
  }, [map, center, zoom, bounds]);
  return null;
}

// Custom DivIcons for centroids and contributing incidents
const createCentroidIcon = (hotspotId, severity) => {
  const colors = {
    high: { bg: '#E11D48', border: '#FFF', ring: 'rgba(225, 29, 72, 0.35)' },
    moderate: { bg: '#D97706', border: '#FFF', ring: 'rgba(217, 119, 6, 0.35)' },
    low: { bg: '#087E8B', border: '#FFF', ring: 'rgba(8, 126, 139, 0.35)' },
  };
  const c = colors[severity] || colors.low;

  return L.divIcon({
    className: 'custom-centroid-marker',
    html: `
      <div style="position: relative; width: 34px; height: 34px; display: flex; align-items: center; justify-content: center;">
        <span style="position: absolute; inset: -5px; border-radius: 9999px; background-color: ${c.ring}; animation: ping 2.5s cubic-bezier(0, 0, 0.2, 1) infinite;"></span>
        <div style="position: relative; width: 30px; height: 30px; border-radius: 9999px; background-color: ${c.bg}; border: 2.5px solid ${c.border}; box-shadow: 0 4px 12px rgba(23, 59, 77, 0.4); display: flex; align-items: center; justify-content: center; color: white; font-weight: 700; font-family: monospace; font-size: 11px;">
          ${hotspotId}
        </div>
      </div>
    `,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -17],
  });
};

const createIncidentPinIcon = (incident, isSelectedHotspot) => {
  const isVerified = incident.is_verified;
  const isDuplicate = incident.is_duplicate;
  const isGps = incident.location_type === 'exact_gps';

  let fill = '#087E8B'; // Default teal
  if (isDuplicate) {
    fill = '#94A3B8'; // Slate grey for duplicates
  } else if (isVerified) {
    fill = '#E11D48'; // Red for verified
  } else {
    fill = '#D97706'; // Amber for unverified
  }

  const border = isGps ? '#FFFFFF' : '#FEF08A'; // Yellow dashed accent for manual
  const borderStyle = isGps ? 'solid' : 'dashed';
  const size = isDuplicate ? 18 : 24;

  return L.divIcon({
    className: 'custom-incident-pin',
    html: `
      <div style="position: relative; width: ${size}px; height: ${size}px; display: flex; align-items: center; justify-content: center;">
        <div style="width: ${size}px; height: ${size}px; border-radius: 9999px; background-color: ${fill}; border: 2px ${borderStyle} ${border}; box-shadow: 0 2px 6px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: ${size < 20 ? 8 : 10}px; font-family: monospace;">
          ${isDuplicate ? 'D' : (incident.report_id % 100)}
        </div>
      </div>
    `,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
};

export const GeographicalHotspotView = ({ onSelectIncidentInQueue }) => {
  // Operational parameters
  const [radiusKm, setRadiusKm] = useState(10.0);
  const [includeUnverified, setIncludeUnverified] = useState(true);
  const [severityFilter, setSeverityFilter] = useState('all'); // 'all' | 'high' | 'moderate' | 'low'
  const [searchFilter, setSearchFilter] = useState('');

  // Data state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [analysisData, setAnalysisData] = useState(null);
  const [selectedHotspotId, setSelectedHotspotId] = useState(null);

  // Fetch hotspots
  const fetchHotspots = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await getGeographicalHotspots({
        radiusKm,
        minPoints: 1,
        includeUnverified,
      });
      setAnalysisData(data);

      // Default selection to first hotspot if available
      if (data?.hotspots && data.hotspots.length > 0) {
        if (!selectedHotspotId || !data.hotspots.some((h) => h.hotspot_id === selectedHotspotId)) {
          setSelectedHotspotId(data.hotspots[0].hotspot_id);
        }
      } else {
        setSelectedHotspotId(null);
      }
    } catch (err) {
      console.error('Failed to load ALDFG hotspots:', err);
      setError(err.message || 'Failed to calculate geographical hotspots.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHotspots();
  }, [radiusKm, includeUnverified]);

  // Filtered hotspots list
  const filteredHotspots = useMemo(() => {
    if (!analysisData?.hotspots) return [];
    return analysisData.hotspots.filter((h) => {
      if (severityFilter !== 'all' && h.severity !== severityFilter) {
        return false;
      }
      if (searchFilter.trim()) {
        const query = searchFilter.toLowerCase();
        const matchName = h.name.toLowerCase().includes(query);
        const matchId = h.hotspot_id.toLowerCase().includes(query);
        const matchGear = (h.gear_types_represented || []).some((g) => g.toLowerCase().includes(query));
        if (!matchName && !matchId && !matchGear) return false;
      }
      return true;
    });
  }, [analysisData, severityFilter, searchFilter]);

  // Selected hotspot object
  const selectedHotspot = useMemo(() => {
    if (!analysisData?.hotspots) return null;
    return analysisData.hotspots.find((h) => h.hotspot_id === selectedHotspotId) || analysisData.hotspots[0] || null;
  }, [analysisData, selectedHotspotId]);

  // Map center coordinates
  const mapCenter = useMemo(() => {
    if (selectedHotspot) {
      return [selectedHotspot.center_latitude, selectedHotspot.center_longitude];
    }
    if (analysisData?.hotspots && analysisData.hotspots.length > 0) {
      return [analysisData.hotspots[0].center_latitude, analysisData.hotspots[0].center_longitude];
    }
    return [16.98, 73.27]; // Pilot default (Ratnagiri coast)
  }, [selectedHotspot, analysisData]);

  // Compute map bounds to fit all hotspots
  const mapBounds = useMemo(() => {
    if (!analysisData?.hotspots || analysisData.hotspots.length === 0) return null;
    const points = analysisData.hotspots.map((h) => [h.center_latitude, h.center_longitude]);
    if (points.length === 1) return null;
    return L.latLngBounds(points);
  }, [analysisData]);

  // Helper styles for severity
  const getSeverityBadge = (severity) => {
    switch (severity?.toLowerCase()) {
      case 'high':
        return {
          pill: 'bg-rose-100 text-rose-700 border-rose-300',
          dot: 'bg-rose-600',
          circleStroke: '#E11D48',
          circleFill: '#FFE4E6',
        };
      case 'moderate':
        return {
          pill: 'bg-amber-100 text-amber-700 border-amber-300',
          dot: 'bg-amber-500',
          circleStroke: '#D97706',
          circleFill: '#FEF3C7',
        };
      case 'low':
      default:
        return {
          pill: 'bg-[#EAF7F7] text-[#087E8B] border-[#087E8B]/30',
          dot: 'bg-[#087E8B]',
          circleStroke: '#087E8B',
          circleFill: '#CCFBF1',
        };
    }
  };

  const summary = analysisData?.summary || {
    total_hotspots: 0,
    high_concentration_count: 0,
    moderate_concentration_count: 0,
    low_concentration_count: 0,
    total_unique_incidents_analyzed: 0,
    total_raw_reports_analyzed: 0,
    verified_incidents_in_hotspots: 0,
    unverified_reports_in_hotspots: 0,
    analysis_radius_km: radiusKm,
  };

  return (
    <div className="flex flex-col w-full gap-5">
      {/* 1. Hotspot Overview Bento Cards */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {/* Total Hotspots */}
        <div
          onClick={() => setSeverityFilter('all')}
          className={`bg-white p-3.5 rounded-xl border shadow-xs cursor-pointer transition-all flex flex-col justify-between ${
            severityFilter === 'all' ? 'ring-2 ring-[#087E8B] border-[#087E8B]/40' : 'border-[#D8ECEC] hover:border-[#087E8B]/40'
          }`}
        >
          <div className="flex items-start justify-between">
            <span className="text-[10px] font-mono uppercase text-[#087E8B] font-semibold tracking-wider">
              Total Hotspots
            </span>
            <span className="material-symbols-outlined text-[#087E8B] text-base">hub</span>
          </div>
          <div className="my-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono text-[#173B4D]">
              {summary.total_hotspots}
            </span>
            <span className="text-[10px] font-mono text-slate-400">CLUSTERS</span>
          </div>
          <div className="text-[11px] text-slate-500 truncate">
            {summary.analysis_radius_km} km spatial radius
          </div>
        </div>

        {/* High Concentration */}
        <div
          onClick={() => setSeverityFilter(severityFilter === 'high' ? 'all' : 'high')}
          className={`bg-white p-3.5 rounded-xl border shadow-xs cursor-pointer transition-all flex flex-col justify-between relative overflow-hidden ${
            severityFilter === 'high' ? 'ring-2 ring-rose-500 border-rose-300' : 'border-[#D8ECEC] hover:border-rose-300'
          }`}
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-rose-500"></div>
          <div className="flex items-start justify-between">
            <span className="text-[10px] font-mono uppercase text-rose-600 font-semibold tracking-wider">
              High Concentration
            </span>
            <span className="material-symbols-outlined text-rose-500 text-base">warning</span>
          </div>
          <div className="my-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono text-[#173B4D]">
              {summary.high_concentration_count}
            </span>
            <span className="text-[10px] font-mono text-slate-400">AREAS</span>
          </div>
          <div className="text-[11px] text-rose-600/90 font-medium truncate">
            ≥4 verified / ≥5 unique
          </div>
        </div>

        {/* Moderate Concentration */}
        <div
          onClick={() => setSeverityFilter(severityFilter === 'moderate' ? 'all' : 'moderate')}
          className={`bg-white p-3.5 rounded-xl border shadow-xs cursor-pointer transition-all flex flex-col justify-between relative overflow-hidden ${
            severityFilter === 'moderate' ? 'ring-2 ring-amber-500 border-amber-300' : 'border-[#D8ECEC] hover:border-amber-300'
          }`}
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-amber-500"></div>
          <div className="flex items-start justify-between">
            <span className="text-[10px] font-mono uppercase text-amber-600 font-semibold tracking-wider">
              Moderate Concentration
            </span>
            <span className="material-symbols-outlined text-amber-500 text-base">radar</span>
          </div>
          <div className="my-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono text-[#173B4D]">
              {summary.moderate_concentration_count}
            </span>
            <span className="text-[10px] font-mono text-slate-400">AREAS</span>
          </div>
          <div className="text-[11px] text-amber-700/80 font-medium truncate">
            2–4 unique incidents
          </div>
        </div>

        {/* Low Concentration */}
        <div
          onClick={() => setSeverityFilter(severityFilter === 'low' ? 'all' : 'low')}
          className={`bg-white p-3.5 rounded-xl border shadow-xs cursor-pointer transition-all flex flex-col justify-between relative overflow-hidden ${
            severityFilter === 'low' ? 'ring-2 ring-[#087E8B] border-[#087E8B]/40' : 'border-[#D8ECEC] hover:border-[#087E8B]/40'
          }`}
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-[#087E8B]"></div>
          <div className="flex items-start justify-between">
            <span className="text-[10px] font-mono uppercase text-[#087E8B] font-semibold tracking-wider">
              Low Concentration
            </span>
            <span className="material-symbols-outlined text-[#087E8B] text-base">pin_drop</span>
          </div>
          <div className="my-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono text-[#173B4D]">
              {summary.low_concentration_count}
            </span>
            <span className="text-[10px] font-mono text-slate-400">AREAS</span>
          </div>
          <div className="text-[11px] text-slate-500 truncate">
            1 isolated sighting
          </div>
        </div>

        {/* Deduplication & Coverage Metric */}
        <div className="bg-white p-3.5 rounded-xl border border-[#D8ECEC] shadow-xs flex flex-col justify-between col-span-2 sm:col-span-1">
          <div className="flex items-start justify-between">
            <span className="text-[10px] font-mono uppercase text-slate-500 font-semibold tracking-wider">
              Spatial Deduplication
            </span>
            <span className="material-symbols-outlined text-[#00C9C1] text-base">filter_drama</span>
          </div>
          <div className="my-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono text-[#173B4D]">
              {summary.total_unique_incidents_analyzed}
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              / {summary.total_raw_reports_analyzed} RAW
            </span>
          </div>
          <div className="text-[11px] text-emerald-700 font-medium truncate flex items-center gap-1">
            <span className="material-symbols-outlined text-xs">verified</span>
            <span>{summary.verified_incidents_in_hotspots} verified incidents</span>
          </div>
        </div>
      </section>

      {/* 2. Analytical & Scientific Disclaimer Notice */}
      <div className="w-full bg-[#FFFBEB] border border-amber-200 rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-900 shadow-2xs">
        <div className="flex items-start gap-2.5">
          <span className="material-symbols-outlined text-amber-600 text-lg shrink-0 mt-0.5">
            distance
          </span>
          <div className="flex flex-col">
            <span className="font-semibold text-amber-950">
              Two Separate Risk Concepts & Centroid Qualification:
            </span>
            <p className="text-[11px] text-amber-800 leading-relaxed mt-0.5">
              1. <strong>Individual Incident Risk:</strong> The 0–100 multi-criteria score remains strictly independent. Hotspot concentration points are <strong>never</strong> added to individual scores.<br />
              2. <strong>Analytical Spatial Centroids:</strong> The displayed hotspot center is an analytical mathematical midpoint for regional survey planning. It does <strong>not</strong> represent a confirmed physical gear position.
            </p>
          </div>
        </div>
      </div>

      {/* 3. Controls & Filter Bar */}
      <section className="bg-white p-3.5 rounded-xl border border-[#D8ECEC] shadow-xs flex flex-wrap items-center justify-between gap-3">
        {/* Radius presets */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono uppercase text-slate-500 font-semibold">
            Cluster Radius:
          </span>
          <div className="flex items-center rounded-lg border border-[#D8ECEC] bg-[#F2FAFA] p-0.5 text-xs">
            {[5, 10, 15, 25].map((km) => (
              <button
                key={km}
                onClick={() => setRadiusKm(km)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition-all ${
                  radiusKm === km
                    ? 'bg-white text-[#087E8B] shadow-2xs border border-[#D8ECEC]'
                    : 'text-slate-600 hover:text-[#087E8B]'
                }`}
              >
                {km} km {km === 10 ? '(Default)' : ''}
              </button>
            ))}
          </div>
        </div>

        {/* Toggle unverified reports */}
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-xs text-[#173B4D] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeUnverified}
              onChange={(e) => setIncludeUnverified(e.target.checked)}
              className="w-4 h-4 rounded text-[#087E8B] focus:ring-[#00C9C1] border-slate-300 cursor-pointer"
            />
            <span className="font-medium text-[11px]">Include Unverified Community Reports</span>
          </label>

          {/* Refresh button */}
          <button
            onClick={fetchHotspots}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EAF7F7] text-[#087E8B] hover:bg-[#D8ECEC] text-xs font-semibold transition-colors disabled:opacity-50"
          >
            <span className={`material-symbols-outlined text-sm ${loading ? 'animate-spin' : ''}`}>
              refresh
            </span>
            <span>Refresh Analysis</span>
          </button>
        </div>
      </section>

      {/* 4. Main Spatial Workspace (Interactive Map + Inspector Grid) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Column: Interactive Leaflet Map & Hotspots List (7 cols on xl) */}
        <div className="xl:col-span-7 flex flex-col gap-4">
          {/* Leaflet Map Card */}
          <div className="relative bg-white rounded-xl border border-[#D8ECEC] shadow-xs overflow-hidden flex flex-col h-[520px]">
            {/* Map Header Bar */}
            <div className="px-4 py-2.5 bg-slate-50 border-b border-[#D8ECEC] flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#087E8B] text-base">map</span>
                <span className="font-semibold text-[#173B4D]">Geographical Hotspot Radar Map</span>
                <span className="text-slate-400">•</span>
                <span className="font-mono text-slate-500 text-[11px]">
                  {filteredHotspots.length} clusters rendered
                </span>
              </div>
              <div className="flex items-center gap-3 text-[10px] font-mono text-slate-500">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span> High
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span> Mod
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#087E8B]"></span> Low
                </span>
              </div>
            </div>

            {/* Leaflet MapContainer */}
            <div className="relative flex-1 w-full h-full">
              <MapContainer
                center={mapCenter}
                zoom={10}
                style={{ height: '100%', width: '100%' }}
                className="z-0"
              >
                <TileLayer
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                />

                <MapViewUpdater center={mapCenter} zoom={11} bounds={mapBounds} />

                {/* Render Hotspot Cluster Circles & Centroids */}
                {analysisData?.hotspots?.map((hotspot) => {
                  const isSelected = hotspot.hotspot_id === selectedHotspotId;
                  const sevStyle = getSeverityBadge(hotspot.severity);

                  return (
                    <React.Fragment key={hotspot.hotspot_id}>
                      {/* Cluster Radius Circle */}
                      <Circle
                        center={[hotspot.center_latitude, hotspot.center_longitude]}
                        radius={hotspot.cluster_radius_km * 1000}
                        pathOptions={{
                          color: isSelected ? '#173B4D' : sevStyle.circleStroke,
                          weight: isSelected ? 3 : 1.5,
                          dashArray: isSelected ? '4, 4' : '6, 6',
                          fillColor: sevStyle.circleFill,
                          fillOpacity: isSelected ? 0.35 : 0.20,
                        }}
                        eventHandlers={{
                          click: () => setSelectedHotspotId(hotspot.hotspot_id),
                        }}
                      />

                      {/* Analytical Centroid Pulse Marker */}
                      <Marker
                        position={[hotspot.center_latitude, hotspot.center_longitude]}
                        icon={createCentroidIcon(hotspot.hotspot_id, hotspot.severity)}
                        eventHandlers={{
                          click: () => setSelectedHotspotId(hotspot.hotspot_id),
                        }}
                      >
                        <Tooltip direction="top" offset={[0, -18]} opacity={0.95}>
                          <div className="text-xs p-0.5">
                            <div className="font-bold text-[#173B4D]">{hotspot.name}</div>
                            <div className="text-[11px] font-semibold text-rose-600">
                              {hotspot.severity_label} ({hotspot.unique_incidents_count} unique incidents)
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              Approx Centroid: {hotspot.center_latitude.toFixed(4)}°N, {hotspot.center_longitude.toFixed(4)}°E
                            </div>
                          </div>
                        </Tooltip>
                      </Marker>

                      {/* Render individual incident pins inside this hotspot */}
                      {hotspot.contributing_incidents?.map((inc) => (
                        <Marker
                          key={`${hotspot.hotspot_id}-inc-${inc.report_id}`}
                          position={[inc.latitude, inc.longitude]}
                          icon={createIncidentPinIcon(inc, isSelected)}
                          eventHandlers={{
                            click: () => setSelectedHotspotId(hotspot.hotspot_id),
                          }}
                        >
                          <Popup>
                            <div className="text-xs p-1 max-w-[220px]">
                              <div className="flex items-center justify-between gap-2 border-b pb-1 mb-1">
                                <span className="font-bold text-[#173B4D]">
                                  Report #{inc.report_id}
                                </span>
                                <span
                                  className={`px-1.5 py-0.2 rounded text-[10px] font-semibold uppercase ${
                                    inc.is_verified
                                      ? 'bg-rose-100 text-rose-700'
                                      : 'bg-amber-100 text-amber-700'
                                  }`}
                                >
                                  {inc.status}
                                </span>
                              </div>
                              <div className="text-slate-600 capitalize">
                                <strong>Gear:</strong> {inc.gear_type}
                              </div>
                              <div className="text-slate-600">
                                <strong>Telemetry:</strong>{' '}
                                {inc.location_type === 'exact_gps' ? 'Exact GPS (±50m)' : 'Manual Estimate (±1.5km)'}
                              </div>
                              <div className="text-slate-600">
                                <strong>From Centroid:</strong> {inc.distance_from_centroid_km} km
                              </div>
                              {inc.is_duplicate && (
                                <div className="mt-1 text-[10px] font-semibold text-slate-500 bg-slate-100 px-1 py-0.5 rounded">
                                  Duplicate of group #{inc.duplicate_group_id} (Merged)
                                </div>
                              )}
                              {inc.individual_risk_score != null && (
                                <div className="mt-1.5 p-1 rounded bg-[#EAF7F7] border border-[#D8ECEC] text-[11px]">
                                  <span className="font-semibold text-[#087E8B]">
                                    Incident 5-Factor Risk: {inc.individual_risk_score} / 100
                                  </span>
                                  <div className="text-[9px] text-slate-500">
                                    (Independent individual score)
                                  </div>
                                </div>
                              )}
                            </div>
                          </Popup>
                        </Marker>
                      ))}
                    </React.Fragment>
                  );
                })}
              </MapContainer>

              {/* Watermark overlay at map footer */}
              <div className="absolute bottom-2 left-2 z-[400] bg-white/90 backdrop-blur-xs px-2.5 py-1 rounded-md border border-[#D8ECEC] text-[10px] font-mono text-slate-600 shadow-2xs pointer-events-none">
                <span className="text-amber-700 font-bold">⚠️ Reference:</span> Centroids are statistical sweep centers; not physical gear coordinates.
              </div>
            </div>
          </div>

          {/* Detected Hotspots Cards List */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs text-slate-500 px-1">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#087E8B] font-semibold">
                Detected Marine Concentrations ({filteredHotspots.length} Clusters)
              </span>
              <span className="text-[11px] text-slate-400">
                Click any hotspot to inspect
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredHotspots.map((h) => {
                const isSelected = h.hotspot_id === selectedHotspotId;
                const sev = getSeverityBadge(h.severity);

                return (
                  <div
                    key={h.hotspot_id}
                    onClick={() => setSelectedHotspotId(h.hotspot_id)}
                    className={`bg-white p-3.5 rounded-xl border shadow-xs cursor-pointer transition-all flex flex-col justify-between ${
                      isSelected
                        ? 'ring-2 ring-[#087E8B] border-[#087E8B]/40 bg-[#F2FAFA]/30'
                        : 'border-[#D8ECEC] hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-slate-100 font-mono font-bold text-xs text-[#173B4D] border border-slate-200">
                          {h.hotspot_id}
                        </span>
                        <span className="font-semibold text-xs text-[#173B4D] truncate max-w-[170px]">
                          {h.name}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase border ${sev.pill}`}>
                        {h.severity_label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 my-2.5 text-xs">
                      <div className="bg-[#F8FCFC] p-2 rounded-lg border border-[#D8ECEC]/60">
                        <span className="text-[10px] font-mono uppercase text-slate-400 block">
                          Unique Incidents
                        </span>
                        <span className="text-base font-bold font-mono text-[#173B4D]">
                          {h.unique_incidents_count}
                        </span>
                        <span className="text-[10px] text-slate-500 block">
                          ({h.unique_verified_count} verified)
                        </span>
                      </div>
                      <div className="bg-[#F8FCFC] p-2 rounded-lg border border-[#D8ECEC]/60">
                        <span className="text-[10px] font-mono uppercase text-slate-400 block">
                          Submissions
                        </span>
                        <span className="text-base font-bold font-mono text-[#173B4D]">
                          {h.total_reports_count}
                        </span>
                        <span className="text-[10px] text-slate-500 block">
                          ({h.duplicate_reports_count} duplicates)
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-[#D8ECEC]/60">
                      <span className="capitalize truncate font-medium">
                        Gear: {h.dominant_gear_type || 'Mixed'}
                      </span>
                      <span className="font-mono text-[10px] text-[#087E8B]">
                        {h.location_quality?.high_accuracy_pct || 0}% GPS
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Selected Hotspot Deep-Dive Inspector (5 cols on xl) */}
        <div className="xl:col-span-5 flex flex-col gap-4">
          {selectedHotspot ? (
            <div className="bg-white rounded-xl border border-[#D8ECEC] shadow-xs p-5 flex flex-col gap-4">
              {/* Header with Hotspot ID and Severity */}
              <div className="flex items-start justify-between gap-3 border-b border-[#D8ECEC] pb-3">
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-xs font-bold">
                      {selectedHotspot.hotspot_id}
                    </span>
                    <h2 className="text-lg font-bold font-display text-[#173B4D]">
                      {selectedHotspot.name}
                    </h2>
                  </div>
                  <span className="text-xs text-slate-500 font-sans mt-0.5">
                    Spatial cluster across {selectedHotspot.cluster_radius_km} km radius
                  </span>
                </div>
                <span
                  className={`px-2.5 py-1 rounded text-xs font-semibold uppercase border ${
                    getSeverityBadge(selectedHotspot.severity).pill
                  }`}
                >
                  {selectedHotspot.severity_label}
                </span>
              </div>

              {/* Analytical Centroid Disclaimer Callout */}
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2.5 text-xs">
                <span className="material-symbols-outlined text-amber-600 text-base shrink-0 mt-0.5">
                  location_searching
                </span>
                <div className="flex flex-col">
                  <span className="font-bold text-amber-950">
                    Analytical Centroid: {selectedHotspot.center_latitude.toFixed(4)}°N, {selectedHotspot.center_longitude.toFixed(4)}°E
                  </span>
                  <p className="text-[11px] text-amber-800 leading-snug mt-0.5">
                    {selectedHotspot.centroid_disclaimer}
                  </p>
                </div>
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-[#F8FCFC] border border-[#D8ECEC]">
                  <span className="text-[10px] font-mono uppercase text-slate-400 block">
                    Physical ALDFG
                  </span>
                  <span className="text-xl font-bold font-mono text-[#173B4D]">
                    {selectedHotspot.unique_incidents_count}
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    Distinct gear items ({selectedHotspot.duplicate_reports_count} merged duplicates)
                  </span>
                </div>

                <div className="p-2.5 rounded-lg bg-[#F8FCFC] border border-[#D8ECEC]">
                  <span className="text-[10px] font-mono uppercase text-slate-400 block">
                    Verification Breakdown
                  </span>
                  <span className="text-xl font-bold font-mono text-emerald-700">
                    {selectedHotspot.unique_verified_count}
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    Verified • {selectedHotspot.unique_unverified_count} Unverified
                  </span>
                </div>

                <div className="p-2.5 rounded-lg bg-[#F8FCFC] border border-[#D8ECEC]">
                  <span className="text-[10px] font-mono uppercase text-slate-400 block">
                    Dominant Gear
                  </span>
                  <span className="text-base font-bold text-[#173B4D] capitalize truncate block">
                    {selectedHotspot.dominant_gear_type || 'Mixed'}
                  </span>
                  <span className="text-[10px] text-slate-500 block truncate">
                    {(selectedHotspot.gear_types_represented || []).join(', ')}
                  </span>
                </div>

                <div className="p-2.5 rounded-lg bg-[#F8FCFC] border border-[#D8ECEC]">
                  <span className="text-[10px] font-mono uppercase text-slate-400 block">
                    Cluster Dispersion
                  </span>
                  <span className="text-base font-bold font-mono text-[#173B4D]">
                    {selectedHotspot.max_spread_km} km
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    Max spread from centroid
                  </span>
                </div>
              </div>

              {/* Location Quality Telemetry Breakdown */}
              <div className="flex flex-col gap-1.5 p-3 rounded-lg bg-white border border-[#D8ECEC]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#173B4D] flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-sm text-[#087E8B]">gps_fixed</span>
                    Location Telemetry Quality
                  </span>
                  <span className="font-mono text-xs font-bold text-[#087E8B]">
                    {selectedHotspot.location_quality?.high_accuracy_pct}% Exact GPS
                  </span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden flex">
                  <div
                    style={{ width: `${selectedHotspot.location_quality?.high_accuracy_pct || 0}%` }}
                    className="bg-[#087E8B] h-full"
                    title="Exact GPS Telemetry"
                  ></div>
                  <div
                    style={{
                      width: `${
                        100 - (selectedHotspot.location_quality?.high_accuracy_pct || 0)
                      }%`,
                    }}
                    className="bg-amber-400 h-full"
                    title="Manual Map Estimates"
                  ></div>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mt-0.5">
                  <span>
                    {selectedHotspot.location_quality?.exact_gps_count} GPS •{' '}
                    {selectedHotspot.location_quality?.manual_estimate_count} Manual
                  </span>
                  <span>
                    Avg Uncertainty: ±{selectedHotspot.location_quality?.avg_uncertainty_radius_m}m
                  </span>
                </div>
              </div>

              {/* Recency Breakdown */}
              <div className="flex flex-col gap-1.5 p-3 rounded-lg bg-white border border-[#D8ECEC]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#173B4D] flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-sm text-[#087E8B]">schedule</span>
                    Sighting Recency Trend
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                      selectedHotspot.recency_breakdown?.recency_trend === 'active_recent'
                        ? 'bg-rose-100 text-rose-700'
                        : selectedHotspot.recency_breakdown?.recency_trend === 'periodic_intermediate'
                        ? 'bg-amber-100 text-amber-700'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {selectedHotspot.recency_breakdown?.recency_trend?.replace('_', ' ')}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center text-xs mt-1">
                  <div className="p-1.5 rounded bg-slate-50">
                    <span className="text-[10px] text-slate-400 block font-mono">&lt; 30 Days</span>
                    <span className="font-bold text-[#173B4D]">
                      {selectedHotspot.recency_breakdown?.recent_30d_count}
                    </span>
                  </div>
                  <div className="p-1.5 rounded bg-slate-50">
                    <span className="text-[10px] text-slate-400 block font-mono">30–90 Days</span>
                    <span className="font-bold text-[#173B4D]">
                      {selectedHotspot.recency_breakdown?.intermediate_90d_count}
                    </span>
                  </div>
                  <div className="p-1.5 rounded bg-slate-50">
                    <span className="text-[10px] text-slate-400 block font-mono">&gt; 90 Days</span>
                    <span className="font-bold text-[#173B4D]">
                      {selectedHotspot.recency_breakdown?.historical_older_count}
                    </span>
                  </div>
                </div>
              </div>

              {/* Recommended Non-Destructive Operational Actions */}
              <div className="flex flex-col gap-2 p-3.5 rounded-lg bg-[#EAF7F7] border border-[#D8ECEC]">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#173B4D]">
                  <span className="material-symbols-outlined text-[#087E8B] text-base">
                    checklist_rtl
                  </span>
                  <span>Recommended Operational Actions (Advisory)</span>
                </div>
                <ul className="flex flex-col gap-1.5 text-xs text-slate-700 pl-1">
                  {selectedHotspot.recommended_actions?.map((act, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-[#087E8B] font-bold">•</span>
                      <span className="leading-snug">{act}</span>
                    </li>
                  ))}
                </ul>
                <span className="text-[10px] text-slate-500 italic mt-1">
                  * Decision support recommendations only; does not mutate incident records.
                </span>
              </div>

              {/* Contributing Incidents List */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-bold text-[#173B4D] uppercase font-mono text-[11px]">
                    Contributing Incidents ({selectedHotspot.contributing_incidents?.length || 0})
                  </span>
                  <span className="text-[10px] text-slate-400">
                    Sorted by verified & proximity
                  </span>
                </div>

                <div className="flex flex-col gap-2 max-h-[320px] overflow-y-auto pr-1">
                  {selectedHotspot.contributing_incidents?.map((inc) => (
                    <div
                      key={inc.report_id}
                      className="p-2.5 rounded-lg border border-[#D8ECEC] bg-white flex flex-col gap-1.5 text-xs hover:border-[#087E8B]/40 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-[#173B4D]">
                            Report #{inc.report_id}
                          </span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[10px] font-semibold uppercase ${
                              inc.is_verified
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-amber-100 text-amber-700'
                            }`}
                          >
                            {inc.status}
                          </span>
                          {inc.is_duplicate && (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-slate-100 text-slate-500">
                              Duplicate
                            </span>
                          )}
                        </div>

                        {/* Individual Incident Risk Score pill */}
                        {inc.individual_risk_score != null ? (
                          <span
                            title="Independent 0-100 Multi-Criteria Risk Score (Does NOT include hotspot concentration)"
                            className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 font-mono text-[11px] font-bold"
                          >
                            Risk: {inc.individual_risk_score}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400">
                            Unassessed
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="capitalize">
                          {inc.gear_type} • {inc.location_type === 'exact_gps' ? 'GPS' : 'Manual'}
                        </span>
                        <span className="font-mono text-slate-400">
                          {inc.distance_from_centroid_km} km from center
                        </span>
                      </div>

                      {onSelectIncidentInQueue && inc.is_verified && (
                        <button
                          onClick={() => onSelectIncidentInQueue(inc.report_id)}
                          className="mt-1 text-[11px] font-semibold text-[#087E8B] hover:text-[#00C9C1] flex items-center gap-1 self-start transition-colors"
                        >
                          <span>Inspect in Risk Priority Queue</span>
                          <span className="material-symbols-outlined text-xs">arrow_forward</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-[#D8ECEC] p-8 text-center text-slate-400 text-xs">
              Select a hotspot cluster from the map or list to inspect details.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default GeographicalHotspotView;

