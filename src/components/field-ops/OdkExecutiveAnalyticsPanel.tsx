import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  BarChart,
  Cell,
  ReferenceLine,
  PieChart,
  Pie,
} from 'recharts';
import {
  Award,
  Languages,
  TrendingUp,
  AlertCircle,
  Building2,
  CheckCircle2,
  Compass,
  Landmark,
  Briefcase,
  Smartphone,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import { demographics } from './odkDemographics';
import type { AoLeaderboardRow, OdkBiAnalytics } from './odkAnalyticsEngine';
import type { CoverageGapAnalysis } from './odkFieldTeamUtils';

interface OdkExecutiveAnalyticsPanelProps {
  bi: OdkBiAnalytics;
  analysis: CoverageGapAnalysis;
  leaderboard?: AoLeaderboardRow[];
  activeHubFilter: string;
  activeStateFilter: string;
  onSelectHub: (hubId: string) => void;
  onSelectState: (stateId: string) => void;
  /** Hides banking, device and risk figures the anonymous feed does not carry. */
  limited?: boolean;
}

const PIE_COLORS = ['#7c3aed', '#2563eb', '#059669', '#ea580c'];

export function AoLeaderboardStrip({
  bi,
  leaderboard,
  activeHubFilter,
  onSelectHub,
}: {
  bi: OdkBiAnalytics;
  leaderboard?: AoLeaderboardRow[];
  activeHubFilter: string;
  onSelectHub: (hubId: string) => void;
}) {
  const rows = leaderboard ?? bi.aoLeaderboard;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      {rows.map(ao => {
        const selected = activeHubFilter === ao.hubId;
        const dimmed = activeHubFilter !== '__all__' && !selected;
        return (
          <button
            key={ao.hubId}
            type="button"
            onClick={() => onSelectHub(selected ? '__all__' : ao.hubId)}
            className={`text-left rounded-xl border p-4 bg-white shadow-sm transition-all ${
              selected
                ? 'border-[#0F2041] ring-2 ring-[#0F2041]/20 bg-slate-50/70'
                : dimmed
                  ? 'border-slate-200 opacity-60 hover:opacity-100 hover:border-slate-300'
                  : 'border-slate-200 hover:border-slate-300 hover:shadow'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 font-bold text-sm text-slate-900 truncate">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: ao.color }} />
                {ao.hubName}
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {ao.coveragePct}%
              </span>
            </div>

            <div className="mt-2.5 flex items-baseline justify-between text-xs">
              <span className="text-slate-500">
                Active <strong className="text-base text-slate-900 ml-0.5">{ao.active}</strong>
                {ao.target > 0 && <span className="text-slate-400"> / {ao.target}</span>}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="w-3 h-3" />
                {ao.readyPct}% ready
              </span>
            </div>

            <div className="mt-2 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${Math.min(100, Math.max(ao.active > 0 ? 6 : 0, ao.coveragePct))}%`, backgroundColor: ao.color }}
              />
            </div>

            <p className="mt-2 text-[11px] text-slate-500 truncate">
              {ao.topGapState
                ? `Top gap: ${ao.topGapState} (${ao.topGapCount})`
                : 'Click to cross-filter'}
            </p>
          </button>
        );
      })}
    </div>
  );
}

function GenderExperience({ records }: { records: CoverageGapAnalysis['resolvedRecords'] }) {
  const { rows, total } = demographics(records);
  const share = (n: number) => (total.total ? Math.round((n / total.total) * 100) : 0);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Gender</h3>
        {([['Male', total.male, '#2563eb'], ['Female', total.female, '#db2777'], ['Not stated', total.notStated, '#94a3b8']] as const).map(([label, n, color]) => (
          <div key={label} className="space-y-1">
            <div className="flex justify-between text-xs"><span className="text-slate-600">{label}</span><span className="font-bold text-slate-900">{n} ({share(n)}%)</span></div>
            <div className="h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full" style={{ width: `${share(n)}%`, backgroundColor: color }} /></div>
          </div>
        ))}
      </div>
      <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">PACT experience by gender</h3>
        {rows.length ? (
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="experience" width={170} tick={{ fontSize: 11 }} interval={0} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="male" name="Male" stackId="g" fill="#2563eb" />
                <Bar dataKey="female" name="Female" stackId="g" fill="#db2777" />
                <Bar dataKey="notStated" name="Not stated" stackId="g" fill="#94a3b8" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="text-xs text-slate-400">No records yet</p>}
      </div>
    </div>
  );
}

