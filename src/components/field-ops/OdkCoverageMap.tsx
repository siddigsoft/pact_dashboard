import { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, GeoJSON, Marker, Popup, useMap } from 'react-leaflet';
import L, { type Layer, type PathOptions } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Layers, MapPin, Maximize2, Minimize2 } from 'lucide-react';
import { sudanStateBoundaries } from '@/data/sudanGeoJSON';
import type { OdkHubConfig, ResolvedPersonnelRecord, StateGapRow } from './odkFieldTeamUtils';

export type MapColorMode = 'hub' | 'role' | 'status';

interface OdkCoverageMapProps {
  states: StateGapRow[];
  records: ResolvedPersonnelRecord[];
  customHubs?: OdkHubConfig[];
  selectedStateId: string | null;
  onSelectState: (stateId: string) => void;
}

const STATUS_COLORS = {
  covered: { fill: '#10b981', stroke: '#047857', label: 'Covered' },
  understaffed: { fill: '#f59e0b', stroke: '#b45309', label: 'Understaffed / Partial' },
  critical_gap: { fill: '#ef4444', stroke: '#b91c1c', label: 'Critical Gap (0 Staff)' },
};

const HUB_COLORS: Record<string, { fill: string; label: string }> = {
  'country-office': { fill: '#2563eb', label: 'Country Office' },
  'kassala-hub': { fill: '#0d9488', label: 'Kassala Hub' },
  'kosti-hub': { fill: '#d97706', label: 'Kosti Hub' },
  'forchana-hub': { fill: '#9333ea', label: 'Forchana Hub' },
  'dongola-hub': { fill: '#e11d48', label: 'Dongola Hub' },
};

const ROLE_COLORS: Record<ResolvedPersonnelRecord['roleBucket'], { fill: string; label: string }> = {
  supervisor: { fill: '#7c3aed', label: 'Supervisor' },
  coordinator: { fill: '#2563eb', label: 'Coordinator' },
  enumerator: { fill: '#059669', label: 'Enumerator / Collector' },
  other: { fill: '#7c3aed', label: 'Field Team' },
};

const STATE_CENTROIDS: Record<string, [number, number]> = {
  khartoum: [15.55, 32.55],
  gezira: [14.4, 33.4],
  'red-sea': [19.5, 36.8],
  kassala: [15.5, 35.8],
  gedaref: [14.0, 35.4],
  sennar: [13.1, 33.9],
  'blue-nile': [11.3, 34.1],
  'white-nile': [13.3, 32.5],
  'river-nile': [17.7, 33.9],
  northern: [19.2, 30.5],
  'north-kordofan': [13.8, 30.2],
  'south-kordofan': [11.2, 30.3],
  'west-kordofan': [12.0, 28.4],
  'north-darfur': [15.5, 25.3],
  'south-darfur': [11.6, 24.9],
  'west-darfur': [13.5, 22.5],
  'central-darfur': [12.9, 23.5],
  'east-darfur': [11.5, 26.4],
};

