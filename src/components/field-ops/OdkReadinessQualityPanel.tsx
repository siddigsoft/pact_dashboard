import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, ShieldCheck, Info } from 'lucide-react';
import type { DataQualityIssue, OdkBiAnalytics } from './odkAnalyticsEngine';
import type { ResolvedPersonnelRecord } from './odkFieldTeamUtils';

interface OdkReadinessQualityPanelProps {
  bi: OdkBiAnalytics;
  onInspectRecord: (rec: ResolvedPersonnelRecord) => void;
  /** Totals only: no quality score, risk flags or record lists. */
  limited?: boolean;
}

const SEV_STYLE: Record<DataQualityIssue['severity'], { cls: string; badge: string }> = {
  high: { cls: 'border-red-200 bg-red-50/70 text-red-900', badge: 'bg-red-100 text-red-700' },
  medium: { cls: 'border-amber-200 bg-amber-50/70 text-amber-900', badge: 'bg-amber-100 text-amber-800' },
  info: { cls: 'border-blue-200 bg-blue-50/60 text-blue-900', badge: 'bg-blue-100 text-blue-700' },
};

export function OdkReadinessQualityPanel({ bi, onInspectRecord, limited = false }: OdkReadinessQualityPanelProps) {
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(
    () => bi.dataQuality.issues.find(i => i.count > 0)?.id ?? null,
  );
  const selectedIssue = bi.dataQuality.issues.find(i => i.id === selectedIssueId) ?? null;

  return (
    <div className="space-y-5">
      {/* Compliance & Deployment Readiness Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`${limited ? 'lg:col-span-3' : 'lg:col-span-2'} rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Deployment Readiness &amp; Compliance Funnel
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Evaluates ID upload (K00/K01), active bank account (L00), PSEA &amp; integrity declarations (N03–N07), and signature (N09).
              </p>
            </div>
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              {bi.readiness.readyPct}% Fully Ready ({bi.readiness.readyCount})
            </span>
          </div>

          <div className="space-y-3">
            {bi.readiness.funnel.map(step => (
              <div key={step.stage} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">{step.stage}</span>
                  <span className="font-bold text-slate-900">
                    {step.count} <span className="text-slate-400 font-normal">({step.pct}%)</span>
                  </span>
                </div>
                <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, step.pct)}%`, backgroundColor: step.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {!limited && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Data Quality Score</h3>
            <div className="mt-3 flex items-baseline gap-2">
              <span className={`text-4xl font-extrabold ${bi.dataQuality.healthScorePct >= 85 ? 'text-emerald-600' : bi.dataQuality.healthScorePct >= 60 ? 'text-amber-600' : 'text-red-600'}`}>
                {bi.dataQuality.healthScorePct}%
              </span>
              <span className="text-xs text-slate-500">clean records</span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              {bi.dataQuality.totalFlags === 0
                ? 'Zero duplicate or completeness alerts detected.'
                : `${bi.dataQuality.totalFlags} total flag(s) across ${bi.dataQuality.issues.filter(i => i.count > 0).length} check(s).`}
            </p>
          </div>

          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Avg. Readiness Score</span>
              <span className="font-bold text-slate-900">{bi.readiness.avgScorePct}%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Fully Cleared Personnel</span>
              <span className="font-bold text-emerald-700">{bi.readiness.readyCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">COI / Vetting Flags</span>
              <span className={`font-bold ${bi.formInsights.riskAndDeclarations.coiFlagged.length + bi.formInsights.riskAndDeclarations.vettingFlagged.length > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                {bi.formInsights.riskAndDeclarations.coiFlagged.length + bi.formInsights.riskAndDeclarations.vettingFlagged.length}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Proxy Bank Accounts</span>
              <span className={`font-bold ${bi.formInsights.financeAndContracts.proxyAccounts.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {bi.formInsights.financeAndContracts.proxyAccounts.length}
              </span>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* 7-Declaration Compliance Breakdown (Section N) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Section N — 7-Declaration Compliance Matrix
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Individual sign-off rates across PSEA, Data Protection, Integrity, Security, Accuracy, Verification, and Client Sharing.
            </p>
          </div>
          {!limited && <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
            COI: {bi.formInsights.riskAndDeclarations.coiFlagged.length} · Vetting: {bi.formInsights.riskAndDeclarations.vettingFlagged.length}
          </span>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {bi.formInsights.riskAndDeclarations.declarations.map(d => (
            <div key={d.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 truncate">{d.label}</span>
                <span className="font-bold text-emerald-700 shrink-0">{d.pct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, d.pct)}%` }} />
              </div>
              <p className="text-[10px] text-slate-500">{d.count} confirmed</p>
            </div>
          ))}
        </div>
      </div>

      {/* Interactive Data Quality Checks */}
      {!limited && (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Automated Quality Checks</h3>
          {bi.dataQuality.issues.map(issue => {
            const st = SEV_STYLE[issue.severity];
            const active = selectedIssue?.id === issue.id;
            const Icon = issue.count === 0 ? CheckCircle2 : issue.severity === 'info' ? Info : AlertTriangle;
            return (
              <button
                key={issue.id}
                type="button"
                onClick={() => setSelectedIssueId(issue.id)}
                className={`w-full text-left rounded-xl border p-3.5 transition-all ${
                  issue.count === 0
                    ? 'border-slate-200 bg-white text-slate-600'
                    : st.cls
                } ${active ? 'ring-2 ring-[#0F2041]/25' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-bold">
                    <Icon className={`w-4 h-4 shrink-0 ${issue.count === 0 ? 'text-emerald-600' : ''}`} />
                    {issue.title}
                  </span>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${issue.count === 0 ? 'bg-emerald-50 text-emerald-700' : st.badge}`}>
                    {issue.count}
                  </span>
                </div>
                <p className="text-[11px] opacity-80 mt-1">{issue.description}</p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-700">
              {selectedIssue ? `${selectedIssue.title} (${selectedIssue.count})` : 'Select a quality check to inspect records'}
            </h4>
          </div>
          {!selectedIssue || selectedIssue.records.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              {selectedIssue ? 'No records flagged for this check.' : 'Click any check on the left to inspect flagged records.'}
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 sticky top-0">
                  <tr>
                    <th className="text-left px-4 py-2 font-semibold">Full Name</th>
                    <th className="text-left px-3 py-2 font-semibold">Area Office</th>
                    <th className="text-left px-3 py-2 font-semibold">State / Locality</th>
                    <th className="text-left px-3 py-2 font-semibold">Readiness</th>
                    <th className="text-right px-4 py-2 font-semibold">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedIssue.records.slice(0, 150).map(rec => {
                    const r = bi.readiness.byRecordId.get(rec.id);
                    return (
                      <tr key={`${selectedIssue.id}-${rec.id}`} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-semibold text-slate-800">{rec.full_name ?? '—'}</td>
                        <td className="px-3 py-2.5 text-slate-600">{rec.resolvedHubName}</td>
                        <td className="px-3 py-2.5 text-slate-600">{rec.resolvedStateName} · {rec.resolvedLocalityName}</td>
                        <td className="px-3 py-2.5">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${r?.isReady ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                            {r?.scorePct ?? 0}%
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onInspectRecord(rec)}
                            className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-semibold"
                          >
                            <Eye className="w-3.5 h-3.5" />View
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
