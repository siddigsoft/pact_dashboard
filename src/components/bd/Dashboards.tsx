import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Calendar, CheckCircle2, CircleAlert, Clock, Gavel, Layers, ListChecks, Plus, Target, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty, FilterBar, Kpi, KpiRow, Panel, Pill, selectClass } from './ui';
import {
  IN_PROGRESS, OPEN, SELECTED, bidHealth, daysLeft, deadlineLocal, goLabel, money, nextTask, ownerLabel, progress,
  STAGES, stageIndex, statusLabel, todayIso, type Bid,
} from '@/lib/bd/bids';
import { involves } from '@/lib/bd/reports';
import type { BdData } from './data';

const NAVY = '#1D3461';
const COLORS = { Green: '#10b981', Amber: '#f59e0b', Red: '#ef4444' };
const HEALTH: Record<string, string> = { Red: 'bg-red-100 text-red-700', Amber: 'bg-amber-100 text-amber-800', Green: 'bg-green-100 text-green-700' };
const PERIODS = [['all', 'All time'], ['30', '30 days'], ['90', '90 days'], ['year', 'This year']] as const;

const tasksOf = (data: BdData, id: string) => data.tasks.filter(t => t.bid_id === id);
const healthOf = (data: BdData, b: Bid) => bidHealth(b, data.config, todayIso(), tasksOf(data, b.id), new Set(data.members.map(m => m.role)));
const leftText = (b: Bid) => {
  const d = daysLeft(b);
  return d === null ? 'No deadline' : d < 0 ? `${-d} days past` : `${d} days left`;
};
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : null);

