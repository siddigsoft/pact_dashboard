import { useMemo } from 'react';
import { MapContainer, TileLayer, GeoJSON } from 'react-leaflet';
import type { Layer, PathOptions } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { sudanStateBoundaries } from '@/data/sudanGeoJSON';
import type { StateGapRow } from './odkFieldTeamUtils';

interface OdkCoverageMapProps {
  states: StateGapRow[];
  selectedStateId: string | null;
  onSelectState: (stateId: string) => void;
}

const STATUS_COLORS = {
  covered: { fill: '#10b981', stroke: '#047857' },
  understaffed: { fill: '#f59e0b', stroke: '#b45309' },
  critical_gap: { fill: '#ef4444', stroke: '#b91c1c' },
};

export function OdkCoverageMap({ states, selectedStateId, onSelectState }: OdkCoverageMapProps) {
  const stateMap = useMemo(() => new Map(states.map(s => [s.stateId, s])), [states]);

  // Force GeoJSON remount when coverage metrics or selection changes so styles update cleanly
  const mapKey = useMemo(
    () => `${selectedStateId ?? 'all'}-${states.map(s => `${s.stateId}:${s.actualTotal}:${s.status}`).join('|')}`,
    [states, selectedStateId],
  );

  const styleFeature = (feature: any): PathOptions => {
    const id = feature?.properties?.id as string | undefined;
    const row = id ? stateMap.get(id) : undefined;
    const palette = row ? STATUS_COLORS[row.status] : STATUS_COLORS.critical_gap;
    const isSelected = id === selectedStateId;
    return {
      fillColor: palette.fill,
      fillOpacity: isSelected ? 0.65 : 0.38,
      color: isSelected ? '#1e3a5f' : palette.stroke,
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
    <div className="relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
      <div className="h-[460px] w-full">
        <MapContainer
          center={[15.5, 30.2]}
          zoom={5}
          minZoom={4}
          maxZoom={10}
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
        </MapContainer>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-white border-t border-slate-200 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-3 h-3 rounded-sm bg-emerald-500/70 border border-emerald-700" />
            Fully Covered
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-3 h-3 rounded-sm bg-amber-500/70 border border-amber-700" />
            Partial / Understaffed
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
            <span className="w-3 h-3 rounded-sm bg-red-500/70 border border-red-700" />
            Critical Gap (0 Personnel)
          </span>
        </div>
        <span className="text-slate-400">Click any state to inspect its locality gaps</span>
      </div>
    </div>
  );
}
