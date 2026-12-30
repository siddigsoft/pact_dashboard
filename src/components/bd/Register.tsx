import { useState } from 'react';
import { CalendarClock, ClipboardList, Columns3, FileSpreadsheet, Layers, Plus, Search, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FilterBar, Kpi, KpiRow, TableCard, selectClass, tableHead } from './ui';
import { STATUS_LABELS, statusLabel, daysLeft, deadlineLocal, goLabel, OPEN, type Bid } from '@/lib/bd/bids';
import { exportToExcel } from '@/utils/report-export';
import { ReportExportGate } from '@/components/auth/ReportExportGate';
import type { BdData } from './data';

export const registerRow = (b: Bid) => ({
  'BD No.': b.bd_no, Category: b.category ?? '', Objective: b.objective ?? '', 'Client / market': b.client_name ?? '',
  Opportunity: b.title, Country: b.country ?? '', Sectors: (b.form?.sectors ?? []).join('; '),
  'Estimated value': b.estimated_value ? `${b.currency ?? ''} ${Number(b.estimated_value).toLocaleString()}`.trim() : '', 'Go/No-Go': goLabel(b), Priority: b.priority ?? '', 'Task responsible': b.task_responsible ?? '',
  'Supporting team': b.supporting_team ?? '', 'Start date': b.start_date ?? '',
  Deadline: deadlineLocal(b.deadline, b.deadline_offset).replace('T', ' '), Status: statusLabel(b),
  'Challenges and next steps': b.next_steps ?? '',
});

export function Register({ data, canEdit, open, create }: {
  data: BdData; canEdit: boolean; open: (id: string) => void; create: () => void;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [hidden, setHidden] = useState<string[]>([]);
  const [sort, setSort] = useState<{ column: string; up: boolean } | null>(null);
  const rows = data.bids.filter(b => (!status || b.status === status)
    && Object.values(registerRow(b)).join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  if (sort) {
    const value = (b: Bid) => registerRow(b)[sort.column as keyof ReturnType<typeof registerRow>];
    rows.sort((a, b) => String(value(a)).localeCompare(String(value(b)), undefined, { numeric: true }) * (sort.up ? 1 : -1));
  }
  const columns = Object.keys(registerRow({ tasks: [] } as unknown as Bid)) as (keyof ReturnType<typeof registerRow>)[];
  const shown = columns.filter(c => !hidden.includes(c));
  const open_ = data.bids.filter(b => OPEN.includes(b.status));
  const due = open_.filter(b => { const d = daysLeft(b); return d !== null && d >= 0 && d <= 14; }).length;
  const won = data.bids.filter(b => b.status === 'won').length;
  return (
    <div className="space-y-4">
      <KpiRow>
        <Kpi label="All opportunities" value={data.bids.length} note={`${rows.length} shown`} icon={ClipboardList} tone="navy" />
        <Kpi label="Still open" value={open_.length} note="Not yet submitted or closed" icon={Layers} tone="teal" />
        <Kpi label="Due within 14 days" value={due} note="Open bids" icon={CalendarClock} tone="amber" />
        <Kpi label="Won bids" value={won} note="All time" icon={Trophy} tone="green" />
      </KpiRow>
      <FilterBar onClear={!!(search || status) && (() => { setSearch(''); setStatus(''); })}
        actions={<>
          <details className="relative">
            <summary className="flex h-8 cursor-pointer list-none items-center gap-1 rounded-md border px-3 text-xs font-medium hover:bg-muted"><Columns3 className="h-3.5 w-3.5" />Columns</summary>
            <div className="absolute right-0 z-20 mt-1 w-56 rounded-md border bg-popover p-2 text-sm shadow-md">
              {columns.filter(c => c !== 'Opportunity').map(c => (
                <label key={c} className="flex items-center gap-2 py-0.5">
                  <input type="checkbox" checked={!hidden.includes(c)} onChange={e => setHidden(e.target.checked ? hidden.filter(x => x !== c) : [...hidden, c])} />{c}
                </label>
              ))}
            </div>
          </details>
          <ReportExportGate resource="crm">
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" disabled={!rows.length} onClick={() => exportToExcel(rows.map(registerRow), 'BD Pipeline', 'BD_pipeline.xlsx')}><FileSpreadsheet className="mr-1 h-3.5 w-3.5" />Excel</Button>
          </ReportExportGate>
          {canEdit && <Button type="button" size="sm" className="h-8 text-xs" onClick={create}><Plus className="mr-1 h-3.5 w-3.5" />New opportunity</Button>}
        </>}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <Input className="h-8 min-h-0 w-60 rounded-md py-1 pl-7 pr-2 text-xs md:text-xs" placeholder="Search the register…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <select aria-label="Filter by status" className={selectClass} value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {Object.entries(STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </FilterBar>
      <TableCard>
        <table className="w-full min-w-[1400px] text-xs">
          <thead className={tableHead}><tr>{shown.map(c => (
            <th key={c} className="p-2" aria-sort={sort?.column === c ? (sort.up ? 'ascending' : 'descending') : undefined}>
              <button type="button" className="font-semibold uppercase" onClick={() => setSort({ column: c, up: sort?.column === c ? !sort.up : true })}>
                {c}{sort?.column === c && <span aria-hidden> {sort.up ? '▲' : '▼'}</span>}
              </button>
            </th>
          ))}</tr></thead>
          <tbody>
            {rows.map(b => {
              const values = registerRow(b);
              const days = daysLeft(b);
              const urgent = OPEN.includes(b.status) && days !== null && days <= 14;
              return (
                <tr key={b.id} className="border-t cursor-pointer hover:bg-muted/50 align-top" onClick={() => open(b.id)}>
                  {shown.map(c => (
                    <td key={c} className={`p-2 ${c === 'Deadline' && urgent ? (days! < 0 ? 'text-red-700 font-bold' : 'text-amber-700 font-bold') : ''}`}>
                      {c === 'Opportunity' ? <button type="button" className="text-left font-medium underline">{values[c]}</button> : values[c]}
                    </td>
                  ))}
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={shown.length} className="p-6 text-muted-foreground">No opportunities found.</td></tr>}
          </tbody>
        </table>
      </TableCard>
    </div>
  );
}
