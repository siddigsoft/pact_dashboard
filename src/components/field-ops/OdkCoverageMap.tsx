import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MapContainer,
  TileLayer,
  GeoJSON,
  Marker,
  CircleMarker,
  Circle,
  Polyline,
  Popup,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Activity,
  Bookmark,
  Camera,
  CheckCircle2,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Globe2,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  MapPinPlus,
  Maximize2,
  Minimize2,
  Moon,
  Mountain,
  Navigation,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Ruler,
  Satellite,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { sudanRealStateBoundaries } from '@/data/sudanRealBoundaries';
import { sudanLocalityBoundaries } from '@/data/sudanLocalityBoundaries';
import { exportOdkMapPdf, exportOdkMapPng, type OdkMapExportOptions } from './odkMapExport';
import type {
  CoverageStatus,
  LocalityGapRow,
  OdkHubConfigItem,
  ResolvedPersonnelRecord,
  StateGapSummary,
} from './odkFieldTeamUtils';
import type { ReadinessItem } from './odkAnalyticsEngine';

function readRawField(raw: Record<string, unknown>, path: string): unknown {
  if (!raw || typeof raw !== 'object') return undefined;
  if (path in raw) return raw[path];
  const parts = path.split('.');
  let cur: unknown = raw;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

export type MapColorMode = 'hub' | 'status' | 'readiness' | 'density' | 'role';
export type MapBasemap = 'light' | 'streets' | 'topo' | 'dark' | 'satellite';
export type LabelStyle = 'pills' | 'minimal' | 'off';
export type LocalityLabelMode = 'off' | 'selected' | 'all';

interface CustomMapPin {
  id: string;
  lat: number;
  lng: number;
  label: string;
  category: 'office' | 'alert' | 'priority' | 'note';
  radiusKm?: number;
  createdAt: string;
}

interface SavedMapView {
  id: string;
  name: string;
  basemap: MapBasemap;
  colorMode: MapColorMode;
  showBoundaries: boolean;
  showLocalityBoundaries: boolean;
  showPins: boolean;
  showDensityRings: boolean;
  showAoLinks: boolean;
  fillOpacityPct: number;
  borderWidth: number;
  borderDashed: boolean;
  labelStyle: LabelStyle;
  mapHubFocus: string;
  center: [number, number];
  zoom: number;
}

const SAVED_VIEWS_STORAGE_KEY = 'pact_odk_saved_map_views_v1';

function normalizeLocalityKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(al|el|as|ar|az|ad|an|at|ash)\b[\s-]*/g, '')
    .replace(/[^a-z0-9]/g, '');
}

const AO_HQ_COORDS: Record<string, [number, number]> = {
  'khartoum-hub': [15.5007, 32.5599],
  'dongola-hub': [19.1698, 30.4749],
  'forchana-hub': [12.05, 24.88],
  'kassala-hub': [15.451, 36.3999],
  'kosti-hub': [13.1629, 32.6635],
  'country-office': [15.5007, 32.5599],
};

function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

const CUSTOM_PINS_STORAGE_KEY = 'pact_odk_custom_map_pins_v1';

const PIN_CATEGORY_META: Record<CustomMapPin['category'], { label: string; color: string; bg: string }> = {
  office: { label: 'Field Office', color: '#0F766E', bg: '#CCFBF1' },
  priority: { label: 'Priority Target', color: '#4F46E5', bg: '#E0E7FF' },
  alert: { label: 'Access Alert', color: '#DC2626', bg: '#FEE2E2' },
  note: { label: 'Ops Note', color: '#D97706', bg: '#FEF3C7' },
};

const HUB_COLORS: Record<string, string> = {
  'khartoum-hub': '#2563EB',
  'dongola-hub': '#2563EB',
  'forchana-hub': '#7C3AED',
  'kassala-hub': '#0D9488',
  'kosti-hub': '#D97706',
  'country-office': '#0F2041',
};

const CUSTOM_HUB_PALETTE = ['#2563EB', '#7C3AED', '#0D9488', '#D97706', '#E11D48', '#0891B2', '#4F46E5', '#15803D'];

const STATUS_COLORS: Record<CoverageStatus, string> = {
  covered: '#059669',
  understaffed: '#D97706',
  critical_gap: '#E11D48',
};

const ROLE_COLORS: Record<string, string> = {
  supervisor: '#4F46E5',
  coordinator: '#0D9488',
  enumerator: '#2563EB',
  other: '#64748B',
};

const BASEMAPS: Record<MapBasemap, { label: string; short: string; url: string; attribution: string; maxZoom: number; isDark?: boolean }> = {
  light: {
    label: 'Clean Light',
    short: 'Light',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 16,
  },
  streets: {
    label: 'Detailed Streets',
    short: 'Streets',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 19,
  },
  topo: {
    label: 'Terrain & Topo',
    short: 'Terrain',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
  dark: {
    label: 'Dark Ops',
    short: 'Dark',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 16,
    isDark: true,
  },
  satellite: {
    label: 'Satellite Imagery',
    short: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 19,
    isDark: true,
  },
};

const ESRI_REFERENCE_LABELS_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const ESRI_TRANSPORT_OVERLAY_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}';

const STATE_CENTERS: Record<string, [number, number]> = {
  khartoum: [15.55, 32.55],
  gezira: [14.42, 33.48],
  'red-sea': [19.6, 36.6],
  kassala: [15.48, 36.05],
  gedarif: [14.03, 35.38],
  'white-nile': [13.25, 32.45],
  'blue-nile': [11.35, 34.18],
  sennar: [13.15, 33.95],
  northern: [19.15, 30.45],
  'river-nile': [17.7, 33.95],
  'north-kordofan': [13.65, 30.15],
  'south-kordofan': [11.15, 30.25],
  'west-kordofan': [11.95, 28.45],
  'north-darfur': [14.8, 25.35],
  'south-darfur': [11.55, 24.85],
  'west-darfur': [13.45, 22.65],
  'east-darfur': [11.45, 26.35],
  'central-darfur': [12.9, 23.45],
  'abyei-pca': [9.6, 28.45],
};

const SUDAN_BOUNDS = L.latLngBounds([8.5, 21.6], [22.4, 38.8]);

function classifyRoleKey(role: string | null | undefined): 'supervisor' | 'coordinator' | 'enumerator' | 'other' {
  const s = (role ?? '').toLowerCase();
  if (s.includes('supervisor') || s.includes('team_lead') || s.includes('lead') || s.includes('مشرف')) return 'supervisor';
  if (s.includes('coord') || s.includes('منسق')) return 'coordinator';
  if (s.includes('enum') || s.includes('collect') || s.includes('monitor') || s.includes('باحث') || s.includes('عداد')) return 'enumerator';
  return 'other';
}

function getHubColor(hubId: string, customHubs?: OdkHubConfigItem[]): string {
  if (HUB_COLORS[hubId]) return HUB_COLORS[hubId];
  const idx = customHubs ? customHubs.findIndex(h => h.id === hubId) : -1;
  if (idx >= 0) return CUSTOM_HUB_PALETTE[idx % CUSTOM_HUB_PALETTE.length];
  let hash = 0;
  for (let i = 0; i < hubId.length; i++) hash = (hash * 31 + hubId.charCodeAt(i)) >>> 0;
  return CUSTOM_HUB_PALETTE[hash % CUSTOM_HUB_PALETTE.length];
}

function getReadinessColor(pct: number, count: number): string {
  if (count === 0) return '#94A3B8';
  if (pct >= 80) return '#059669';
  if (pct >= 50) return '#0D9488';
  if (pct >= 25) return '#D97706';
  return '#E11D48';
}

function getDensityColor(count: number, maxCount: number): string {
  if (count === 0) return '#CBD5E1';
  const ratio = maxCount > 0 ? count / maxCount : 1;
  if (ratio >= 0.75) return '#0F2041';
  if (ratio >= 0.5) return '#0F766E';
  if (ratio >= 0.25) return '#0EA5E9';
  return '#38BDF8';
}

