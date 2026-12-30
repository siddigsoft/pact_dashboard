import { useState } from 'react';
import { AlertTriangle, ArrowLeft, Download, FileSpreadsheet, FileText, Plus, Trash2, Upload, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ReportExportGate } from '@/components/auth/ReportExportGate';
import { useToast } from '@/hooks/use-toast';
import { exportToExcel } from '@/utils/report-export';
import {
  RELATIONSHIPS, cvStatus, duplicatesOf, filterExperts, latestCv, overlapping, tenderHistory,
  type Expert, type ExpertFile, type ExpertFilter,
} from '@/lib/bd/experts';
import { downloadCv, type CvStyle } from '@/lib/bd/cv';
import { statusLabel, type Row } from '@/lib/bd/bids';
import { db, type BdData } from './data';

const select = 'h-9 rounded-md border border-input bg-background px-2 text-sm';
const BLANK: Partial<Expert> = { full_name: '', languages: [], education: [], employment: [], assignments: [], relationship: 'external' };
const KINDS = { cv: 'CV', certificate: 'Certificate', letter: 'Agreement or commitment letter' } as const;
const LISTS: { key: 'languages' | 'education' | 'employment' | 'assignments'; title: string; columns: [string, string, string?][] }[] = [
  { key: 'languages', title: 'Languages', columns: [['language', 'Language'], ['speaking', 'Speaking level'], ['reading', 'Reading level'], ['writing', 'Writing level']] },
  { key: 'education', title: 'Education', columns: [['degree', 'Degree or diploma'], ['institution', 'Institution'], ['year', 'Year']] },
  { key: 'employment', title: 'Employment record', columns: [['from', 'From', 'month'], ['to', 'To (empty if current)', 'month'], ['employer', 'Employer'], ['position', 'Position'], ['country', 'Country'], ['duties', 'Main duties']] },
  { key: 'assignments', title: 'Relevant assignments', columns: [['name', 'Assignment'], ['year', 'Year'], ['client', 'Client'], ['location', 'Country'], ['role', 'Role'], ['description', 'What they did']] },
];

