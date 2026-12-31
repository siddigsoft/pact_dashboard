import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Row } from '@/lib/bd/bids';
import { SYSTEM_CV, availabilityLabel, duplicatesOf, latestCv, latestPhoto, tenderHistory } from '@/lib/bd/experts';
import type { BdData } from './data';
import { ExpertPhoto } from './ExpertPhoto';

const select = 'h-9 rounded-md border border-input bg-background px-2 text-sm';
const COLUMNS: [string, string][] = [['name', 'Name'], ['position', 'Position'], ['profession', 'Profession'], ['role', 'Role'], ['experience', 'Experience']];

/** The Key experts table on the bid form: pick from the database first, or type a new name. */
export function KeyExperts({ data, rows, bidId, onChange, savedWhen = 'when the bid is sent for Go/No-Go' }: { data: BdData; rows: Row[]; bidId: string | null; onChange: (rows: Row[]) => void; savedWhen?: string }) {
  const experts = data.experts ?? [];
  const pick = (id: string) => {
    const e = experts.find(x => x.id === id);
    if (!e) return;
    onChange([...rows, {
      expert_id: e.id, name: e.full_name, profession: e.profession ?? '', position: '', role: '',
      experience: e.years_experience != null ? `${e.years_experience} years` : '', cv: latestCv(e.id, data.expertFiles)?.name ?? '',
    }]);
  };
  const edit = (i: number, patch: Row) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // Changing the name makes it a different person
  const rename = (i: number, name: string) => onChange(rows.map((r, j) => {
    if (j !== i) return r;
    const { expert_id: _id, cv: _cv, ...rest } = r;
    return { ...rest, name };
  }));

  return (
    <div className="space-y-2">
      {experts.length > 0 && (
        <select aria-label="Add from experts database" className={select} value="" onChange={e => pick(e.target.value)}>
          <option value="">Add from the experts database…</option>
          {experts.filter(e => !rows.some(r => r.expert_id === e.id)).map(e => <option key={e.id} value={e.id}>{e.full_name}{e.profession ? ` · ${e.profession}` : ''}</option>)}
        </select>
      )}
      {rows.map((r, i) => {
        const cvs = data.expertFiles.filter(f => f.expert_id === r.expert_id && f.kind === 'cv');
        const others = r.expert_id ? tenderHistory(r.expert_id, data.bids.filter(b => b.id !== bidId)) : [];
        const similar = !r.expert_id && r.name?.trim() ? duplicatesOf({ full_name: r.name }, experts) : [];
        return (
          <div key={i} className="space-y-1">
            <div className="flex flex-wrap gap-2 md:flex-nowrap">
              {r.expert_id && <ExpertPhoto name={r.name ?? ''} path={latestPhoto(r.expert_id, data.expertFiles)?.path} />}
              {COLUMNS.map(([col, label]) => (
                <Input key={col} aria-label={`Key experts: ${label}`} placeholder={label} list={col === 'position' || col === 'role' ? 'bd-positions' : undefined} value={r[col] ?? ''}
                  onChange={e => (col === 'name' ? rename(i, e.target.value) : edit(i, { [col]: e.target.value }))} />
              ))}
              {r.expert_id && (
                <select aria-label="CV used" className={select} value={r.cv ?? ''} onChange={e => edit(i, { cv: e.target.value })}>
                  <option value="">CV not chosen</option>
                  <option>{SYSTEM_CV}</option>
                  {cvs.map(f => <option key={f.id}>{f.name}</option>)}
                  {r.cv && r.cv !== SYSTEM_CV && !cvs.some(f => f.name === r.cv) && <option>{r.cv}</option>}
                </select>
              )}
              <Button type="button" size="icon" variant="ghost" aria-label="Remove row" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
            {r.expert_id && availabilityLabel(experts.find(e => e.id === r.expert_id) ?? {}) && (
              <p className="text-xs text-muted-foreground">{availabilityLabel(experts.find(e => e.id === r.expert_id)!)}</p>
            )}
            {similar.length > 0 && <p className="text-xs text-amber-700">{similar.map(s => s.full_name).join(', ')} is already in the database. Choose them from the list above.</p>}
            {others.some(o => o.live) && (
              <p className="text-xs text-amber-700">Also proposed on {others.filter(o => o.live).map(o => `BD ${o.bid.bd_no}`).join(', ')}, which is still running.</p>
            )}
          </div>
        );
      })}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...rows, {}])}><Plus className="mr-1 h-4 w-4" />Add a new name</Button>
      <p className="text-xs text-muted-foreground">New names are saved to the experts database {savedWhen}.</p>
    </div>
  );
}
