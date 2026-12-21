import { useMemo, useState } from 'react';
import { MapContainer, TileLayer, GeoJSON, CircleMarker, Popup } from 'react-leaflet';
import type { Layer, PathOptions } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { sudanStateBoundaries } from '@/data/sudanGeoJSON';
import type { OdkHubConfig, ResolvedPersonnelRecord, StateGapRow } from './odkFieldTeamUtils';

export type MapColorMode = 'status' | 'hub' | 'role';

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
  other: { fill: '#ea580c', label: 'Other Role' },
};

// Approximate centroids for Sudan states when an ODK record has no GPS geopoint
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
    // Deterministic small jitter so markers in the same state don't completely overlap
    let hash = 0;
    for (let i = 0; i < rec.id.length; i++) hash = ((hash << 5) - hash + rec.id.charCodeAt(i)) | 0;
    const dLat = ((hash % 100) / 100) * 0.45;
    const dLng = (((hash >> 7) % 100) / 100) * 0.45;
    return { coords: [baseLat + dLat, baseLng + dLng], isExactGps: false };
  }
  return null;
}

export function OdkCoverageMap({ states, records, customHubs, selectedStateId, onSelectState }: OdkCoverageMapProps) {
  const [colorMode, setColorMode] = useState<MapColorMode>('hub');
  const stateMap = useMemo(() => new Map(states.map(s => [s.stateId, s])), [states]);

  const hubPalette = useMemo(() => {
    if (customHubs && customHubs.length > 0) {
      return Object.fromEntries(customHubs.map(h => [h.id, { fill: h.color, label: h.name }]));
    }
    return HUB_COLORS;
  }, [customHubs]);

  const mapMarkers = useMemo(() => {
    const list: Array<{ rec: ResolvedPersonnelRecord; coords: [number, number]; isExactGps: boolean; color: string }> = [];
    for (const rec of records.slice(0, 800)) {
      const loc = extractRecordCoordinates(rec);
      if (!loc) continue;
      let color = '#2563eb';
      if (colorMode === 'hub') {
        color = (rec.resolvedHubId && hubPalette[rec.resolvedHubId]?.fill) || '#64748b';
      } else if (colorMode === 'role') {
        color = ROLE_COLORS[rec.roleBucket].fill;
      } else {
        const st = rec.resolvedStateId ? stateMap.get(rec.resolvedStateId) : undefined;
        color = st ? STATUS_COLORS[st.status].fill : '#0d9488';
      }
      list.push({ rec, coords: loc.coords, isExactGps: loc.isExactGps, color });
    }
    return list;
  }, [records, colorMode, stateMap, hubPalette]);

  const mapKey = useMemo(
    () => `${colorMode}-${selectedStateId ?? 'all'}-${Object.entries(hubPalette).map(([k, v]) => `${k}:${v.fill}`).join(',')}-${states.map(s => `${s.stateId}:${s.hubId}:${s.actualTotal}:${s.status}`).join('|')}`,
    [colorMode, states, selectedStateId, hubPalette],
  );

  const styleFeature = (feature: any): PathOptions => {
    const id = feature?.properties?.id as string | undefined;
    const row = id ? stateMap.get(id) : undefined;
    const isSelected = id === selectedStateId;
    if (colorMode === 'hub' && row) {
      const hubFill = hubPalette[row.hubId]?.fill ?? '#64748b';
      return {
        fillColor: hubFill,
        fillOpacity: isSelected ? 0.45 : 0.22,
        color: isSelected ? '#0f172a' : hubFill,
        weight: isSelected ? 3 : 1.5,
      };
    }
    const palette = row ? STATUS_COLORS[row.status] : STATUS_COLORS.critical_gap;
    return {
      fillColor: palette.fill,
      fillOpacity: isSelected ? 0.55 : 0.28,
      color: isSelected ? '#0f172a' : palette.stroke,
      weight: isSelected ? 3 : 1.5,
    };
  };

  const onEachFeature = (feature: any, layer: Layer) => {
    const id = feature?.properties?.id as string | undefined;
    const name = feature?.properties?.name ?? id ?? 'State';
    const row = id ? stateMap.get(id) : undefined;
    const tooltipHtml = row
      ? `<div style="font-size:12px;line-height:1.4">
          <strong>${row.stateName}</strong> <span style="color:#64748b">(${row.hubName})</span><br/>
          Active Team: <strong>${row.actualTotal}</strong>${row.targetTotal > 0 ? ` / Target: <strong>${row.targetTotal}</strong>` : ''}<br/>
          Covered Localities: <strong>${row.coveredLocalities + row.understaffedLocalities}/${row.totalLocalities}</strong><br/>
          Critical Gaps (0 Staff): <strong style="color:${row.criticalGapLocalities > 0 ? '#dc2626' : '#059669'}">${row.criticalGapLocalities}</strong>
        </div>`
      : `<strong>${name}</strong>`;
    layer.bindTooltip(tooltipHtml, { sticky: true });
    layer.on('click', () => {
      if (id) onSelectState(id);
    });
  };

  return (
    <div className="relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50 shadow-sm">
      {/* Map Color Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-white border-b border-slate-200 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="font-semibold text-slate-600 mr-1">Color Live Map By:</span>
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
        <span className="text-slate-500">
          Showing <strong>{mapMarkers.length}</strong> live submission pin(s)
        </span>
      </div>

      <div className="h-[460px] w-full">
        <MapContainer
          center={[15.5, 30.2]}
          zoom={5}
          minZoom={4}
          maxZoom={12}
          scrollWheelZoom={false}
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <GeoJSON
            key={mapKey}
            data={sudanStateBoundaries as any}
            style={styleFeature}
            onEachFeature={onEachFeature}
          />
          {mapMarkers.map(({ rec, coords, isExactGps, color }) => (
            <CircleMarker
              key={`${rec.id}-${colorMode}`}
              center={coords}
              radius={isExactGps ? 7 : 6}
              pathOptions={{
                color: '#ffffff',
                weight: 1.5,
                fillColor: color,
                fillOpacity: 0.9,
              }}
            >
              <Popup>
                <div className="text-xs space-y-1 min-w-[170px]">
                  <p className="font-bold text-slate-900">{rec.full_name ?? 'ODK Submission'}</p>
                  <p className="text-slate-600">{rec.role ?? 'Field Team'} {rec.gender ? `· ${rec.gender}` : ''}</p>
                  <p className="text-slate-700 font-medium">
                    {rec.resolvedLocalityName}, {rec.resolvedStateName}
                  </p>
                  <p className="text-[11px] text-slate-500">{rec.resolvedHubName}</p>
                  {rec.timestamp && (
                    <p className="text-[10px] text-slate-400">
                      Synced: {new Date(rec.timestamp).toLocaleString()}
                    </p>
                  )}
                  <p className="text-[10px] text-teal-700 font-medium">
                    {isExactGps
                      ? `GPS: ${coords[0].toFixed(4)}, ${coords[1].toFixed(4)}`
                      : 'Placed at state area (no GPS field in submission)'}
                  </p>
                </div>
              </Popup>
            </CircleMarker>
          ))}
        </MapContainer>
      </div>

      {/* Dynamic Color Legend */}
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
        <span className="text-slate-400">Click any state or colored pin to inspect</span>
      </div>
    </div>
  );
}