function BidLine({ bid, note, open, badge }: { bid: Bid; note: string; open: (id: string) => void; badge?: string }) {
  return (
    <button type="button" onClick={() => open(bid.id)} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted">
      <span className="truncate">BD {bid.bd_no} · {bid.title}</span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
        {badge && <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${HEALTH[badge]}`}>{badge}</span>}{note}
      </span>
    </button>
  );
}

function Donut({ data, empty }: { data: { name: string; value: number; color: string }[]; empty: string }) {
  if (!data.some(d => d.value)) return <Empty text={empty} />;
  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Pie data={data.filter(d => d.value)} dataKey="value" nameKey="name" innerRadius={55} outerRadius={80} paddingAngle={2} isAnimationActive={false}>
          {data.filter(d => d.value).map(d => <Cell key={d.name} fill={d.color} />)}
        </Pie>
        <Tooltip /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

function Bars({ entries, empty }: { entries: [string, number][]; empty: string }) {
  if (!entries.length) return <Empty text={empty} />;
  const max = Math.max(...entries.map(e => e[1]));
  return (
    <div className="space-y-2">
      {entries.map(([name, n]) => (
        <div key={name}>
          <p className="flex justify-between gap-2 text-xs"><span className="truncate">{name}</span><span className="font-semibold">{n}</span></p>
          <div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded" style={{ width: `${(n / max) * 100}%`, background: NAVY }} /></div>
        </div>
      ))}
    </div>
  );
}

export function Overview({ data, open, userId, create }: { data: BdData; open: (id: string) => void; userId?: string; create?: () => void }) {
  const [filter, setFilter] = useState({ category: '', priority: '', country: '', client_name: '' });
  const [person, setPerson] = useState('');
  const [sector, setSector] = useState('');
  const [drill, setDrill] = useState<string | null>(null);
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>('all');
  const since = period === 'all' ? '' : period === 'year' ? `${new Date().getFullYear()}-01-01`
    : new Date(Date.now() - Number(period) * 86400000).toISOString().slice(0, 10);
  const bids = data.bids.filter(b => (!since || (b.created_at ?? '') >= since)
    && (Object.keys(filter) as (keyof typeof filter)[]).every(k => !filter[k] || b[k] === filter[k])
    && (!sector || !!b.form?.sectors?.includes(sector))
    && (!person || involves(b, person, data.tasks, data.members, data.decisions, data.people)));
  const unique = (k: keyof Bid) => [...new Set(data.bids.map(b => b[k]).filter(Boolean))] as string[];
  const signs = data.members.some(m => m.role === 'final_signer' && m.user_id === userId);
  const waiting = bids.filter(b => data.pending.some(p => p.bid_id === b.id) || (signs && b.status === 'final_signoff' && !b.signed_off_at));
  const live = bids.filter(b => [...OPEN, 'submitted'].includes(b.status));
  const atRisk = live.filter(b => healthOf(data, b) !== 'Green' && daysLeft(b) !== null);
  const count = (statuses: string[]) => bids.filter(b => statuses.includes(b.status)).length;
  const went = count([...SELECTED, 'submitted', 'won', 'lost', 'shortlisted', 'deadline_missed']);
  const refused = count(['no_go']);
  const won = count(['won']);
  const goRate = percent(went, went + refused);
  const winRate = percent(won, won + count(['lost']));
  const running = bids.filter(b => IN_PROGRESS.includes(b.status));
  const taskProgress = progress(data.tasks.filter(t => running.some(b => b.id === t.bid_id)));
  const upcoming = bids.filter(b => OPEN.includes(b.status)).filter(b => { const d = daysLeft(b); return d !== null && d >= 0 && d <= 30; })
    .sort((a, b) => daysLeft(a)! - daysLeft(b)!);
  const inMonth = new Date(Date.now() + 30 * 86400000).toLocaleDateString('en-CA');
  const clarifications = data.tasks.filter(t => t.kind === 'clarification' && !t.done_at && t.due && t.due <= inMonth)
    .flatMap(t => { const b = bids.find(x => x.id === t.bid_id && x.status === 'submitted'); return b ? [{ t, b }] : []; });
  const spread = (k: 'client_name' | 'country' | 'category' | 'priority') =>
    Object.entries(bids.reduce<Record<string, number>>((m, b) => ({ ...m, [b[k] || 'Not set']: (m[b[k] || 'Not set'] ?? 0) + 1 }), {}))
      .sort((a, b) => b[1] - a[1]).slice(0, 6);
  const stages = ([['Draft', ['draft', 'returned']], ['SMT review', ['smt_review', 'hold']], ['Preparation', ['preparation']], ['Quality', ['quality_check']],
    ['Sign-off', ['final_signoff']], ['Submitted', ['submitted', 'shortlisted']], ['Won', ['won']]] as const)
    .map(([name, statuses]) => ({ name, Bids: count([...statuses]), value: money(bids.filter(b => (statuses as readonly string[]).includes(b.status))) }));
  const goNoGo = [['Go', '#10b981'], ['Conditional Go', '#0ea5e9'], ['No-Go', '#ef4444'], ['Pending', '#f59e0b'], ['Not submitted', '#94a3b8']]
    .map(([name, color]) => ({ name, color, value: bids.filter(b => goLabel(b) === name).length }));
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(new Date().getFullYear(), new Date().getMonth() - 5 + i, 1);
    const key = d.toLocaleDateString('en-CA').slice(0, 7);
    return {
      name: d.toLocaleString('en', { month: 'short', year: '2-digit' }),
      Added: bids.filter(b => b.created_at?.startsWith(key)).length,
      Go: bids.filter(b => b.status !== 'no_go' && b.decided_at?.startsWith(key)).length,
      Submitted: bids.filter(b => b.client_submitted_at?.startsWith(key)).length,
    };
  });

  return (
    <div className="space-y-4">
      <FilterBar label="Period:" icon={Calendar}
        onClear={(period !== 'all' || !!person || !!sector || Object.values(filter).some(Boolean)) && (() => { setPeriod('all'); setPerson(''); setSector(''); setFilter({ category: '', priority: '', country: '', client_name: '' }); })}>
        {PERIODS.map(([key, label]) => <Pill key={key} active={period === key} onClick={() => setPeriod(key)}>{label}</Pill>)}
        <span className="mx-1 h-5 w-px bg-border" />
        {(['category', 'client_name', 'priority', 'country'] as const).map(k => (
          <select key={k} aria-label={`Filter by ${k === 'client_name' ? 'client' : k}`} className={selectClass} value={filter[k]} onChange={e => setFilter({ ...filter, [k]: e.target.value })}>
            <option value="">Any {k === 'client_name' ? 'client' : k}</option>
            {unique(k).map(v => <option key={v}>{v}</option>)}
          </select>
        ))}
        <select aria-label="Filter by sector" className={selectClass} value={sector} onChange={e => setSector(e.target.value)}>
          <option value="">Any sector</option>
          {[...new Set(data.bids.flatMap(b => b.form?.sectors ?? []))].sort().map(x => <option key={x}>{x}</option>)}
        </select>
        <select aria-label="Filter by person" className={selectClass} value={person} onChange={e => setPerson(e.target.value)}>
          <option value="">Any person</option>
          {[...new Set(data.members.map(m => m.user_id))].map(id => <option key={id} value={id}>{data.people[id] ?? 'Unknown user'}</option>)}
        </select>
      </FilterBar>

      {data.bids.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4 text-teal-950">
          <p className="text-sm"><b>No opportunities yet.</b> The figures and charts fill in as bids are added.
            {!create && ' To add bids, choose yourself as BD lead or BD member in Settings.'}</p>
          {create && <Button type="button" size="sm" onClick={create}><Plus className="h-4 w-4 mr-1" /> Add the first opportunity</Button>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi onClick={() => setDrill(drill === 'open' ? null : 'open')} label="Open pipeline" value={count(OPEN)} note={money(bids.filter(b => OPEN.includes(b.status)))} icon={Layers} tone="navy" />
        <Kpi onClick={() => setDrill(drill === 'decision' ? null : 'decision')} label="Awaiting decision" value={count(['smt_review', 'hold'])} note={`${waiting.length} waiting for you`} icon={Gavel} tone="amber" />
        <Kpi onClick={() => setDrill(drill === 'running' ? null : 'running')} label="Selected, in progress" value={running.length} note={`${taskProgress.done} of ${taskProgress.total} tasks done`} icon={CheckCircle2} tone="teal" bar={taskProgress.percent} />
        <Kpi onClick={() => setDrill(drill === 'risk' ? null : 'risk')} label="At risk" value={atRisk.length} note={`${atRisk.filter(b => healthOf(data, b) === 'Red').length} red`} icon={AlertTriangle} tone="red" />
        <Kpi onClick={() => setDrill(drill === 'go' ? null : 'go')} label="Go rate" value={goRate === null ? '—' : `${goRate}%`} note={`${went} Go · ${refused} No-Go`} icon={Target} tone="navy" bar={goRate} />
        <Kpi onClick={() => setDrill(drill === 'won' ? null : 'won')} label="Win rate" value={winRate === null ? '—' : `${winRate}%`} note={`${won} won · ${money(bids.filter(b => b.status === 'won'))}`} icon={Trophy} tone="green" bar={winRate} />
      </div>

      {drill && (() => {
        const groups: Record<string, [string, Bid[]]> = {
          open: ['Open pipeline', bids.filter(b => OPEN.includes(b.status))],
          decision: ['Awaiting decision', bids.filter(b => ['smt_review', 'hold'].includes(b.status))],
          running: ['Selected, in progress', running],
          risk: ['At risk', atRisk],
          go: ['Go and No-Go', bids.filter(b => ['Go', 'Conditional Go', 'No-Go'].includes(goLabel(b)))],
          won: ['Won and lost', bids.filter(b => ['won', 'lost'].includes(b.status))],
        };
        const [title, list] = groups[drill];
        return (
          <Panel title={`${title}: ${list.length} bid(s)`}>
            {list.length ? list.map(b => <BidLine key={b.id} bid={b} open={open} note={`${statusLabel(b)} · ${b.client_name ?? ''}`} />) : <Empty />}
          </Panel>
        );
      })()}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title={`Needs your decision (${waiting.length})`} icon={Gavel}>
          {waiting.length ? waiting.map(b => <BidLine key={b.id} bid={b} open={open} note={`${b.status === 'final_signoff' ? 'Sign-off' : b.rag?.toUpperCase()} · ${leftText(b)}`} />) : <Empty />}
        </Panel>
        <Panel title={`At risk (${atRisk.length})`} icon={AlertTriangle}>
          {atRisk.length ? atRisk.map(b => <BidLine key={b.id} bid={b} open={open} badge={healthOf(data, b)} note={leftText(b)} />) : <Empty />}
        </Panel>
        <Panel title="Next 30 days" icon={Clock}>
          {upcoming.length ? upcoming.map(b => <BidLine key={b.id} bid={b} open={open} note={`${deadlineLocal(b.deadline, b.deadline_offset).slice(0, 10)} · ${leftText(b)}`} />) : !clarifications.length && <Empty />}
          {clarifications.map(({ t, b }) => <BidLine key={t.id} bid={b} open={open} note={`Clarification due ${t.due}`} />)}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Pipeline by stage" className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={stages}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={28} /><Tooltip formatter={(n: number, _: string, item: any) => [`${n} · value ${item.payload.value}`, 'Bids']} />
              <Bar dataKey="Bids" fill={NAVY} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
        <Panel title="Go / No-Go"><Donut data={goNoGo} empty="No bids yet." /></Panel>
        <Panel title="Last six months" className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={months}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={28} /><Tooltip /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Added" fill="#94a3b8" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Go" fill="#0d9488" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Submitted" fill={NAVY} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </Panel>
        <Panel title="Health of live bids">
          <Donut data={(['Green', 'Amber', 'Red'] as const).map(h => ({ name: h, color: COLORS[h], value: live.filter(b => healthOf(data, b) === h).length }))} empty="No live bids." />
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <Panel title="Top clients"><Bars entries={spread('client_name')} empty="No bids yet." /></Panel>
        <Panel title="Countries"><Bars entries={spread('country')} empty="No bids yet." /></Panel>
        <Panel title="Categories"><Bars entries={spread('category')} empty="No bids yet." /></Panel>
        <Panel title="Sectors"><Bars entries={Object.entries(bids.flatMap(b => b.form?.sectors ?? []).reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).slice(0, 6)} empty="No sectors yet." /></Panel>
        <Panel title="Priorities"><Bars entries={spread('priority')} empty="No bids yet." /></Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="No-Go reasons">
          {refused ? bids.filter(b => b.status === 'no_go').map(b => (
            <BidLine key={b.id} bid={b} open={open} note={data.decisions.filter(d => d.bid_id === b.id && d.decision === 'no_go').map(d => d.comment).join('; ')} />
          )) : <Empty />}
        </Panel>
        <Panel title="Loss reasons">
          {count(['lost']) ? bids.filter(b => b.status === 'lost').map(b => <BidLine key={b.id} bid={b} open={open} note={b.outcome_reason ?? ''} />) : <Empty />}
        </Panel>
      </div>
    </div>
  );
}

export function SelectedProjects({ data, open }: { data: BdData; open: (id: string) => void }) {
  const [health, setHealth] = useState('');
  const all = data.bids.filter(b => IN_PROGRESS.includes(b.status)).sort((a, b) => (daysLeft(a) ?? 9999) - (daysLeft(b) ?? 9999));
  const rows = all.filter(b => !health || healthOf(data, b) === health);
  return (
    <div className="space-y-4">
      <KpiRow>
        {(['', 'Red', 'Amber', 'Green'] as const).map(h => {
          const n = h ? all.filter(b => healthOf(data, b) === h).length : all.length;
          const [label, tone, icon, note] = ({
            '': ['All selected', 'navy', ListChecks, 'Bids in progress'], Red: ['Red', 'red', AlertTriangle, 'Need action now'],
            Amber: ['Amber', 'amber', CircleAlert, 'Watch closely'], Green: ['Green', 'green', CheckCircle2, 'On track'],
          } as const)[h];
          return <Kpi key={label} label={label} value={n} note={note} icon={icon} tone={tone} bar={h ? percent(n, all.length) : undefined} active={health === h} onClick={() => setHealth(h)} />;
        })}
      </KpiRow>
      {!rows.length && <Card className="rounded-xl shadow-sm"><CardContent className="p-10 text-center text-sm text-muted-foreground">No selected projects yet. Bids appear here after a Go.</CardContent></Card>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(b => {
          const tasks = tasksOf(data, b.id);
          const task = nextTask(tasks);
          const p = progress(tasks);
          const h = healthOf(data, b);
          const reached = stageIndex(b);
          return (
            <button type="button" key={b.id} onClick={() => open(b.id)} className="rounded-xl border bg-card p-4 text-left shadow-sm transition hover:shadow-md" style={{ borderTop: `4px solid ${COLORS[h]}` }}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><p className="truncate font-semibold">BD {b.bd_no} · {b.title}</p><p className="truncate text-xs text-muted-foreground">{b.client_name}</p></div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${HEALTH[h]}`}>{h}</span>
              </div>
              <div className="mt-3 flex gap-1" aria-label="Stages">
                {STAGES.map((s, i) => <span key={s} title={s} className={`h-1.5 flex-1 rounded ${i < reached ? 'bg-teal-600' : 'bg-muted'}`} />)}
              </div>
              <p className="mt-2 flex justify-between text-xs"><span className="font-medium">{statusLabel(b)}</span><span>{b.status === 'submitted' ? 'Sent' : leftText(b)}</span></p>
              <div className="mt-2 h-2 rounded bg-muted"><div className="h-2 rounded bg-[#1D3461]" style={{ width: `${p.percent}%` }} /></div>
              <p className="text-xs text-muted-foreground">{p.done} of {p.total} tasks ({p.percent}%)</p>
              <p className="mt-2 border-t pt-2 text-xs">
                {task ? <>Next: <b>{task.name}</b> · {task.assignee ? data.people[task.assignee] ?? 'Unknown user' : ownerLabel(task.owner)} · {task.due ?? 'no date'}</> : b.status === 'submitted' ? 'Waiting for the result' : 'No open tasks'}
              </p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
