import { useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, Save, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { approvalsNeeded, deadlineLocal, ownerLabel, scoreBid, suggestTasks, todayIso, daysLeft, type Bid, type BidFormData, type Criterion, type Row } from '@/lib/bd/bids';
import { criteriaFor } from '@/lib/bd/settings';
import { Attachments } from './Attachments';
import { KeyExperts } from './KeyExperts';
import { db, type BdData } from './data';
import { ActionButton, Pill } from './ui';
import { Progress } from '@/components/ui/progress';

const STEPS = ['1. Opportunity', '2. About the project', '3. Team and delivery', '4. Selection and plan'];
const select = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';
const OFFSETS = [['+02:00', 'Sudan / CAT (UTC+2)'], ['+03:00', 'East Africa (UTC+3)'], ['+00:00', 'UTC'], ['+01:00', 'UTC+1'], ['+04:00', 'UTC+4'], ['-05:00', 'US Eastern (UTC−5)']];
const EMPTY_FORM: BidFormData = {
  referrals: [], assignment_type: '', duration: '', about: '', purpose: '', rationale: '', sow: '',
  experts: [], support: [], deliverables: [], partners: [], writing: [],
};
const TABLES: { key: 'support' | 'deliverables' | 'partners' | 'writing'; title: string; columns: [string, string][] }[] = [
  { key: 'support', title: 'Supporting roles', columns: [['name', 'Name'], ['position', 'Position'], ['profession', 'Profession'], ['role', 'Role'], ['experience', 'Experience']] },
  { key: 'deliverables', title: 'Deliverables and phasing', columns: [['task', 'Phase or task'], ['deliverable', 'Deliverable'], ['duration', 'Duration'], ['payment', 'Payment %']] },
  { key: 'partners', title: 'Consortium partners', columns: [['name', 'Name'], ['competency', 'Core competency'], ['country', 'Country'], ['contact', 'Contact']] },
];
const WRITING = { key: 'writing' as const, title: 'Writing assignments', columns: [['name', 'Name'], ['section', 'Section'], ['deadline', 'Deadline'], ['affiliation', 'PACT / consortium / expert']] as [string, string][] };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1 text-xs font-medium">{label}{children}</label>;
}

