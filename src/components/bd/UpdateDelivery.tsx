import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { KeyExperts } from './KeyExperts';
import { db, type BdData } from './data';
import { ActionButton, Panel } from './ui';
import type { Bid, Row } from '@/lib/bd/bids';

type Key = 'experts' | 'support' | 'deliverables' | 'partners';
const TABLES: { key: Exclude<Key, 'experts'>; title: string; columns: [string, string][] }[] = [
  { key: 'support', title: 'Supporting roles', columns: [['name', 'Name'], ['position', 'Position'], ['profession', 'Profession'], ['role', 'Role'], ['experience', 'Experience']] },
  { key: 'deliverables', title: 'Deliverables and phasing', columns: [['task', 'Phase or task'], ['deliverable', 'Deliverable'], ['duration', 'Duration'], ['payment', 'Payment %']] },
  { key: 'partners', title: 'Consortium partners', columns: [['name', 'Name'], ['competency', 'Core competency'], ['country', 'Country'], ['contact', 'Contact']] },
];

/** After Go the bid form is locked; these lists can still be added to. The database decides who and when. */
export function UpdateDelivery({ bid, data, reload }: { bid: Bid; data: BdData; reload: () => Promise<void> }) {
  const { toast } = useToast();
  const won = bid.status === 'won';
  const [draft, setDraft] = useState<Record<Key, Row[]> | null>(null);
  const [stamp, setStamp] = useState(bid.updated_at);
  const [saving, setSaving] = useState(false);
  const label = won ? 'Update deliverables' : 'Update team and delivery';

  if (!draft) return (
    <Button type="button" variant="outline" onClick={() => {
      const f = bid.form ?? ({} as Partial<NonNullable<Bid['form']>>);
      setStamp(bid.updated_at);
      setDraft({ experts: f.experts ?? [], support: f.support ?? [], deliverables: f.deliverables ?? [], partners: f.partners ?? [] });
    }}><Pencil className="mr-1 h-4 w-4" />{label}</Button>
  );

  const set = (key: Key, rows: Row[]) => setDraft(d => ({ ...d!, [key]: rows }));
  const save = async () => {
    setSaving(true);
    // Rows left completely empty are not kept
    const form = Object.fromEntries(Object.entries(draft).map(([k, rows]) => [k, rows.filter(r => Object.values(r).some(v => String(v ?? '').trim()))]));
    const { error } = await db.rpc('bd_update_delivery', { p_id: bid.id, p_form: won ? { deliverables: form.deliverables } : form, p_expected: stamp });
    setSaving(false);
    if (error) {
      toast({
        title: 'Not saved', variant: 'destructive',
        description: /could not find the function/i.test(error.message) ? 'Run supabase/migrations/20270106_bd_update_delivery.sql in Supabase first.' : error.message,
      });
      return;
    }
    toast({ title: 'Saved', variant: 'success' });
    setDraft(null);
    await reload();
  };

  return (
    <Panel collapsible title={label} icon={Pencil} body="space-y-4">
      {!won && (
        <div className="space-y-1">
          <p className="text-sm font-semibold">Key experts</p>
          <KeyExperts data={data} bidId={bid.id} rows={draft.experts} onChange={rows => set('experts', rows)} savedWhen="when you save changes" />
        </div>
      )}
      {TABLES.filter(t => !won || t.key === 'deliverables').map(({ key, title, columns }) => (
        <div key={key} className="space-y-2">
          <p className="text-sm font-semibold">{title}</p>
          {draft[key].map((r, i) => (
            <div key={i} className="flex flex-wrap gap-2 md:flex-nowrap">
              {columns.map(([col, name]) => (
                <Input key={col} aria-label={`${title}: ${name}`} placeholder={name} value={r[col] ?? ''}
                  onChange={e => set(key, draft[key].map((x, j) => (j === i ? { ...x, [col]: e.target.value } : x)))} />
              ))}
              <Button type="button" size="icon" variant="ghost" aria-label="Remove row" onClick={() => set(key, draft[key].filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" aria-label={`Add row to ${title}`} onClick={() => set(key, [...draft[key], {}])}><Plus className="mr-1 h-4 w-4" />Add row</Button>
        </div>
      ))}
      <div className="flex gap-2">
        <ActionButton disabled={saving} onClick={save}>Save changes</ActionButton>
        <Button type="button" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
      </div>
    </Panel>
  );
}
