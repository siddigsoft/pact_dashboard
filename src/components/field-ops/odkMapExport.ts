import { addDemographicsTable } from './odkDemographics';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { sudanRealStateBoundaries } from '@/data/sudanRealBoundaries';
import { sudanLocalityBoundaries } from '@/data/sudanLocalityBoundaries';
import type { StateGapSummary } from './odkFieldTeamUtils';
import type { LabelStyle, LocalityLabelMode, MapBasemap, MapColorMode } from './OdkCoverageMap';

export interface ExportMapPin {
  lat: number;
  lng: number;
  color: string;
  isExactGps: boolean;
  isReady?: boolean;
}

export interface ExportCustomPin {
  lat: number;
  lng: number;
  label: string;
  color: string;
  radiusKm?: number;
}

export interface ExportAoLink {
  from: [number, number];
  to: [number, number];
  color: string;
  active: boolean;
}

export interface ExportLegendItem {
  label: string;
  color: string;
}

export interface OdkMapExportOptions {
  /** People shown on the map, for the gender and experience table in the PDF. */
  people?: { gender?: string | null; pactExperience?: string | null }[];
  title: string;
  scopeLabel: string;
  activeFiltersLabel?: string;
  basemap: MapBasemap;
  basemapUrl: string;
  referenceLabelsUrl?: string;
  isDarkBasemap: boolean;
  colorMode: MapColorMode;
  showBoundaries: boolean;
  showLocalityBoundaries: boolean;
  localityBorderScope: 'selected' | 'filtered' | 'all';
  localityBorderColor: string;
  localityBorderWidth: number;
  localityBorderDashed: boolean;
  localityLabelMode: LocalityLabelMode;
  showPins: boolean;
  showDensityRings: boolean;
  showAoLinks: boolean;
  fillOpacityPct: number;
  borderWidth: number;
  borderDashed: boolean;
  labelStyle: LabelStyle;
  visibleStates: StateGapSummary[];
  selectedStateId: string | null;
  stateCenters: Record<string, [number, number]>;
  getStateColor: (stateId: string) => string;
  getStateCount: (stateId: string) => number;
  pins: ExportMapPin[];
  customPins: ExportCustomPin[];
  aoLinks: ExportAoLink[];
  legendItems: ExportLegendItem[];
  stats: {
    activeStaff: number;
    readyPct: number;
    gapLocalities: number;
    exactGps: number;
  };
}

