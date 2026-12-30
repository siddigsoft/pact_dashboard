import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { OPEN, SELECTED, STATUS_LABELS, bidHealth, daysLeft, deadlineLocal, money, nextTask, ownerLabel, type Bid } from '@/lib/bd/bids';
import type { BdData } from './data';

const HEALTH: Record<string, string> = { Red: 'bg-red-100 text-red-700', Amber: 'bg-amber-100 text-amber-800', Green: 'bg-green-100 text-green-700' };
const select = 'h-9 rounded-md border border-input bg-background px-2 text-sm';

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card><CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">{children}</CardContent></Card>;
}
const Empty = () => <p className="text-xs text-muted-foreground">Nothing here.</p>;

function BidLine({ bid, note, open }: { bid: Bid; note: string; open: (id: string) => void }) {
  return (
    <button type="button" onClick={() => open(bid.id)} className="flex w-full justify-between gap-2 rounded px-1 py-1 text-left hover:bg-muted">
      <span className="truncate">BD {bid.bd_no} · {bid.title}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{note}</span>
    </button>
  );
}

const leftText = (b: Bid) => {
  const d = daysLeft(b);
  return d === null ? 'No deadline' : d < 0 ? `${-d} days past` : `${d} days left`;
};

export function Overview({ data, open }: { data: BdData; open: (id: string) => void }) {
  const [filter, setFilter] = useState({ category: '', priority: '', country: '' });
  const bids = data.bids.filter(b => (Object.keys(filter) as (keyof typeof filter)[]).every(k => !filter[k] || b[k] === filter[k]));
  const unique = (k: keyof Bid) => [...new Set(data.bids.map(b => b[k]).filter(Boolean))] as string[];
  const waiting = bids.filter(b => data.pending.some(p => p.bid_id === b.id));
  const atRisk = bids.filter(b => OPEN.includes(b.status) && bidHealth(b, data.config) !== 'Green' && daysLeft(b) !== null);
  const count = (statuses: string[]) => bids.filter(b => statuses.includes(b.status)).length;
  const went = bids.filter(b => [...SELECTED, 'submitted', 'won', 'lost', 'shortlisted'].includes(b.status)).length;
  const refused = count(['no_go']);
  const upcoming = bids.filter(b => OPEN.includes(b.status)).filter(b => { const d = daysLeft(b); return d !== null && d >= 0 && d <= 30; })
    .sort((a, b) => daysLeft(a)! - daysLeft(b)!);
  const spread = (k: 'client_name' | 'country' | 'category' | 'priority') =>
    Object.entries(bids.reduce<Record<string, number>>((m, b) => ({ ...m, [b[k] || 'Not set']: (m[b[k] || 'Not set'] ?? 0) + 1 }), {}))
      .sort((a, b) => b[1] - a[1]).slice(0, 8);
  const stats: [string, string | number][] = [
    ['Open', count(OPEN)], ['Selected (Go)', count(SELECTED)], ['Submitted', count(['submitted'])], ['Won', count(['won'])], ['Lost', count(['lost'])],
    ['Go rate', went + refused ? `${Math.round((went / (went + refused)) * 100)}%` : '—'],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(['category', 'priority', 'country'] as const).map(k => (
          <select key={k} aria-label={`Filter by ${k}`} className={select} value={filter[k]} onChange={e => setFilter({ ...filter, [k]: e.target.value })}>
            <option value="">Any {k}</option>
            {unique(k).map(v => <option key={v}>{v}</option>)}
          </select>
        ))}
      </div>
      <div className="grid gap-3 grid-cols-2 md:grid-cols-6">
        {stats.map(([label, value]) => <Card key={label}><CardContent className="p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-xl font-bold">{value}</p></CardContent></Card>)}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title={`Needs your decision (${waiting.length})`}>
          {waiting.length ? waiting.map(b => <BidLine key={b.id} bid={b} open={open} note={`${b.rag?.toUpperCase()} · ${leftText(b)}`} />) : <Empty />}
        </Panel>
        <Panel title={`At risk (${atRisk.length})`}>
          {atRisk.length ? atRisk.map(b => <BidLine key={b.id} bid={b} open={open} note={`${bidHealth(b, data.config)} · ${leftText(b)}`} />) : <Empty />}
        </Panel>
        <Panel title="Pipeline by stage">
          {Object.keys(STATUS_LABELS).filter(s => count([s])).map(s => (
            <p key={s} className="flex justify-between"><span>{STATUS_LABELS[s]} ({count([s])})</span><span>{money(bids.filter(b => b.status === s))}</span></p>
          ))}
          {!bids.length && <Empty />}
        </Panel>
        <Panel title="Deadlines in the next 30 days">
          {upcoming.length ? upcoming.map(b => <BidLine key={b.id} bid={b} open={open} note={`${deadlineLocal(b.deadline, b.deadline_offset).slice(0, 10)} · ${leftText(b)}`} />) : <Empty />}
        </Panel>
        <Panel title="No-Go reasons">
          {refused ? bids.filter(b => b.status === 'no_go').map(b => (
            <BidLine key={b.id} bid={b} open={open} note={data.decisions.filter(d => d.bid_id === b.id && d.decision === 'no_go').map(d => d.comment).join('; ')} />
          )) : <Empty />}
        </Panel>
        <Panel title="Spread">
          <div className="grid grid-cols-2 gap-3">
            {([['client_name', 'Client'], ['country', 'Country'], ['category', 'Category'], ['priority', 'Priority']] as const).map(([k, label]) => (
              <div key={k}><p className="text-xs font-semibold">{label}</p>{spread(k).map(([name, n]) => <p key={name} className="flex justify-between gap-2 text-xs"><span className="truncate">{name}</span><span>{n}</span></p>)}</div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

export function SelectedProjects({ data, open }: { data: BdData; open: (id: string) => void }) {
  const rows = data.bids.filter(b => SELECTED.includes(b.status)).sort((a, b) => (daysLeft(a) ?? 9999) - (daysLeft(b) ?? 9999));
  return (
    <Card><CardContent className="p-0 overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted text-left text-xs"><tr>{['Opportunity', 'Stage', 'Days left', 'Next step and owner', 'Conditions', 'Health'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map(b => {
            const task = nextTask(b);
            const health = bidHealth(b, data.config);
            return (
              <tr key={b.id} className="border-t cursor-pointer hover:bg-muted/50" onClick={() => open(b.id)}>
                <td className="p-2"><button type="button" className="text-left font-medium">BD {b.bd_no} · {b.title}</button><p className="text-xs text-muted-foreground">{b.client_name}</p></td>
                <td className="p-2">{STATUS_LABELS[b.status]}</td>
                <td className="p-2">{leftText(b)}</td>
                <td className="p-2">{task ? `${task.name} · ${ownerLabel(task.owner)} · ${task.due}` : '—'}</td>
                <td className="p-2">{b.conditions?.length || '—'}</td>
                <td className="p-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${HEALTH[health]}`}>{health}</span></td>
              </tr>
            );
          })}
          {!rows.length && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No selected projects yet. Bids appear here after a Go.</td></tr>}
        </tbody>
      </table>
    </CardContent></Card>
  );
}
