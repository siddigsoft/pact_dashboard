import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapContainer, TileLayer, GeoJSON, Marker, Popup, CircleMarker, Tooltip as LeafletTooltip, useMap } from 'react-leaflet';
import L, { type Layer, type PathOptions } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Activity,
  Crosshair,
  Eye,
  Filter,
  Globe2,
  Layers,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Moon,
  Navigation,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  Satellite,
  Search,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import { sudanStateBoundaries } from '@/data/sudanGeoJSON';
import type { LocalityGapRow, OdkHubConfig, ResolvedPersonnelRecord, StateGapRow } from './odkFieldTeamUtils';
import type { RecordReadiness } from './odkAnalyticsEngine';

export type MapColorMode = 'hub' | 'role' | 'status';
export type MapBasemap = 'streets' | 'light' | 'dark' | 'satellite';

interface OdkCoverageMapProps {
  states: StateGapRow[];
  records: ResolvedPersonnelRecord[];
  customHubs?: OdkHubConfig[];
  activeHubFilter?: string;
  activeStateFilter?: string;
  selectedStateId: string | null;
  readinessByRecordId?: Map<string, RecordReadiness>;
  onSelectState: (stateId: string) => void;
  onSelectHub?: (hubId: string) => void;
  onInspectRecord?: (rec: ResolvedPersonnelRecord) => void;
  onInspectLocality?: (loc: LocalityGapRow) => void;
}

