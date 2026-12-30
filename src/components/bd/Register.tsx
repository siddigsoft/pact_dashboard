import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { STATUS_LABELS, statusLabel, daysLeft, deadlineLocal, goLabel, OPEN, type Bid } from '@/lib/bd/bids';
import { exportToExcel } from '@/utils/report-export';
import { ReportExportGate } from '@/components/auth/ReportExportGate';
import type { BdData } from './data';

export const registerRow = (b: Bid) => ({
  'BD No.': b.bd_no, Category: b.category ?? '', Objective: b.objective ?? '', 'Client / market': b.client_name ?? '',
  Opportunity: b.title, 'Go/No-Go': goLabel(b), Priority: b.priority ?? '', 'Task responsible': b.task_responsible ?? '',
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
  const rows = data.bids.filter(b => (!status || b.status === status)
    && Object.values(registerRow(b)).join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const columns = Object.keys(registerRow({ tasks: [] } as unknown as Bid)) as (keyof ReturnType<typeof registerRow>)[];
  const shown = columns.filter(c => !hidden.includes(c));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search the register…" value={search} onChange={e => setSearch(e.target.value)} />
        <select aria-label="Filter by status" className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {Object.entries(STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <ReportExportGate resource="crm">
          <Button type="button" variant="outline" disabled={!rows.length} onClick={() => exportToExcel(rows.map(registerRow), 'BD Pipeline', 'BD_pipeline.xlsx')}><Download className="h-4 w-4 mr-1" /> Excel</Button>
        </ReportExportGate>
        <details className="relative">
          <summary className="flex h-9 cursor-pointer list-none items-center rounded-md border px-3 text-sm">Columns</summary>
          <div className="absolute z-20 mt-1 w-56 rounded-md border bg-popover p-2 text-sm shadow-md">
            {columns.filter(c => c !== 'Opportunity').map(c => (
              <label key={c} className="flex items-center gap-2 py-0.5">
                <input type="checkbox" checked={!hidden.includes(c)} onChange={e => setHidden(e.target.checked ? hidden.filter(x => x !== c) : [...hidden, c])} />{c}
              </label>
            ))}
          </div>
        </details>
        {canEdit && <Button type="button" onClick={create}><Plus className="h-4 w-4 mr-1" /> New opportunity</Button>}
      </div>
      <Card><CardContent className="p-0 overflow-x-auto">
        <table className="w-full min-w-[1400px] text-xs">
          <thead className="bg-muted text-left"><tr>{shown.map(c => <th key={c} className="p-2">{c}</th>)}</tr></thead>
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
      </CardContent></Card>
    </div>
  );
}