export function BidForm({ bid, data, onDone }: { bid: Bid | null; data: BdData; onDone: (id: string | null) => void }) {
  const { toast } = useToast();
  const { config } = data;
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [id, setId] = useState(bid?.id ?? null);
  const [stamp, setStamp] = useState(bid?.updated_at ?? null);
  const [local, setLocal] = useState(deadlineLocal(bid?.deadline ?? null, bid?.deadline_offset ?? null));
  const [v, setV] = useState<Partial<Bid>>(() => bid ?? {
    title: '', client_name: '', category: '', submission_type: 'Proposal', priority: config.lists.priorities[1] ?? '',
    country: '', objective: '', deadline_offset: '+02:00', currency: config.approvals.currency, tasks: [],
    criteria: config.scoring.criteria.map(c => ({ ...c, answer: null, note: '' })), start_date: todayIso(),
  });
  const form: BidFormData = { ...EMPTY_FORM, ...v.form };
  const criteria = (v.criteria ?? []) as Criterion[];
  const set = (patch: Partial<Bid>) => setV(x => ({ ...x, ...patch }));
  const setForm = (patch: Partial<BidFormData>) => set({ form: { ...form, ...patch } });

  const result = scoreBid(criteria, config.scoring);
  const route = approvalsNeeded(v, config);
  const left = local ? daysLeft({ deadline: `${local.slice(0, 10)}T12:00:00Z`, deadline_offset: '+00:00' }) : null;
  const shape = (list: { label: string; weight: number }[]) => JSON.stringify(list.map(c => [c.label, c.weight]));
  const changedChecks = shape(criteria) !== shape(criteriaFor(config, v.category));
  const blank = (category?: string | null) => criteriaFor(config, category).map(c => ({ ...c, answer: null, note: '' }));
  const suggest = (date = local.slice(0, 10), weekend = !!v.weekend_working, category = v.category) => suggestTasks(date, todayIso(), config, weekend, category);
  // Checks nobody has touched and the suggested dates follow the category
  const setCategory = (category: string) => set({
    category,
    ...(!changedChecks && criteria.every(c => c.answer === null && !c.note) ? { criteria: blank(category) } : {}),
    ...(local ? { tasks: suggest(local.slice(0, 10), !!v.weekend_working, category) } : {}),
  });

  const [added, setAdded] = useState<{ id: string; name: string }[]>([]);
  const donors = [...(data.donors ?? []), ...added];
  const addDonor = async () => {
    const name = v.client_name!.trim();
    const { data: donorId, error } = await db.rpc('bd_add_donor', { p_name: name });
    if (error) return toast({ title: 'Not added', description: error.message, variant: 'destructive' });
    setAdded(x => [...x, { id: donorId, name }]);
    setForm({ partner_id: donorId });
  };

  const save = async (close: boolean) => {
    if (!v.title?.trim()) { toast({ title: 'A project name is required', variant: 'destructive' }); setStep(0); return; }
    setSaving(true);
    const payload = {
      ...v, form,
      deadline: local ? `${local}:00${v.deadline_offset ?? '+00:00'}` : null,
      tasks: v.tasks?.length ? v.tasks : suggest(),
    };
    const { data: savedId, error } = await db.rpc('bd_save_bid', { p_bid: payload, p_id: id, p_expected: stamp });
    if (!error) {
      const { data: row } = await db.from('bd_bids').select('updated_at, tasks').eq('id', savedId).single();
      setId(savedId);
      setStamp(row?.updated_at ?? null);
      set({ tasks: row?.tasks ?? payload.tasks });
    }
    setSaving(false);
    if (error) { toast({ title: 'Not saved', description: error.message, variant: 'destructive' }); return; }
    toast({ title: 'Draft saved', variant: 'success' });
    if (close) onDone(savedId);
  };

  const text = (key: keyof Bid, label: string, type = 'text') => (
    <Field label={label}><Input type={type} value={(v[key] as string) ?? ''} onChange={e => set({ [key]: e.target.value || (type === 'date' ? null : '') })} /></Field>
  );
  const long = (key: 'about' | 'purpose' | 'rationale' | 'sow', label: string) => (
    <Field label={label}><Textarea rows={4} value={form[key]} onChange={e => setForm({ [key]: e.target.value })} /></Field>
  );
  const list = (label: string, key: 'category' | 'priority', options: string[]) => (
    <Field label={label}>
      <select className={select} value={v[key] ?? ''} onChange={e => (key === 'category' ? setCategory(e.target.value) : set({ [key]: e.target.value }))}>
        <option value="">Choose…</option>
        {options.map(o => <option key={o}>{o}</option>)}
      </select>
    </Field>
  );
  const check = (key: 'new_client' | 'new_geography' | 'new_consortium' | 'above_threshold' | 'require_two', label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!v[key]} onChange={e => set({ [key]: e.target.checked })} />{label}</label>
  );
  const table = ({ key, title, columns }: typeof WRITING | (typeof TABLES)[number]) => {
    const rows: Row[] = form[key];
    return (
      <div key={key} className="space-y-2">
        <p className="text-sm font-semibold">{title}</p>
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap md:flex-nowrap gap-2">
            {columns.map(([col, label]) => (
              <Input key={col} aria-label={`${title}: ${label}`} placeholder={label} type={col === 'deadline' ? 'date' : 'text'} value={r[col] ?? ''}
                onChange={e => setForm({ [key]: rows.map((x, j) => (j === i ? { ...x, [col]: e.target.value } : x)) })} />
            ))}
            <Button type="button" size="icon" variant="ghost" aria-label="Remove row" onClick={() => setForm({ [key]: rows.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setForm({ [key]: [...rows, {}] })}><Plus className="h-4 w-4 mr-1" /> Add row</Button>
      </div>
    );
  };
  const setCheck = (i: number, patch: Partial<Criterion>) => set({ criteria: criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  return (
    <div className="space-y-4">
      <Button type="button" variant="ghost" size="sm" onClick={() => onDone(id)}><ArrowLeft className="h-4 w-4 mr-1" /> Back</Button>
      <h2 className="text-lg font-bold">{bid ? `Edit BD ${bid.bd_no}` : 'New opportunity'}</h2>
      <div className="space-y-2 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {STEPS.map((s, i) => <Pill key={s} active={i === step} onClick={() => setStep(i)} className="px-3 py-1.5">{s}</Pill>)}
        </div>
        <Progress value={step + 1} max={STEPS.length} indicatorClassName="bg-teal-600" aria-label="Form progress" />
      </div>
      <Card className="rounded-xl shadow-sm"><CardContent className="p-4 space-y-4">
        {step === 0 && (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {text('title', 'Project name / opportunity')}
              <div className="space-y-1">
                <Field label="Client or target market">
                  <Input list="bd-donors" value={v.client_name ?? ''} onChange={e => {
                    const name = e.target.value;
                    const donor = donors.find(d => d.name.trim().toLowerCase() === name.trim().toLowerCase());
                    set({ client_name: name, form: { ...form, partner_id: donor?.id ?? null } });
                  }} />
                </Field>
                <datalist id="bd-donors">{donors.map(d => <option key={d.id} value={d.name} />)}</datalist>
                {data.donors && v.client_name?.trim() && !form.partner_id && !donors.some(d => d.name.trim().toLowerCase() === v.client_name!.trim().toLowerCase()) && (
                  <button type="button" className="text-xs underline" onClick={() => void addDonor()}>Add to the donor list shared with CRM</button>
                )}
              </div>
              {text('objective', 'Objective')}
              {text('country', 'Country or area')}
              <Field label="Submission type">
                <select className={select} value={v.submission_type ?? ''} onChange={e => set({ submission_type: e.target.value })}>
                  <option>Proposal</option><option>EOI</option>
                </select>
              </Field>
              {list('Category', 'category', config.lists.categories)}
              {list('Priority', 'priority', config.lists.priorities)}
              <Field label="Assignment type (for example LTA)"><Input value={form.assignment_type} onChange={e => setForm({ assignment_type: e.target.value })} /></Field>
              <Field label="Expected duration"><Input value={form.duration} onChange={e => setForm({ duration: e.target.value })} /></Field>
              {text('start_date', 'Start date', 'date')}
              <Field label="Deadline date and time">
                <Input type="datetime-local" value={local} onChange={e => { setLocal(e.target.value); set({ tasks: suggest(e.target.value.slice(0, 10)) }); }} />
              </Field>
              <Field label="Deadline time zone">
                <select className={select} value={v.deadline_offset ?? '+00:00'} onChange={e => set({ deadline_offset: e.target.value })}>
                  {OFFSETS.map(([o, l]) => <option key={o} value={o}>{l}</option>)}
                </select>
              </Field>
              <Field label="Estimated value (optional)">
                <Input type="number" min={0} value={v.estimated_value ?? ''} onChange={e => set({ estimated_value: e.target.value === '' ? null : Number(e.target.value) })} />
              </Field>
              <Field label="Currency"><Input maxLength={3} value={v.currency ?? ''} onChange={e => set({ currency: e.target.value.toUpperCase() })} /></Field>
              {text('task_responsible', 'Task responsible')}
              {text('supporting_team', 'Supporting team')}
            </div>
            <div className="flex flex-wrap gap-3">
              <span className="text-xs font-medium">Referred by:</span>
              {config.lists.referrals.map(r => (
                <label key={r} className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={form.referrals.includes(r)}
                    onChange={e => setForm({ referrals: e.target.checked ? [...form.referrals, r] : form.referrals.filter(x => x !== r) })} />{r}
                </label>
              ))}
            </div>
          </>
        )}
        {step === 1 && (
          <>
            {long('about', 'About the project')}
            {long('purpose', 'Assignment purpose and objective')}
            {long('rationale', 'Project rationale and objective')}
            {long('sow', 'Project description (scope of work)')}
            {id ? <Attachments bidId={id} editable /> : <p className="text-xs text-muted-foreground">Save the draft to attach files.</p>}
          </>
        )}
        {step === 2 && (
          <>
            <KeyExperts data={data} bidId={id} rows={form.experts} onChange={experts => setForm({ experts })} />
            {TABLES.map(table)}
          </>
        )}
        {step === 3 && (
          <>
            <p className="text-sm font-semibold">Selection checks</p>
            {criteria.map((c, i) => (
              <div key={i} className="grid gap-2 md:grid-cols-[1fr_90px_110px_1fr_40px] items-center">
                <Input aria-label="Check question" value={c.label} onChange={e => setCheck(i, { label: e.target.value })} />
                <Input aria-label={`Weight ${i + 1}`} type="number" min={0} value={c.weight} onChange={e => setCheck(i, { weight: Number(e.target.value) })} />
                <select aria-label={`Answer ${i + 1}`} className={select} value={c.answer === null ? '' : c.answer ? 'yes' : 'no'}
                  onChange={e => setCheck(i, { answer: e.target.value === '' ? null : e.target.value === 'yes' })}>
                  <option value="">Answer…</option><option value="yes">Yes</option><option value="no">No</option>
                </select>
                <Input aria-label="Note" placeholder="Short note or ToR page" value={c.note} onChange={e => setCheck(i, { note: e.target.value })} />
                <Button type="button" size="icon" variant="ghost" aria-label="Remove check" onClick={() => set({ criteria: criteria.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => set({ criteria: [...criteria, { label: '', weight: 0, answer: null, note: '' }] })}>
              <Plus className="h-4 w-4 mr-1" /> Add check from the ToR
            </Button>
            {changedChecks && <Field label="Reason for changing the checks or weights (required)"><Input value={v.weights_reason ?? ''} onChange={e => set({ weights_reason: e.target.value })} /></Field>}
            <div className="space-y-1">
              {check('new_client', 'New client')}
              {check('new_geography', 'New country or area for PACT')}
              {check('new_consortium', 'New consortium partner')}
              {config.approvals.budget_threshold !== null && check('above_threshold', `Above ${config.approvals.currency} ${config.approvals.budget_threshold.toLocaleString()}`)}
              {check('require_two', 'Ask for two approvals anyway')}
              {v.require_two && <Input aria-label="Reason for two approvals" placeholder="Reason (required)" value={v.require_two_reason ?? ''} onChange={e => set({ require_two_reason: e.target.value })} />}
            </div>
            <p className="rounded-md bg-muted p-3 text-sm">
              {result ? `Score ${result.score} (${result.rag.toUpperCase()}) · ${route} approval${route === 2 ? 's' : ''} needed`
                : `Answer every check, with weights adding up to 100 (now ${criteria.reduce((s, c) => s + c.weight, 0)}), to see the score and route.`}
            </p>
            {table(WRITING)}
            <div className="space-y-2">
              <p className="text-sm font-semibold">Suggested task dates</p>
              {left !== null && left <= config.calendar.weekend_work_days && !v.weekend_working && (
                <p className="text-xs text-amber-700">Only {left} days left. Consider turning on weekend working.</p>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={!!v.weekend_working}
                  onChange={e => set({ weekend_working: e.target.checked, tasks: suggest(local.slice(0, 10), e.target.checked) })} />
                Weekend working (online) for this bid
              </label>
              {!local && <p className="text-xs text-muted-foreground">Enter the deadline to see dates.</p>}
              {(v.tasks ?? []).map((t, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="flex-1 min-w-[200px]">{t.name} <span className="text-xs text-muted-foreground">· {ownerLabel(t.owner)}</span></span>
                  <Input type="date" aria-label={`Due date: ${t.name}`} className="w-40" value={t.due}
                    onChange={e => set({ tasks: (v.tasks ?? []).map((x, j) => (j === i ? { ...x, due: e.target.value } : x)) })} />
                </div>
              ))}
              {local && <Button type="button" size="sm" variant="outline" onClick={() => set({ tasks: suggest() })}>Suggest dates again</Button>}
            </div>
          </>
        )}
      </CardContent></Card>
      <div className="flex flex-wrap gap-2">
        {step > 0 && <Button type="button" variant="outline" onClick={() => setStep(step - 1)}><ChevronLeft className="mr-1 h-4 w-4" />Previous</Button>}
        {step < 3 && <Button type="button" variant="outline" onClick={() => setStep(step + 1)}>Next step<ChevronRight className="ml-1 h-4 w-4" /></Button>}
        <ActionButton variant="outline" className="ml-auto" disabled={saving} onClick={() => save(false)}><Save className="mr-1 h-4 w-4" />Save draft</ActionButton>
        <ActionButton disabled={saving} onClick={() => save(true)}>Save and review</ActionButton>
      </div>
    </div>
  );
}