function createPinIcon(color: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36">
    <path d="M14 1C6.82 1 1 6.82 1 14c0 9.6 13 21 13 21s13-11.4 13-21C27 6.82 21.18 1 14 1z" fill="${color}" stroke="#ffffff" stroke-width="2"/>
    <circle cx="14" cy="13.5" r="4.5" fill="#ffffff"/>
  </svg>`;
  return L.divIcon({
    html: svg,
    className: 'odk-map-pin',
    iconSize: [28, 36],
    iconAnchor: [14, 35],
    popupAnchor: [0, -32],
  });
}

function parseGeoValue(v: unknown): [number, number] | null {
  if (!v) return null;
  if (typeof v === 'object' && !Array.isArray(v)) {
    const obj = v as Record<string, unknown>;
    if (Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
      const lng = Number(obj.coordinates[0]);
      const lat = Number(obj.coordinates[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) {
        return [lat, lng];
      }
    }
    if (obj.latitude != null && obj.longitude != null) {
      const lat = Number(obj.latitude);
      const lng = Number(obj.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) return [lat, lng];
    }
  }
  if (typeof v === 'string') {
    const parts = v.trim().split(/[\s,]+/).map(Number);
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      const [lat, lng] = parts;
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) return [lat, lng];
    }
  }
  return null;
}

export function extractRecordCoordinates(rec: ResolvedPersonnelRecord): { coords: [number, number]; isExactGps: boolean } | null {
  const stack: Array<Record<string, unknown>> = [rec.raw_data ?? {}];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const [k, v] of Object.entries(cur)) {
      if (k === '__system' || k.startsWith('@odata')) continue;
      const kl = k.toLowerCase();
      if (kl === 'b09' || kl.includes('gps') || kl.includes('geo') || kl.includes('location') || kl.includes('coord') || kl.includes('point')) {
        const parsed = parseGeoValue(v);
        if (parsed) return { coords: parsed, isExactGps: true };
      }
      if (typeof v === 'string' && /^-?\d+\.\d+\s+-?\d+\.\d+(\s+-?\d+(\.\d+)?){0,2}$/.test(v.trim())) {
        const parsed = parseGeoValue(v);
        if (parsed) return { coords: parsed, isExactGps: true };
      }
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const nested = parseGeoValue(v);
        if (nested) return { coords: nested, isExactGps: true };
        stack.push(v as Record<string, unknown>);
      }
    }
  }
  if (rec.resolvedStateId && STATE_CENTROIDS[rec.resolvedStateId]) {
    const [baseLat, baseLng] = STATE_CENTROIDS[rec.resolvedStateId];
    let hash = 0;
    for (let i = 0; i < rec.id.length; i++) hash = ((hash << 5) - hash + rec.id.charCodeAt(i)) | 0;
    const dLat = ((hash % 100) / 100) * 0.25;
    const dLng = (((hash >> 7) % 100) / 100) * 0.25;
    return { coords: [baseLat + dLat, baseLng + dLng], isExactGps: false };
  }
  return null;
}

function FitBoundsController({
  points,
  fitTrigger,
}: {
  points: Array<[number, number]>;
  fitTrigger: number;
}) {
  const map = useMap();

  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 14, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(points);
    map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15, animate: true });
  }, [map, points, fitTrigger]);

  return null;
}

export function OdkCoverageMap({ states, records, customHubs, selectedStateId, onSelectState }: OdkCoverageMapProps) {
  const [colorMode, setColorMode] = useState<MapColorMode>('hub');
  const [showStateOverlay, setShowStateOverlay] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);

  const stateMap = useMemo(() => new Map(states.map(s => [s.stateId, s])), [states]);

  const hubPalette = useMemo(() => {
    if (customHubs && customHubs.length > 0) {
      return Object.fromEntries(customHubs.map(h => [h.id, { fill: h.color, label: h.name }]));
    }
    return HUB_COLORS;
  }, [customHubs]);

  const iconCache = useMemo(() => {
    const cache = new Map<string, L.DivIcon>();
    const getIcon = (color: string) => {
      if (!cache.has(color)) cache.set(color, createPinIcon(color));
      return cache.get(color)!;
    };
    return getIcon;
  }, []);

  const mapMarkers = useMemo(() => {
    const list: Array<{ rec: ResolvedPersonnelRecord; coords: [number, number]; isExactGps: boolean; color: string }> = [];
    for (const rec of records.slice(0, 1000)) {
      const loc = extractRecordCoordinates(rec);
      if (!loc) continue;
      let color = '#7c3aed';
      if (colorMode === 'hub') {
        color = (rec.resolvedHubId && hubPalette[rec.resolvedHubId]?.fill) || '#7c3aed';
      } else if (colorMode === 'role') {
        color = ROLE_COLORS[rec.roleBucket].fill;
      } else {
        const st = rec.resolvedStateId ? stateMap.get(rec.resolvedStateId) : undefined;
        color = st ? STATUS_COLORS[st.status].fill : '#10b981';
      }
      list.push({ rec, coords: loc.coords, isExactGps: loc.isExactGps, color });
    }
    return list;
  }, [records, colorMode, stateMap, hubPalette]);

  const markerPoints = useMemo(() => mapMarkers.map(m => m.coords), [mapMarkers]);

  const overlayKey = useMemo(
    () => `${colorMode}-${selectedStateId ?? 'all'}-${Object.entries(hubPalette).map(([k, v]) => `${k}:${v.fill}`).join(',')}`,
    [colorMode, selectedStateId, hubPalette],
  );

  const styleFeature = (feature: any): PathOptions => {
    const id = feature?.properties?.id as string | undefined;
    const row = id ? stateMap.get(id) : undefined;
    const isSelected = id === selectedStateId;
    if (colorMode === 'hub' && row) {
      const hubFill = hubPalette[row.hubId]?.fill ?? '#64748b';
      return {
        fillColor: hubFill,
        fillOpacity: isSelected ? 0.35 : 0.14,
        color: isSelected ? '#0f172a' : hubFill,
        weight: isSelected ? 2.5 : 1.2,
      };
    }
    const palette = row ? STATUS_COLORS[row.status] : STATUS_COLORS.critical_gap;
    return {
      fillColor: palette.fill,
      fillOpacity: isSelected ? 0.35 : 0.14,
      color: isSelected ? '#0f172a' : palette.stroke,
      weight: isSelected ? 2.5 : 1.2,
    };
  };

  const onEachFeature = (feature: any, layer: Layer) => {
    const id = feature?.properties?.id as string | undefined;
    const row = id ? stateMap.get(id) : undefined;
    if (row) {
      layer.bindTooltip(`<strong>${row.stateName}</strong> (${row.hubName}) · Active: ${row.actualTotal}`, { sticky: true });
    }
    layer.on('click', () => {
      if (id) onSelectState(id);
    });
  };

  return (
    <div className="relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50 shadow-sm">
      {/* Top Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-white border-b border-slate-200 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-600 mr-1">Pin Color:</span>
          {([
            { id: 'hub', label: 'Hub' },
            { id: 'role', label: 'Role' },
            { id: 'status', label: 'Coverage Health' },
          ] as const).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setColorMode(opt.id)}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                colorMode === opt.id
                  ? 'bg-[#0F2041] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowStateOverlay(v => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium border transition-colors ${
              showStateOverlay
                ? 'bg-teal-50 text-teal-800 border-teal-200'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
            title="Toggle Sudan state boundary overlay"
          >
            <Layers className="w-3.5 h-3.5" />
            Boundaries
          </button>
          {markerPoints.length > 0 && (
            <button
              type="button"
              onClick={() => setFitTrigger(t => t + 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
              title="Zoom to fit all submission pins"
            >
              <Crosshair className="w-3.5 h-3.5" />
              Fit Pins
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded(e => !e)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            title={expanded ? 'Compact height' : 'Expand map height'}
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Live Map Canvas */}
      <div className={`relative w-full transition-all ${expanded ? 'h-[640px]' : 'h-[470px]'}`}>
        {/* ODK Central-style floating pill */}
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-[400]">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/95 backdrop-blur px-3.5 py-1 text-xs font-semibold text-slate-700 shadow-md border border-slate-200/80">
            <MapPin className="w-3.5 h-3.5 text-teal-600" />
            Showing {mapMarkers.length} of {records.length}
          </div>
        </div>

        <MapContainer
          center={[15.5, 30.2]}
          zoom={5}
          minZoom={2}
          maxZoom={19}
          scrollWheelZoom
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
          <FitBoundsController points={markerPoints} fitTrigger={fitTrigger} />
          {showStateOverlay && (
            <GeoJSON
              key={overlayKey}
              data={sudanStateBoundaries as any}
              style={styleFeature}
              onEachFeature={onEachFeature}
            />
          )}
          {mapMarkers.map(({ rec, coords, isExactGps, color }) => (
            <Marker
              key={`${rec.id}-${colorMode}`}
              position={coords}
              icon={iconCache(color)}
              eventHandlers={{
                click: () => {
                  if (rec.resolvedStateId) onSelectState(rec.resolvedStateId);
                },
              }}
            >
              <Popup>
                <div className="text-xs space-y-1 min-w-[190px]">
                  <p className="font-bold text-slate-900 text-sm">{rec.full_name ?? 'ODK Submission'}</p>
                  <p className="text-slate-600">
                    {rec.role ?? 'Field Team'}{rec.gender ? ` · ${rec.gender}` : ''}
                  </p>
                  <p className="text-slate-800 font-medium">
                    {rec.resolvedLocalityName}, {rec.resolvedStateName}
                  </p>
                  <p className="text-[11px] text-slate-500">{rec.resolvedHubName}</p>
                  {rec.phone && <p className="text-[11px] text-slate-600">Phone: {rec.phone}</p>}
                  {rec.timestamp && (
                    <p className="text-[10px] text-slate-400">
                      Submitted: {new Date(rec.timestamp).toLocaleString()}
                    </p>
                  )}
                  <p className="text-[10px] text-teal-700 font-semibold pt-0.5 border-t border-slate-100">
                    {isExactGps
                      ? `GPS: ${coords[0].toFixed(5)}, ${coords[1].toFixed(5)}`
                      : 'Approximate state location (no GPS in record)'}
                  </p>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>

      {/* Color Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-white border-t border-slate-200 text-xs">
        <div className="flex flex-wrap items-center gap-3.5">
          {colorMode === 'status' &&
            Object.values(STATUS_COLORS).map(c => (
              <span key={c.label} className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span className="w-3 h-3 rounded-full border border-white shadow-sm" style={{ backgroundColor: c.fill }} />
                {c.label}
              </span>
            ))}
          {colorMode === 'hub' &&
            Object.values(hubPalette).map(c => (
              <span key={c.label} className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span className="w-3 h-3 rounded-full border border-white shadow-sm" style={{ backgroundColor: c.fill }} />
                {c.label}
              </span>
            ))}
          {colorMode === 'role' &&
            Object.values(ROLE_COLORS).map(c => (
              <span key={c.label} className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                <span className="w-3 h-3 rounded-full border border-white shadow-sm" style={{ backgroundColor: c.fill }} />
                {c.label}
              </span>
            ))}
        </div>
        <span className="text-slate-400">Scroll to zoom · Click any pin to inspect</span>
      </div>
    </div>
  );
}