export function Experts({ data, canEdit, selected, select: choose, openBid, reload }: {
  data: BdData; canEdit: boolean; selected: string | null; select: (id: string | null) => void; openBid: (id: string) => void; reload: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<ExpertFilter>({ text: '', country: '', language: '', minYears: '', tender: '', relationship: '' });
  if (!data.experts) return <p className="text-sm text-destructive">The experts database is not ready. Run supabase/migrations/20261231_bd_experts.sql in Supabase, then press Refresh.</p>;
  const expert = data.experts.find(e => e.id === selected);
  if (selected === 'new' && canEdit) return <ExpertForm key="new" data={data} expert={null} onBack={() => choose(null)} saved={async id => { await reload(); choose(id); }} />;
  if (expert) return <ExpertDetail key={expert.id} data={data} expert={expert} canEdit={canEdit} back={() => choose(null)} openBid={openBid} reload={reload} />;

  const rows = filterExperts(data.experts, data.bids, filter);
  const exportRows = () => rows.map(e => {
    const history = tenderHistory(e.id, data.bids);
    return {
      Name: e.full_name, Profession: e.profession ?? '', Specialisations: e.specialisations ?? '', 'Years of experience': e.years_experience ?? '',
      Relationship: RELATIONSHIPS[e.relationship], 'Partner firm': e.partner_firm ?? '', Nationality: e.nationality ?? '', 'Countries worked in': e.countries ?? '',
      Languages: e.languages.map(l => l.language).join(', '), Email: e.email ?? '', Phone: e.phone ?? '',
      Tenders: history.map(h => `BD ${h.bid.bd_no} ${h.bid.title} (${h.position || h.role || 'expert'}: ${h.state})`).join('; '),
    };
  });
  const input = (key: keyof ExpertFilter, label: string, type = 'text') => (
    <Input aria-label={label} placeholder={label} type={type} className="w-44" value={filter[key]} onChange={e => setFilter({ ...filter, [key]: e.target.value })} />
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-sm">
        {input('text', 'Name or skill')}{input('country', 'Country')}{input('language', 'Language')}{input('minYears', 'Minimum years', 'number')}{input('tender', 'Past tender or client')}
        <select aria-label="Relationship" className={select} value={filter.relationship} onChange={e => setFilter({ ...filter, relationship: e.target.value })}>
          <option value="">Any relationship</option>
          {Object.entries(RELATIONSHIPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <div className="ml-auto flex gap-2">
          {canEdit && <Button type="button" size="sm" onClick={() => choose('new')}><UserPlus className="mr-1 h-4 w-4" />New expert</Button>}
          <ReportExportGate resource="crm">
            <Button type="button" size="sm" variant="outline" disabled={!rows.length} onClick={() => exportToExcel(exportRows(), 'Key experts', 'BD_experts.xlsx')} data-testid="button-export-experts">
              <FileSpreadsheet className="mr-1 h-4 w-4" />Excel
            </Button>
          </ReportExportGate>
        </div>
      </div>
      <Card><CardContent className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs"><tr>{['Expert', 'Profession', 'Years', 'Relationship', 'Tenders', 'Latest result', 'CV'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map(e => {
              const history = tenderHistory(e.id, data.bids);
              const cv = cvStatus(e, data.expertFiles);
              return (
                <tr key={e.id} className="cursor-pointer border-t hover:bg-muted/50" onClick={() => choose(e.id)}>
                  <td className="p-2"><button type="button" className="text-left font-medium">{e.full_name}</button></td>
                  <td className="p-2">{e.profession}</td>
                  <td className="p-2">{e.years_experience}</td>
                  <td className="p-2">{RELATIONSHIPS[e.relationship]}</td>
                  <td className="p-2">{history.length}{overlapping(history) && <Badge variant="outline" className="ml-2 border-amber-400 text-amber-700">On overlapping bids</Badge>}</td>
                  <td className="p-2">{history.length ? history[0].state : '—'}</td>
                  <td className="p-2">{cv === 'none' ? <span className="text-muted-foreground">No CV</span> : cv === 'old' ? <span className="font-semibold text-amber-700">Over 12 months old</span> : 'Current'}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">{data.experts.length ? 'No expert matches these filters.' : 'No experts yet. Add one here, or name key experts on a bid and they are saved when it is sent for Go/No-Go.'}</td></tr>}
          </tbody>
        </table>
      </CardContent></Card>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card><CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">{children}</CardContent></Card>;
}

function ExpertDetail({ data, expert, canEdit, back, openBid, reload }: {
  data: BdData; expert: Expert; canEdit: boolean; back: () => void; openBid: (id: string) => void; reload: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<keyof typeof KINDS>('cv');
  const [position, setPosition] = useState('');
  const [withDob, setWithDob] = useState(false);
  const history = tenderHistory(expert.id, data.bids);
  const files = data.expertFiles.filter(f => f.expert_id === expert.id).sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));
  const dob = data.expertDob[expert.id];
  if (editing) return <ExpertForm data={data} expert={expert} onBack={() => setEditing(false)} saved={async () => { await reload(); setEditing(false); }} />;

  const fail = (title: string, message: string) => toast({ title, description: message, variant: 'destructive' });
  const upload = async (list: FileList | null) => {
    setBusy(true);
    for (const file of Array.from(list ?? [])) {
      // Storage keys must be plain ASCII; the real name is kept on the record
      const ext = /\.[a-z0-9]{1,8}$/i.exec(file.name)?.[0] ?? '';
      const path = `${expert.id}/${Date.now()}__${kind}${ext}`;
      const stored = await db.storage.from('bd-experts').upload(path, file);
      if (stored.error) { fail(`Could not upload ${file.name}`, stored.error.message); continue; }
      const { error } = await db.from('bd_expert_files').insert({ expert_id: expert.id, kind, path, name: file.name });
      if (error) { await db.storage.from('bd-experts').remove([path]); fail(`Could not save ${file.name}`, error.message); }
    }
    await reload();
    setBusy(false);
  };
  const openFile = async (f: ExpertFile) => {
    const { data: link, error } = await db.storage.from('bd-experts').createSignedUrl(f.path, 120, { download: f.name });
    if (error) return fail('Could not download', error.message);
    window.location.assign(link.signedUrl);
  };
  const removeFile = async (f: ExpertFile) => {
    if (!confirm(`Remove ${f.name}?`)) return;
    const { error } = await db.storage.from('bd-experts').remove([f.path]);
    if (error) return fail('Could not remove', error.message);
    const row = await db.from('bd_expert_files').delete().eq('id', f.id);
    if (row.error) fail('Could not remove', row.error.message);
    await reload();
  };
  const remove = async () => {
    if (!confirm(`Delete ${expert.full_name} and their files? This cannot be undone.`)) return;
    if (files.length) {
      const { error } = await db.storage.from('bd-experts').remove(files.map(f => f.path));
      if (error) return fail('Not deleted', error.message);
    }
    const { error } = await db.rpc('bd_delete_expert', { p_id: expert.id });
    if (error) return fail('Not deleted', error.message);
    back();
    await reload();
  };
  const cv = (style: CvStyle) => downloadCv(expert, style, { position, dob: withDob ? dob : null, tenders: history })
    .catch((e: Error) => fail('Could not create the CV', e.message));

  const info: [string, unknown][] = [
    ['Profession', expert.profession], ['Specialisations', expert.specialisations], ['Years of experience', expert.years_experience],
    ['Qualifications', expert.qualifications], ['Languages', expert.languages.map(l => l.language).join(', ')], ['Countries worked in', expert.countries],
    ['Email', expert.email], ['Phone', expert.phone], ['Nationality', expert.nationality], ['Country of residence', expert.residence],
    ['Relationship', RELATIONSHIPS[expert.relationship]], ['Partner firm', expert.partner_firm], ['Date of birth (restricted)', canEdit ? dob : null],
    ['Consent to store CV', expert.consent_on ? `${expert.consent_on}${expert.consent_note ? ` · ${expert.consent_note}` : ''}` : null],
  ];

  return (
    <div className="space-y-4">
      <Button type="button" variant="ghost" size="sm" onClick={back}><ArrowLeft className="mr-1 h-4 w-4" />All experts</Button>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-bold">{expert.full_name}</h2>
        {canEdit && <Button type="button" variant="outline" onClick={() => setEditing(true)}>Edit</Button>}
        {canEdit && !history.length && <Button type="button" variant="outline" onClick={() => void remove()}><Trash2 className="mr-1 h-4 w-4" />Delete</Button>}
      </div>
      {!expert.consent_on && <p className="flex items-center gap-1 text-sm text-amber-700"><AlertTriangle className="h-4 w-4" />No consent to store this person's CV is recorded.</p>}
      {cvStatus(expert, data.expertFiles) === 'old' && <p className="text-sm text-amber-700">The CV is more than 12 months old. Ask for an updated one.</p>}
      {overlapping(history) && <p className="text-sm text-amber-700">This person is proposed on more than one running bid.</p>}

      <Block title="Profile">
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {info.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([l, v]) => <div key={l}><dt className="text-xs text-muted-foreground">{l}</dt><dd>{String(v)}</dd></div>)}
        </dl>
      </Block>

      <Block title={`Tender history (${history.length})`}>
        {!history.length && <p className="text-muted-foreground">Not on any bid yet.</p>}
        {history.map((h, i) => (
          <button type="button" key={i} onClick={() => openBid(h.bid.id)} className="flex w-full flex-wrap items-center justify-between gap-2 border-t py-1 text-left hover:bg-muted">
            <span>BD {h.bid.bd_no} · {h.bid.title}<span className="block text-xs text-muted-foreground">{[h.bid.client_name, h.position, h.role, h.cv && `CV: ${h.cv}`, h.bid.created_at?.slice(0, 10), statusLabel(h.bid)].filter(Boolean).join(' · ')}</span></span>
            <Badge variant="outline">{h.state}</Badge>
          </button>
        ))}
      </Block>

      <Block title="CVs and documents">
        {!files.length && <p className="text-muted-foreground">Nothing uploaded.</p>}
        {files.map(f => (
          <div key={f.id} className="flex items-center gap-2">
            <span className="truncate">{f.name}</span>
            <span className="text-xs text-muted-foreground">{KINDS[f.kind]} · {f.uploaded_at.slice(0, 10)}{latestCv(expert.id, files)?.id === f.id ? ' · latest CV' : ''}</span>
            <Button type="button" size="icon" variant="ghost" aria-label={`Open ${f.name}`} onClick={() => void openFile(f)}><Download className="h-4 w-4" /></Button>
            {canEdit && <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${f.name}`} onClick={() => void removeFile(f)}><Trash2 className="h-4 w-4" /></Button>}
          </div>
        ))}
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-2">
            <select aria-label="Document type" className={select} value={kind} onChange={e => setKind(e.target.value as keyof typeof KINDS)}>
              {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <label className="inline-flex cursor-pointer items-center gap-1 font-medium underline">
              <Upload className="h-4 w-4" />{busy ? 'Uploading…' : 'Upload file'}
              <input type="file" className="hidden" disabled={busy} onChange={e => { void upload(e.target.files); e.target.value = ''; }} />
            </label>
          </div>
        )}
      </Block>

      <Block title="Create a CV in Word">
        <p className="text-muted-foreground">Built from this record. Check the donor's current template before submitting.</p>
        <Input aria-label="Position on the tender" placeholder="Position on the tender (optional)" value={position} onChange={e => setPosition(e.target.value)} />
        {canEdit && dob && <label className="flex items-center gap-2"><input type="checkbox" checked={withDob} onChange={e => setWithDob(e.target.checked)} />Include date of birth</label>}
        <ReportExportGate resource="crm">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => void cv('world_bank')} data-testid="button-export-cv-world-bank"><FileText className="mr-1 h-4 w-4" />World Bank style</Button>
            <Button type="button" variant="outline" onClick={() => void cv('un')} data-testid="button-export-cv-un"><FileText className="mr-1 h-4 w-4" />UN personal history</Button>
          </div>
        </ReportExportGate>
      </Block>
    </div>
  );
}

function ExpertForm({ data, expert, onBack, saved }: { data: BdData; expert: Expert | null; onBack: () => void; saved: (id: string) => Promise<void> }) {
  const { toast } = useToast();
  const [v, setV] = useState<Partial<Expert>>(expert ?? BLANK);
  const [dob, setDob] = useState(expert ? data.expertDob[expert.id] ?? '' : '');
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Expert>) => setV(x => ({ ...x, ...patch }));
  const similar = duplicatesOf(v, data.experts ?? []);
  const field = (key: keyof Expert, label: string, type = 'text') => (
    <label className="block space-y-1 text-xs font-medium">{label}
      <Input type={type} value={(v[key] as string | number) ?? ''} onChange={e => set({ [key]: e.target.value === '' ? null : type === 'number' ? Number(e.target.value) : e.target.value })} />
    </label>
  );
  const long = (key: 'specialisations' | 'qualifications' | 'countries' | 'memberships', label: string) => (
    <label className="block space-y-1 text-xs font-medium">{label}<Textarea rows={2} value={v[key] ?? ''} onChange={e => set({ [key]: e.target.value })} /></label>
  );

  const save = async () => {
    if (!v.full_name?.trim()) return toast({ title: 'A name is required', variant: 'destructive' });
    if (similar.length && !confirm(`This looks like ${similar.map(s => s.full_name).join(', ')}, already in the database. Save anyway?`)) return;
    setSaving(true);
    const { data: id, error } = await db.rpc('bd_save_expert', { p_expert: v, p_id: expert?.id ?? null, p_expected: expert?.updated_at ?? null, p_dob: dob || null });
    setSaving(false);
    if (error) return toast({ title: 'Not saved', description: error.message, variant: 'destructive' });
    toast({ title: 'Expert saved' });
    await saved(id);
  };

  return (
    <div className="space-y-4">
      <Button type="button" variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="mr-1 h-4 w-4" />Back</Button>
      <h2 className="text-lg font-bold">{expert ? `Edit ${expert.full_name}` : 'New expert'}</h2>
      {similar.length > 0 && <p className="flex items-center gap-1 text-sm text-amber-700"><AlertTriangle className="h-4 w-4" />Possible duplicate: {similar.map(s => s.full_name).join(', ')}</p>}
      <Block title="Identity and relationship">
        <div className="grid gap-3 md:grid-cols-3">
          {field('full_name', 'Full name')}{field('email', 'Email', 'email')}{field('phone', 'Phone')}{field('nationality', 'Nationality')}{field('residence', 'Country of residence')}
          <label className="block space-y-1 text-xs font-medium">Date of birth (optional, restricted)<Input type="date" value={dob} onChange={e => setDob(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium">Relationship
            <select className={`${select} w-full`} value={v.relationship} onChange={e => set({ relationship: e.target.value as Expert['relationship'] })}>
              {Object.entries(RELATIONSHIPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          {field('partner_firm', 'Partner firm')}{field('consent_on', 'Consent to store CV, given on', 'date')}{field('consent_note', 'How consent was given')}
        </div>
      </Block>
      <Block title="Skills">
        <div className="grid gap-3 md:grid-cols-2">
          {field('profession', 'Profession')}{field('years_experience', 'Years of experience', 'number')}
          {long('specialisations', 'Specialisations')}{long('qualifications', 'Key qualifications')}{long('countries', 'Countries worked in')}{long('memberships', 'Professional memberships')}
        </div>
      </Block>
      {LISTS.map(({ key, title, columns }) => {
        const rows: Row[] = v[key] ?? [];
        return (
          <Block key={key} title={title}>
            {rows.map((r, i) => (
              <div key={i} className="flex flex-wrap items-start gap-2 md:flex-nowrap">
                {columns.map(([col, label, type]) => (
                  <Input key={col} aria-label={`${title}: ${label}`} placeholder={label} title={label} type={type ?? 'text'} value={r[col] ?? ''}
                    onChange={e => set({ [key]: rows.map((x, j) => (j === i ? { ...x, [col]: e.target.value } : x)) })} />
                ))}
                <Button type="button" size="icon" variant="ghost" aria-label="Remove row" onClick={() => set({ [key]: rows.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => set({ [key]: [...rows, {}] })}><Plus className="mr-1 h-4 w-4" />Add row</Button>
          </Block>
        );
      })}
      <Button type="button" disabled={saving} onClick={() => void save()}>Save expert</Button>
    </div>
  );
}