const BASEMAPS: Record<MapBasemap, { label: string; url: string; attribution: string; maxZoom: number }> = {
  streets: {
    label: 'Streets',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  light: {
    label: 'Light',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 16,
  },
  dark: {
    label: 'Dark Ops',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 16,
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
  understaffed: { fill: '#f59e0b', stroke: '#b45309', label: 'Understaffed' },
  critical_gap: { fill: '#ef4444', stroke: '#b91c1c', label: 'Critical Gap (0)' },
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
  enumerator: { fill: '#059669', label: 'Enumerator' },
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
    ? `<circle cx="15" cy="14" r="11" fill="${color}" opacity="0.24"/>`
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

function createStateBadgeIcon(name: string, active: number, target: number, color: string, selected: boolean, dark: boolean) {
  const badgeVal = target > 0 ? `${active}/${target}` : String(active);
  const bg = selected ? '#0F2041' : dark ? 'rgba(15,23,42,0.88)' : 'rgba(255,255,255,0.92)';
  const txt = selected || dark ? '#ffffff' : '#0f172a';
  const border = selected ? '#14b8a6' : color;
  const countBg = selected ? 'rgba(255,255,255,0.2)' : dark ? 'rgba(255,255,255,0.12)' : '#f1f5f9';
  const countTxt = selected ? '#ffffff' : active > 0 ? '#10b981' : '#f87171';
  return L.divIcon({
    html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;background:${bg};color:${txt};border:1.5px solid ${border};font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 8px rgba(15,23,42,0.22);transform:translate(-50%,-50%);">
      <span style="width:6px;height:6px;border-radius:50%;background:${color};flex-shrink:0;"></span>
      <span>${name}</span>
      <span style="padding:0 4px;border-radius:999px;background:${countBg};color:${countTxt};">${badgeVal}</span>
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
  resizeKey,
}: {
  points: Array<[number, number]>;
  command: CameraCommand;
  resizeKey: string;
}) {
  const map = useMap();

  useEffect(() => {
    const t = setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 80);
    return () => clearTimeout(t);
  }, [map, resizeKey]);

  useEffect(() => {
    if (command.type === 'sudan') {
      map.flyTo([15.5, 30.2], 5.5, { duration: 0.65 });
      return;
    }
    if (command.type === 'states') {
      const pts = command.stateIds
        .map(id => STATE_CENTROIDS[id])
        .filter((p): p is [number, number] => Array.isArray(p));
      if (pts.length === 1) {
        map.flyTo(pts[0], 7, { duration: 0.65 });
      } else if (pts.length > 1) {
        map.flyToBounds(L.latLngBounds(pts), { padding: [55, 55], maxZoom: 7, duration: 0.65 });
      }
      return;
    }
    if (points.length === 0) {
      map.flyTo([15.5, 30.2], 5.5, { duration: 0.6 });
      return;
    }
    if (points.length === 1) {
      map.flyTo(points[0], 13, { duration: 0.65 });
      return;
    }
    map.flyToBounds(L.latLngBounds(points), { padding: [50, 50], maxZoom: 15, duration: 0.65 });
  }, [map, points, command]);

  return null;
}

export function OdkCoverageMap({
  states,
  records,
  customHubs,
  activeHubFilter = '__all__',
  selectedStateId,
  readinessByRecordId,
  onSelectState,
  onSelectHub,
  onInspectRecord,
  onInspectLocality,
}: OdkCoverageMapProps) {
  const [colorMode, setColorMode] = useState<MapColorMode>('hub');
  const [basemap, setBasemap] = useState<MapBasemap>('light');
  const [showBoundaries, setShowBoundaries] = useState(true);
  const [showStateBadges, setShowStateBadges] = useState(true);
  const [showDensityRings, setShowDensityRings] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [fsDrawerOpen, setFsDrawerOpen] = useState(true);
  const [cameraCmd, setCameraCmd] = useState<CameraCommand>({ type: 'sudan', nonce: 0 });

  // Interactive in-map filters (work both inline AND inside True Fullscreen!)
  const [mapSearch, setMapSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | ResolvedPersonnelRecord['roleBucket']>('all');
  const [readinessFilter, setReadinessFilter] = useState<'all' | 'ready' | 'pending'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'covered' | 'understaffed' | 'critical_gap'>('all');

  // Lock body scroll + Esc key to exit fullscreen
  useEffect(() => {
    if (!fullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [fullscreen]);

  const hubPalette = useMemo(() => {
    if (customHubs && customHubs.length > 0) {
      return Object.fromEntries(customHubs.map(h => [h.id, { fill: h.color, label: h.name }]));
    }
    return HUB_COLORS;
  }, [customHubs]);

  // Apply in-map search & status filter to states
  const filteredStates = useMemo(() => {
    const q = mapSearch.trim().toLowerCase();
    return states.filter(st => {
      if (statusFilter !== 'all' && st.status !== statusFilter) return false;
      if (q) {
        const hitState = `${st.stateName} ${st.hubName}`.toLowerCase().includes(q);
        const hitLoc = st.localities.some(l => l.localityName.toLowerCase().includes(q));
        const hitPerson = st.localities.some(l => l.records.some(r => (r.full_name ?? '').toLowerCase().includes(q)));
        if (!hitState && !hitLoc && !hitPerson) return false;
      }
      return true;
    });
  }, [states, statusFilter, mapSearch]);

  const stateMap = useMemo(() => new Map(filteredStates.map(s => [s.stateId, s])), [filteredStates]);

  // Apply in-map search, role, and readiness filters to pins
  const filteredRecords = useMemo(() => {
    const q = mapSearch.trim().toLowerCase();
    const allowedStateIds = new Set(filteredStates.map(s => s.stateId));
    return records.filter(r => {
      if (statusFilter !== 'all' && r.resolvedStateId && !allowedStateIds.has(r.resolvedStateId)) return false;
      if (roleFilter !== 'all' && r.roleBucket !== roleFilter) return false;
      if (readinessFilter !== 'all' && readinessByRecordId) {
        const rd = readinessByRecordId.get(r.id);
        if (readinessFilter === 'ready' && !rd?.isReady) return false;
        if (readinessFilter === 'pending' && rd?.isReady) return false;
      }
      if (q) {
        const hay = `${r.full_name ?? ''} ${r.resolvedHubName} ${r.resolvedStateName} ${r.resolvedLocalityName} ${r.role ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, filteredStates, statusFilter, roleFilter, readinessFilter, readinessByRecordId, mapSearch]);

  const visibleBoundaryGeoJson = useMemo(() => {
    const activeIds = new Set(filteredStates.map(s => s.stateId));
    return {
      ...sudanStateBoundaries,
      features: (sudanStateBoundaries.features as any[]).filter(f => activeIds.has(f?.properties?.id)),
    };
  }, [filteredStates]);

  // Fly camera when activeHubFilter changes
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
    for (const rec of filteredRecords.slice(0, 1000)) {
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
  }, [filteredRecords, colorMode, stateMap, hubPalette]);

  const markerPoints = useMemo(() => mapMarkers.map(m => m.coords), [mapMarkers]);
  const exactGpsCount = useMemo(() => mapMarkers.filter(m => m.isExactGps).length, [mapMarkers]);
  const isDarkMap = basemap === 'dark' || basemap === 'satellite';

  const overlayKey = useMemo(
    () =>
      `${colorMode}-${activeHubFilter}-${statusFilter}-${selectedStateId ?? 'none'}-${filteredStates.map(s => `${s.stateId}:${s.actualTotal}`).join(',')}`,
    [colorMode, activeHubFilter, statusFilter, selectedStateId, filteredStates],
  );

  const styleFeature = (feature: any): PathOptions => {
    const id = feature?.properties?.id as string | undefined;
    const row = id ? stateMap.get(id) : undefined;
    const isSelected = id === selectedStateId;
    if (colorMode === 'hub' && row) {
      const hubFill = hubPalette[row.hubId]?.fill ?? '#64748b';
      return {
        fillColor: hubFill,
        fillOpacity: isSelected ? 0.45 : row.actualTotal > 0 ? 0.28 : 0.12,
        color: isSelected ? (isDarkMap ? '#5eead4' : '#0F2041') : hubFill,
        weight: isSelected ? 3 : 1.5,
        dashArray: row.actualTotal === 0 && !isSelected ? '4 4' : undefined,
      };
    }
    const palette = row ? STATUS_COLORS[row.status] : STATUS_COLORS.critical_gap;
    return {
      fillColor: palette.fill,
      fillOpacity: isSelected ? 0.45 : 0.22,
      color: isSelected ? (isDarkMap ? '#5eead4' : '#0F2041') : palette.stroke,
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
      return Object.entries(hubPalette).map(([id, item]) => ({ id, color: item.fill, label: item.label }));
    }
    if (colorMode === 'role') {
      return Object.entries(ROLE_COLORS).map(([id, item]) => ({ id, color: item.fill, label: item.label }));
    }
    return Object.entries(STATUS_COLORS).map(([id, item]) => ({ id, color: item.fill, label: item.label }));
  }, [colorMode, hubPalette]);

  const activeFsState = useMemo(
    () =>
      filteredStates.find(s => s.stateId === selectedStateId) ??
      filteredStates.find(s => s.actualTotal > 0) ??
      filteredStates[0] ??
      null,
    [filteredStates, selectedStateId],
  );

  const hasMapFilters =
    mapSearch.trim().length > 0 || roleFilter !== 'all' || readinessFilter !== 'all' || statusFilter !== 'all';

  const resetMapFilters = () => {
    setMapSearch('');
    setRoleFilter('all');
    setReadinessFilter('all');
    setStatusFilter('all');
  };

  const readyInView = useMemo(() => {
    if (!readinessByRecordId || filteredRecords.length === 0) return 0;
    const ready = filteredRecords.filter(r => readinessByRecordId.get(r.id)?.isReady).length;
    return Math.round((ready / filteredRecords.length) * 100);
  }, [filteredRecords, readinessByRecordId]);

  const totalGapLocalitiesInView = useMemo(
    () => filteredStates.reduce((s, st) => s + st.criticalGapLocalities, 0),
    [filteredStates],
  );

  const renderMapBody = (isFs: boolean) => (
    <div
      className={
        isFs
          ? 'fixed inset-0 z-[50] bg-slate-950 flex flex-col overflow-hidden'
          : 'relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50 shadow-sm flex flex-col'
      }
    >
      {/* Fullscreen Executive HUD Header */}
      {isFs && (
        <div className="px-4 py-2.5 bg-[#0F2041] text-white border-b border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-tight">
              <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
              PACT ODK Live GIS Command Center
            </span>
            <div className="hidden md:flex items-center gap-2 text-[11px]">
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-emerald-200 font-semibold">
                {filteredRecords.length} Active Personnel
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-teal-200 font-semibold">
                {readyInView}% Ready
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-rose-200 font-semibold">
                {totalGapLocalitiesInView} 0-Staff Gaps
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-sky-200 font-semibold">
                {exactGpsCount} Exact GPS Pins
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFsDrawerOpen(v => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-white/10 hover:bg-white/20 text-white"
            >
              {fsDrawerOpen ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
              {fsDrawerOpen ? 'Hide Inspector' : 'Show Inspector'}
            </button>
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white"
              title="Exit Full Screen (Esc)"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              Exit Full Screen
            </button>
          </div>
        </div>
      )}

      {/* Primary Control Bar: Layers, Basemaps, Fullscreen */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white border-b border-slate-200 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          {([
            { id: 'hub', label: 'Area Office' },
            { id: 'status', label: 'Health' },
            { id: 'role', label: 'Role' },
          ] as const).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setColorMode(opt.id)}
              className={`px-2 py-1 rounded-md font-semibold transition-colors ${
                colorMode === opt.id ? 'bg-[#0F2041] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}

          <span className="text-slate-300 mx-0.5">|</span>
          {([
            { id: 'light', label: 'Light', icon: Globe2 },
            { id: 'streets', label: 'Streets', icon: MapIcon },
            { id: 'dark', label: 'Dark Ops', icon: Moon },
            { id: 'satellite', label: 'Satellite', icon: Satellite },
          ] as const).map(bm => {
            const Icon = bm.icon;
            return (
              <button
                key={bm.id}
                type="button"
                onClick={() => setBasemap(bm.id)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors ${
                  basemap === bm.id ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Icon className="w-3 h-3" />
                {bm.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setShowBoundaries(v => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium border transition-colors ${
              showBoundaries ? 'bg-teal-50 text-teal-800 border-teal-200' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
            title="Toggle AO & state boundaries"
          >
            <Layers className="w-3.5 h-3.5" />Boundaries
          </button>
          <button
            type="button"
            onClick={() => setShowDensityRings(v => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium border transition-colors ${
              showDensityRings ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
            title="Toggle coverage density & gap pulse rings"
          >
            <Activity className="w-3.5 h-3.5" />Pulse Rings
          </button>
          <button
            type="button"
            onClick={() => setShowStateBadges(v => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium border transition-colors ${
              showStateBadges ? 'bg-indigo-50 text-indigo-800 border-indigo-200' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
            title="Toggle state count badges"
          >
            <Tag className="w-3.5 h-3.5" />Labels
          </button>
          <button
            type="button"
            onClick={() => setCameraCmd(prev => ({ type: 'sudan', nonce: prev.nonce + 1 }))}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            title="Zoom to all Sudan"
          >
            <Navigation className="w-3.5 h-3.5" />Sudan
          </button>
          {markerPoints.length > 0 && (
            <button
              type="button"
              onClick={() => setCameraCmd(prev => ({ type: 'fit_pins', nonce: prev.nonce + 1 }))}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
              title="Fit active GPS pins"
            >
              <Crosshair className="w-3.5 h-3.5" />Fit Pins
            </button>
          )}
          {!isFs && (
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold bg-[#0F2041] text-white hover:bg-[#1D3461]"
              title="Open True Full-Screen GIS Command Center"
              data-testid="btn-odk-map-fullscreen"
            >
              <Maximize2 className="w-3.5 h-3.5" />Full Screen
            </button>
          )}
        </div>
      </div>

      {/* Interactive In-Map Filter Bar (AO Quick-Zoom + Search + Role + Readiness + Status) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200 text-[11px] shrink-0">
        {/* AO Quick-Focus Pills */}
        <div className="flex flex-wrap items-center gap-1">
          {customHubs && customHubs.length > 0 && onSelectHub && (
            <>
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
                All Sudan
              </button>
              {customHubs.map(h => {
                const active = activeHubFilter === h.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onSelectHub(active ? '__all__' : h.id)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold border transition-colors ${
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
            </>
          )}
        </div>

        {/* Interactive In-Map Filters (always available, especially powerful in Fullscreen!) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={mapSearch}
              onChange={e => setMapSearch(e.target.value)}
              placeholder="Find state, locality, person…"
              className="pl-6 pr-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] text-slate-800 w-[165px] focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            aria-label="Filter by coverage health"
            className="px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-700"
          >
            <option value="all">All Health</option>
            <option value="covered">Covered</option>
            <option value="understaffed">Understaffed</option>
            <option value="critical_gap">Critical Gap (0)</option>
          </select>

          <select
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value as any)}
            aria-label="Filter by role"
            className="px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-700"
          >
            <option value="all">All Roles</option>
            <option value="supervisor">Supervisors</option>
            <option value="coordinator">Coordinators</option>
            <option value="enumerator">Enumerators</option>
            <option value="other">Other</option>
          </select>

          {readinessByRecordId && (
            <select
              value={readinessFilter}
              onChange={e => setReadinessFilter(e.target.value as any)}
              aria-label="Filter by readiness"
              className="px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-700"
            >
              <option value="all">All Readiness</option>
              <option value="ready">Ready Only</option>
              <option value="pending">Pending Only</option>
            </select>
          )}

          {hasMapFilters && (
            <button
              type="button"
              onClick={resetMapFilters}
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-semibold hover:bg-rose-100"
            >
              <X className="w-3 h-3" />Clear
            </button>
          )}
        </div>
      </div>

      {/* Map Canvas + Optional Fullscreen Inspector Drawer */}
      <div className={isFs ? 'relative flex-1 flex overflow-hidden' : 'relative w-full h-[520px]'}>
        <div className="relative flex-1 h-full">
          {/* Floating Live Status Pill */}
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-[400]">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/95 backdrop-blur px-3.5 py-1 text-xs font-semibold text-slate-700 shadow-md border border-slate-200/80">
              <MapPin className="w-3.5 h-3.5 text-teal-600" />
              <span>{mapMarkers.length} pins ({exactGpsCount} GPS)</span>
              <span className="text-slate-300">·</span>
              <span>{filteredStates.length} states</span>
              {hasMapFilters && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="inline-flex items-center gap-0.5 text-indigo-700">
                    <Filter className="w-3 h-3" />Filtered
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Floating Dynamic Legend */}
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
            key={isFs ? 'odk-map-fs' : 'odk-map-inline'}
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
            <MapCameraController
              points={markerPoints}
              command={cameraCmd}
              resizeKey={`${isFs}-${fsDrawerOpen}`}
            />

            {showBoundaries && (
              <GeoJSON
                key={overlayKey}
                data={visibleBoundaryGeoJson as any}
                style={styleFeature}
                onEachFeature={onEachFeature}
              />
            )}

            {/* Innovative Coverage Density & Gap Pulse Rings */}
            {showDensityRings &&
              filteredStates.map(st => {
                const center = STATE_CENTROIDS[st.stateId];
                if (!center) return null;
                const isGap = st.actualTotal === 0;
                const radius = isGap ? 10 : Math.min(34, 12 + Math.sqrt(st.actualTotal) * 5);
                const ringColor = isGap
                  ? '#ef4444'
                  : colorMode === 'hub'
                    ? hubPalette[st.hubId]?.fill ?? '#10b981'
                    : STATUS_COLORS[st.status].fill;
                return (
                  <CircleMarker
                    key={`ring-${st.stateId}-${st.actualTotal}-${colorMode}`}
                    center={center}
                    radius={radius}
                    pathOptions={{
                      color: ringColor,
                      fillColor: ringColor,
                      fillOpacity: isGap ? 0.14 : 0.28,
                      weight: isGap ? 1.5 : 2,
                      dashArray: isGap ? '3 3' : undefined,
                    }}
                    eventHandlers={{
                      click: () => {
                        onSelectState(st.stateId);
                        setCameraCmd(prev => ({ type: 'states', stateIds: [st.stateId], nonce: prev.nonce + 1 }));
                      },
                    }}
                  >
                    <LeafletTooltip direction="top" offset={[0, -8]}>
                      <span className="text-[11px] font-semibold">
                        {st.stateName}: {st.actualTotal} active{st.targetTotal > 0 ? ` / ${st.targetTotal} target` : ''} ({st.criticalGapLocalities} 0-staff gaps)
                      </span>
                    </LeafletTooltip>
                  </CircleMarker>
                );
              })}

            {/* State Count Pills */}
            {showStateBadges &&
              filteredStates.map(st => {
                const center = STATE_CENTROIDS[st.stateId];
                if (!center) return null;
                const pillColor =
                  colorMode === 'hub' ? hubPalette[st.hubId]?.fill ?? '#2563eb' : STATUS_COLORS[st.status].fill;
                return (
                  <Marker
                    key={`pill-${st.stateId}-${st.actualTotal}-${selectedStateId === st.stateId}-${colorMode}-${isDarkMap}`}
                    position={center}
                    icon={createStateBadgeIcon(st.stateName, st.actualTotal, st.targetTotal, pillColor, selectedStateId === st.stateId, isDarkMap)}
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
            {mapMarkers.map(({ rec, coords, isExactGps, color }) => {
              const rd = readinessByRecordId?.get(rec.id);
              return (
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
                    <div className="text-xs space-y-1.5 min-w-[215px]">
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
                        {rec.role ?? 'Field Team'}{rd ? ` · ${rd.scorePct}% Ready` : ''}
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
              );
            })}
          </MapContainer>
        </div>

        {/* Fullscreen Collapsible Right-Side Live State & Locality Inspector */}
        {isFs && fsDrawerOpen && (
          <aside className="w-[330px] max-w-[85vw] bg-white border-l border-slate-200 flex flex-col h-full shrink-0 z-[410] shadow-xl">
            <div className="p-3.5 border-b border-slate-200 bg-slate-50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Live State Inspector
                </span>
                <span className="text-[11px] font-semibold text-teal-700">
                  {filteredStates.length} states
                </span>
              </div>
              <div className="flex items-center gap-1 overflow-x-auto pb-1">
                {filteredStates.map(st => {
                  const sel = activeFsState?.stateId === st.stateId;
                  return (
                    <button
                      key={st.stateId}
                      type="button"
                      onClick={() => {
                        onSelectState(st.stateId);
                        setCameraCmd(prev => ({ type: 'states', stateIds: [st.stateId], nonce: prev.nonce + 1 }));
                      }}
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold transition-colors ${
                        sel
                          ? 'bg-[#0F2041] text-white'
                          : st.actualTotal > 0
                            ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            : 'bg-slate-200/80 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {st.stateName} ({st.actualTotal})
                    </button>
                  );
                })}
              </div>
            </div>

            {activeFsState ? (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="p-3.5 border-b border-slate-100 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700">{activeFsState.hubName}</p>
                      <h3 className="text-sm font-bold text-slate-900">{activeFsState.stateName}</h3>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      <ShieldCheck className="w-3 h-3 text-emerald-600" />
                      {activeFsState.coveragePct}%
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
                    <span>Active: <strong className="text-slate-900">{activeFsState.actualTotal}</strong></span>
                    <span>Target: <strong className="text-slate-900">{activeFsState.targetTotal}</strong></span>
                    <span className="text-rose-600 font-semibold">
                      0-Staff: {activeFsState.criticalGapLocalities}/{activeFsState.totalLocalities}
                    </span>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 px-3 py-1">
                  {activeFsState.localities.map(loc => (
                    <button
                      key={loc.localityId}
                      type="button"
                      onClick={() => onInspectLocality?.(loc)}
                      className="w-full py-2.5 px-1.5 flex items-center justify-between gap-2 hover:bg-slate-50 rounded text-left"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800 truncate">{loc.localityName}</p>
                        <p className="text-[11px] text-slate-400">
                          Active: {loc.actualTotal}{loc.targetTotal > 0 ? ` / Target ${loc.targetTotal}` : ''}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                          loc.status === 'covered'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : loc.status === 'understaffed'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                        }`}
                      >
                        {loc.status === 'covered' ? 'Covered' : loc.status === 'understaffed' ? 'Understaffed' : '0-Staff'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-slate-400">No states match your filter.</div>
            )}
          </aside>
        )}
      </div>
    </div>
  );

  if (fullscreen && typeof document !== 'undefined') {
    return (
      <>
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 h-[520px] flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
          <Maximize2 className="w-5 h-5 text-teal-600" />
          <span>GIS Command Center is open in Full Screen</span>
          <button
            type="button"
            onClick={() => setFullscreen(false)}
            className="px-3 py-1 rounded-md bg-[#0F2041] text-white font-semibold"
          >
            Return to Inline Map
          </button>
        </div>
        {createPortal(renderMapBody(true), document.body)}
      </>
    );
  }

  return renderMapBody(false);
}
