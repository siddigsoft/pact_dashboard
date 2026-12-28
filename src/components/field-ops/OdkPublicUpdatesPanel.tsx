import { formatOdkFieldName } from './odkFormFieldLabels';
import type { ResolvedPersonnelRecord } from './odkFieldTeamUtils';

export type PublicOdkRecord = ResolvedPersonnelRecord & { sections?: string[] };

/** Updates without any old or new values, for viewers who may not see personal data. */
export function OdkPublicUpdatesPanel({ records }: { records: PublicOdkRecord[] }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto shadow-sm">
      <table className="w-full text-xs">
        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
          <tr>
            {['Updated', 'Staff', 'Area Office', 'State / Locality', 'Sections updated'].map(h => (
              <th key={h} className="text-left px-4 py-2.5 font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {records.length === 0 && (
            <tr><td colSpan={5} className="px-4 py-12 text-center text-slate-400">No updates match your current filters.</td></tr>
          )}
          {records.map(r => (
            <tr key={r.id}>
              <td className="px-4 py-2.5 text-slate-500">{r.timestamp ? new Date(r.timestamp).toLocaleDateString() : '—'}</td>
              <td className="px-4 py-2.5 font-semibold text-slate-800">{r.full_name}</td>
              <td className="px-4 py-2.5 text-slate-600">{r.resolvedHubName}</td>
              <td className="px-4 py-2.5 text-slate-600">{r.resolvedStateName} · {r.resolvedLocalityName}</td>
              <td className="px-4 py-2.5 text-slate-700">
                {(r.sections ?? []).map(s => formatOdkFieldName(`${s}.x`).sectionLabel).join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
