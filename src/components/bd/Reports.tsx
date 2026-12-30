import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, CalendarDays, ChevronLeft, ChevronRight, Columns3, Download, FileSpreadsheet, FileText, Filter, Layers, ListChecks, Send, Trophy, Users } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/button';
import { ActionButton, FilterBar, Kpi, KpiRow, LineSkeleton, Panel, Pill, selectClass as select, tableHead } from './ui';
import { ReportExportGate } from '@/components/auth/ReportExportGate';
import { useToast } from '@/hooks/use-toast';
import { bidHealth, deadlineLocal, goLabel, money, statusLabel, todayIso, type Bid } from '@/lib/bd/bids';
import { involves, resultsBy, stageDurations, workload, type ActivityRow } from '@/lib/bd/reports';
import { downloadReport } from '@/lib/bd/word';
import { registerRow } from './Register';
import { db, type BdData } from './data';

const VIEWS = [['board', 'Board by stage', Columns3], ['calendar', 'Calendar', CalendarDays], ['workload', 'Workload', Users], ['charts', 'Charts', BarChart3]] as const;
const COLUMNS: [string, string[]][] = [
  ['Draft', ['draft', 'returned']], ['SMT review', ['smt_review', 'hold']], ['Preparation', ['preparation']], ['Quality check', ['quality_check']],
  ['Final sign-off', ['final_signoff']], ['Submitted', ['submitted', 'shortlisted']], ['Won', ['won']], ['Lost', ['lost', 'deadline_missed']],
  ['Not pursued', ['no_go', 'cancelled']],
];