function createPinIcon(color: string, isExactGps: boolean, isReady?: boolean) {
  const ring = isReady === true ? '#10B981' : isReady === false ? '#F59E0B' : '#ffffff';
  return L.divIcon({
    className: 'odk-gps-pin',
    html: `<div style="position:relative;width:18px;height:18px;display:flex;align-items:center;justify-content:center;">
      ${isExactGps ? `<span style="position:absolute;inset:-4px;border-radius:9999px;background:${color};opacity:0.26;"></span>` : ''}
      <span style="width:13px;height:13px;border-radius:9999px;background:${color};border:2.5px solid ${ring};box-shadow:0 2px 6px rgba(15,23,42,0.45);display:block;"></span>
    </div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

function createCustomPinIcon(category: CustomMapPin['category']) {
  const meta = PIN_CATEGORY_META[category];
  return L.divIcon({
    className: 'odk-custom-pin',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
      <div style="width:24px;height:24px;border-radius:9999px 9999px 9999px 2px;transform:rotate(-45deg);background:${meta.color};border:2px solid #fff;box-shadow:0 3px 10px rgba(15,23,42,0.4);display:flex;align-items:center;justify-content:center;">
        <span style="width:7px;height:7px;border-radius:9999px;background:#fff;transform:rotate(45deg);"></span>
      </div>
    </div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 24],
  });
}

function createStateLabelIcon(
  name: string,
  count: number,
  color: string,
  selected: boolean,
  style: LabelStyle,
  isDarkBasemap: boolean,
) {
  if (style === 'minimal') {
    const textColor = selected ? '#0F2041' : isDarkBasemap ? '#F8FAFC' : '#1E293B';
    const textShadow = isDarkBasemap ? '0 1px 4px rgba(0,0,0,0.9)' : '0 1px 3px rgba(255,255,255,0.95)';
    return L.divIcon({
      className: 'odk-state-minimal-label',
      html: `<div style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-family:system-ui,-apple-system,sans-serif;font-size:10.5px;font-weight:${selected || count > 0 ? '800' : '600'};color:${textColor};text-shadow:${textShadow};pointer-events:auto;cursor:pointer;transform:translate(-50%,-50%);">
        <span>${name}</span>
        ${count > 0 ? `<span style="background:${color};color:#fff;padding:0 5px;border-radius:9999px;font-size:9.5px;font-weight:700;text-shadow:none;box-shadow:0 1px 3px rgba(0,0,0,0.25);">${count}</span>` : ''}
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
  }

  const bg = selected ? '#0F2041' : count > 0 ? '#FFFFFF' : 'rgba(255,255,255,0.88)';
  const fg = selected ? '#FFFFFF' : '#0F172A';
  const border = selected ? '#38BDF8' : count > 0 ? color : '#CBD5E1';
  const badgeBg = selected ? 'rgba(255,255,255,0.22)' : count > 0 ? color : '#F1F5F9';
  const badgeFg = selected || count > 0 ? '#FFFFFF' : '#64748B';
  return L.divIcon({
    className: 'odk-state-pill',
    html: `<div style="display:inline-flex;align-items:center;gap:5px;padding:2.5px 7px;border-radius:9999px;background:${bg};color:${fg};border:1.5px solid ${border};box-shadow:0 2px 6px rgba(15,23,42,0.16);font-family:system-ui,-apple-system,sans-serif;font-size:10.5px;font-weight:700;white-space:nowrap;transform:translate(-50%,-50%);backdrop-filter:blur(4px);cursor:pointer;">
      <span style="width:6px;height:6px;border-radius:9999px;background:${color};flex-shrink:0;"></span>
      <span>${name}</span>
      <span style="background:${badgeBg};color:${badgeFg};padding:0 5px;border-radius:9999px;font-size:9.5px;font-weight:800;">${count}</span>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function createLocalityLabelIcon(
  name: string,
  count: number,
  status: CoverageStatus | null,
  isDarkBasemap: boolean,
) {
  const accent = status ? STATUS_COLORS[status] : '#64748B';
  const bg = count > 0 ? '#ECFDF5' : isDarkBasemap ? 'rgba(15,23,42,0.85)' : 'rgba(255,255,255,0.9)';
  const fg = count > 0 ? '#065F46' : isDarkBasemap ? '#E2E8F0' : '#334155';
  const border = count > 0 ? '#10B981' : isDarkBasemap ? '#475569' : '#CBD5E1';
  return L.divIcon({
    className: 'odk-locality-label',
    html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:1.5px 6px;border-radius:6px;background:${bg};color:${fg};border:1px solid ${border};box-shadow:0 1px 4px rgba(15,23,42,0.14);font-family:system-ui,-apple-system,sans-serif;font-size:9.5px;font-weight:700;white-space:nowrap;transform:translate(-50%,-50%);cursor:pointer;">
      <span style="width:5px;height:5px;border-radius:9999px;background:${accent};flex-shrink:0;"></span>
      <span>${name}</span>
      <span style="font-weight:800;opacity:0.85;">${count}</span>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function MapController({
  command,
  points,
  fullscreen,
  drawerOpen,
  dropPinMode,
  measureMode,
  onMapClickForPin,
  onMapClickForMeasure,
  onCursorMove,
}: {
  command: { type: 'sudan' | 'fit_pins' | 'state' | 'hub' | 'view'; stateId?: string; hubStateIds?: string[]; center?: [number, number]; zoom?: number; nonce: number };
  points: Array<{ lat: number; lng: number }>;
  fullscreen: boolean;
  drawerOpen: boolean;
  dropPinMode: boolean;
  measureMode: boolean;
  onMapClickForPin: (lat: number, lng: number) => void;
  onMapClickForMeasure: (lat: number, lng: number) => void;
  onCursorMove: (lat: number, lng: number, zoom: number) => void;
}) {
  const map = useMap();

  useMapEvents({
    mousemove(e) {
      onCursorMove(e.latlng.lat, e.latlng.lng, map.getZoom());
    },
    zoomend() {
      const c = map.getCenter();
      onCursorMove(c.lat, c.lng, map.getZoom());
    },
    click(e) {
      if (dropPinMode) {
        onMapClickForPin(e.latlng.lat, e.latlng.lng);
      } else if (measureMode) {
        onMapClickForMeasure(e.latlng.lat, e.latlng.lng);
      }
    },
  });

  useEffect(() => {
    const t = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 100);
    return () => window.clearTimeout(t);
  }, [map, fullscreen, drawerOpen]);

  useEffect(() => {
    if (command.nonce === 0) return;
    if (command.type === 'sudan') {
      map.fitBounds(SUDAN_BOUNDS, { padding: [24, 24], animate: true });
    } else if (command.type === 'fit_pins' && points.length > 0) {
      if (points.length === 1) {
        map.flyTo([points[0].lat, points[0].lng], 9, { duration: 0.7 });
      } else {
        const bounds = L.latLngBounds(points.map(p => [p.lat, p.lng] as [number, number]));
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 10, animate: true });
      }
    } else if (command.type === 'state' && command.stateId && STATE_CENTERS[command.stateId]) {
      map.flyTo(STATE_CENTERS[command.stateId], 7, { duration: 0.65 });
    } else if (command.type === 'hub' && command.hubStateIds && command.hubStateIds.length > 0) {
      const coords = command.hubStateIds.map(id => STATE_CENTERS[id]).filter(Boolean);
      if (coords.length === 1) {
        map.flyTo(coords[0], 7, { duration: 0.65 });
      } else if (coords.length > 1) {
        map.fitBounds(L.latLngBounds(coords), { padding: [55, 55], maxZoom: 7, animate: true });
      }
    } else if (command.type === 'view' && command.center && command.zoom != null) {
      map.flyTo(command.center, command.zoom, { duration: 0.7 });
    }
  }, [command, map, points]);

  return null;
}

export interface OdkCoverageMapProps {
  states: StateGapSummary[];
  records: ResolvedPersonnelRecord[];
  customHubs?: OdkHubConfigItem[];
  activeHubFilter?: string;
  selectedStateId: string | null;
  readinessByRecordId?: Map<string, ReadinessItem>;
  onSelectState: (stateId: string) => void;
  onSelectHub?: (hubId: string) => void;
  onInspectRecord?: (record: ResolvedPersonnelRecord) => void;
  onInspectLocality?: (locality: LocalityGapRow) => void;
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
  // Visual & GIS Customization state
  const [colorMode, setColorMode] = useState<MapColorMode>('hub');
  const [basemap, setBasemap] = useState<MapBasemap>('light');
  const [showBoundaries, setShowBoundaries] = useState(true);
  const [showLocalityBoundaries, setShowLocalityBoundaries] = useState(false);
  const [localityBorderScope, setLocalityBorderScope] = useState<'selected' | 'filtered' | 'all'>('filtered');
  const [localityBorderColor, setLocalityBorderColor] = useState<string>('#0F2041');
  const [localityBorderWidth, setLocalityBorderWidth] = useState<number>(2.2);
  const [localityBorderDashed, setLocalityBorderDashed] = useState<boolean>(false);
  const [localityLabelMode, setLocalityLabelMode] = useState<LocalityLabelMode>('off');
  const [fillOpacityPct, setFillOpacityPct] = useState(26);
  const [borderWidth, setBorderWidth] = useState(1.6);
  const [borderDashed, setBorderDashed] = useState(false);
  const [labelStyle, setLabelStyle] = useState<LabelStyle>('pills');
  const [showPins, setShowPins] = useState(true);
  const [showDensityRings, setShowDensityRings] = useState(false);
  const [showAoLinks, setShowAoLinks] = useState(false);
  const [showSatLabels, setShowSatLabels] = useState(true);
  const [showCustomPins, setShowCustomPins] = useState(true);

  // Saved Map Views / Bookmarks
  const [savedViewDraftName, setSavedViewDraftName] = useState('');
  const [savedViews, setSavedViews] = useState<SavedMapView[]>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(SAVED_VIEWS_STORAGE_KEY) : null;
      return raw ? (JSON.parse(raw) as SavedMapView[]) : [];
    } catch {
      return [];
    }
  });

  // Panels & Fullscreen
  const [fullscreen, setFullscreen] = useState(false);
  const [fsDrawerOpen, setFsDrawerOpen] = useState(true);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportScope, setExportScope] = useState<'current' | 'selected_state' | 'all_sudan'>('current');
  const [exportingMapFormat, setExportingMapFormat] = useState<'png' | 'pdf' | null>(null);

  // Distance Measurement Tool
  const [measureMode, setMeasureMode] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<Array<[number, number]>>([]);

  // Custom Operational Pins (Add / Remove on map with optional buffer radius)
  const [dropPinMode, setDropPinMode] = useState(false);
  const [pinCategory, setPinCategory] = useState<CustomMapPin['category']>('priority');
  const [pinDraftLabel, setPinDraftLabel] = useState('');
  const [pinDraftRadiusKm, setPinDraftRadiusKm] = useState<number>(0);
  const [customPins, setCustomPins] = useState<CustomMapPin[]>(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(CUSTOM_PINS_STORAGE_KEY) : null;
      return raw ? (JSON.parse(raw) as CustomMapPin[]) : [];
    } catch {
      return [];
    }
  });

  // Advanced In-Map Filters (Work identically Inline & Full Screen)
  const [mapSearch, setMapSearch] = useState('');
  const [mapHubFocus, setMapHubFocus] = useState<string>('__all__');
  const [mapStatusFilter, setMapStatusFilter] = useState<'__all__' | CoverageStatus>('__all__');
  const [mapRoleFilter, setMapRoleFilter] = useState<'__all__' | 'supervisor' | 'coordinator' | 'enumerator'>('__all__');
  const [mapReadinessFilter, setMapReadinessFilter] = useState<'__all__' | 'ready' | 'pending'>('__all__');
  const [mapGenderFilter, setMapGenderFilter] = useState<'__all__' | 'male' | 'female'>('__all__');
  const [mapGpsFilter, setMapGpsFilter] = useState<'__all__' | 'exact' | 'centroid'>('__all__');
  const [mapSpecialFilter, setMapSpecialFilter] = useState<'__all__' | 'surge' | 'wfp_id' | 'proxy_bank'>('__all__');
  const [hideZeroStates, setHideZeroStates] = useState(false);

  // Cursor coordinate readout
  const [cursorInfo, setCursorInfo] = useState<{ lat: number; lng: number; zoom: number }>({
    lat: 15.55,
    lng: 30.2,
    zoom: 5,
  });

  const [cameraCmd, setCameraCmd] = useState<{
    type: 'sudan' | 'fit_pins' | 'state' | 'hub' | 'view';
    stateId?: string;
    hubStateIds?: string[];
    center?: [number, number];
    zoom?: number;
    nonce: number;
  }>({ type: 'sudan', nonce: 0 });

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(SAVED_VIEWS_STORAGE_KEY, JSON.stringify(savedViews));
      }
    } catch {
      // Ignore storage errors
    }
  }, [savedViews]);

  const handleSaveCurrentView = () => {
    const name = savedViewDraftName.trim() || `View #${savedViews.length + 1}`;
    const view: SavedMapView = {
      id: `view_${Date.now()}`,
      name,
      basemap,
      colorMode,
      showBoundaries,
      showLocalityBoundaries,
      showPins,
      showDensityRings,
      showAoLinks,
      fillOpacityPct,
      borderWidth,
      borderDashed,
      labelStyle,
      mapHubFocus,
      center: [cursorInfo.lat, cursorInfo.lng],
      zoom: cursorInfo.zoom,
    };
    setSavedViews(prev => [view, ...prev].slice(0, 12));
    setSavedViewDraftName('');
  };

  const handleLoadSavedView = (v: SavedMapView) => {
    setBasemap(v.basemap);
    setColorMode(v.colorMode);
    setShowBoundaries(v.showBoundaries);
    setShowLocalityBoundaries(v.showLocalityBoundaries);
    setShowPins(v.showPins);
    setShowDensityRings(v.showDensityRings);
    setShowAoLinks(v.showAoLinks);
    setFillOpacityPct(v.fillOpacityPct);
    setBorderWidth(v.borderWidth);
    setBorderDashed(v.borderDashed);
    setLabelStyle(v.labelStyle);
    setMapHubFocus(v.mapHubFocus);
    onSelectHub?.(v.mapHubFocus);
    setCameraCmd(prev => ({ type: 'view', center: v.center, zoom: v.zoom, nonce: prev.nonce + 1 }));
  };

  const localityByNormName = useMemo(() => {
    const map = new Map<string, LocalityGapRow>();
    const byState = new Map<string, LocalityGapRow[]>();
    for (const st of states) {
      byState.set(st.stateId, st.localities);
      for (const loc of st.localities) {
        map.set(normalizeLocalityKey(loc.localityName), loc);
        map.set(`${st.stateId}::${normalizeLocalityKey(loc.localityName)}`, loc);
      }
    }
    return { map, byState };
  }, [states]);

  const matchLocalityFeature = (featureName: string, stateId?: string): LocalityGapRow | undefined => {
    const norm = normalizeLocalityKey(featureName);
    if (stateId) {
      const exact = localityByNormName.map.get(`${stateId}::${norm}`);
      if (exact) return exact;
      const stateLocs = localityByNormName.byState.get(stateId) ?? [];
      const partial = stateLocs.find(l => {
        const ln = normalizeLocalityKey(l.localityName);
        return ln.includes(norm) || norm.includes(ln);
      });
      if (partial) return partial;
    }
    return localityByNormName.map.get(norm);
  };

  useEffect(() => {
    setMapHubFocus(activeHubFilter);
  }, [activeHubFilter]);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(CUSTOM_PINS_STORAGE_KEY, JSON.stringify(customPins));
      }
    } catch {
      // Ignore storage errors
    }
  }, [customPins]);

  useEffect(() => {
    if (!fullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropPinMode(false);
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [fullscreen]);

  const handleMapClickForPin = (lat: number, lng: number) => {
    const label = pinDraftLabel.trim() || `${PIN_CATEGORY_META[pinCategory].label} #${customPins.length + 1}`;
    setCustomPins(prev => [
      ...prev,
      {
        id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        lat: Math.round(lat * 10000) / 10000,
        lng: Math.round(lng * 10000) / 10000,
        label,
        category: pinCategory,
        radiusKm: pinDraftRadiusKm > 0 ? pinDraftRadiusKm : undefined,
        createdAt: new Date().toLocaleTimeString(),
      },
    ]);
    setPinDraftLabel('');
    setDropPinMode(false);
  };

  const handleMapClickForMeasure = (lat: number, lng: number) => {
    setMeasurePoints(prev => [...prev, [lat, lng]]);
  };

  const totalMeasuredKm = useMemo(() => {
    let km = 0;
    for (let i = 1; i < measurePoints.length; i++) {
      km += haversineKm(measurePoints[i - 1], measurePoints[i]);
    }
    return km;
  }, [measurePoints]);

  const applyPreset = (preset: 'executive' | 'gaps' | 'dark_ops' | 'satellite') => {
    if (preset === 'executive') {
      setBasemap('light');
      setColorMode('hub');
      setShowBoundaries(true);
      setFillOpacityPct(26);
      setBorderWidth(1.6);
      setBorderDashed(false);
      setLabelStyle('pills');
      setShowDensityRings(false);
      setShowAoLinks(false);
      setShowPins(true);
    } else if (preset === 'gaps') {
      setBasemap('light');
      setColorMode('status');
      setShowBoundaries(true);
      setFillOpacityPct(32);
      setBorderWidth(1.8);
      setBorderDashed(false);
      setLabelStyle('pills');
      setShowDensityRings(true);
      setShowAoLinks(false);
      setShowPins(true);
    } else if (preset === 'dark_ops') {
      setBasemap('dark');
      setColorMode('readiness');
      setShowBoundaries(true);
      setFillOpacityPct(35);
      setBorderWidth(1.8);
      setBorderDashed(false);
      setLabelStyle('minimal');
      setShowDensityRings(true);
      setShowAoLinks(true);
      setShowPins(true);
    } else if (preset === 'satellite') {
      setBasemap('satellite');
      setColorMode('hub');
      setShowBoundaries(true);
      setFillOpacityPct(15);
      setBorderWidth(2.2);
      setBorderDashed(false);
      setLabelStyle('minimal');
      setShowSatLabels(true);
      setShowDensityRings(false);
      setShowAoLinks(false);
      setShowPins(true);
    }
  };

  const exportMapGeoJson = () => {
    const features: any[] = [];
    for (const f of sudanRealStateBoundaries.features) {
      const id = f.properties.id;
      if (!visibleStateIds.has(id)) continue;
      const st = stateMap.get(id);
      features.push({
        type: 'Feature',
        properties: {
          layer: 'state',
          state_id: id,
          state_name: st?.stateName ?? f.properties.name,
          area_office: st?.hubName ?? null,
          active_staff: filteredRecordCountByState.counts.get(id) ?? 0,
          target: st?.targetTotal ?? 0,
          critical_gap_localities: st?.criticalGapLocalities ?? 0,
          coverage_pct: st?.coveragePct ?? 0,
        },
        geometry: f.geometry,
      });
    }
    for (const pt of markerPoints) {
      features.push({
        type: 'Feature',
        properties: {
          layer: 'personnel',
          name: pt.record.full_name ?? 'Unnamed',
          area_office: pt.record.resolvedHubName,
          state: pt.record.resolvedStateName,
          locality: pt.record.resolvedLocalityName,
          role: pt.record.role ?? null,
          ready: pt.readiness?.isReady ?? null,
          exact_gps: pt.isExactGps,
        },
        geometry: { type: 'Point', coordinates: [pt.lng, pt.lat] },
      });
    }
    for (const pin of customPins) {
      features.push({
        type: 'Feature',
        properties: {
          layer: 'custom_pin',
          label: pin.label,
          category: pin.category,
          radius_km: pin.radiusKm ?? 0,
        },
        geometry: { type: 'Point', coordinates: [pin.lng, pin.lat] },
      });
    }
    const blob = new Blob([JSON.stringify({ type: 'FeatureCollection', features }, null, 2)], {
      type: 'application/geo+json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PACT_Sudan_GIS_Map_${new Date().toISOString().slice(0, 10)}.geojson`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const removeCustomPin = (id: string) => {
    setCustomPins(prev => prev.filter(p => p.id !== id));
  };

  const stateMap = useMemo(() => new Map(states.map(s => [s.stateId, s])), [states]);

  // Filter personnel records by ALL in-map filters
  const filteredRecords = useMemo(() => {
    const q = mapSearch.trim().toLowerCase();
    return records.filter(r => {
      if (mapHubFocus !== '__all__' && r.resolvedHubId !== mapHubFocus) return false;
      if (mapRoleFilter !== '__all__' && classifyRoleKey(r.role) !== mapRoleFilter) return false;
      const readiness = readinessByRecordId?.get(r.id);
      if (mapReadinessFilter === 'ready' && readiness && !readiness.isReady) return false;
      if (mapReadinessFilter === 'pending' && readiness && readiness.isReady) return false;
      if (mapGenderFilter !== '__all__') {
        const g = (r.gender ?? '').toLowerCase();
        if (mapGenderFilter === 'male' && !(g.startsWith('m') || g.includes('ذكر'))) return false;
        if (mapGenderFilter === 'female' && !(g.startsWith('f') || g.includes('أنث') || g.includes('انث'))) return false;
      }
      if (mapGpsFilter === 'exact' && (r.latitude == null || r.longitude == null)) return false;
      if (mapGpsFilter === 'centroid' && r.latitude != null && r.longitude != null) return false;
      if (mapSpecialFilter !== '__all__') {
        const raw = (r.raw_data ?? {}) as Record<string, unknown>;
        if (mapSpecialFilter === 'surge') {
          const otherState = String(readRawField(raw, 'SECTION_F.F01') ?? readRawField(raw, 'F01') ?? '').toLowerCase();
          const multiLoc = String(readRawField(raw, 'SECTION_F.F00') ?? readRawField(raw, 'F00') ?? '').toLowerCase();
          if (!(otherState === 'yes' || otherState === '1' || multiLoc === 'yes' || multiLoc === '1')) return false;
        } else if (mapSpecialFilter === 'wfp_id') {
          const wfp = String(readRawField(raw, 'SECTION_G.G02') ?? readRawField(raw, 'G02') ?? '').trim();
          if (!wfp || wfp.toLowerCase() === 'none' || wfp.toLowerCase() === 'no') return false;
        } else if (mapSpecialFilter === 'proxy_bank') {
          const proxy = String(readRawField(raw, 'SECTION_H.H03') ?? readRawField(raw, 'H03') ?? '').toLowerCase();
          if (!(proxy === 'yes' || proxy === '1' || proxy === 'true')) return false;
        }
      }
      if (q) {
        const hay = `${r.full_name ?? ''} ${r.resolvedStateName} ${r.resolvedLocalityName} ${r.resolvedHubName} ${r.role ?? ''} ${r.phone ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, mapHubFocus, mapRoleFilter, mapReadinessFilter, mapGenderFilter, mapGpsFilter, mapSpecialFilter, mapSearch, readinessByRecordId]);

  const filteredRecordCountByState = useMemo(() => {
    const counts = new Map<string, number>();
    const readyCounts = new Map<string, number>();
    const roleTallies = new Map<string, Record<string, number>>();
    for (const r of filteredRecords) {
      counts.set(r.resolvedStateId, (counts.get(r.resolvedStateId) ?? 0) + 1);
      if (readinessByRecordId?.get(r.id)?.isReady) {
        readyCounts.set(r.resolvedStateId, (readyCounts.get(r.resolvedStateId) ?? 0) + 1);
      }
      const rk = classifyRoleKey(r.role);
      const tally = roleTallies.get(r.resolvedStateId) ?? {};
      tally[rk] = (tally[rk] ?? 0) + 1;
      roleTallies.set(r.resolvedStateId, tally);
    }
    return { counts, readyCounts, roleTallies };
  }, [filteredRecords, readinessByRecordId]);

  const maxStateCount = useMemo(() => {
    let m = 0;
    for (const v of filteredRecordCountByState.counts.values()) if (v > m) m = v;
    return m;
  }, [filteredRecordCountByState.counts]);

  const visibleStates = useMemo(() => {
    const q = mapSearch.trim().toLowerCase();
    return states.filter(st => {
      if (mapHubFocus !== '__all__' && st.hubId !== mapHubFocus) return false;
      if (mapStatusFilter !== '__all__' && st.status !== mapStatusFilter) return false;
      const count = filteredRecordCountByState.counts.get(st.stateId) ?? 0;
      if (hideZeroStates && count === 0) return false;
      if (q) {
        const stateHit = `${st.stateName} ${st.hubName} ${st.localities.map(l => l.localityName).join(' ')}`.toLowerCase().includes(q);
        if (!stateHit && count === 0) return false;
      }
      return true;
    });
  }, [states, mapHubFocus, mapStatusFilter, hideZeroStates, mapSearch, filteredRecordCountByState.counts]);

  const visibleStateIds = useMemo(() => new Set(visibleStates.map(s => s.stateId)), [visibleStates]);

  const markerPoints = useMemo(() => {
    const byStateOffset = new Map<string, number>();
    return filteredRecords
      .map(r => {
        const hasExact = r.latitude != null && r.longitude != null && Number.isFinite(r.latitude) && Number.isFinite(r.longitude);
        let lat = r.latitude ?? null;
        let lng = r.longitude ?? null;
        if (!hasExact) {
          const center = STATE_CENTERS[r.resolvedStateId];
          if (!center) return null;
          const idx = byStateOffset.get(r.resolvedStateId) ?? 0;
          byStateOffset.set(r.resolvedStateId, idx + 1);
          const angle = (idx * 137.5 * Math.PI) / 180;
          const radius = Math.min(0.45, 0.08 + Math.sqrt(idx) * 0.06);
          lat = center[0] + Math.sin(angle) * radius;
          lng = center[1] + Math.cos(angle) * radius;
        }
        return {
          record: r,
          lat: lat!,
          lng: lng!,
          isExactGps: hasExact,
          roleKey: classifyRoleKey(r.role),
          readiness: readinessByRecordId?.get(r.id),
        };
      })
      .filter(Boolean) as Array<{
      record: ResolvedPersonnelRecord;
      lat: number;
      lng: number;
      isExactGps: boolean;
      roleKey: 'supervisor' | 'coordinator' | 'enumerator' | 'other';
      readiness?: ReadinessItem;
    }>;
  }, [filteredRecords, readinessByRecordId]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; clear: () => void }> = [];
    if (mapHubFocus !== '__all__') {
      const hubName = customHubs?.find(h => h.id === mapHubFocus)?.name ?? mapHubFocus;
      chips.push({ id: 'hub', label: `AO: ${hubName}`, clear: () => handleQuickHubFocus('__all__') });
    }
    if (mapStatusFilter !== '__all__') {
      const lbl = mapStatusFilter === 'covered' ? 'Covered' : mapStatusFilter === 'understaffed' ? 'Understaffed' : 'Critical Gap (0)';
      chips.push({ id: 'status', label: `Health: ${lbl}`, clear: () => setMapStatusFilter('__all__') });
    }
    if (mapRoleFilter !== '__all__') {
      chips.push({ id: 'role', label: `Role: ${mapRoleFilter}`, clear: () => setMapRoleFilter('__all__') });
    }
    if (mapReadinessFilter !== '__all__') {
      chips.push({ id: 'readiness', label: mapReadinessFilter === 'ready' ? 'Ready Only' : 'Pending Only', clear: () => setMapReadinessFilter('__all__') });
    }
    if (mapGenderFilter !== '__all__') {
      chips.push({ id: 'gender', label: `Gender: ${mapGenderFilter}`, clear: () => setMapGenderFilter('__all__') });
    }
    if (mapGpsFilter !== '__all__') {
      chips.push({ id: 'gps', label: mapGpsFilter === 'exact' ? 'Exact GPS' : 'Centroid Only', clear: () => setMapGpsFilter('__all__') });
    }
    if (mapSpecialFilter !== '__all__') {
      const lbl = mapSpecialFilter === 'surge' ? 'Surge Mobility' : mapSpecialFilter === 'wfp_id' ? 'Has WFP ID' : 'Proxy Bank Flagged';
      chips.push({ id: 'special', label: lbl, clear: () => setMapSpecialFilter('__all__') });
    }
    if (hideZeroStates) {
      chips.push({ id: 'nonzero', label: 'Staffed States Only', clear: () => setHideZeroStates(false) });
    }
    if (mapSearch.trim()) {
      chips.push({ id: 'search', label: `"${mapSearch.trim()}"`, clear: () => setMapSearch('') });
    }
    return chips;
  }, [mapHubFocus, mapStatusFilter, mapRoleFilter, mapReadinessFilter, mapGenderFilter, mapGpsFilter, mapSpecialFilter, hideZeroStates, mapSearch, customHubs]);

  const clearAllMapFilters = () => {
    setMapSearch('');
    setMapStatusFilter('__all__');
    setMapRoleFilter('__all__');
    setMapReadinessFilter('__all__');
    setMapGenderFilter('__all__');
    setMapGpsFilter('__all__');
    setMapSpecialFilter('__all__');
    setHideZeroStates(false);
    handleQuickHubFocus('__all__');
  };

  const resetVisualStyle = () => {
    setBasemap('light');
    setColorMode('hub');
    setShowBoundaries(true);
    setLocalityBorderScope('filtered');
    setLocalityBorderColor('#0F2041');
    setLocalityBorderWidth(2.2);
    setLocalityBorderDashed(false);
    setLocalityLabelMode('off');
    setFillOpacityPct(26);
    setBorderWidth(1.6);
    setBorderDashed(false);
    setLabelStyle('pills');
    setShowPins(true);
    setShowDensityRings(false);
    setShowAoLinks(false);
    setShowSatLabels(true);
    setShowCustomPins(true);
  };

  // Signature of Area Office definitions so any AO/state edit in Hubs & Targets instantly re-renders polygons
  const hubsSignature = useMemo(
    () => (customHubs ?? []).map(h => `${h.id}:${h.name}:${(h.states ?? []).join(',')}`).join('|'),
    [customHubs],
  );

  const getStateColor = (stateId: string): string => {
    const summary = stateMap.get(stateId);
    const count = filteredRecordCountByState.counts.get(stateId) ?? 0;
    if (!summary) return '#CBD5E1';
    if (colorMode === 'status') return STATUS_COLORS[summary.status];
    if (colorMode === 'readiness') {
      const ready = filteredRecordCountByState.readyCounts.get(stateId) ?? 0;
      const pct = count > 0 ? Math.round((ready / count) * 100) : 0;
      return getReadinessColor(pct, count);
    }
    if (colorMode === 'density') return getDensityColor(count, maxStateCount);
    if (colorMode === 'role') {
      const tally = filteredRecordCountByState.roleTallies.get(stateId);
      if (!tally) return '#CBD5E1';
      const dominant = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'other';
      return ROLE_COLORS[dominant] ?? '#64748B';
    }
    return getHubColor(summary.hubId, customHubs);
  };

  // Auto-fade polygon fill at high zoom (>= 8) so zoomed-in streets, towns, and satellite details stay crystal clear
  const isZoomedIn = cursorInfo.zoom >= 8;

  const geoStyle = (feature?: { properties?: { id?: string } }) => {
    const id = feature?.properties?.id ?? '';
    const isSelected = id === selectedStateId;
    const isVisible = visibleStateIds.has(id);
    const count = filteredRecordCountByState.counts.get(id) ?? 0;
    const color = getStateColor(id);
    const baseOpacity = isZoomedIn ? Math.min(0.05, fillOpacityPct / 100) : fillOpacityPct / 100;
    const isDark = Boolean(BASEMAPS[basemap].isDark);

    if (!isVisible) {
      return {
        color: isDark ? '#334155' : '#CBD5E1',
        weight: 0.7,
        fillColor: isDark ? '#0F172A' : '#E2E8F0',
        fillOpacity: 0.03,
        dashArray: '3 4',
      };
    }

    return {
      color: isSelected ? '#0F2041' : isDark ? '#E2E8F0' : color,
      weight: isSelected ? Math.max(2.8, borderWidth + 1) : isZoomedIn ? Math.max(2, borderWidth + 0.4) : count > 0 ? borderWidth + 0.3 : borderWidth,
      opacity: isSelected ? 1 : 0.9,
      dashArray: borderDashed ? '5 4' : undefined,
      fillColor: color,
      fillOpacity: isZoomedIn
        ? isSelected
          ? 0.07
          : 0.03
        : isSelected
        ? Math.min(0.65, baseOpacity + 0.18)
        : count > 0
        ? Math.min(0.55, baseOpacity + 0.08)
        : Math.max(0.06, baseOpacity * 0.55),
    };
  };

  const handleQuickHubFocus = (hubId: string) => {
    setMapHubFocus(hubId);
    onSelectHub?.(hubId);
    if (hubId === '__all__') {
      setCameraCmd(prev => ({ type: 'sudan', nonce: prev.nonce + 1 }));
    } else {
      const hub = customHubs?.find(h => h.id === hubId);
      const hubStates = hub?.states ?? states.filter(s => s.hubId === hubId).map(s => s.stateId);
      setCameraCmd(prev => ({ type: 'hub', hubStateIds: hubStates, nonce: prev.nonce + 1 }));
    }
  };

  const selectedState = useMemo(
    () => states.find(s => s.stateId === selectedStateId) ?? visibleStates.find(s => s.actualTotal > 0) ?? visibleStates[0] ?? null,
    [states, visibleStates, selectedStateId],
  );

  const exactGpsCount = markerPoints.filter(p => p.isExactGps).length;
  const readyCountInView = useMemo(
    () => filteredRecords.filter(r => readinessByRecordId?.get(r.id)?.isReady).length,
    [filteredRecords, readinessByRecordId],
  );
  const readyPctInView = filteredRecords.length > 0 ? Math.round((readyCountInView / filteredRecords.length) * 100) : 0;
  const totalGapLocalitiesInView = useMemo(
    () => visibleStates.reduce((acc, s) => acc + s.criticalGapLocalities, 0),
    [visibleStates],
  );

  const activeBasemap = BASEMAPS[basemap];
  const isDarkMap = Boolean(activeBasemap.isDark);
  const hasHubList = (customHubs ?? []).length > 0;

  const handleExportHighResMap = async (format: 'png' | 'pdf') => {
    if (exportingMapFormat) return;
    setExportingMapFormat(format);
    try {
      const targetStates =
        exportScope === 'selected_state' && selectedState
          ? [selectedState]
          : exportScope === 'all_sudan'
          ? states
          : visibleStates;

      const targetStateIds = new Set(targetStates.map(s => s.stateId));
      const scopeLabel =
        exportScope === 'selected_state' && selectedState
          ? `${selectedState.stateName} (${selectedState.hubName})`
          : exportScope === 'all_sudan'
          ? 'All Sudan (18 States)'
          : mapHubFocus !== '__all__'
          ? customHubs?.find(h => h.id === mapHubFocus)?.name ?? mapHubFocus
          : `Filtered View (${targetStates.length} States)`;

      const legendItems =
        colorMode === 'hub' && hasHubList
          ? customHubs!.map(h => ({ label: h.name.replace(/\s+AO$/i, ''), color: getHubColor(h.id, customHubs) }))
          : colorMode === 'status'
          ? [
              { label: 'Covered', color: '#059669' },
              { label: 'Understaffed', color: '#D97706' },
              { label: 'Critical Gap (0)', color: '#E11D48' },
            ]
          : colorMode === 'readiness'
          ? [
              { label: '80-100% Ready', color: '#059669' },
              { label: '50-79%', color: '#0D9488' },
              { label: '25-49%', color: '#D97706' },
              { label: '<25%', color: '#E11D48' },
            ]
          : colorMode === 'density'
          ? [
              { label: '0 Staff', color: '#CBD5E1' },
              { label: 'Low', color: '#38BDF8' },
              { label: 'Medium', color: '#0F766E' },
              { label: 'High', color: '#0F2041' },
            ]
          : [
              { label: 'Supervisor', color: '#4F46E5' },
              { label: 'Coordinator', color: '#0D9488' },
              { label: 'Enumerator', color: '#2563EB' },
            ];

      const scopedPins = markerPoints
        .filter(pt => targetStateIds.has(pt.record.resolvedStateId))
        .map(pt => ({
          lat: pt.lat,
          lng: pt.lng,
          color:
            colorMode === 'role'
              ? ROLE_COLORS[pt.roleKey]
              : colorMode === 'readiness'
              ? pt.readiness?.isReady
                ? '#059669'
                : '#D97706'
              : getHubColor(pt.record.resolvedHubId, customHubs),
          isExactGps: pt.isExactGps,
          isReady: pt.readiness?.isReady,
        }));

      const scopedAoLinks = targetStates
        .map(st => {
          const targetCenter = STATE_CENTERS[st.stateId];
          const hqCenter = AO_HQ_COORDS[st.hubId] ?? STATE_CENTERS[customHubs?.find(h => h.id === st.hubId)?.states?.[0] ?? ''];
          if (!targetCenter || !hqCenter) return null;
          return {
            from: hqCenter,
            to: targetCenter,
            color: getHubColor(st.hubId, customHubs),
            active: (filteredRecordCountByState.counts.get(st.stateId) ?? 0) > 0,
          };
        })
        .filter(Boolean) as OdkMapExportOptions['aoLinks'];

      const scopedStaff = targetStates.reduce((acc, st) => acc + (filteredRecordCountByState.counts.get(st.stateId) ?? 0), 0);
      const scopedReady = targetStates.reduce((acc, st) => acc + (filteredRecordCountByState.readyCounts.get(st.stateId) ?? 0), 0);
      const scopedGaps = targetStates.reduce((acc, st) => acc + st.criticalGapLocalities, 0);

      const exportOpts: OdkMapExportOptions = {
        title: 'PACT Field Team GIS Coverage Map',
        people: filteredRecords.filter(r => targetStates.some(st => st.stateId === r.resolvedStateId)),
        scopeLabel,
        activeFiltersLabel: activeFilterChips.length > 0 ? activeFilterChips.map(c => c.label).join(' · ') : undefined,
        basemap,
        basemapUrl: basemap === 'light' && targetStates.length <= 2 ? BASEMAPS.streets.url : activeBasemap.url,
        referenceLabelsUrl:
          (basemap === 'satellite' || basemap === 'light' || basemap === 'dark') && showSatLabels && !(basemap === 'light' && targetStates.length <= 2)
            ? ESRI_REFERENCE_LABELS_URL
            : undefined,
        isDarkBasemap: isDarkMap,
        colorMode,
        showBoundaries,
        showLocalityBoundaries: showLocalityBoundaries || targetStates.length === 1,
        localityBorderScope,
        localityBorderColor,
        localityBorderWidth,
        localityBorderDashed,
        localityLabelMode,
        showPins,
        showDensityRings,
        showAoLinks,
        fillOpacityPct,
        borderWidth,
        borderDashed,
        labelStyle,
        visibleStates: targetStates,
        selectedStateId,
        stateCenters: STATE_CENTERS,
        getStateColor,
        getStateCount: id => filteredRecordCountByState.counts.get(id) ?? 0,
        pins: scopedPins,
        customPins: showCustomPins
          ? customPins.map(p => ({
              lat: p.lat,
              lng: p.lng,
              label: p.label,
              color: PIN_CATEGORY_META[p.category].color,
              radiusKm: p.radiusKm,
            }))
          : [],
        aoLinks: scopedAoLinks,
        legendItems,
        stats: {
          activeStaff: scopedStaff,
          readyPct: scopedStaff > 0 ? Math.round((scopedReady / scopedStaff) * 100) : 0,
          gapLocalities: scopedGaps,
          exactGps: scopedPins.filter(p => p.isExactGps).length,
        },
      };

      if (format === 'png') {
        await exportOdkMapPng(exportOpts);
      } else {
        await exportOdkMapPdf(exportOpts);
      }
      setExportOpen(false);
    } finally {
      setExportingMapFormat(null);
    }
  };

  const renderMapShell = (isFs: boolean) => (
    <div
      className={
        isFs
          ? 'fixed inset-0 z-[50] bg-slate-950 flex flex-col overflow-hidden'
          : 'relative rounded-xl border border-slate-200 overflow-hidden bg-white shadow-sm flex flex-col'
      }
      data-testid={isFs ? 'odk-map-fullscreen-shell' : 'odk-map-inline-shell'}
    >
      {/* Fullscreen Executive HUD Bar */}
      {isFs && (
        <div className="bg-gradient-to-r from-[#0B1730] via-[#13294B] to-[#0D4F4B] text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 text-sm font-bold tracking-tight">
              <Globe2 className="w-4 h-4 text-teal-300" />
              Sudan Field Team GIS Command Center
            </span>
            <div className="hidden md:flex items-center gap-1.5 text-[11px]">
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-teal-200 font-semibold">
                {filteredRecords.length} Active Staff
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-emerald-200 font-semibold">
                {readyPctInView}% Ready
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-rose-200 font-semibold">
                {totalGapLocalitiesInView} 0-Staff Gaps
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-sky-200 font-semibold">
                {exactGpsCount} Exact GPS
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
              {fsDrawerOpen ? 'Hide Inspector' : 'Inspector'}
            </button>
            <button
              type="button"
              onClick={() => {
                setDropPinMode(false);
                setFullscreen(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white"
              title="Exit Full Screen (Esc)"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              Exit
            </button>
          </div>
        </div>
      )}

      {/* Sleek Single-Row Executive Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white border-b border-slate-200 text-xs shrink-0">
        {/* Left: AO Focus + Compact Search */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-200/80">
            <button
              type="button"
              onClick={() => handleQuickHubFocus('__all__')}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                mapHubFocus === '__all__' ? 'bg-[#0F2041] text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Sudan
            </button>
            {hasHubList &&
              customHubs!.map(h => {
                const c = getHubColor(h.id, customHubs);
                const active = mapHubFocus === h.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => handleQuickHubFocus(h.id)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c }} />
                    {h.name.replace(/\s+AO$/i, '')}
                  </button>
                );
              })}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={mapSearch}
              onChange={e => setMapSearch(e.target.value)}
              placeholder="Search state, locality, staff…"
              className="h-7 pl-7 pr-6 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-[11px] text-slate-700 w-40 sm:w-48 focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
            {mapSearch && (
              <button
                type="button"
                onClick={() => setMapSearch('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Right: Clean GIS Action Buttons (Filters, Customize, Drop Pin, Reset, Fullscreen) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowLocalityBoundaries(v => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold border transition-colors ${
              showLocalityBoundaries || cursorInfo.zoom >= 7
                ? 'bg-[#0F2041] text-white border-[#0F2041]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            title="Show individual locality borders inside each state"
            data-testid="btn-odk-map-localities"
          >
            <Layers className="w-3.5 h-3.5" />
            Localities
          </button>

          {(showLocalityBoundaries || cursorInfo.zoom >= 7) && (
            <button
              type="button"
              onClick={() =>
                setLocalityLabelMode(m => (m === 'off' ? 'selected' : m === 'selected' ? 'all' : 'off'))
              }
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold border transition-colors ${
                localityLabelMode !== 'off'
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
              title="Control locality names on map: Off (State names only) → 1 State Only → All Visible"
              data-testid="btn-odk-map-locality-names"
            >
              {localityLabelMode === 'off' ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              Names: {localityLabelMode === 'off' ? 'States Only' : localityLabelMode === 'selected' ? '1 State' : 'All Locs'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setFiltersOpen(v => !v);
              if (!filtersOpen) {
                setCustomizeOpen(false);
                setExportOpen(false);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold border transition-colors ${
              filtersOpen || activeFilterChips.length > 0
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            data-testid="btn-odk-map-filters"
          >
            <Filter className="w-3.5 h-3.5" />
            Filters
            {activeFilterChips.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-white/25 text-white text-[10px] font-bold">
                {activeFilterChips.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setCustomizeOpen(v => !v);
              if (!customizeOpen) {
                setFiltersOpen(false);
                setExportOpen(false);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold border transition-colors ${
              customizeOpen
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            data-testid="btn-odk-map-customize"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Customize
          </button>

          <button
            type="button"
            onClick={() => {
              setDropPinMode(v => !v);
              setMeasureMode(false);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold border transition-colors ${
              dropPinMode
                ? 'bg-amber-500 text-slate-950 border-amber-500 animate-pulse'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            title="Click anywhere on the map to add a custom operational marker"
          >
            <MapPinPlus className="w-3.5 h-3.5" />
            {dropPinMode ? 'Click Map…' : 'Add Pin'}
          </button>

          <button
            type="button"
            onClick={() => {
              setMeasureMode(v => {
                if (v) setMeasurePoints([]);
                return !v;
              });
              setDropPinMode(false);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold border transition-colors ${
              measureMode
                ? 'bg-sky-600 text-white border-sky-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            title="Measure distance and estimated 4x4 drive time between points"
          >
            <Ruler className="w-3.5 h-3.5" />
            Measure
          </button>

          <button
            type="button"
            onClick={() => {
              setExportOpen(v => !v);
              if (!exportOpen) {
                setFiltersOpen(false);
                setCustomizeOpen(false);
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold border transition-colors ${
              exportOpen
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            title="Export High-Res PNG Picture, Executive PDF, or GeoJSON"
            data-testid="btn-odk-map-export"
          >
            {exportingMapFormat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
            Export Map
          </button>

          <button
            type="button"
            onClick={() => setCameraCmd(prev => ({ type: 'sudan', nonce: prev.nonce + 1 }))}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            title="Reset zoom to Sudan"
          >
            <Navigation className="w-3.5 h-3.5" />
          </button>

          {markerPoints.length > 0 && (
            <button
              type="button"
              onClick={() => setCameraCmd(prev => ({ type: 'fit_pins', nonce: prev.nonce + 1 }))}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
              title="Zoom to active personnel pins"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          )}

          {!isFs && (
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold bg-[#0F2041] text-white hover:bg-[#1D3461]"
              title="Open Full-Screen GIS Command Center"
              data-testid="btn-odk-map-fullscreen"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Full Screen
            </button>
          )}
        </div>
      </div>

      {/* Active Filter Chips Strip (Only renders when filters are active — keeps map clean by default!) */}
      {activeFilterChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5 bg-teal-50/70 border-b border-teal-100 text-[11px] shrink-0">
          <span className="font-semibold text-teal-800 mr-1">Active Filters:</span>
          {activeFilterChips.map(chip => (
            <span
              key={chip.id}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-teal-200 text-teal-900 font-medium shadow-2xs"
            >
              {chip.label}
              <button type="button" onClick={chip.clear} className="text-teal-500 hover:text-rose-600">
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={clearAllMapFilters}
            className="ml-auto text-[11px] font-semibold text-rose-600 hover:underline"
          >
            Clear all
          </button>
        </div>
      )}

      {/* Drop-Pin Mode Instruction Strip */}
      {dropPinMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-950 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <MapPinPlus className="w-3.5 h-3.5 text-amber-600" />
            <span className="font-semibold">Click anywhere on the map to drop a pin:</span>
            <select
              value={pinCategory}
              onChange={e => setPinCategory(e.target.value as CustomMapPin['category'])}
              className="h-6 px-2 rounded border border-amber-300 bg-white text-[11px] font-medium"
            >
              <option value="priority">Priority Target</option>
              <option value="office">Field Office</option>
              <option value="alert">Access Alert</option>
              <option value="note">Ops Note</option>
            </select>
            <select
              value={pinDraftRadiusKm}
              onChange={e => setPinDraftRadiusKm(Number(e.target.value))}
              className="h-6 px-2 rounded border border-amber-300 bg-white text-[11px] font-medium"
              title="Optional coverage or exclusion buffer circle"
            >
              <option value={0}>No Buffer Ring</option>
              <option value={25}>25 km Buffer</option>
              <option value={50}>50 km Buffer</option>
              <option value={100}>100 km Buffer</option>
            </select>
            <input
              type="text"
              value={pinDraftLabel}
              onChange={e => setPinDraftLabel(e.target.value)}
              placeholder="Optional pin label…"
              className="h-6 px-2 rounded border border-amber-300 bg-white text-[11px] w-40"
            />
          </div>
          <button
            type="button"
            onClick={() => setDropPinMode(false)}
            className="text-[11px] font-semibold text-amber-800 hover:underline"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Distance Measurement Live Strip */}
      {measureMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-sky-50 border-b border-sky-200 text-xs text-sky-950 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <Ruler className="w-3.5 h-3.5 text-sky-600" />
            <span className="font-semibold">
              {measurePoints.length === 0
                ? 'Click 2 or more points on the map to measure distance:'
                : `${measurePoints.length} points · ${totalMeasuredKm.toFixed(1)} km (${(totalMeasuredKm * 0.621371).toFixed(1)} mi)`}
            </span>
            {measurePoints.length >= 2 && (
              <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-semibold text-[11px]">
                Est. 4×4 drive: ~{Math.max(0.5, totalMeasuredKm / 55).toFixed(1)} hrs
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {measurePoints.length > 0 && (
              <button
                type="button"
                onClick={() => setMeasurePoints([])}
                className="text-[11px] font-semibold text-sky-700 hover:underline"
              >
                Clear line
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMeasureMode(false);
                setMeasurePoints([]);
              }}
              className="text-[11px] font-semibold text-rose-600 hover:underline"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Map Viewport + Floating GIS Panels + Optional Fullscreen Inspector Drawer */}
      <div className={isFs ? 'relative flex-1 flex min-h-0' : 'relative flex h-[600px] w-full'}>
        <div className={`relative flex-1 min-w-0 h-full ${dropPinMode || measureMode ? 'cursor-crosshair' : ''}`}>
          <MapContainer
            key={isFs ? 'odk-map-fs' : 'odk-map-inline'}
            center={[15.55, 30.2]}
            zoom={isFs ? 6 : 5}
            minZoom={4}
            maxZoom={18}
            scrollWheelZoom
            style={{ width: '100%', height: '100%' }}
            className="z-0"
          >
            <MapController
              command={cameraCmd}
              points={markerPoints}
              fullscreen={isFs}
              drawerOpen={fsDrawerOpen}
              dropPinMode={dropPinMode}
              measureMode={measureMode}
              onMapClickForPin={handleMapClickForPin}
              onMapClickForMeasure={handleMapClickForMeasure}
              onCursorMove={(lat, lng, zoom) => setCursorInfo({ lat, lng, zoom })}
            />

            {/* Auto-switch Light Gray to Detailed Streets at zoom >= 8 so zooming in ALWAYS shows roads, towns & neighborhoods */}
            <TileLayer
              key={`base-${basemap}-${isZoomedIn && basemap === 'light' ? 'hd' : 'std'}`}
              attribution={activeBasemap.attribution}
              url={isZoomedIn && basemap === 'light' ? BASEMAPS.streets.url : activeBasemap.url}
              maxZoom={isZoomedIn && basemap === 'light' ? BASEMAPS.streets.maxZoom : activeBasemap.maxZoom}
            />

            {/* Optional Hybrid Reference Place Labels + Roads on Satellite / Light / Dark */}
            {(basemap === 'satellite' || basemap === 'light' || basemap === 'dark') && showSatLabels && !(isZoomedIn && basemap === 'light') && (
              <TileLayer
                key={`labels-${basemap}`}
                url={ESRI_REFERENCE_LABELS_URL}
                maxZoom={16}
                opacity={basemap === 'satellite' ? 0.92 : 0.7}
              />
            )}
            {basemap === 'satellite' && showSatLabels && isZoomedIn && (
              <TileLayer
                key="sat-roads"
                url={ESRI_TRANSPORT_OVERLAY_URL}
                maxZoom={18}
                opacity={0.75}
              />
            )}

            {/* REAL Official Sudan Admin-1 State Boundaries */}
            {showBoundaries && (
              <GeoJSON
                key={`real-sudan-${hubsSignature}-${colorMode}-${selectedStateId ?? 'none'}-${mapHubFocus}-${mapStatusFilter}-${hideZeroStates}-${fillOpacityPct}-${borderWidth}-${borderDashed}-${basemap}-${isZoomedIn}-${filteredRecords.length}`}
                data={sudanRealStateBoundaries as any}
                style={geoStyle as any}
                onEachFeature={(feature, layer) => {
                  const id = feature.properties?.id as string | undefined;
                  const summary = id ? stateMap.get(id) : undefined;
                  if (!summary) return;
                  const count = filteredRecordCountByState.counts.get(summary.stateId) ?? 0;
                  const ready = filteredRecordCountByState.readyCounts.get(summary.stateId) ?? 0;
                  const readyPct = count > 0 ? Math.round((ready / count) * 100) : 0;

                  layer.bindTooltip(
                    `<div style="font-family:system-ui,sans-serif;font-size:11.5px;line-height:1.45;min-width:165px;">
                      <div style="font-weight:800;color:#0F2041;font-size:12.5px;">${summary.stateName}</div>
                      <div style="color:#0D9488;font-size:10.5px;font-weight:600;margin-bottom:4px;">${summary.hubName}</div>
                      <div style="display:flex;justify-content:space-between;gap:12px;"><span>Active Staff:</span><strong>${count}</strong></div>
                      <div style="display:flex;justify-content:space-between;gap:12px;"><span>Ready to Deploy:</span><strong>${readyPct}%</strong></div>
                      <div style="display:flex;justify-content:space-between;gap:12px;"><span>Target:</span><strong>${summary.targetTotal}</strong></div>
                      <div style="display:flex;justify-content:space-between;gap:12px;color:#E11D48;"><span>0-Staff Localities:</span><strong>${summary.criticalGapLocalities}/${summary.localities.length}</strong></div>
                    </div>`,
                    { sticky: true, direction: 'top', opacity: 0.96 },
                  );

                  layer.on({
                    mouseover: () => {
                      if ((layer as any).setStyle) {
                        (layer as any).setStyle({ weight: 2.6, fillOpacity: Math.min(0.68, fillOpacityPct / 100 + 0.16) });
                      }
                    },
                    mouseout: () => {
                      if ((layer as any).setStyle) {
                        (layer as any).setStyle(geoStyle(feature as any));
                      }
                    },
                    click: () => {
                      if (dropPinMode) return;
                      onSelectState(summary.stateId);
                      setShowLocalityBoundaries(true);
                      const bounds = typeof (layer as any).getBounds === 'function' ? (layer as any).getBounds() : null;
                      if (bounds && (layer as any)._map) {
                        (layer as any)._map.fitBounds(bounds, { padding: [36, 36], maxZoom: 10, animate: true });
                      } else {
                        setCameraCmd(prev => ({ type: 'state', stateId: summary.stateId, nonce: prev.nonce + 1 }));
                      }
                    },
                  });
                }}
              />
            )}

            {/* Optional Coverage Density & Gap Pulse Rings */}
            {showDensityRings &&
              visibleStates.map(st => {
                const center = STATE_CENTERS[st.stateId];
                if (!center) return null;
                const count = filteredRecordCountByState.counts.get(st.stateId) ?? 0;
                const color = getStateColor(st.stateId);
                const radius = count > 0 ? Math.min(34, 12 + Math.sqrt(count) * 7) : 10;
                return (
                  <CircleMarker
                    key={`ring-${st.stateId}`}
                    center={center}
                    radius={radius}
                    pathOptions={{
                      color: count > 0 ? color : '#E11D48',
                      weight: count > 0 ? 2 : 1.3,
                      fillColor: count > 0 ? color : '#FDA4AF',
                      fillOpacity: count > 0 ? 0.24 : 0.14,
                      dashArray: count === 0 ? '4 4' : undefined,
                    }}
                    eventHandlers={{
                      click: () => {
                        if (dropPinMode) return;
                        onSelectState(st.stateId);
                        setCameraCmd(prev => ({ type: 'state', stateId: st.stateId, nonce: prev.nonce + 1 }));
                      },
                    }}
                  />
                );
              })}

            {/* State Name & Count Labels (Pills / Minimal / Off) */}
            {labelStyle !== 'off' &&
              visibleStates.map(st => {
                const center = STATE_CENTERS[st.stateId];
                if (!center) return null;
                const count = filteredRecordCountByState.counts.get(st.stateId) ?? 0;
                const color = getStateColor(st.stateId);
                return (
                  <Marker
                    key={`lbl-${st.stateId}-${labelStyle}-${count}-${selectedStateId === st.stateId}-${colorMode}-${isDarkMap}`}
                    position={center}
                    zIndexOffset={500}
                    icon={createStateLabelIcon(st.stateName, count, color, selectedStateId === st.stateId, labelStyle, isDarkMap)}
                    eventHandlers={{
                      click: () => {
                        if (dropPinMode) return;
                        onSelectState(st.stateId);
                        setCameraCmd(prev => ({ type: 'state', stateId: st.stateId, nonce: prev.nonce + 1 }));
                      },
                    }}
                  />
                );
              })}

            {/* Personnel GPS Pins */}
            {showPins &&
              markerPoints.map(pt => {
                const pinColor =
                  colorMode === 'role'
                    ? ROLE_COLORS[pt.roleKey]
                    : colorMode === 'readiness'
                    ? pt.readiness?.isReady
                      ? '#059669'
                      : '#D97706'
                    : getHubColor(pt.record.resolvedHubId, customHubs);
                return (
                  <Marker
                    key={`pin-${pt.record.id}-${colorMode}`}
                    position={[pt.lat, pt.lng]}
                    icon={createPinIcon(pinColor, pt.isExactGps, pt.readiness?.isReady)}
                  >
                    <Popup>
                      <div className="text-xs space-y-1.5 min-w-[200px]">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-bold text-slate-900 leading-tight">{pt.record.full_name ?? 'Unnamed Staff'}</p>
                          {pt.readiness && (
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
                                pt.readiness.isReady ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {pt.readiness.isReady ? 'Ready' : `${pt.readiness.readinessScore}%`}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-600">
                          {pt.record.resolvedHubName} · {pt.record.resolvedStateName}
                        </p>
                        <p className="text-slate-500">
                          Locality: <strong className="text-slate-700">{pt.record.resolvedLocalityName}</strong>
                        </p>
                        {pt.record.role && (
                          <p className="text-slate-500">
                            Role: <strong className="text-slate-700">{pt.record.role}</strong>
                          </p>
                        )}
                        <p className="text-[10px] text-slate-400">
                          {pt.isExactGps ? `Exact GPS (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})` : 'Mapped to state centroid'}
                        </p>
                        {onInspectRecord && (
                          <button
                            type="button"
                            onClick={() => onInspectRecord(pt.record)}
                            className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0F2041] text-white text-[11px] font-semibold hover:bg-[#1D3461]"
                          >
                            View Full ODK Profile →
                          </button>
                        )}
                      </div>
                    </Popup>
                  </Marker>
                );
              })}

            {/* REAL Official Sudan Admin-2 Locality Boundaries (189 Localities — customizable for Selected State, Active AO, or Full Sudan) */}
            {(showLocalityBoundaries || cursorInfo.zoom >= 7) && (
              <GeoJSON
                key={`adm2-localities-${hubsSignature}-${showLocalityBoundaries}-${localityBorderScope}-${localityBorderColor}-${localityBorderWidth}-${localityBorderDashed}-${selectedStateId ?? 'none'}-${cursorInfo.zoom >= 8}-${filteredRecords.length}-${mapHubFocus}`}
                data={sudanLocalityBoundaries as any}
                style={(feature: any) => {
                  const name = String(feature?.properties?.name ?? '');
                  const parentStateId = String(feature?.properties?.stateId ?? '');
                  const isInSelectedState = selectedStateId ? parentStateId === selectedStateId : false;
                  const isInVisibleState = visibleStateIds.has(parentStateId);
                  const shouldShow =
                    localityBorderScope === 'all'
                      ? true
                      : localityBorderScope === 'selected' && selectedStateId
                      ? isInSelectedState
                      : isInVisibleState;
                  if (!shouldShow) {
                    return { color: 'transparent', weight: 0, fillOpacity: 0 };
                  }
                  const loc = matchLocalityFeature(name, parentStateId);
                  const statusColor = loc ? STATUS_COLORS[loc.status] : '#64748B';
                  const hasStaff = (loc?.actualTotal ?? 0) > 0;
                  return {
                    color: hasStaff ? '#047857' : localityBorderColor,
                    weight: hasStaff ? Math.max(localityBorderWidth + 0.5, 2.5) : localityBorderWidth,
                    opacity: isInSelectedState || hasStaff || localityBorderScope === 'all' ? 0.95 : 0.8,
                    dashArray: localityBorderDashed ? '6 4' : undefined,
                    fillColor: statusColor,
                    fillOpacity: cursorInfo.zoom >= 9
                      ? hasStaff ? 0.16 : 0.04
                      : hasStaff
                      ? 0.28
                      : isInSelectedState
                      ? 0.1
                      : 0.03,
                  };
                }}
                onEachFeature={(feature: any, layer: any) => {
                  const name = String(feature?.properties?.name ?? 'Locality');
                  const parentStateId = String(feature?.properties?.stateId ?? '');
                  const loc = matchLocalityFeature(name, parentStateId);
                  layer.bindTooltip(
                    `<div style="font-family:system-ui,sans-serif;font-size:11px;line-height:1.4;">
                      <div style="font-weight:800;color:#0F2041;">${loc?.localityName ?? name}</div>
                      ${
                        loc
                          ? `<div style="color:#64748B;font-size:10px;">${loc.stateName} · ${loc.hubName}</div>
                             <div>Active Staff: <strong>${loc.actualTotal}</strong>${loc.targetTotal > 0 ? ` / ${loc.targetTotal}` : ''}</div>
                             <div style="color:${STATUS_COLORS[loc.status]};font-weight:700;">${
                               loc.status === 'covered' ? 'Covered' : loc.status === 'understaffed' ? `Understaffed (-${loc.shortfall})` : 'Critical Gap (0 Staff)'
                             }</div>`
                          : '<div style="color:#64748B;font-size:10px;">Admin-2 Locality Boundary</div>'
                      }
                    </div>`,
                    { sticky: true, direction: 'top', opacity: 0.96 },
                  );
                  if (loc && onInspectLocality) {
                    layer.on({
                      click: () => {
                        if (dropPinMode || measureMode) return;
                        onInspectLocality(loc);
                      },
                    });
                  }
                }}
              />
            )}

            {/* Locality Name & Staff Count Badges (Off = State names only | 1 State | All Visible) */}
            {(showLocalityBoundaries || cursorInfo.zoom >= 7) &&
              localityLabelMode !== 'off' &&
              labelStyle !== 'off' &&
              sudanLocalityBoundaries.features
                .filter((f: any) => {
                  const stId = String(f.properties?.stateId ?? '');
                  if (localityLabelMode === 'selected') {
                    return Boolean(selectedStateId && stId === selectedStateId);
                  }
                  if (localityBorderScope === 'selected' && selectedStateId) return stId === selectedStateId;
                  if (localityBorderScope === 'filtered' && !visibleStateIds.has(stId)) return false;
                  return true;
                })
                .map((f: any) => {
                  const center = f.properties?.center as [number, number] | undefined;
                  if (!center) return null;
                  const parentStateId = String(f.properties?.stateId ?? '');
                  const rawName = String(f.properties?.name ?? '');
                  const loc = matchLocalityFeature(rawName, parentStateId);
                  const displayName = loc?.localityName ?? rawName;
                  const count = loc?.actualTotal ?? 0;
                  return (
                    <Marker
                      key={`loc-lbl-${f.properties.id}-${count}-${isDarkMap}`}
                      position={center}
                      icon={createLocalityLabelIcon(displayName, count, loc?.status ?? null, isDarkMap)}
                      eventHandlers={{
                        click: () => {
                          if (dropPinMode || measureMode) return;
                          if (loc && onInspectLocality) onInspectLocality(loc);
                        },
                      }}
                    />
                  );
                })}

            {/* Area Office Command Lines Layer (Hub HQ -> Assigned States) */}
            {showAoLinks &&
              visibleStates.map(st => {
                const targetCenter = STATE_CENTERS[st.stateId];
                const hqCenter = AO_HQ_COORDS[st.hubId] ?? STATE_CENTERS[customHubs?.find(h => h.id === st.hubId)?.states?.[0] ?? ''];
                if (!targetCenter || !hqCenter) return null;
                if (Math.abs(targetCenter[0] - hqCenter[0]) < 0.05 && Math.abs(targetCenter[1] - hqCenter[1]) < 0.05) return null;
                const count = filteredRecordCountByState.counts.get(st.stateId) ?? 0;
                const color = getHubColor(st.hubId, customHubs);
                return (
                  <Polyline
                    key={`ao-link-${st.hubId}-${st.stateId}`}
                    positions={[hqCenter, targetCenter]}
                    pathOptions={{
                      color,
                      weight: count > 0 ? 2.4 : 1.2,
                      opacity: count > 0 ? 0.85 : 0.35,
                      dashArray: count > 0 ? undefined : '5 6',
                    }}
                  />
                );
              })}

            {/* Interactive Distance Measurement Polyline & Vertex Dots */}
            {measurePoints.length >= 2 && (
              <Polyline
                positions={measurePoints}
                pathOptions={{ color: '#0284C7', weight: 3, dashArray: '8 6', opacity: 0.95 }}
              />
            )}
            {measurePoints.map((pt, idx) => (
              <CircleMarker
                key={`meas-${idx}`}
                center={pt}
                radius={5}
                pathOptions={{ color: '#FFFFFF', weight: 2, fillColor: '#0284C7', fillOpacity: 1 }}
              >
                <Tooltip direction="top" offset={[0, -6]} permanent={idx === measurePoints.length - 1 && measurePoints.length >= 2}>
                  <span className="text-[10.5px] font-bold">
                    {idx === 0
                      ? 'Start'
                      : idx === measurePoints.length - 1
                      ? `${totalMeasuredKm.toFixed(1)} km`
                      : `Pt ${idx + 1}`}
                  </span>
                </Tooltip>
              </CircleMarker>
            ))}

            {/* Custom Operational User Pins + Optional Buffer Radius Circles */}
            {showCustomPins &&
              customPins.map(pin => (
                <div key={pin.id}>
                  {pin.radiusKm && pin.radiusKm > 0 && (
                    <Circle
                      center={[pin.lat, pin.lng]}
                      radius={pin.radiusKm * 1000}
                      pathOptions={{
                        color: PIN_CATEGORY_META[pin.category].color,
                        weight: 1.8,
                        dashArray: '6 4',
                        fillColor: PIN_CATEGORY_META[pin.category].color,
                        fillOpacity: 0.12,
                      }}
                    />
                  )}
                  <Marker
                    position={[pin.lat, pin.lng]}
                    icon={createCustomPinIcon(pin.category)}
                  >
                    <Tooltip direction="top" offset={[0, -22]}>
                      <span className="text-xs font-semibold">
                        {pin.label}
                        {pin.radiusKm ? ` (${pin.radiusKm} km)` : ''}
                      </span>
                    </Tooltip>
                    <Popup>
                      <div className="text-xs space-y-1.5 min-w-[160px]">
                        <span
                          className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold"
                          style={{ backgroundColor: PIN_CATEGORY_META[pin.category].bg, color: PIN_CATEGORY_META[pin.category].color }}
                        >
                          {PIN_CATEGORY_META[pin.category].label}
                        </span>
                        <p className="font-bold text-slate-900">{pin.label}</p>
                        {pin.radiusKm ? (
                          <p className="text-[11px] text-slate-600">Buffer radius: <strong>{pin.radiusKm} km</strong></p>
                        ) : null}
                        <p className="text-[10px] text-slate-400 font-mono">
                          {pin.lat.toFixed(4)}, {pin.lng.toFixed(4)} · {pin.createdAt}
                        </p>
                        <button
                          type="button"
                          onClick={() => removeCustomPin(pin.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline"
                        >
                          <Trash2 className="w-3 h-3" />Remove Pin
                        </button>
                      </div>
                    </Popup>
                  </Marker>
                </div>
              ))}
          </MapContainer>

          {/* FLOATING ADVANCED FILTERS PANEL (Left Glass Overlay) */}
          {filtersOpen && (
            <div className="absolute top-3 left-3 z-[400] w-72 max-h-[calc(100%-24px)] overflow-y-auto rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md shadow-xl p-3.5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                  <Filter className="w-3.5 h-3.5 text-teal-600" />
                  Map Filters
                </span>
                <div className="flex items-center gap-2">
                  {activeFilterChips.length > 0 && (
                    <button type="button" onClick={clearAllMapFilters} className="text-[11px] font-semibold text-rose-600 hover:underline">
                      Reset
                    </button>
                  )}
                  <button type="button" onClick={() => setFiltersOpen(false)} className="text-slate-400 hover:text-slate-700">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Coverage Health</label>
                  <select
                    value={mapStatusFilter}
                    onChange={e => setMapStatusFilter(e.target.value as any)}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                  >
                    <option value="__all__">All Coverage States</option>
                    <option value="covered">Covered Only</option>
                    <option value="understaffed">Understaffed Only</option>
                    <option value="critical_gap">Critical Gap (0 Staff)</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Role</label>
                    <select
                      value={mapRoleFilter}
                      onChange={e => setMapRoleFilter(e.target.value as any)}
                      className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                    >
                      <option value="__all__">All Roles</option>
                      <option value="supervisor">Supervisors</option>
                      <option value="coordinator">Coordinators</option>
                      <option value="enumerator">Enumerators</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Readiness</label>
                    <select
                      value={mapReadinessFilter}
                      onChange={e => setMapReadinessFilter(e.target.value as any)}
                      className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                    >
                      <option value="__all__">All Staff</option>
                      <option value="ready">Ready to Deploy</option>
                      <option value="pending">Pending Only</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Gender</label>
                    <select
                      value={mapGenderFilter}
                      onChange={e => setMapGenderFilter(e.target.value as any)}
                      className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                    >
                      <option value="__all__">All Genders</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">GPS Precision</label>
                    <select
                      value={mapGpsFilter}
                      onChange={e => setMapGpsFilter(e.target.value as any)}
                      className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                    >
                      <option value="__all__">All Locations</option>
                      <option value="exact">Exact GPS Only</option>
                      <option value="centroid">Centroid Only</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Mobility &amp; Compliance</label>
                  <select
                    value={mapSpecialFilter}
                    onChange={e => setMapSpecialFilter(e.target.value as any)}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                  >
                    <option value="__all__">No Special Filter</option>
                    <option value="surge">Surge / Multi-Locality Staff</option>
                    <option value="wfp_id">Has WFP Registration ID</option>
                    <option value="proxy_bank">Proxy Bank Account Flagged</option>
                  </select>
                </div>

                <label className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 cursor-pointer">
                  <span className="font-medium text-slate-700">Hide 0-Staff States</span>
                  <input
                    type="checkbox"
                    checked={hideZeroStates}
                    onChange={e => setHideZeroStates(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                </label>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                <span>Matching staff: <strong className="text-slate-900">{filteredRecords.length}</strong></span>
                <span>States: <strong className="text-slate-900">{visibleStates.length}</strong></span>
              </div>
            </div>
          )}

          {/* FLOATING GIS CUSTOMIZATION & LAYERS PANEL (Right Glass Overlay) */}
          {customizeOpen && (
            <div className="absolute top-3 right-3 z-[400] w-76 max-h-[calc(100%-24px)] overflow-y-auto rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md shadow-xl p-3.5 space-y-3.5 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
                  Customize Map &amp; Layers
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={resetVisualStyle}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-900"
                    title="Reset style defaults"
                  >
                    <RotateCcw className="w-3 h-3" />Reset
                  </button>
                  <button type="button" onClick={() => setCustomizeOpen(false)} className="text-slate-400 hover:text-slate-700">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* One-Click Pro Map Presets */}
              <div>
                <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  <Sparkles className="w-3 h-3 text-amber-500" />
                  Quick Presets
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    { id: 'executive', label: 'Executive Light' },
                    { id: 'gaps', label: 'Gap Hunt' },
                    { id: 'dark_ops', label: 'Dark Command' },
                    { id: 'satellite', label: 'Field Satellite' },
                  ] as const).map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p.id)}
                      className="px-2 py-1.5 rounded-lg border border-slate-200 bg-gradient-to-b from-white to-slate-50 hover:from-teal-50 hover:to-teal-50/50 hover:border-teal-300 text-[11px] font-semibold text-slate-800 text-left transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Basemap Selector */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Basemap Style</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    { id: 'light', label: 'Light', icon: Globe2 },
                    { id: 'streets', label: 'Streets', icon: MapIcon },
                    { id: 'topo', label: 'Terrain', icon: Mountain },
                    { id: 'dark', label: 'Dark Ops', icon: Moon },
                    { id: 'satellite', label: 'Satellite', icon: Satellite },
                  ] as const).map(bm => {
                    const Icon = bm.icon;
                    const active = basemap === bm.id;
                    return (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => setBasemap(bm.id)}
                        className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                          active
                            ? 'bg-[#0F2041] text-white border-[#0F2041]'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        {bm.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Choropleth Color Metric */}
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Color States By</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    { id: 'hub', label: 'Area Office' },
                    { id: 'status', label: 'Coverage Health' },
                    { id: 'readiness', label: 'Readiness %' },
                    { id: 'density', label: 'Staff Density' },
                    { id: 'role', label: 'Dominant Role' },
                  ] as const).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setColorMode(opt.id)}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold text-left transition-colors ${
                        colorMode === opt.id
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Layer Add / Remove Switches */}
              <div className="space-y-2 border-t border-slate-100 pt-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Add / Remove Layers</p>
                {[
                  { label: 'Real State Boundaries (18)', checked: showBoundaries, toggle: () => setShowBoundaries(v => !v) },
                  { label: 'Locality Borders (189 · Auto Z7+)', checked: showLocalityBoundaries, toggle: () => setShowLocalityBoundaries(v => !v) },
                  { label: 'Personnel GPS Pins', checked: showPins, toggle: () => setShowPins(v => !v) },
                  { label: 'Coverage Pulse Rings', checked: showDensityRings, toggle: () => setShowDensityRings(v => !v) },
                  { label: 'AO Command Lines', checked: showAoLinks, toggle: () => setShowAoLinks(v => !v) },
                  { label: 'Map Place Labels', checked: showSatLabels, toggle: () => setShowSatLabels(v => !v) },
                  { label: `Custom Ops Pins (${customPins.length})`, checked: showCustomPins, toggle: () => setShowCustomPins(v => !v) },
                ].map(item => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.toggle}
                    className="w-full flex items-center justify-between px-2 py-1 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    <span className="font-medium text-slate-700">{item.label}</span>
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        item.checked ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {item.checked ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      {item.checked ? 'ON' : 'OFF'}
                    </span>
                  </button>
                ))}

                {/* Locality Name Labels Mode — right at top of Layers so user never has to hunt */}
                <div className="pt-1.5">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10.5px] font-semibold text-slate-600">Locality Names on Map</span>
                    <span className="text-[10px] text-slate-400">
                      {localityLabelMode === 'off' ? 'States only' : localityLabelMode === 'selected' ? 'Selected state' : 'All visible'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {([
                      { id: 'off', label: 'Off (States)' },
                      { id: 'selected', label: '1 State' },
                      { id: 'all', label: 'All Locs' },
                    ] as const).map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setLocalityLabelMode(opt.id);
                          if (opt.id !== 'off') setShowLocalityBoundaries(true);
                        }}
                        className={`px-1.5 py-1 rounded-md border text-[10.5px] font-semibold transition-colors ${
                          localityLabelMode === opt.id
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Opacity & State Label Style */}
              <div className="space-y-2.5 border-t border-slate-100 pt-2.5">
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="font-semibold text-slate-600">Boundary Fill Opacity</span>
                    <span className="font-mono font-bold text-slate-900">{fillOpacityPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={70}
                    step={5}
                    value={fillOpacityPct}
                    onChange={e => setFillOpacityPct(Number(e.target.value))}
                    className="w-full accent-teal-600"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="font-semibold text-slate-600">State Border Thickness</span>
                    <span className="font-mono font-bold text-slate-900">{borderWidth.toFixed(1)}px</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0.5}
                      max={3.5}
                      step={0.3}
                      value={borderWidth}
                      onChange={e => setBorderWidth(Number(e.target.value))}
                      className="flex-1 accent-indigo-600"
                    />
                    <button
                      type="button"
                      onClick={() => setBorderDashed(v => !v)}
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                        borderDashed
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {borderDashed ? 'Dashed' : 'Solid'}
                    </button>
                  </div>
                </div>

                {/* Locality Border Customization (One State / Active AO / Full Sudan) */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Locality Borders Style</p>
                    <button
                      type="button"
                      onClick={() =>
                        setLocalityLabelMode(m => (m === 'off' ? 'selected' : m === 'selected' ? 'all' : 'off'))
                      }
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        localityLabelMode !== 'off' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      Names: {localityLabelMode === 'off' ? 'Off' : localityLabelMode === 'selected' ? '1 State' : 'All'}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    {([
                      { id: 'selected', label: '1 State' },
                      { id: 'filtered', label: 'Active AO' },
                      { id: 'all', label: 'All Sudan' },
                    ] as const).map(sc => (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => {
                          setLocalityBorderScope(sc.id);
                          setShowLocalityBoundaries(true);
                        }}
                        className={`px-1.5 py-1 rounded-md border text-[10.5px] font-semibold ${
                          localityBorderScope === sc.id
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {sc.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-600">Color</span>
                    <div className="flex items-center gap-1.5">
                      {[
                        { hex: '#0F2041', name: 'Deep Navy' },
                        { hex: '#FFFFFF', name: 'Crisp White' },
                        { hex: '#0D9488', name: 'Teal' },
                        { hex: '#D97706', name: 'Amber' },
                        { hex: '#E11D48', name: 'Crimson' },
                      ].map(c => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => {
                            setLocalityBorderColor(c.hex);
                            setShowLocalityBoundaries(true);
                          }}
                          title={c.name}
                          className={`w-5 h-5 rounded-full border-2 transition-transform ${
                            localityBorderColor === c.hex ? 'scale-110 ring-2 ring-offset-1 ring-teal-600 border-slate-900' : 'border-slate-300'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[10.5px] font-semibold text-slate-600 w-10">{localityBorderWidth.toFixed(1)}px</span>
                    <input
                      type="range"
                      min={1.0}
                      max={4.0}
                      step={0.3}
                      value={localityBorderWidth}
                      onChange={e => {
                        setLocalityBorderWidth(Number(e.target.value));
                        setShowLocalityBoundaries(true);
                      }}
                      className="flex-1 accent-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setLocalityBorderDashed(v => !v);
                        setShowLocalityBoundaries(true);
                      }}
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                        localityBorderDashed
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {localityBorderDashed ? 'Dashed' : 'Solid'}
                    </button>
                  </div>
                </div>

                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">State Label Style</p>
                  <div className="grid grid-cols-3 gap-1">
                    {([
                      { id: 'pills', label: 'Badges' },
                      { id: 'minimal', label: 'Clean Text' },
                      { id: 'off', label: 'Hidden' },
                    ] as const).map(st => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setLabelStyle(st.id)}
                        className={`px-2 py-1 rounded-md border text-[11px] font-semibold ${
                          labelStyle === st.id
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Saved Map Views / Bookmarks */}
                <div className="pt-2 border-t border-slate-100 space-y-2">
                  <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <Bookmark className="w-3 h-3 text-teal-600" />
                    Saved Map Views
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={savedViewDraftName}
                      onChange={e => setSavedViewDraftName(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleSaveCurrentView()}
                      placeholder="Name this view…"
                      className="flex-1 h-7 px-2 rounded-md border border-slate-200 bg-white text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={handleSaveCurrentView}
                      className="px-2.5 h-7 rounded-md bg-[#0F2041] hover:bg-[#1D3461] text-white text-[11px] font-semibold shrink-0"
                    >
                      Save
                    </button>
                  </div>
                  {savedViews.length > 0 && (
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {savedViews.map(v => (
                        <div
                          key={v.id}
                          className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-md bg-slate-50 border border-slate-200/80"
                        >
                          <button
                            type="button"
                            onClick={() => handleLoadSavedView(v)}
                            className="text-[11px] font-semibold text-slate-800 hover:text-teal-700 truncate text-left flex-1"
                            title={`Load "${v.name}" (${v.basemap}, Z${v.zoom})`}
                          >
                            {v.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSavedViews(prev => prev.filter(item => item.id !== v.id))}
                            className="text-slate-400 hover:text-rose-600 shrink-0"
                            title="Delete saved view"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-1 border-t border-slate-100 space-y-1.5">
                  <button
                    type="button"
                    onClick={exportMapGeoJson}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-[11px] font-semibold hover:bg-teal-100"
                  >
                    <Download className="w-3.5 h-3.5" />Export Map as GeoJSON (QGIS / GIS)
                  </button>
                  {customPins.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setCustomPins([])}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold hover:bg-rose-100"
                    >
                      <Trash2 className="w-3 h-3" />Clear All Custom Pins ({customPins.length})
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* FLOATING HIGH-RES MAP EXPORT PANEL (Right Glass Overlay) */}
          {exportOpen && (
            <div className="absolute top-3 right-3 z-[410] w-76 rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-md shadow-xl p-3.5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                  <Camera className="w-3.5 h-3.5 text-emerald-600" />
                  High-Res Map Export
                </span>
                <button type="button" onClick={() => setExportOpen(false)} className="text-slate-400 hover:text-slate-700">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Export Scope</p>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setExportScope('current')}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                      exportScope === 'current'
                        ? 'bg-teal-50 border-teal-500 text-teal-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <p className="font-semibold text-[11.5px]">Current Filtered View</p>
                    <p className="text-[10px] text-slate-500">
                      {mapHubFocus !== '__all__'
                        ? customHubs?.find(h => h.id === mapHubFocus)?.name ?? mapHubFocus
                        : `${visibleStates.length} visible states`}{' '}
                      · {filteredRecords.length} staff
                    </p>
                  </button>

                  {selectedState && (
                    <button
                      type="button"
                      onClick={() => setExportScope('selected_state')}
                      className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                        exportScope === 'selected_state'
                          ? 'bg-teal-50 border-teal-500 text-teal-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <p className="font-semibold text-[11.5px]">Selected State Only: {selectedState.stateName}</p>
                      <p className="text-[10px] text-slate-500">
                        Zoomed tight with all {selectedState.localities.length} locality boundaries
                      </p>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setExportScope('all_sudan')}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors ${
                      exportScope === 'all_sudan'
                        ? 'bg-teal-50 border-teal-500 text-teal-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <p className="font-semibold text-[11.5px]">All Sudan (18 States)</p>
                    <p className="text-[10px] text-slate-500">Full national map with current style &amp; layers</p>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  disabled={Boolean(exportingMapFormat)}
                  onClick={() => void handleExportHighResMap('png')}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-lg bg-[#0F2041] hover:bg-[#1D3461] text-white font-semibold text-xs transition-colors disabled:opacity-60"
                  data-testid="btn-odk-map-export-png"
                >
                  {exportingMapFormat === 'png' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5 text-teal-300" />
                  )}
                  Download High-Res PNG (2400×1600)
                </button>
                <button
                  type="button"
                  disabled={Boolean(exportingMapFormat)}
                  onClick={() => void handleExportHighResMap('pdf')}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-lg bg-teal-700 hover:bg-teal-600 text-white font-semibold text-xs transition-colors disabled:opacity-60"
                  data-testid="btn-odk-map-export-pdf"
                >
                  {exportingMapFormat === 'pdf' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-teal-100" />
                  )}
                  Download Executive PDF (Map + Table)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportMapGeoJson();
                    setExportOpen(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-[11px]"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  Export GIS GeoJSON (.geojson)
                </button>
              </div>
              <p className="text-[10px] text-slate-400 leading-snug">
                Includes branded header, live KPI pills, legend, north arrow, scale bar, and crisp vector boundaries.
              </p>
            </div>
          )}

          {/* FLOATING GLASS LEGEND (Bottom-Left) */}
          <div className="pointer-events-none absolute bottom-3 left-3 z-[350] max-w-[80%]">
            <div className="pointer-events-auto inline-flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 rounded-lg bg-white/92 backdrop-blur-md border border-slate-200/90 shadow-md text-[10.5px] text-slate-700">
              {colorMode === 'hub' && hasHubList && (
                <>
                  {customHubs!.map(h => (
                    <span key={h.id} className="inline-flex items-center gap-1 font-semibold">
                      <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: getHubColor(h.id, customHubs) }} />
                      {h.name.replace(/\s+AO$/i, '')}
                    </span>
                  ))}
                </>
              )}
              {colorMode === 'status' && (
                <>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />Covered</span>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-sm bg-amber-600" />Understaffed</span>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-sm bg-rose-600" />Critical Gap (0)</span>
                </>
              )}
              {colorMode === 'readiness' && (
                <>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" />80–100%</span>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-sm bg-teal-600" />50–79%</span>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-sm bg-amber-600" />25–49%</span>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-sm bg-rose-600" />&lt;25%</span>
                </>
              )}
              {colorMode === 'density' && (
                <>
                  <span className="font-semibold text-slate-500">Staff Density:</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-slate-300" />0</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-sky-400" />Low</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-teal-700" />Med</span>
                  <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#0F2041]" />High</span>
                </>
              )}
              {colorMode === 'role' && (
                <>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />Supervisor</span>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-full bg-teal-600" />Coordinator</span>
                  <span className="inline-flex items-center gap-1 font-semibold"><span className="w-2.5 h-2.5 rounded-full bg-blue-600" />Enumerator</span>
                </>
              )}
            </div>
          </div>

          {/* FLOATING COORDINATES & ZOOM HUD (Bottom-Right, above Leaflet attribution) */}
          <div className="pointer-events-none absolute bottom-7 right-3 z-[350] hidden sm:block">
            <div className="px-2.5 py-1 rounded-md bg-slate-900/75 backdrop-blur-sm text-[10px] font-mono text-slate-100 shadow-sm">
              {cursorInfo.lat.toFixed(3)}°N, {cursorInfo.lng.toFixed(3)}°E · Z{cursorInfo.zoom}
            </div>
          </div>
        </div>

        {/* Fullscreen Collapsible Right-Side Live State & Locality Inspector Drawer */}
        {isFs && fsDrawerOpen && (
          <div className="w-80 xl:w-96 bg-white border-l border-slate-200 flex flex-col h-full shrink-0">
            <div className="p-3 border-b border-slate-200 bg-slate-50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Live State Inspector</span>
                <span className="text-[11px] text-slate-500">{visibleStates.length} states</span>
              </div>
              <div className="flex gap-1 overflow-x-auto pb-1">
                {visibleStates.map(st => {
                  const count = filteredRecordCountByState.counts.get(st.stateId) ?? 0;
                  const active = selectedState?.stateId === st.stateId;
                  return (
                    <button
                      key={st.stateId}
                      type="button"
                      onClick={() => {
                        onSelectState(st.stateId);
                        setCameraCmd(prev => ({ type: 'state', stateId: st.stateId, nonce: prev.nonce + 1 }));
                      }}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        active ? 'bg-[#0F2041] text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {st.stateName} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedState ? (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="p-3.5 border-b border-slate-100 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700">{selectedState.hubName}</p>
                      <h3 className="text-base font-bold text-slate-900">{selectedState.stateName}</h3>
                    </div>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-800">
                      {selectedState.coveragePct}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                    <div className="rounded-lg bg-slate-50 border border-slate-200/70 py-1.5">
                      <p className="text-slate-500 text-[10px]">Active</p>
                      <p className="font-bold text-slate-900">{filteredRecordCountByState.counts.get(selectedState.stateId) ?? 0}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200/70 py-1.5">
                      <p className="text-slate-500 text-[10px]">Target</p>
                      <p className="font-bold text-slate-900">{selectedState.targetTotal}</p>
                    </div>
                    <div className="rounded-lg bg-rose-50 border border-rose-200/70 py-1.5">
                      <p className="text-rose-600 text-[10px]">0-Staff</p>
                      <p className="font-bold text-rose-700">
                        {selectedState.criticalGapLocalities}/{selectedState.localities.length}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                  {selectedState.localities.map(loc => (
                    <button
                      key={loc.localityId}
                      type="button"
                      onClick={() => onInspectLocality?.(loc)}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{loc.localityName}</p>
                        <p className="text-[11px] text-slate-500">
                          Active: <strong className="text-slate-700">{loc.actualTotal}</strong>
                          {loc.targetTotal > 0 ? ` / ${loc.targetTotal}` : ''}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                          loc.status === 'covered'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : loc.status === 'understaffed'
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {loc.status === 'covered' ? 'Covered' : loc.status === 'understaffed' ? `Gap -${loc.shortfall}` : '0-Staff'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-slate-400">Select a state on the map to inspect localities.</div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {!fullscreen ? (
        renderMapShell(false)
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center text-xs text-slate-500 space-y-2">
          <Globe2 className="w-6 h-6 text-teal-600 mx-auto" />
          <p className="font-semibold text-slate-700">GIS Command Center is open in Full Screen</p>
          <button
            type="button"
            onClick={() => setFullscreen(false)}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-md bg-[#0F2041] text-white font-semibold"
          >
            <Minimize2 className="w-3.5 h-3.5" />Return to Inline View
          </button>
        </div>
      )}
      {fullscreen && typeof document !== 'undefined' ? createPortal(renderMapShell(true), document.body) : null}
    </>
  );
}