export function OdkExecutiveAnalyticsPanel({
  bi,
  analysis,
  leaderboard,
  activeHubFilter,
  activeStateFilter,
  onSelectHub,
  onSelectState,
  limited = false,
}: OdkExecutiveAnalyticsPanelProps) {
  const rolePieData = [
    { name: 'Supervisors', value: analysis.totals.supervisors },
    { name: 'Coordinators', value: analysis.totals.coordinators },
    { name: 'Enumerators', value: analysis.totals.enumerators },
    {
      name: 'Other / General',
      value: Math.max(
        0,
        analysis.totals.totalPersonnel -
          analysis.totals.supervisors -
          analysis.totals.coordinators -
          analysis.totals.enumerators,
      ),
    },
  ].filter(d => d.value > 0);

  const topGapStates = bi.rankedStateGaps.slice(0, 10);

  return (
    <div className="space-y-5">
      {/* Clickable Area Office Leaderboard */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-teal-600" />
            Area Office Performance — Click any AO to cross-filter
          </h3>
          {activeHubFilter !== '__all__' && (
            <button type="button" onClick={() => onSelectHub('__all__')} className="text-xs text-indigo-600 hover:underline font-medium">
              Clear AO filter
            </button>
          )}
        </div>
        <AoLeaderboardStrip bi={bi} leaderboard={leaderboard} activeHubFilter={activeHubFilter} onSelectHub={onSelectHub} />
      </div>

      {/* Burn-Up vs Target + Priority State Gaps */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-teal-600" />
                Cumulative Burn-Up &amp; Daily Velocity
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Today: <strong>{bi.velocity.submittedToday}</strong> · Last 7d: <strong>{bi.velocity.submittedLast7d}</strong> ({bi.velocity.dailyAvg7d}/day)
              </p>
            </div>
            {bi.velocity.projectedDaysToTarget !== null && (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                Est. {bi.velocity.projectedDaysToTarget}d to target
              </span>
            )}
          </div>
          <div className="h-[260px]">
            {bi.burnUpSeries.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={bi.burnUpSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="daily" name="Daily Submissions" fill="#99f6e4" radius={[4, 4, 0, 0]} />
                  <Line type="monotone" dataKey="cumulative" name="Cumulative Total" stroke="#0F2041" strokeWidth={2.5} dot={{ r: 3 }} />
                  {analysis.totals.totalTarget > 0 && (
                    <ReferenceLine
                      y={analysis.totals.totalTarget}
                      stroke="#dc2626"
                      strokeDasharray="4 4"
                      label={{ value: `Target (${analysis.totals.totalTarget})`, position: 'insideTopRight', fontSize: 10, fill: '#dc2626' }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Sync submissions to view cumulative velocity
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                Top 10 Priority States (Click to filter)
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">Ranked by highest target shortfall &amp; uncovered localities</p>
            </div>
            {activeStateFilter !== '__all__' && (
              <button type="button" onClick={() => onSelectState('__all__')} className="text-xs text-indigo-600 hover:underline font-medium">
                Clear state
              </button>
            )}
          </div>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topGapStates} layout="vertical" margin={{ left: 20, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 10 }} allowDecimals={false} />
                <YAxis type="category" dataKey="stateName" width={95} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar
                  dataKey="active"
                  name="Active"
                  fill="#0d9488"
                  radius={[0, 4, 4, 0]}
                  cursor="pointer"
                  onClick={(entry: any) => entry?.stateId && onSelectState(entry.stateId === activeStateFilter ? '__all__' : entry.stateId)}
                />
                <Bar
                  dataKey={analysis.totals.totalTarget > 0 ? 'shortfall' : 'criticalGaps'}
                  name={analysis.totals.totalTarget > 0 ? 'Target Shortfall' : '0-Staff Localities'}
                  fill="#f43f5e"
                  radius={[0, 4, 4, 0]}
                  cursor="pointer"
                  onClick={(entry: any) => entry?.stateId && onSelectState(entry.stateId === activeStateFilter ? '__all__' : entry.stateId)}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* WFP Certifications, Languages & Role Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-3">
            <Award className="w-3.5 h-3.5 text-amber-600" />
            WFP &amp; Technical Certifications
          </h3>
          {bi.trainingCerts.length > 0 ? (
            <div className="space-y-2.5">
              {bi.trainingCerts.map(c => {
                const pct = analysis.totals.totalPersonnel > 0 ? Math.round((c.count / analysis.totals.totalPersonnel) * 100) : 0;
                return (
                  <div key={c.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700 truncate">{c.name}</span>
                      <span className="font-bold text-slate-900">{c.count} <span className="text-slate-400 font-normal">({pct}%)</span></span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-10 text-center">No training certifications recorded yet.</p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-3">
            <Languages className="w-3.5 h-3.5 text-indigo-600" />
            Reporting Languages &amp; Type
          </h3>
          <div className="space-y-3">
            {bi.languages.length > 0 ? (
              <div className="space-y-2">
                {bi.languages.map(l => {
                  const pct = analysis.totals.totalPersonnel > 0 ? Math.round((l.count / analysis.totals.totalPersonnel) * 100) : 0;
                  return (
                    <div key={l.name} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">{l.name}</span>
                        <span className="font-bold text-slate-900">{l.count} ({pct}%)</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.min(100, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-400 py-4 text-center">No language data yet.</p>
            )}

            <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-center">
              <div className="rounded-lg bg-emerald-50 border border-emerald-200/70 p-2.5">
                <p className="text-[10px] font-semibold uppercase text-emerald-700">New Submissions</p>
                <p className="text-lg font-bold text-emerald-800">{bi.submissionTypes.newCount}</p>
              </div>
              <div className="rounded-lg bg-blue-50 border border-blue-200/70 p-2.5">
                <p className="text-[10px] font-semibold uppercase text-blue-700">Updates</p>
                <p className="text-lg font-bold text-blue-800">{bi.submissionTypes.updateCount}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Role Distribution</h3>
          <div className="h-[210px]">
            {rolePieData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={rolePieData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={76} paddingAngle={3}>
                    {rolePieData.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No records yet</div>
            )}
          </div>
        </div>
      </div>

      {!limited && <GenderExperience records={analysis.resolvedRecords} />}

      {/* Surge Mobility, Access Barriers & Contract Readiness (Sections A, B & M) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Compass className="w-3.5 h-3.5 text-teal-600" />
            Surge Mobility &amp; Access Barriers
          </h3>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-teal-50 border border-teal-200/70 p-2">
              <p className="text-[10px] font-semibold text-teal-800">Multi-Locality</p>
              <p className="text-lg font-bold text-teal-900">{bi.formInsights.surgeAndAccess.multiLocalityPersonnel}</p>
            </div>
            <div className="rounded-lg bg-indigo-50 border border-indigo-200/70 p-2">
              <p className="text-[10px] font-semibold text-indigo-800">Cross-State</p>
              <p className="text-lg font-bold text-indigo-900">{bi.formInsights.surgeAndAccess.crossStatePersonnel}</p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
              <p className="text-[10px] font-semibold text-slate-600">Surge Locs</p>
              <p className="text-lg font-bold text-slate-900">{bi.formInsights.surgeAndAccess.surgeLocalitiesCount}</p>
            </div>
          </div>
          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] font-semibold text-slate-500">Reported Road &amp; Field Barriers</p>
            {[...bi.formInsights.surgeAndAccess.roadConditions, ...bi.formInsights.surgeAndAccess.accessBarriers].length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {bi.formInsights.surgeAndAccess.roadConditions.slice(0, 4).map(r => (
                  <span key={`road-${r.name}`} className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    Road: {r.name} ({r.count})
                  </span>
                ))}
                {bi.formInsights.surgeAndAccess.accessBarriers.slice(0, 5).map(b => (
                  <span key={`bar-${b.name}`} className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/60">
                    {b.name} ({b.count})
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">No access barriers reported yet.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Briefcase className="w-3.5 h-3.5 text-indigo-600" />
            Contracts &amp; WFP Registration
          </h3>
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
              <p className="text-[10px] font-semibold uppercase text-slate-500">WFP ID Recorded</p>
              <p className="text-lg font-bold text-slate-900">
                {bi.formInsights.financeAndContracts.wfpIdPct}%
                <span className="text-xs font-normal text-slate-400 ml-1">({bi.formInsights.financeAndContracts.wfpIdCount})</span>
              </p>
            </div>
            <div className="rounded-lg bg-emerald-50 border border-emerald-200/70 p-2.5">
              <p className="text-[10px] font-semibold uppercase text-emerald-700">Active Contract</p>
              <p className="text-lg font-bold text-emerald-800">
                {bi.formInsights.financeAndContracts.activeContractPct}%
                <span className="text-xs font-normal text-emerald-600 ml-1">({bi.formInsights.financeAndContracts.activeContractCount})</span>
              </p>
            </div>
          </div>
          {bi.formInsights.financeAndContracts.contractTypes.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              {bi.formInsights.financeAndContracts.contractTypes.slice(0, 5).map(ct => (
                <div key={ct.name} className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 truncate">{ct.name}</span>
                  <span className="font-bold text-slate-900">{ct.count}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">No contract types recorded yet.</p>
          )}
        </div>

        {!limited && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5 text-emerald-600" />
              Banking &amp; Proxy Audit
            </h3>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                bi.formInsights.financeAndContracts.proxyAccounts.length > 0
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {bi.formInsights.financeAndContracts.proxyAccounts.length} Proxy Accts
            </span>
          </div>
          {bi.formInsights.financeAndContracts.banks.length > 0 || bi.formInsights.financeAndContracts.mobileMoneyProviders.length > 0 ? (
            <div className="space-y-2">
              {bi.formInsights.financeAndContracts.banks.slice(0, 5).map(b => (
                <div key={`bank-${b.name}`} className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 font-medium truncate">{b.name}</span>
                  <span className="font-bold text-slate-900">{b.count}</span>
                </div>
              ))}
              {bi.formInsights.financeAndContracts.mobileMoneyProviders.slice(0, 3).map(mm => (
                <div key={`mm-${mm.name}`} className="flex items-center justify-between text-xs">
                  <span className="text-indigo-700 font-medium truncate">Mobile Money: {mm.name}</span>
                  <span className="font-bold text-indigo-900">{mm.count}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400 py-4 text-center">No bank or mobile money providers recorded yet.</p>
          )}
        </div>
        )}
      </div>

      {/* Reachability, Form Speed & Shared Device Audit (Section D + Metadata) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-teal-600" />
            Field Reachability &amp; Emergency Contacts (Section D)
          </h3>
          <div className="space-y-2.5">
            {[
              { label: 'WhatsApp Reachable', count: bi.formInsights.reachabilityAndAudit.whatsappCount, pct: bi.formInsights.reachabilityAndAudit.whatsappPct, color: '#059669' },
              { label: 'Emergency Next-of-Kin Recorded', count: bi.formInsights.reachabilityAndAudit.emergencyContactCount, pct: bi.formInsights.reachabilityAndAudit.emergencyContactPct, color: '#0f766e' },
              { label: 'Email Address Available', count: bi.formInsights.reachabilityAndAudit.emailCount, pct: bi.formInsights.reachabilityAndAudit.emailPct, color: '#2563eb' },
            ].map(item => (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{item.label}</span>
                  <span className="font-bold text-slate-900">
                    {item.count} <span className="text-slate-400 font-normal">({item.pct}%)</span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, item.pct)}%`, backgroundColor: item.color }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            Submission Speed &amp; Device Integrity Audit
          </h3>
          <div className={`grid ${limited ? 'grid-cols-2' : 'grid-cols-3'} gap-2.5 text-center`}>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-[10px] font-semibold uppercase text-slate-500">Avg Duration</p>
              <p className="text-lg font-bold text-slate-900 mt-0.5">
                {bi.formInsights.reachabilityAndAudit.avgCompletionMinutes !== null
                  ? `${bi.formInsights.reachabilityAndAudit.avgCompletionMinutes}m`
                  : '—'}
              </p>
            </div>
            <div className="rounded-lg bg-amber-50 border border-amber-200/70 p-3">
              <p className="text-[10px] font-semibold uppercase text-amber-800">Rushed (&lt;2m)</p>
              <p className="text-lg font-bold text-amber-900 mt-0.5">
                {bi.formInsights.reachabilityAndAudit.speederRecords.length}
              </p>
            </div>
            {!limited && <div className="rounded-lg bg-indigo-50 border border-indigo-200/70 p-3">
              <p className="text-[10px] font-semibold uppercase text-indigo-800">Shared Devices</p>
              <p className="text-lg font-bold text-indigo-900 mt-0.5">
                {bi.formInsights.reachabilityAndAudit.sharedDeviceGroups.length}
              </p>
            </div>}
          </div>
          {!limited && <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
            <ShieldAlert className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>
              COI Disclosures: <strong>{bi.formInsights.riskAndDeclarations.coiFlagged.length}</strong> · Vetting Flags:{' '}
              <strong>{bi.formInsights.riskAndDeclarations.vettingFlagged.length}</strong> (inspect in Readiness &amp; Quality)
            </span>
          </div>}
        </div>
      </div>
    </div>
  );
}
