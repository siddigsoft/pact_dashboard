import { useState } from 'react';
import { ArrowLeft, Building2, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, FileSpreadsheet, FileText, Flag, Paperclip, PenLine, Plus, Save, Target, Trash2, Upload, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { latestCv } from '@/lib/bd/experts';
import { AFFILIATIONS, OFFSETS, SUBMISSION_TYPES, buildTemplate, readTemplate, type TemplateContext } from '@/lib/bd/template';
import { approvalsNeeded, deadlineLocal, ownerLabel, scoreBid, suggestTasks, todayIso, daysLeft, type Bid, type BidFormData, type Criterion, type Row } from '@/lib/bd/bids';
import { BD_ROLES, FIXED_REQUIRED, criteriaFor, mergeBdConfig, missingRequired } from '@/lib/bd/settings';
import { Attachments } from './Attachments';
import { KeyExperts } from './KeyExperts';
import { db, type BdData } from './data';
import { ActionButton, Panel, Pill, Spinner } from './ui';
import { Progress } from '@/components/ui/progress';

const STEPS = ['1. Opportunity', '2. About the project', '3. Team and delivery', '4. Selection and plan'];
const select = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';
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

/** Several choices at once: press to add or remove. */
function Chips({ label, options, value, onChange }: { label: React.ReactNode; options: string[]; value: string[]; onChange: (v: string[]) => void }) {
  // Values typed in an imported file stay visible so they can be removed
  const all = [...options, ...value.filter(v => !options.includes(v))];
  return (
    <div className="space-y-1.5" role="group">
      <p className="text-xs font-medium">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {all.map(o => <Pill key={o} active={value.includes(o)} onClick={() => onChange(value.includes(o) ? value.filter(x => x !== o) : [...value, o])}>{o}</Pill>)}
      </div>
    </div>
  );
}
const Options = ({ id, values }: { id: string; values: string[] }) => <datalist id={id}>{values.map(v => <option key={v} value={v} />)}</datalist>;

const Star = () => <span className="text-red-600 after:content-['_*']" title="Required" />;

function Field({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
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

  const [imported, setImported] = useState<{ file: string; warnings: string[] } | null>(null);
  const [reading, setReading] = useState(false);
  const people = [...new Set(data.members.map(m => data.people[m.user_id]).filter(Boolean))];
  // Anyone with an account can be given a writing section
  const accounts = [...new Set(Object.values(data.people).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const context = (): TemplateContext => ({ config, clients: donors.map(d => d.name), people: accounts });
  const getTemplate = async () => {
    try {
      // Someone may have changed the settings since this page was opened
      const { data: saved } = await db.from('bd_settings').select('config').eq('id', 1).maybeSingle();
      const book = await buildTemplate({ ...context(), config: saved ? mergeBdConfig(saved.config) : config });
      const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      // Dated, so a new download is not mistaken for an older copy
      const file = `PACT_BD_template_${todayIso()}_${new Date().toTimeString().slice(0, 5).replace(':', '')}.xlsx`;
      const link = Object.assign(document.createElement('a'), { href: url, download: file });
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Some browsers start the download after the click returns
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast({ title: 'Template downloaded', description: `Look in your Downloads folder for ${file}.`, variant: 'success' });
    } catch (e) {
      toast({ title: 'Could not create the template', description: (e as Error).message, variant: 'destructive' });
    }
  };
  const importFile = async (file: File) => {
    setReading(true);
    try {
      const { default: ExcelJS } = await import('exceljs');
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(await file.arrayBuffer()).catch(() => { throw new Error('Choose an Excel file (.xlsx).'); });
      const result = readTemplate(book, context());
      if (v.title?.trim() && !confirm('Replace what is in the form with the contents of this file? Fields left empty in the file are kept.')) return;
      const merged: BidFormData = { ...form, ...result.form };
      const client = result.bid.client_name ?? v.client_name;
      merged.partner_id = donors.find(d => d.name.trim().toLowerCase() === client?.trim().toLowerCase())?.id ?? null;
      // Experts already in the database keep their history and latest CV
      if (result.form.experts) merged.experts = result.form.experts.map(r => {
        const e = (data.experts ?? []).find(x => x.full_name.trim().toLowerCase() === r.name?.trim().toLowerCase());
        return e ? { ...r, expert_id: e.id, cv: latestCv(e.id, data.expertFiles)?.name ?? '' } : r;
      });
      const date = result.local || local;
      const category = result.bid.category ?? v.category;
      set({
        ...result.bid, form: merged,
        tasks: suggestTasks(date.slice(0, 10), todayIso(), config, result.bid.weekend_working ?? !!v.weekend_working, category),
      });
      setLocal(date);
      setStep(0);
      setImported({ file: file.name, warnings: result.warnings });
      toast({ title: 'File read into the form', description: 'Check the four steps, then save.', variant: 'success' });
    } catch (e) {
      toast({ title: 'Could not import', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setReading(false);
    }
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

  const needed = new Set([...FIXED_REQUIRED, ...config.required]);
  const mark = (key: string, label: string) => (needed.has(key) ? <>{label}<Star /></> : label);
  const text = (key: keyof Bid, label: string, type = 'text') => (
    <Field label={mark(key, label)}><Input type={type} value={(v[key] as string) ?? ''} onChange={e => set({ [key]: e.target.value || (type === 'date' ? null : '') })} /></Field>
  );
  const long = (key: 'about' | 'purpose' | 'rationale' | 'sow', label: string) => (
    <Field label={mark(key, label)}><Textarea rows={4} value={form[key]} onChange={e => setForm({ [key]: e.target.value })} /></Field>
  );
  const list = (label: string, key: 'category' | 'priority', options: string[]) => (
    <Field label={mark(key, label)}>
      <select className={select} value={v[key] ?? ''} onChange={e => (key === 'category' ? setCategory(e.target.value) : set({ [key]: e.target.value }))}>
        <option value="">Choose…</option>
        {options.map(o => <option key={o}>{o}</option>)}
      </select>
    </Field>
  );
  const check = (key: 'new_client' | 'new_geography' | 'new_consortium' | 'above_threshold' | 'require_two', label: string) => (
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!v[key]} onChange={e => set({ [key]: e.target.checked })} />{label}</label>
  );
  const suggestions: Record<string, string> = {
    'experts.position': 'bd-positions', 'support.position': 'bd-positions', 'support.role': 'bd-positions',
    'partners.country': 'bd-countries', 'writing.name': 'bd-writers', 'writing.affiliation': 'bd-affiliations',
    'deliverables.duration': 'bd-durations',
  };
  const pick = (label: string, key: 'client_type' | 'assignment_type' | 'duration' | 'language' | 'channel', options: string[]) => (
    <Field label={mark(key, label)}>
      <select className={select} value={form[key] ?? ''} onChange={e => setForm({ [key]: e.target.value })}>
        <option value="">Choose…</option>
        {[...options, ...(form[key] && !options.includes(form[key]!) ? [form[key]!] : [])].map(o => <option key={o}>{o}</option>)}
      </select>
    </Field>
  );
  const teams = Object.entries(BD_ROLES).filter(([k]) => k.startsWith('owner_') || k.startsWith('bd_')).map(([, n]) => n);
  const missing = [
    !v.title?.trim() && 'Project name', !v.client_name?.trim() && 'Client', !v.category && 'Category', !local && 'Deadline',
    !result && 'Selection checks answered, with weights adding up to 100',
    changedChecks && !v.weights_reason?.trim() && 'Reason for changing the checks',
    v.require_two && !v.require_two_reason?.trim() && 'Reason for two approvals',
    ...missingRequired({ ...v, form }, config),
  ].filter(Boolean) as string[];
  const table = ({ key, title, columns }: typeof WRITING | (typeof TABLES)[number]) => {
    const rows: Row[] = form[key];
    return (
      <Panel key={key} title={needed.has(key) ? `${title} *` : title} icon={key === 'writing' ? PenLine : key === 'deliverables' ? ClipboardList : Users} body="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap md:flex-nowrap gap-2">
            {columns.map(([col, label]) => (
              <Input key={col} aria-label={`${title}: ${label}`} placeholder={label} type={col === 'deadline' ? 'date' : 'text'} list={suggestions[`${key}.${col}`]} value={r[col] ?? ''}
                onChange={e => setForm({ [key]: rows.map((x, j) => (j === i ? { ...x, [col]: e.target.value } : x)) })} />
            ))}
            <Button type="button" size="icon" variant="ghost" aria-label="Remove row" onClick={() => setForm({ [key]: rows.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setForm({ [key]: [...rows, {}] })}><Plus className="h-4 w-4 mr-1" /> Add row</Button>
      </Panel>
    );
  };
  const setCheck = (i: number, patch: Partial<Criterion>) => set({ criteria: criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  return (
    <div className="space-y-4">
      <Button type="button" variant="ghost" size="sm" onClick={() => onDone(id)}><ArrowLeft className="h-4 w-4 mr-1" /> Back</Button>
      <h2 className="text-lg font-bold text-[#0F2041] dark:text-foreground">{bid ? `Edit BD ${bid.bd_no}` : 'New opportunity'}</h2>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3 dark:border-teal-900 dark:bg-teal-950/40">
        <FileSpreadsheet className="h-5 w-5 text-teal-700" />
        <p className="min-w-[220px] flex-1 text-xs"><b className="block text-sm">Fill it in Excel instead</b>Get the template, fill all four steps, then import it. You check the form before anything is saved.</p>
        <Button type="button" size="sm" variant="outline" onClick={() => void getTemplate()}><FileSpreadsheet className="mr-1 h-4 w-4" />Get Excel template</Button>
        <label className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full bg-[#0F2041] px-4 text-xs font-semibold text-white hover:bg-[#1D3461]">
          {reading ? <Spinner /> : <Upload className="h-4 w-4" />}{reading ? 'Reading the file…' : 'Import from Excel'}
          <input type="file" aria-label="Import from Excel" accept=".xlsx" className="sr-only" disabled={reading}
            onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importFile(file); }} />
        </label>
      </div>
      {imported && (
        <div className={`rounded-xl border p-3 text-xs ${imported.warnings.length ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/30' : 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30'}`} role="status">
          <p className="font-semibold">{imported.file}: {imported.warnings.length ? `imported, with ${imported.warnings.length} thing(s) to check` : 'imported'}. Not saved yet.</p>
          {imported.warnings.map(w => <p key={w}>• {w}</p>)}
        </div>
      )}
      <Options id="bd-positions" values={config.lists.positions} />
      <Options id="bd-countries" values={config.lists.countries} />
      <Options id="bd-durations" values={config.lists.durations} />
      <Options id="bd-people" values={people} />
      <Options id="bd-writers" values={accounts} />
      <Options id="bd-affiliations" values={AFFILIATIONS} />
      <div className="space-y-2 rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap gap-1.5">
          {STEPS.map((s, i) => <Pill key={s} active={i === step} onClick={() => setStep(i)} className="px-3 py-1.5">{s}</Pill>)}
        </div>
        <Progress value={step + 1} max={STEPS.length} indicatorClassName="bg-teal-600" aria-label="Form progress" />
      </div>
      <p className="text-xs text-muted-foreground"><span className="text-red-600">*</span> Required. The project name is needed to save a draft; the rest before Go/No-Go.</p>
      <div className="space-y-4">
        {step === 0 && (
          <>
            <Panel title="The opportunity" icon={Building2} body="space-y-3">
              <div className="grid gap-3 md:grid-cols-2">
                {text('title', 'Project name / opportunity')}
                <div className="space-y-1">
                  <Field label={mark('client_name', 'Client or target market')}>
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
                {pick('Client type', 'client_type', config.lists.client_types)}
                <Field label={mark('country', 'Country or area')}><Input list="bd-countries" value={v.country ?? ''} onChange={e => set({ country: e.target.value })} /></Field>
                {text('objective', 'Objective')}
              </div>
              <Chips label={mark('sectors', 'Sectors')} options={config.lists.sectors} value={form.sectors ?? []} onChange={sectors => setForm({ sectors })} />
            </Panel>
            <Panel title="Type and priority" icon={Flag}>
              <div className="grid gap-3 md:grid-cols-3">
                <Field label={mark('submission_type', 'Submission type')}>
                  <select className={select} value={v.submission_type ?? ''} onChange={e => set({ submission_type: e.target.value })}>
                    {SUBMISSION_TYPES.map(t => <option key={t}>{t}</option>)}
                  </select>
                </Field>
                {list('Category', 'category', config.lists.categories)}
                {list('Priority', 'priority', config.lists.priorities)}
                {pick('Assignment type', 'assignment_type', config.lists.assignment_types)}
                {pick('Expected duration', 'duration', config.lists.durations)}
                {pick('Proposal language', 'language', config.lists.languages)}
                {pick('Submission channel', 'channel', config.lists.channels)}
              </div>
            </Panel>
            <Panel title="Dates and value" icon={CalendarDays}>
              <div className="grid gap-3 md:grid-cols-3">
                {text('start_date', 'Start date', 'date')}
                <Field label={mark('deadline', 'Deadline date and time')}>
                  <Input type="datetime-local" value={local} onChange={e => { setLocal(e.target.value); set({ tasks: suggest(e.target.value.slice(0, 10)) }); }} />
                </Field>
                <Field label="Deadline time zone">
                  <select className={select} value={v.deadline_offset ?? '+00:00'} onChange={e => set({ deadline_offset: e.target.value })}>
                    {OFFSETS.map(([o, l]) => <option key={o} value={o}>{l}</option>)}
                  </select>
                </Field>
                <Field label={mark('estimated_value', 'Estimated value')}>
                  <Input type="number" min={0} value={v.estimated_value ?? ''} onChange={e => set({ estimated_value: e.target.value === '' ? null : Number(e.target.value) })} />
                </Field>
                <Field label={mark('currency', 'Currency')}>
                  <select className={select} value={v.currency ?? ''} onChange={e => set({ currency: e.target.value })}>
                    {[...new Set([config.approvals.currency, 'USD', 'EUR', 'GBP', 'SDG', 'UGX', 'KES', 'CHF', v.currency].filter(Boolean) as string[])].map(c => <option key={c}>{c}</option>)}
                  </select>
                </Field>
              </div>
            </Panel>
            <Panel title="Team and source" icon={Users} body="space-y-3">
              <div className="grid gap-3 md:grid-cols-2">
                <Field label={mark('task_responsible', 'Task responsible')}><Input list="bd-people" value={v.task_responsible ?? ''} onChange={e => set({ task_responsible: e.target.value })} /></Field>
              </div>
              <Chips label={mark('supporting_team', 'Supporting team')} options={teams} value={(v.supporting_team ?? '').split(';').map(x => x.trim()).filter(Boolean)}
                onChange={list_ => set({ supporting_team: list_.join('; ') })} />
              <Chips label={mark('referrals', 'Referred by')} options={config.lists.referrals} value={form.referrals} onChange={referrals => setForm({ referrals })} />
            </Panel>
          </>
        )}
        {step === 1 && (
          <>
            <Panel title="About the project" icon={FileText} body="space-y-3">
              {long('about', 'About the project')}
              {long('purpose', 'Assignment purpose and objective')}
              {long('rationale', 'Project rationale and objective')}
              {long('sow', 'Project description (scope of work)')}
            </Panel>
            <Panel title="Documents and files" icon={Paperclip}>
              {id ? <Attachments bidId={id} category={v.category} submissionType={v.submission_type} editable /> : <p className="text-xs text-muted-foreground">Save the draft to attach files.</p>}
            </Panel>
          </>
        )}
        {step === 2 && (
          <>
            <Panel title={needed.has('experts') ? 'Key experts *' : 'Key experts'} icon={Users}><KeyExperts data={data} bidId={id} rows={form.experts} onChange={experts => setForm({ experts })} /></Panel>
            {TABLES.map(table)}
          </>
        )}
        {step === 3 && (
          <>
            <Panel title="Selection checks *" icon={Target} body="space-y-3">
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
            </Panel>
            {table(WRITING)}
            <p className="text-xs text-muted-foreground">On Go, each row becomes a task for the named person, due on the date given. A name without an account stays with the BD lead.</p>
            <Panel title="Suggested task dates" icon={CalendarDays} body="space-y-2">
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
            </Panel>
            <div className={`rounded-xl border p-3 text-sm ${missing.length ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/30' : 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30'}`}>
              <p className="flex items-center gap-1.5 font-semibold">
                {missing.length ? <CircleAlert className="h-4 w-4 text-amber-700" /> : <CheckCircle2 className="h-4 w-4 text-emerald-700" />}
                {missing.length ? 'Still needed before Go/No-Go' : 'Ready. Save, review, then send for Go/No-Go.'}
              </p>
              {missing.map(m => <p key={m} className="text-xs">• {m}</p>)}
            </div>
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {step > 0 && <Button type="button" variant="outline" onClick={() => setStep(step - 1)}><ChevronLeft className="mr-1 h-4 w-4" />Previous</Button>}
        {step < 3 && <Button type="button" variant="outline" onClick={() => setStep(step + 1)}>Next step<ChevronRight className="ml-1 h-4 w-4" /></Button>}
        <ActionButton variant="outline" className="ml-auto" disabled={saving} onClick={() => save(false)}><Save className="mr-1 h-4 w-4" />Save draft</ActionButton>
        <ActionButton disabled={saving} onClick={() => save(true)}>Save and review</ActionButton>
      </div>
    </div>
  );
}