export function Reports({ data, open }: { data: BdData; open: (id: string) => void }) {
  const { toast } = useToast();
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('board');
  const [f, setF] = useState({ from: '', to: '', category: '', client_name: '', country: '', priority: '', person: '', sector: '' });
  const [month, setMonth] = useState(() => todayIso().slice(0, 7));
  const [withTasks, setWithTasks] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivityRow[] | null>(null);
  useEffect(() => {
    void (async () => {
      const all: ActivityRow[] = [];
      // The server returns at most 1,000 rows at a time
      for (let from = 0; ; from += 1000) {
        const { data: page } = await db.from('bd_activity').select('bid_id, at, action').order('id').range(from, from + 999);
        all.push(...(page ?? []));
        if ((page?.length ?? 0) < 1000) break;
      }
      setActivity(all);
    })();
  }, []);

  const bids = data.bids.filter(b => (!f.from || (b.created_at ?? '') >= f.from) && (!f.to || (b.created_at ?? '').slice(0, 10) <= f.to)
    && (['category', 'client_name', 'country', 'priority'] as const).every(k => !f[k] || b[k] === f[k])
    && (!f.sector || !!b.form?.sectors?.includes(f.sector))
    && (!f.person || involves(b, f.person, data.tasks, data.members, data.decisions, data.people)));
  const ids = new Set(bids.map(b => b.id));
  const tasks = data.tasks.filter(t => ids.has(t.bid_id));
  const unique = (k: 'category' | 'client_name' | 'country' | 'priority') => [...new Set(data.bids.map(b => b[k]).filter(Boolean))] as string[];
  const load = workload(bids, tasks, data.members, data.people);
  const durations = stageDurations(bids, activity ?? []);
  const bidName = (b: Bid) => `BD ${b.bd_no} · ${b.title}`;
  const health = (b: Bid) => bidHealth(b, data.config, todayIso(), tasks.filter(t => t.bid_id === b.id), new Set(data.members.map(m => m.role)));

  const sheets = () => {
    const count = (s: string[]) => bids.filter(b => s.includes(b.status)).length;
    return [
      { title: 'Summary', rows: [
        ...COLUMNS.map(([name, statuses]) => ({ Measure: name, Value: count(statuses) })),
        { Measure: 'Total bids', Value: bids.length },
        { Measure: 'Value of won bids', Value: money(bids.filter(b => b.status === 'won')) },
      ] },
      { title: 'Bids', rows: bids.map(registerRow) },
      { title: 'Workload', rows: load.map(w => ({ Person: w.name, 'Open tasks': w.open, Overdue: w.overdue, 'Writing sections': w.writing.map(s => `BD ${s.bid.bd_no} ${s.section}`).join('; ') })) },
      { title: 'Time in each step', rows: durations.map(d => ({ Step: d.name, 'Average days': d.bids ? d.Days : '', 'Bids measured': d.bids })) },
    ];
  };
  const excel = () => {
    const book = XLSX.utils.book_new();
    for (const s of sheets()) XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(s.rows), s.title);
    XLSX.writeFile(book, 'BD_report.xlsx');
  };
  const pdf = () => {
    const doc = new jsPDF({ orientation: 'landscape' });
    sheets().forEach((s, i) => {
      if (i) doc.addPage();
      doc.setFontSize(14);
      doc.text(`PACT BD Pipeline · ${s.title} · ${todayIso()}`, 14, 14);
      if (!s.rows.length) return;
      const columns = Object.keys(s.rows[0]);
      autoTable(doc, { startY: 20, head: [columns], body: s.rows.map(r => Object.values(r).map(v => String(v ?? ''))), styles: { fontSize: 7 }, headStyles: { fillColor: [15, 32, 65] } });
    });
    doc.save('BD_report.pdf');
  };
  const word = () => downloadReport('BD_report.docx', `PACT BD Pipeline report · ${todayIso()}`, sheets())
    .catch((e: Error) => toast({ title: 'Could not create the report', description: e.message, variant: 'destructive' }));

  const [year, mon] = month.split('-').map(Number);
  const move = (by: number) => setMonth(new Date(Date.UTC(year, mon - 1 + by, 1)).toISOString().slice(0, 7));
  const blanks = (new Date(Date.UTC(year, mon - 1, 1)).getUTCDay() + 6) % 7; // week starts on Monday
  const days = Array.from({ length: new Date(Date.UTC(year, mon, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const events = (day: string) => [
    ...bids.filter(b => !['no_go', 'cancelled'].includes(b.status) && deadlineLocal(b.deadline, b.deadline_offset).startsWith(day))
      .map(b => ({ key: b.id, bid: b, text: `Deadline: ${bidName(b)}`, deadline: true })),
    ...(withTasks ? tasks.filter(t => !t.done_at && t.due === day).flatMap(t => {
      const b = bids.find(x => x.id === t.bid_id);
      return b ? [{ key: t.id, bid: b, text: `BD ${b.bd_no}: ${t.name}`, deadline: false }] : [];
    }) : []),
  ];

  return (
    <div className="space-y-4">
      <FilterBar label="Filters:" icon={Filter}
        onClear={Object.values(f).some(Boolean) && (() => setF({ from: '', to: '', category: '', client_name: '', country: '', priority: '', person: '', sector: '' }))}
        actions={
          <ReportExportGate resource="crm">
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={excel} data-testid="button-export-bd-report-excel"><FileSpreadsheet className="mr-1 h-3.5 w-3.5 text-emerald-700" />Excel</Button>
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={pdf} data-testid="button-export-bd-report-pdf"><Download className="mr-1 h-3.5 w-3.5 text-indigo-700" />PDF</Button>
            <ActionButton size="sm" variant="outline" className="h-8 text-xs" onClick={word} data-testid="button-export-bd-report-word"><FileText className="mr-1 h-3.5 w-3.5 text-sky-700" />Word</ActionButton>
          </ReportExportGate>
        }>
        <label className="text-xs">Added from <input type="date" className={select} value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></label>
        <label className="text-xs">to <input type="date" className={select} value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></label>
        {([['category', 'category'], ['client_name', 'client'], ['country', 'country'], ['priority', 'priority']] as const).map(([k, l]) => (
          <select key={k} aria-label={`Report ${l}`} className={select} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}>
            <option value="">Any {l}</option>
            {unique(k).map(v => <option key={v}>{v}</option>)}
          </select>
        ))}
        <select aria-label="Report sector" className={select} value={f.sector} onChange={e => setF({ ...f, sector: e.target.value })}>
          <option value="">Any sector</option>
          {[...new Set(data.bids.flatMap(b => b.form?.sectors ?? []))].sort().map(x => <option key={x}>{x}</option>)}
        </select>
        <select aria-label="Report person" className={select} value={f.person} onChange={e => setF({ ...f, person: e.target.value })}>
          <option value="">Any person</option>
          {[...new Set(data.members.map(m => m.user_id))].map(id => <option key={id} value={id}>{data.people[id] ?? 'Unknown user'}</option>)}
        </select>
      </FilterBar>
      <KpiRow>
        <Kpi label="Bids in this report" value={bids.length} note={`of ${data.bids.length} in the register`} icon={Layers} tone="navy" />
        <Kpi label="Sent to clients" value={bids.filter(b => b.client_submitted_at).length} note="Submissions recorded" icon={Send} tone="teal" />
        <Kpi label="Bids won" value={bids.filter(b => b.status === 'won').length} note={money(bids.filter(b => b.status === 'won'))} icon={Trophy} tone="green" />
        <Kpi label="Open tasks" value={tasks.filter(t => !t.done_at).length} note={`${tasks.filter(t => !t.done_at && t.due && t.due < todayIso()).length} overdue`} icon={ListChecks} tone="amber" />
      </KpiRow>
      <div className="flex flex-wrap gap-1.5">
        {VIEWS.map(([key, label, Icon]) => <Pill key={key} active={view === key} onClick={() => setView(key)} className="px-3 py-1.5"><Icon className="h-3.5 w-3.5" />{label}</Pill>)}
      </div>

      {view === 'board' && (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {COLUMNS.map(([name, statuses]) => {
            const items = bids.filter(b => statuses.includes(b.status));
            return (
              <div key={name} className="w-56 shrink-0 space-y-2 rounded-xl border bg-muted/40 p-2">
                <p className="text-xs font-semibold">{name} ({items.length})</p>
                {items.map(b => (
                  <button key={b.id} type="button" onClick={() => open(b.id)} className="w-full rounded-lg border bg-card p-2 text-left text-xs shadow-sm hover:shadow">
                    <span className="block font-medium">{bidName(b)}</span>
                    <span className="block text-muted-foreground">{b.client_name}</span>
                    <span className="block">{deadlineLocal(b.deadline, b.deadline_offset).slice(0, 10) || 'No deadline'}</span>
                    <span className="block text-muted-foreground">{goLabel(b)}{['preparation', 'quality_check', 'final_signoff', 'submitted'].includes(b.status) ? ` · ${health(b)} · ${statusLabel(b)}` : ''}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {view === 'calendar' && (
        <Panel title="Deadlines and tasks">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Button type="button" size="icon" variant="outline" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" /></Button>
            <b>{new Date(Date.UTC(year, mon - 1, 1)).toLocaleString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b>
            <Button type="button" size="icon" variant="outline" aria-label="Next month" onClick={() => move(1)}><ChevronRight className="h-4 w-4" /></Button>
            <label className="ml-auto flex items-center gap-1 text-xs"><input type="checkbox" checked={withTasks} onChange={e => setWithTasks(e.target.checked)} />Show task dates</label>
          </div>
          <div className="overflow-x-auto">
            <div className="grid min-w-[700px] grid-cols-7 gap-1 text-xs">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <p key={d} className="font-semibold text-muted-foreground">{d}</p>)}
              {Array.from({ length: blanks }, (_, i) => <div key={`blank${i}`} />)}
              {days.map(day => (
                <div key={day} className={`min-h-[72px] rounded-md border p-1 ${day === todayIso() ? 'border-primary' : ''} ${data.config.calendar.weekend.includes(new Date(`${day}T00:00:00Z`).getUTCDay()) || data.config.calendar.holidays.includes(day) ? 'bg-muted/50' : ''}`}>
                  <p className="text-muted-foreground">{Number(day.slice(8))}</p>
                  {events(day).map(e => (
                    <button key={e.key} type="button" onClick={() => open(e.bid.id)} title={e.text}
                      className={`mb-0.5 block w-full truncate rounded px-1 text-left ${e.deadline ? 'bg-red-100 text-red-800' : 'bg-sky-100 text-sky-800'}`}>{e.text}</button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </Panel>
      )}

      {view === 'workload' && (
        <Panel title="Workload by person">
          <table className="w-full">
            <thead className={tableHead}><tr>{['Person', 'Open tasks', 'Overdue', 'Writing sections', 'Bids'].map(h => <th key={h} className="p-1">{h}</th>)}</tr></thead>
            <tbody>
              {load.map(w => (
                <tr key={w.key} className="border-t align-top">
                  <td className="p-1 font-medium">{w.name}{w.clash && <span className="block text-xs text-amber-700">High and Low priority work at once</span>}</td>
                  <td className="p-1">{w.open}</td>
                  <td className={`p-1 ${w.overdue ? 'font-bold text-red-700' : ''}`}>{w.overdue}</td>
                  <td className="p-1 text-xs">{w.writing.map((s, i) => <button key={i} type="button" className="block text-left underline" onClick={() => open(s.bid.id)}>BD {s.bid.bd_no} {s.section}{s.deadline ? ` · ${s.deadline}` : ''}</button>)}</td>
                  <td className="p-1">
                    <button type="button" className="underline" onClick={() => setPicked(picked === w.key ? null : w.key)}>{w.bidIds.length}</button>
                    {picked === w.key && bids.filter(b => w.bidIds.includes(b.id)).map(b => <button key={b.id} type="button" className="block text-left text-xs underline" onClick={() => open(b.id)}>{bidName(b)}</button>)}
                  </td>
                </tr>
              ))}
              {!load.length && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">No open tasks or writing sections.</td></tr>}
            </tbody>
          </table>
        </Panel>
      )}

      {view === 'charts' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Average days in each step">
            {!activity ? <LineSkeleton lines={8} /> : durations.some(d => d.bids) ? (
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={durations} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} /><Tooltip />
                  <Bar dataKey="Days" fill="#1D3461" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : <p className="py-6 text-center text-muted-foreground">Appears once bids move between steps.</p>}
          </Panel>
          {([['client_name', 'Results by donor'], ['country', 'Results by country'], ['category', 'Results by category'], ['sector', 'Results by sector']] as const).map(([key, title]) => (
            <Panel key={key} title={title}>
              {bids.length ? (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={resultsBy(bids, key)}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} width={28} tick={{ fontSize: 11 }} /><Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Won" stackId="a" fill="#10b981" /><Bar dataKey="Lost" stackId="a" fill="#ef4444" />
                    <Bar dataKey="Open" stackId="a" fill="#1D3461" /><Bar dataKey="Not pursued" stackId="a" fill="#94a3b8" />
                  </BarChart>
                </ResponsiveContainer>
              ) : <p className="py-6 text-center text-muted-foreground">No bids yet.</p>}
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