// Web Mercator helpers
function lonToTileX(lon: number, z: number): number {
  return ((lon + 180) / 360) * Math.pow(2, z);
}
function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z);
}
function mercX(lon: number): number {
  return (lon + 180) / 360;
}
function mercY(lat: number): number {
  const rad = (lat * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function collectGeoBounds(features: Array<{ geometry: { type: string; coordinates: any } }>): {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
} {
  let minLon = 180;
  let maxLon = -180;
  let minLat = 90;
  let maxLat = -90;
  const visit = (coord: any) => {
    if (typeof coord[0] === 'number' && typeof coord[1] === 'number') {
      if (coord[0] < minLon) minLon = coord[0];
      if (coord[0] > maxLon) maxLon = coord[0];
      if (coord[1] < minLat) minLat = coord[1];
      if (coord[1] > maxLat) maxLat = coord[1];
    } else if (Array.isArray(coord)) {
      for (const c of coord) visit(c);
    }
  };
  for (const f of features) visit(f.geometry.coordinates);
  if (minLon > maxLon) return { minLon: 21.6, maxLon: 38.8, minLat: 8.5, maxLat: 22.4 };
  return { minLon, maxLon, minLat, maxLat };
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function traceGeometry(
  ctx: CanvasRenderingContext2D,
  geometry: { type: string; coordinates: any },
  project: (lon: number, lat: number) => [number, number],
) {
  const drawRings = (rings: number[][][]) => {
    for (const ring of rings) {
      if (!ring.length) continue;
      const [sx, sy] = project(ring[0][0], ring[0][1]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < ring.length; i++) {
        const [px, py] = project(ring[i][0], ring[i][1]);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
    }
  };
  ctx.beginPath();
  if (geometry.type === 'Polygon') {
    drawRings(geometry.coordinates);
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates) drawRings(poly);
  }
}

export async function renderHighResMapCanvas(opts: OdkMapExportOptions): Promise<HTMLCanvasElement> {
  const W = 2400;
  const H = 1600;
  const HEADER_H = 128;
  const FOOTER_H = 74;
  const MAP_X = 0;
  const MAP_Y = HEADER_H;
  const MAP_W = W;
  const MAP_H = H - HEADER_H - FOOTER_H;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Background
  ctx.fillStyle = opts.isDarkBasemap ? '#0B1220' : '#F1F5F9';
  ctx.fillRect(0, 0, W, H);

  const visibleIds = new Set(opts.visibleStates.map(s => s.stateId));
  const targetFeatures = sudanRealStateBoundaries.features.filter(f => visibleIds.has(f.properties.id));
  const boundsFeatures = targetFeatures.length > 0 ? targetFeatures : [...sudanRealStateBoundaries.features];
  const rawBounds = collectGeoBounds(boundsFeatures as any);

  // Add comfortable 12% geographic padding around exported AO / State / Sudan
  const lonSpan = Math.max(0.6, rawBounds.maxLon - rawBounds.minLon);
  const latSpan = Math.max(0.6, rawBounds.maxLat - rawBounds.minLat);
  const padLon = lonSpan * 0.14;
  const padLat = latSpan * 0.14;

  const minMX = mercX(rawBounds.minLon - padLon);
  const maxMX = mercX(rawBounds.maxLon + padLon);
  const minMY = mercY(rawBounds.maxLat + padLat);
  const maxMY = mercY(rawBounds.minLat - padLat);

  const spanMX = Math.max(1e-6, maxMX - minMX);
  const spanMY = Math.max(1e-6, maxMY - minMY);
  const scale = Math.min(MAP_W / spanMX, MAP_H / spanMY);

  const centerMX = (minMX + maxMX) / 2;
  const centerMY = (minMY + maxMY) / 2;
  const viewMinMX = centerMX - MAP_W / (2 * scale);
  const viewMaxMX = centerMX + MAP_W / (2 * scale);
  const viewMinMY = centerMY - MAP_H / (2 * scale);
  const viewMaxMY = centerMY + MAP_H / (2 * scale);

  const project = (lon: number, lat: number): [number, number] => {
    const x = MAP_X + (mercX(lon) - viewMinMX) * scale;
    const y = MAP_Y + (mercY(lat) - viewMinMY) * scale;
    return [x, y];
  };

  // Pick crisp tile zoom level for 2400px canvas
  const idealZoom = Math.round(Math.log2(scale / 256));
  const tileZ = Math.max(5, Math.min(11, idealZoom));
  const nTiles = Math.pow(2, tileZ);

  const tileMinX = Math.max(0, Math.floor(viewMinMX * nTiles));
  const tileMaxX = Math.min(nTiles - 1, Math.floor(viewMaxMX * nTiles));
  const tileMinY = Math.max(0, Math.floor(viewMinMY * nTiles));
  const tileMaxY = Math.min(nTiles - 1, Math.floor(viewMaxMY * nTiles));

  // Clip to map area
  ctx.save();
  ctx.beginPath();
  ctx.rect(MAP_X, MAP_Y, MAP_W, MAP_H);
  ctx.clip();

  // 1. Draw high-res Esri basemap tiles (best-effort CORS)
  const tileCount = (tileMaxX - tileMinX + 1) * (tileMaxY - tileMinY + 1);
  if (tileCount <= 80) {
    const buildUrl = (tpl: string, x: number, y: number, z: number) =>
      tpl.replace('{s}', 'a').replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

    const drawTileLayer = async (urlTpl: string, alpha = 1) => {
      const tasks: Array<Promise<{ img: HTMLImageElement | null; tx: number; ty: number }>> = [];
      for (let tx = tileMinX; tx <= tileMaxX; tx++) {
        for (let ty = tileMinY; ty <= tileMaxY; ty++) {
          tasks.push(loadCorsImage(buildUrl(urlTpl, tx, ty, tileZ)).then(img => ({ img, tx, ty })));
        }
      }
      const loaded = await Promise.all(tasks);
      ctx.save();
      ctx.globalAlpha = alpha;
      for (const { img, tx, ty } of loaded) {
        if (!img) continue;
        const x0 = MAP_X + (tx / nTiles - viewMinMX) * scale;
        const y0 = MAP_Y + (ty / nTiles - viewMinMY) * scale;
        const x1 = MAP_X + ((tx + 1) / nTiles - viewMinMX) * scale;
        const y1 = MAP_Y + ((ty + 1) / nTiles - viewMinMY) * scale;
        ctx.drawImage(img, x0, y0, x1 - x0 + 0.8, y1 - y0 + 0.8);
      }
      ctx.restore();
    };

    await drawTileLayer(opts.basemapUrl, 1);
    if (opts.referenceLabelsUrl) {
      await drawTileLayer(opts.referenceLabelsUrl, opts.basemap === 'satellite' ? 0.9 : 0.7);
    }
  }

  // 2. Draw non-visible Sudan states subtly as geographic context
  if (opts.showBoundaries) {
    for (const f of sudanRealStateBoundaries.features) {
      if (visibleIds.has(f.properties.id)) continue;
      ctx.save();
      traceGeometry(ctx, f.geometry as any, project);
      ctx.fillStyle = opts.isDarkBasemap ? 'rgba(15,23,42,0.12)' : 'rgba(148,163,184,0.08)';
      ctx.fill();
      ctx.strokeStyle = opts.isDarkBasemap ? 'rgba(148,163,184,0.35)' : 'rgba(148,163,184,0.55)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Draw visible Admin-1 State Boundaries
    for (const f of targetFeatures) {
      const id = f.properties.id;
      const color = opts.getStateColor(id);
      const count = opts.getStateCount(id);
      const isSelected = id === opts.selectedStateId;
      const baseOp = opts.fillOpacityPct / 100;
      const fillAlpha = isSelected ? Math.min(0.6, baseOp + 0.14) : count > 0 ? Math.min(0.5, baseOp + 0.06) : Math.max(0.08, baseOp * 0.6);

      ctx.save();
      traceGeometry(ctx, f.geometry as any, project);
      ctx.globalAlpha = fillAlpha;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = isSelected ? '#0F2041' : opts.isDarkBasemap ? '#E2E8F0' : color;
      ctx.lineWidth = Math.max(2, opts.borderWidth * 1.8) + (isSelected ? 1.8 : 0);
      if (opts.borderDashed) ctx.setLineDash([10, 7]);
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }
  }

  // 4. Optional Admin-2 Locality Boundaries & Labels (customizable for Selected State, Active AO, or Full Sudan)
  if (opts.showLocalityBoundaries || opts.visibleStates.length <= 2) {
    const locLookup = new Map<string, { name: string; count: number; status: string }>();
    const normLoc = (s: string) =>
      s.toLowerCase().replace(/\b(al|el|as|ar|az|ad|an|at|ash)\b[\s-]*/g, '').replace(/[^a-z0-9]/g, '');
    for (const st of opts.visibleStates) {
      for (const l of st.localities) {
        locLookup.set(`${st.stateId}::${normLoc(l.localityName)}`, { name: l.localityName, count: l.actualTotal, status: l.status });
        locLookup.set(normLoc(l.localityName), { name: l.localityName, count: l.actualTotal, status: l.status });
      }
    }

    const visibleLocFeatures = sudanLocalityBoundaries.features.filter((f: any) => {
      const stId = String(f.properties?.stateId ?? '');
      if (opts.localityBorderScope === 'all') return true;
      if (opts.localityBorderScope === 'selected' && opts.selectedStateId && opts.visibleStates.length > 1) {
        return stId === opts.selectedStateId;
      }
      return visibleIds.has(stId);
    });

    const locLineW = Math.max(1.2, opts.localityBorderWidth * 1.35);
    const isWhiteStroke = opts.localityBorderColor.toUpperCase() === '#FFFFFF';

    ctx.save();
    for (const f of visibleLocFeatures as any[]) {
      const stId = String(f.properties?.stateId ?? '');
      const rawName = String(f.properties?.name ?? '');
      const matched = locLookup.get(`${stId}::${normLoc(rawName)}`) ?? locLookup.get(normLoc(rawName));
      const hasStaff = (matched?.count ?? 0) > 0;

      traceGeometry(ctx, f.geometry, project);
      if (hasStaff) {
        ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
        ctx.fill();
      }
      // Subtle contrast halo underneath so locality borders stay razor-sharp on any basemap or fill
      ctx.save();
      ctx.strokeStyle = isWhiteStroke ? 'rgba(15,23,42,0.35)' : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = locLineW + 1.8;
      ctx.setLineDash([]);
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // Main crisp locality border
      ctx.strokeStyle = hasStaff ? '#047857' : opts.localityBorderColor;
      ctx.lineWidth = hasStaff ? Math.max(locLineW + 0.6, 2.8) : locLineW;
      ctx.setLineDash(opts.localityBorderDashed ? [9, 6] : []);
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();

    // Draw crisp Locality Name + Count labels when enabled (Off = States Only | 1 State | All Visible)
    if (opts.localityLabelMode !== 'off' && opts.labelStyle !== 'off') {
      const labelFeatures =
        opts.localityLabelMode === 'selected' && opts.selectedStateId
          ? visibleLocFeatures.filter((f: any) => String(f.properties?.stateId ?? '') === opts.selectedStateId)
          : opts.localityLabelMode === 'all'
          ? visibleLocFeatures
          : [];
      const compactMode = labelFeatures.length > 35;

      ctx.save();
      ctx.font = compactMode ? '700 11px system-ui, -apple-system, sans-serif' : '700 16px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const f of labelFeatures as any[]) {
        const center = f.properties?.center as [number, number] | undefined;
        if (!center) continue;
        const [lx, ly] = project(center[1], center[0]);
        const stId = String(f.properties?.stateId ?? '');
        const rawName = String(f.properties?.name ?? '');
        const matched = locLookup.get(`${stId}::${normLoc(rawName)}`) ?? locLookup.get(normLoc(rawName));
        const labelText = compactMode ? `${matched?.name ?? rawName}` : `${matched?.name ?? rawName} (${matched?.count ?? 0})`;
        const tw = ctx.measureText(labelText).width;
        const bw = tw + (compactMode ? 10 : 18);
        const bh = compactMode ? 18 : 26;
        drawRoundedRect(ctx, lx - bw / 2, ly - bh / 2, bw, bh, compactMode ? 5 : 7);
        ctx.fillStyle = (matched?.count ?? 0) > 0 ? 'rgba(236,253,245,0.96)' : 'rgba(255,255,255,0.93)';
        ctx.fill();
        ctx.strokeStyle = (matched?.count ?? 0) > 0 ? '#10B981' : '#94A3B8';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = (matched?.count ?? 0) > 0 ? '#065F46' : '#0F172A';
        ctx.fillText(labelText, lx, ly + 0.5);
      }
      ctx.restore();
    }
  }

  // 5. AO Command Lines
  if (opts.showAoLinks) {
    for (const link of opts.aoLinks) {
      const [x1, y1] = project(link.from[1], link.from[0]);
      const [x2, y2] = project(link.to[1], link.to[0]);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = link.color;
      ctx.lineWidth = link.active ? 3.5 : 1.8;
      ctx.globalAlpha = link.active ? 0.85 : 0.35;
      if (!link.active) ctx.setLineDash([8, 8]);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 6. Coverage Pulse Rings
  if (opts.showDensityRings) {
    for (const st of opts.visibleStates) {
      const c = opts.stateCenters[st.stateId];
      if (!c) continue;
      const [cx, cy] = project(c[1], c[0]);
      const count = opts.getStateCount(st.stateId);
      const color = opts.getStateColor(st.stateId);
      const r = count > 0 ? Math.min(64, 24 + Math.sqrt(count) * 14) : 18;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = count > 0 ? color : '#FDA4AF';
      ctx.globalAlpha = count > 0 ? 0.24 : 0.16;
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = count > 0 ? color : '#E11D48';
      ctx.lineWidth = count > 0 ? 3 : 2;
      if (count === 0) ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 7. Personnel GPS Pins
  if (opts.showPins) {
    for (const pin of opts.pins) {
      const [px, py] = project(pin.lng, pin.lat);
      ctx.save();
      if (pin.isExactGps) {
        ctx.beginPath();
        ctx.arc(px, py, 16, 0, Math.PI * 2);
        ctx.fillStyle = pin.color;
        ctx.globalAlpha = 0.26;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.fillStyle = pin.color;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = pin.isReady === true ? '#10B981' : pin.isReady === false ? '#F59E0B' : '#FFFFFF';
      ctx.stroke();
      ctx.restore();
    }
  }

  // 8. Custom Operational Pins + Buffer Circles
  for (const cp of opts.customPins) {
    const [px, py] = project(cp.lng, cp.lat);
    if (cp.radiusKm && cp.radiusKm > 0) {
      const degLat = cp.radiusKm / 111.32;
      const [, py2] = project(cp.lng, cp.lat + degLat);
      const rPx = Math.abs(py - py2);
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, rPx, 0, Math.PI * 2);
      ctx.fillStyle = cp.color;
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = cp.color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 6]);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, 11, 0, Math.PI * 2);
    ctx.fillStyle = cp.color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.font = '700 18px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.strokeText(cp.label, px + 16, py + 6);
    ctx.fillText(cp.label, px + 16, py + 6);
    ctx.restore();
  }

  // 9. State Name & Count Labels
  if (opts.labelStyle !== 'off') {
    for (const st of opts.visibleStates) {
      const c = opts.stateCenters[st.stateId];
      if (!c) continue;
      const [cx, cy] = project(c[1], c[0]);
      const count = opts.getStateCount(st.stateId);
      const color = opts.getStateColor(st.stateId);
      const isSelected = st.stateId === opts.selectedStateId;

      ctx.save();
      if (opts.labelStyle === 'minimal') {
        ctx.font = `700 20px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const txt = count > 0 ? `${st.stateName} (${count})` : st.stateName;
        ctx.lineWidth = 5;
        ctx.strokeStyle = opts.isDarkBasemap ? 'rgba(15,23,42,0.9)' : 'rgba(255,255,255,0.95)';
        ctx.strokeText(txt, cx, cy);
        ctx.fillStyle = opts.isDarkBasemap ? '#F8FAFC' : '#0F172A';
        ctx.fillText(txt, cx, cy);
      } else {
        ctx.font = '700 18px system-ui, -apple-system, sans-serif';
        const nameW = ctx.measureText(st.stateName).width;
        const countStr = String(count);
        const countW = Math.max(24, ctx.measureText(countStr).width + 14);
        const pillW = 24 + nameW + 10 + countW + 12;
        const pillH = 34;
        const x0 = cx - pillW / 2;
        const y0 = cy - pillH / 2;

        drawRoundedRect(ctx, x0, y0, pillW, pillH, 17);
        ctx.fillStyle = isSelected ? '#0F2041' : 'rgba(255,255,255,0.94)';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = isSelected ? '#38BDF8' : count > 0 ? color : '#CBD5E1';
        ctx.stroke();

        // Color dot
        ctx.beginPath();
        ctx.arc(x0 + 15, cy, 5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        // State name
        ctx.fillStyle = isSelected ? '#FFFFFF' : '#0F172A';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(st.stateName, x0 + 26, cy + 1);

        // Count pill
        const bx = x0 + 26 + nameW + 8;
        drawRoundedRect(ctx, bx, y0 + 5, countW, pillH - 10, 12);
        ctx.fillStyle = isSelected ? 'rgba(255,255,255,0.22)' : count > 0 ? color : '#F1F5F9';
        ctx.fill();
        ctx.fillStyle = isSelected || count > 0 ? '#FFFFFF' : '#64748B';
        ctx.textAlign = 'center';
        ctx.font = '800 16px system-ui, -apple-system, sans-serif';
        ctx.fillText(countStr, bx + countW / 2, cy + 1);
      }
      ctx.restore();
    }
  }

  // 10. Cartographic North Arrow (Top-Right of Map)
  ctx.save();
  const naX = W - 70;
  const naY = MAP_Y + 72;
  ctx.beginPath();
  ctx.arc(naX, naY, 34, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#CBD5E1';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(naX, naY - 22);
  ctx.lineTo(naX - 10, naY + 12);
  ctx.lineTo(naX, naY + 4);
  ctx.lineTo(naX + 10, naY + 12);
  ctx.closePath();
  ctx.fillStyle = '#0F2041';
  ctx.fill();
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillStyle = '#0F2041';
  ctx.textAlign = 'center';
  ctx.fillText('N', naX, naY - 26);
  ctx.restore();

  // 11. Graphic Scale Bar (Bottom-Right of Map)
  ctx.save();
  const midLat = (rawBounds.minLat + rawBounds.maxLat) / 2;
  const kmPerDegLon = 111.32 * Math.cos((midLat * Math.PI) / 180);
  const [sx0] = project(rawBounds.minLon, midLat);
  const [sx1] = project(rawBounds.minLon + 1, midLat);
  const pxPerKm = Math.abs(sx1 - sx0) / kmPerDegLon;
  const candidatesKm = [10, 25, 50, 100, 200, 300, 500];
  const chosenKm = candidatesKm.find(k => k * pxPerKm >= 140) ?? 200;
  const barPx = Math.min(340, Math.max(100, chosenKm * pxPerKm));
  const sbX = W - barPx - 48;
  const sbY = MAP_Y + MAP_H - 44;

  drawRoundedRect(ctx, sbX - 18, sbY - 26, barPx + 36, 48, 10);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#0F2041';
  ctx.fillRect(sbX, sbY, barPx / 2, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(sbX + barPx / 2, sbY, barPx / 2, 8);
  ctx.strokeStyle = '#0F2041';
  ctx.lineWidth = 2;
  ctx.strokeRect(sbX, sbY, barPx, 8);

  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'left';
  ctx.fillText('0', sbX, sbY - 8);
  ctx.textAlign = 'right';
  ctx.fillText(`${chosenKm} km`, sbX + barPx, sbY - 8);
  ctx.restore();

  // 12. Floating Legend Card (Bottom-Left of Map)
  if (opts.legendItems.length > 0) {
    ctx.save();
    ctx.font = '700 17px system-ui, sans-serif';
    let lx = 44;
    const ly = MAP_Y + MAP_H - 48;
    const itemWidths = opts.legendItems.map(i => 26 + ctx.measureText(i.label).width + 24);
    const totalW = Math.min(W - 480, itemWidths.reduce((a, b) => a + b, 30));
    drawRoundedRect(ctx, 28, ly - 18, totalW, 50, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    for (const item of opts.legendItems) {
      if (lx > totalW - 40) break;
      ctx.fillStyle = item.color;
      drawRoundedRect(ctx, lx, ly - 2, 18, 18, 4);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.label, lx + 26, ly + 7);
      lx += 26 + ctx.measureText(item.label).width + 24;
    }
    ctx.restore();
  }

  ctx.restore(); // end map clip

  // 13. Executive Header Bar
  const grad = ctx.createLinearGradient(0, 0, W, HEADER_H);
  grad.addColorStop(0, '#0B1730');
  grad.addColorStop(0.55, '#13294B');
  grad.addColorStop(1, '#0F5E59');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, HEADER_H);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(opts.title, 40, 56);

  ctx.fillStyle = '#99F6E4';
  ctx.font = '600 20px system-ui, -apple-system, sans-serif';
  const sub = `${opts.scopeLabel}${opts.activeFiltersLabel ? `  ·  Filters: ${opts.activeFiltersLabel}` : ''}`;
  ctx.fillText(sub, 40, 96);

  // Header Right KPI Pills
  const kpis = [
    { label: 'ACTIVE STAFF', val: String(opts.stats.activeStaff), color: '#5EEAD4' },
    { label: 'READY', val: `${opts.stats.readyPct}%`, color: '#6EE7B7' },
    { label: '0-STAFF GAPS', val: String(opts.stats.gapLocalities), color: '#FDA4AF' },
    { label: 'EXACT GPS', val: String(opts.stats.exactGps), color: '#7DD3FC' },
  ];
  let kx = W - 40;
  for (let i = kpis.length - 1; i >= 0; i--) {
    const k = kpis[i];
    const boxW = 165;
    kx -= boxW;
    drawRoundedRect(ctx, kx, 24, boxW, 80, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(k.label, kx + boxW / 2, 48);

    ctx.fillStyle = k.color;
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(k.val, kx + boxW / 2, 86);
    kx -= 14;
  }

  // 14. Executive Footer Strip
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, H - FOOTER_H, W, FOOTER_H);
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `PACT · ODK Central Live Field Team GIS   |   Generated ${new Date().toLocaleString()}   |   Boundaries: Sudan Admin-1 & Admin-2 (geoBoundaries)`,
    40,
    H - FOOTER_H / 2,
  );
  ctx.textAlign = 'right';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(`2400 × 1600 HD Export   ·   Basemap: ${opts.basemap.toUpperCase()}`, W - 40, H - FOOTER_H / 2);

  return canvas;
}

export async function exportOdkMapPng(opts: OdkMapExportOptions): Promise<void> {
  const canvas = await renderHighResMapCanvas(opts);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png', 1));
  if (!blob) throw new Error('Could not generate PNG image.');
  const url = URL.createObjectURL(blob);
  const slug = opts.scopeLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const a = document.createElement('a');
  a.href = url;
  a.download = `PACT_Sudan_Map_${slug || 'all'}_${new Date().toISOString().slice(0, 10)}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportOdkMapPdf(opts: OdkMapExportOptions): Promise<void> {
  const canvas = await renderHighResMapCanvas(opts);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  // Page 1: Full-bleed crisp High-Res Map
  doc.addImage(imgData, 'JPEG', 5, 5, 287, 191.3, undefined, 'FAST');

  // Page 2: Executive Breakdown of Exported States / Localities
  doc.addPage();
  doc.setFillColor(15, 32, 65);
  doc.rect(0, 0, 297, 22, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(`${opts.title} — Coverage Breakdown`, 14, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Scope: ${opts.scopeLabel}   |   Active Staff: ${opts.stats.activeStaff}   |   Ready: ${opts.stats.readyPct}%   |   0-Staff Localities: ${opts.stats.gapLocalities}   |   Generated ${new Date().toLocaleString()}`,
    14,
    17.5,
  );

  if (opts.visibleStates.length === 1) {
    const st = opts.visibleStates[0];
    autoTable(doc, {
      startY: 28,
      head: [['Locality', 'Area Office', 'State', 'Active Staff', 'Target', 'Shortfall', 'Status']],
      body: st.localities.map(l => [
        l.localityName,
        l.hubName,
        l.stateName,
        String(l.actualTotal),
        String(l.targetTotal),
        String(l.shortfall),
        l.status === 'covered' ? 'Covered' : l.status === 'understaffed' ? 'Understaffed' : 'Critical Gap (0)',
      ]),
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2.2 },
      headStyles: { fillColor: [15, 118, 110] },
    });
  } else {
    autoTable(doc, {
      startY: 28,
      head: [['Area Office', 'State', 'Active Staff', 'Target', 'Shortfall', 'Coverage %', 'Covered Locs', '0-Staff Gaps']],
      body: opts.visibleStates.map(st => [
        st.hubName,
        st.stateName,
        String(opts.getStateCount(st.stateId)),
        String(st.targetTotal),
        String(st.shortfall),
        `${st.coveragePct}%`,
        String(st.coveredLocalities),
        String(st.criticalGapLocalities),
      ]),
      theme: 'grid',
      styles: { fontSize: 8.5, cellPadding: 2.2 },
      headStyles: { fillColor: [15, 118, 110] },
    });
  }

  const slug = opts.scopeLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (opts.people) addDemographicsTable(doc, opts.people);
  doc.save(`PACT_Sudan_Map_${slug || 'all'}_${new Date().toISOString().slice(0, 10)}.pdf`);
}
