import { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, GeoJSON, Marker, Popup, useMap } from 'react-leaflet';
import L, { type Layer, type PathOptions } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Crosshair,
  Eye,
  Globe2,
  Layers,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Satellite,
  Tag,
} from 'lucide-react';
import { sudanStateBoundaries } from '@/data/sudanGeoJSON';
import type { OdkHubConfig, ResolvedPersonnelRecord, StateGapRow } from './odkFieldTeamUtils';

export type MapColorMode = 'hub' | 'role' | 'status';
export type MapBasemap = 'streets' | 'light' | 'satellite';

interface OdkCoverageMapProps {
  states: StateGapRow[];
  records: ResolvedPersonnelRecord[];
  customHubs?: OdkHubConfig[];
  activeHubFilter?: string;
  selectedStateId: string | null;
  onSelectState: (stateId: string) => void;
  onSelectHub?: (hubId: string) => void;
  onInspectRecord?: (rec: ResolvedPersonnelRecord) => void;
}

const BASEMAPS: Record<MapBasemap, { label: string; url: string; attribution: string; maxZoom: number }> = {
  streets: {
    label: 'Streets',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  light: {
    label: 'Executive Light',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    maxZoom: 19,
  },
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
};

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
  other: { fill: '#0f766e', label: 'Field Team' },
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

function createPinIcon(color: string, isExactGps: boolean) {
  const pulse = isExactGps
    ? `<circle cx="15" cy="14" r="11" fill="${color}" opacity="0.22"/>`
    : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="38" viewBox="0 0 30 38">
    ${pulse}
    <path d="M15 2C7.82 2 2 7.82 2 15c0 9.6 13 21 13 21s13-11.4 13-21C28 7.82 22.18 2 15 2z" fill="${color}" stroke="#ffffff" stroke-width="2"/>
    <circle cx="15" cy="14.5" r="4.5" fill="#ffffff"/>
  </svg>`;
  return L.divIcon({
    html: svg,
    className: 'odk-map-pin',
    iconSize: [30, 38],
    iconAnchor: [15, 36],
    popupAnchor: [0, -34],
  });
}

function createStateBadgeIcon(name: string, active: number, target: number, color: string, selected: boolean) {
  const badgeVal = target > 0 ? `${active}/${target}` : String(active);
  const bg = selected ? '#0F2041' : active > 0 ? '#ffffff' : 'rgba(255,255,255,0.88)';
  const txt = selected ? '#ffffff' : '#0f172a';
  const border = selected ? '#0F2041' : color;
  return L.divIcon({
    html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;background:${bg};color:${txt};border:1.5px solid ${border};font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(15,23,42,0.16);transform:translate(-50%,-50%);">
      <span style="width:6px;height:6px;border-radius:50%;background:${color};flex-shrink:0;"></span>
      <span>${name}</span>
      <span style="padding:0 4px;border-radius:999px;background:${selected ? 'rgba(255,255,255,0.2)' : '#f1f5f9'};color:${selected ? '#fff' : active > 0 ? '#0f766e' : '#b91c1c'};">${badgeVal}</span>
    </div>`,
    className: 'odk-state-pill',
    iconSize: [0, 0],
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

type CameraCommand =
  | { type: 'fit_pins'; nonce: number }
  | { type: 'sudan'; nonce: number }
  | { type: 'states'; stateIds: string[]; nonce: number };

function MapCameraController({
  points,
  command,
}: {
  points: Array<[number, number]>;
  command: CameraCommand;
}) {
  const map = useMap();

  useEffect(() => {
    if (command.type === 'sudan') {
      map.flyTo([15.5, 30.2], 5.5, { duration: 0.7 });
      return;
    }
    if (command.type === 'states') {
      const pts = command.stateIds
        .map(id => STATE_CENTROIDS[id])
        .filter((p): p is [number, number] => Array.isArray(p));
      if (pts.length === 1) {
        map.flyTo(pts[0], 7, { duration: 0.7 });
      } else if (pts.length > 1) {
        map.flyToBounds(L.latLngBounds(pts), { padding: [55, 55], maxZoom: 7, duration: 0.7 });
      }
      return;
    }
    // fit_pins
    if (points.length === 0) {
      map.flyTo([15.5, 30.2], 5.5, { duration: 0.6 });
      return;
    }
    if (points.length === 1) {
      map.flyTo(points[0], 13, { duration: 0.7 });
      return;
    }
    map.flyToBounds(L.latLngBounds(points), { padding: [50, 50], maxZoom: 15, duration: 0.7 });
  }, [map, points, command]);

  return null;
}

export function OdkCoverageMap({
  states,
  records,
  customHubs,
  activeHubFilter = '__all__',
  selectedStateId,
  onSelectState,
  onSelectHub,
  onInspectRecord,
}: OdkCoverageMapProps) {
  const [colorMode, setColorMode] = useState<MapColorMode>('hub');
  const [basemap, setBasemap] = useState<MapBasemap>('streets');
  const [showBoundaries, setShowBoundaries] = useState(true);
  const [showStateBadges, setShowStateBadges] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [cameraCmd, setCameraCmd] = useState<CameraCommand>({ type: 'sudan', nonce: 0 });

  const stateMap = useMemo(() => new Map(states.map(s => [s.stateId, s])), [states]);

  const hubPalette = useMemo(() => {
    if (customHubs && customHubs.length > 0) {
      return Object.fromEntries(customHubs.map(h => [h.id, { fill: h.color, label: h.name }]));
    }
    return HUB_COLORS;
  }, [customHubs]);

  // Filter GeoJSON boundaries to active states (so selecting Darfur AO highlights ONLY Darfur states!)
  const visibleBoundaryGeoJson = useMemo(() => {
    const activeIds = new Set(states.map(s => s.stateId));
    return {
      ...sudanStateBoundaries,
      features: (sudanStateBoundaries.features as any[]).filter(f => activeIds.has(f?.properties?.id)),
    };
  }, [states]);

  // Fly camera automatically when activeHubFilter changes
  useEffect(() => {
    if (activeHubFilter !== '__all__') {
      const hub = customHubs?.find(h => h.id === activeHubFilter);
      if (hub && hub.states.length > 0) {
        setCameraCmd(prev => ({ type: 'states', stateIds: hub.states, nonce: prev.nonce + 1 }));
        return;
      }
    }
    setCameraCmd(prev => ({ type: 'sudan', nonce: prev.nonce + 1 }));
  }, [activeHubFilter, customHubs]);

  const iconCache = useMemo(() => {
    const cache = new Map<string, L.DivIcon>();
    return (color: string, isExactGps: boolean) => {
      const key = `${color}-${isExactGps ? 'gps' : 'approx'}`;
      if (!cache.has(key)) cache.set(key, createPinIcon(color, isExactGps));
      return cache.get(key)!;
    };
  }, []);

  const mapMarkers = useMemo(() => {
    const list: Array<{ rec: ResolvedPersonnelRecord; coords: [number, number]; isExactGps: boolean; color: string }> = [];
    for (const rec of records.slice(0, 1000)) {
      const loc = extractRecordCoordinates(rec);
      if (!loc) continue;
      let color = '#2563eb';
      if (colorMode === 'hub') {
        color = (rec.resolvedHubId && hubPalette[rec.resolvedHubId]?.fill) || '#2563eb';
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
  const exactGpsCount = useMemo(() => mapMarkers.filter(m => m.isExactGps).length, [mapMarkers]);

  const overlayKey = useMemo(
    () =>
      `${colorMode}-${activeHubFilter}-${selectedStateId ?? 'none'}-${states.map(s => `${s.stateId}:${s.actualTotal}`).join(',')}`,
    [colorMode, activeHubFilter, selectedStateId, states],
  );

  const styleFeature = (feature: any): PathOptions => {
    const id = feature?.properties?.id as string | undefined;
    const row = id ? stateMap.get(id) : undefined;
    const isSelected = id === selectedStateId;
    if (colorMode === 'hub' && row) {
      const hubFill = hubPalette[row.hubId]?.fill ?? '#64748b';
      return {
        fillColor: hubFill,
        fillOpacity: isSelected ? 0.42 : row.actualTotal > 0 ? 0.24 : 0.12,
        color: isSelected ? '#0F2041' : hubFill,
        weight: isSelected ? 3 : 1.5,
        dashArray: row.actualTotal === 0 && !isSelected ? '4 4' : undefined,
      };
    }
    const palette = row ? STATUS_COLORS[row.status] : STATUS_COLORS.critical_gap;
    return {
      fillColor: palette.fill,
      fillOpacity: isSelected ? 0.42 : 0.2,
      color: isSelected ? '#0F2041' : palette.stroke,
      weight: isSelected ? 3 : 1.5,
    };
  };

  const onEachFeature = (feature: any, layer: Layer) => {
    const id = feature?.properties?.id as string | undefined;
    const row = id ? stateMap.get(id) : undefined;
    if (row) {
      const targetStr = row.targetTotal > 0 ? ` / ${row.targetTotal} target (${row.coveragePct}%)` : '';
      layer.bindTooltip(
        `<div style="font-size:11px;line-height:1.4">
          <strong style="font-size:12px">${row.stateName}</strong><br/>
          <span style="color:#0f766e;font-weight:600">${row.hubName}</span><br/>
          Active: <strong>${row.actualTotal}</strong>${targetStr}<br/>
          0-Staff Localities: <strong style="color:#b91c1c">${row.criticalGapLocalities}/${row.totalLocalities}</strong>
        </div>`,
        { sticky: true },
      );
    }
    layer.on('click', () => {
      if (id) {
        onSelectState(id);
        setCameraCmd(prev => ({ type: 'states', stateIds: [id], nonce: prev.nonce + 1 }));
      }
    });
  };

  const legendItems = useMemo(() => {
    if (colorMode === 'hub') {
      return Object.entries(hubPalette).map(([id, item]) => ({
        id,
        color: item.fill,
        label: item.label,
      }));
    }
    if (colorMode === 'role') {
      return Object.entries(ROLE_COLORS).map(([id, item]) => ({
        id,
        color: item.fill,
        label: item.label,
      }));
    }
    return Object.entries(STATUS_COLORS).map(([id, item]) => ({
      id,
      color: item.fill,
      label: item.label,
    }));
  }, [colorMode, hubPalette]);

  return (
    <div className="relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50 shadow-sm">
      {/* Row 1: Color Mode + Basemap + GIS Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-white border-b border-slate-200 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-500 mr-0.5">Layer:</span>
          {([
            { id: 'hub', label: 'Area Office' },
            { id: 'status', label: 'Coverage Health' },
            { id: 'role', label: 'Role' },
          ] as const).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setColorMode(opt.id)}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                colorMode === opt.id ? 'bg-[#0F2041] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}

          <span className="text-slate-300 mx-0.5">|</span>
          {([
            { id: 'streets', label: 'Streets', icon: MapIcon },
            { id: 'light', label: 'Light', icon: Globe2 },
            { id: 'satellite', label: 'Satellite', icon: Satellite },
          ] as const).map(bm => {
            const Icon = bm.icon;
            return (
              <button
                key={bm.id}
                type="button"
                onClick={() => setBasemap(bm.id)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
                  basemap === bm.id
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-3 h-3" />
                {bm.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowBoundaries(v => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium border transition-colors ${
              showBoundaries
                ? 'bg-teal-50 text-teal-800 border-teal-200'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
            title="Toggle Sudan AO & state boundaries"
          >
            <Layers className="w-3.5 h-3.5" />
            Boundaries
          </button>
          <button
            type="button"
            onClick={() => setShowStateBadges(v => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium border transition-colors ${
              showStateBadges
                ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
            title="Toggle floating state counts on map"
          >
            <Tag className="w-3.5 h-3.5" />
            State Pills
          </button>
          <button
            type="button"
            onClick={() => setCameraCmd(prev => ({ type: 'sudan', nonce: prev.nonce + 1 }))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            title="Zoom to all 18 Sudan states"
          >
            <Navigation className="w-3.5 h-3.5" />
            Sudan
          </button>
          {markerPoints.length > 0 && (
            <button
              type="button"
              onClick={() => setCameraCmd(prev => ({ type: 'fit_pins', nonce: prev.nonce + 1 }))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
              title="Zoom to active GPS submission pins"
            >
              <Crosshair className="w-3.5 h-3.5" />
              Fit Pins
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded(e => !e)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            title={expanded ? 'Compact map' : 'Expand map'}
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Row 2: Quick-Zoom Area Office Action Strip */}
      {customHubs && customHubs.length > 0 && onSelectHub && (
        <div className="flex flex-wrap items-center gap-1.5 px-3.5 py-1.5 bg-slate-50 border-b border-slate-200 text-[11px]">
          <span className="font-semibold text-slate-500 mr-1">Focus AO:</span>
          <button
            type="button"
            onClick={() => {
              onSelectHub('__all__');
              setCameraCmd(prev => ({ type: 'sudan', nonce: prev.nonce + 1 }));
            }}
            className={`px-2 py-0.5 rounded-full font-semibold transition-colors ${
              activeHubFilter === '__all__'
                ? 'bg-[#0F2041] text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
            }`}
          >
            All Sudan ({states.length} states)
          </button>
          {customHubs.map(h => {
            const active = activeHubFilter === h.id;
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => {
                  onSelectHub(active ? '__all__' : h.id);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold border transition-colors ${
                  active
                    ? 'bg-[#0F2041] text-white border-[#0F2041]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: h.color }} />
                {h.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Live Map Canvas */}
      <div className={`relative w-full transition-all ${expanded ? 'h-[660px]' : 'h-[500px]'}`}>
        {/* Floating Live Status Pill */}
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-[400]">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/95 backdrop-blur px-3.5 py-1 text-xs font-semibold text-slate-700 shadow-md border border-slate-200/80">
            <MapPin className="w-3.5 h-3.5 text-teal-600" />
            <span>{mapMarkers.length} pins ({exactGpsCount} exact GPS)</span>
            <span className="text-slate-300">·</span>
            <span>{states.length} states in view</span>
          </div>
        </div>

        {/* Floating Dynamic Legend (bottom-left) */}
        <div className="absolute bottom-3 left-3 z-[400] max-w-[230px] rounded-lg bg-white/95 backdrop-blur border border-slate-200/90 px-3 py-2 shadow-md text-[11px]">
          <p className="font-bold text-slate-700 uppercase tracking-wider text-[10px] mb-1">
            {colorMode === 'hub' ? 'Area Offices' : colorMode === 'role' ? 'Field Roles' : 'Coverage Health'}
          </p>
          <div className="space-y-1">
            {legendItems.map(item => (
              <div key={item.id} className="flex items-center gap-1.5 text-slate-600">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                <span className="truncate">{item.label}</span>
              </div>
            ))}
          </div>
        </div>

        <MapContainer
          center={[15.5, 30.2]}
          zoom={5.5}
          minZoom={2}
          maxZoom={19}
          scrollWheelZoom
          style={{ height: '100%', width: '100%' }}
        >
          <TileLayer
            key={basemap}
            attribution={BASEMAPS[basemap].attribution}
            url={BASEMAPS[basemap].url}
            maxZoom={BASEMAPS[basemap].maxZoom}
          />
          <MapCameraController points={markerPoints} command={cameraCmd} />
          {showBoundaries && (
            <GeoJSON
              key={overlayKey}
              data={visibleBoundaryGeoJson as any}
              style={styleFeature}
              onEachFeature={onEachFeature}
            />
          )}

          {/* State Center Count Pills */}
          {showStateBadges &&
            states.map(st => {
              const center = STATE_CENTROIDS[st.stateId];
              if (!center) return null;
              const pillColor =
                colorMode === 'hub'
                  ? hubPalette[st.hubId]?.fill ?? '#2563eb'
                  : STATUS_COLORS[st.status].fill;
              return (
                <Marker
                  key={`pill-${st.stateId}-${st.actualTotal}-${selectedStateId === st.stateId}-${colorMode}`}
                  position={center}
                  icon={createStateBadgeIcon(st.stateName, st.actualTotal, st.targetTotal, pillColor, selectedStateId === st.stateId)}
                  eventHandlers={{
                    click: () => {
                      onSelectState(st.stateId);
                      setCameraCmd(prev => ({ type: 'states', stateIds: [st.stateId], nonce: prev.nonce + 1 }));
                    },
                  }}
                />
              );
            })}

          {/* Individual Personnel / Submission GPS Pins */}
          {mapMarkers.map(({ rec, coords, isExactGps, color }) => (
            <Marker
              key={`${rec.id}-${colorMode}`}
              position={coords}
              icon={iconCache(color, isExactGps)}
              eventHandlers={{
                click: () => {
                  if (rec.resolvedStateId) onSelectState(rec.resolvedStateId);
                },
              }}
            >
              <Popup>
                <div className="text-xs space-y-1.5 min-w-[210px]">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-slate-900 text-sm leading-tight">{rec.full_name ?? 'ODK Submission'}</p>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
                        isExactGps ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {isExactGps ? 'Exact GPS' : 'State Pin'}
                    </span>
                  </div>
                  <p className="text-slate-600">
                    {rec.role ?? 'Field Team'}{rec.gender ? ` · ${rec.gender}` : ''}
                  </p>
                  <p className="text-slate-800 font-medium">
                    {rec.resolvedLocalityName}, {rec.resolvedStateName}
                  </p>
                  <p className="text-[11px] text-teal-700 font-semibold">{rec.resolvedHubName}</p>
                  {rec.phone && <p className="text-[11px] text-slate-600">Phone: {rec.phone}</p>}
                  {rec.timestamp && (
                    <p className="text-[10px] text-slate-400">
                      Submitted: {new Date(rec.timestamp).toLocaleString()}
                    </p>
                  )}
                  {onInspectRecord && (
                    <button
                      type="button"
                      onClick={() => onInspectRecord(rec)}
                      className="mt-1.5 w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md bg-[#0F2041] text-white text-[11px] font-semibold hover:bg-[#1D3461]"
                    >
                      <Eye className="w-3 h-3" />Inspect Full ODK Record
                    </button>
                  )}
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
    </div>
  );
}
