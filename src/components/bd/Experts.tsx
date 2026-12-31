import { useState } from 'react';
import { AlertTriangle, ArrowLeft, Briefcase, CalendarClock, Lock, Download, FileCheck2, FileSpreadsheet, FileText, FileWarning, FolderOpen, GraduationCap, History, IdCard, Plus, Save, Trash2, Upload, UserPlus, Users, Wrench, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ActionButton, FilterBar, Kpi, KpiRow, Panel, Spinner, TableCard, selectClass as select, tableHead } from './ui';
import { ReportExportGate } from '@/components/auth/ReportExportGate';
import { useToast } from '@/hooks/use-toast';
import { exportExperts } from '@/lib/bd/expertExport';
import {
  AVAILABILITY, EXPERT_LISTS, RATINGS, RELATIONSHIPS, availabilityLabel, webLink, cvStatus, duplicatesOf, filterExperts, latestCv, latestPhoto, overlapping, tenderHistory,
  type Expert, type ExpertFile, type ExpertFilter, type ExpertPrivate,
} from '@/lib/bd/experts';
import { downloadCv, type CvPhoto, type CvStyle } from '@/lib/bd/cv';
import { missingExpertFields } from '@/lib/bd/settings';
import { ExpertPhoto } from './ExpertPhoto';
import { cvPayload, toExpert } from '@/lib/bd/cvRead';
import { buildExpertTemplate, readExpertTemplate } from '@/lib/bd/expertTemplate';
import { downloadBook } from '@/lib/bd/template';
import { statusLabel, todayIso, type Row } from '@/lib/bd/bids';
import { db, type BdData } from './data';

const BLANK: Partial<Expert> = { full_name: '', languages: [], education: [], employment: [], assignments: [], relationship: 'external' };
const KINDS = { cv: 'CV', certificate: 'Certificate', letter: 'Agreement or commitment letter' } as const;

export function Experts({ data, canEdit, selected, select: choose, openBid, reload }: {
  data: BdData; canEdit: boolean; selected: string | null; select: (id: string | null) => void; openBid: (id: string) => void; reload: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<ExpertFilter>({ text: '', country: '', language: '', minYears: '', tender: '', relationship: '', sector: '', available: '' });
  const { toast } = useToast();
  if (!data.experts) return <p className="text-sm text-destructive">The experts database is not ready. Run supabase/migrations/20261231_bd_experts.sql in Supabase, then press Refresh.</p>;
  const expert = data.experts.find(e => e.id === selected);
  if (selected === 'new' && canEdit) return <ExpertForm key="new" data={data} expert={null} onBack={() => choose(null)} saved={async id => { await reload(); choose(id); }} />;
  if (expert) return <ExpertDetail key={expert.id} data={data} expert={expert} canEdit={canEdit} back={() => choose(null)} openBid={openBid} reload={reload} />;

  const rows = filterExperts(data.experts, data.bids, filter);
  const exportRows = () => rows.map(e => {
    const history = tenderHistory(e.id, data.bids);
    return {
      Name: e.full_name, Profession: e.profession ?? '', 'Professional sector': (e.sectors ?? []).join(', '), Specialisations: e.specialisations ?? '', 'Years of experience': e.years_experience ?? '',
      Relationship: RELATIONSHIPS[e.relationship], 'Partner firm': e.partner_firm ?? '', Availability: availabilityLabel(e), 'LinkedIn or portfolio': e.linkedin ?? '',
      ...(canEdit ? { 'Daily rate': data.expertPrivate?.[e.id]?.daily_rate ?? '', Currency: data.expertPrivate?.[e.id]?.rate_currency ?? '', Rating: data.expertPrivate?.[e.id]?.rating ?? '' } : {}), Nationality: e.nationality ?? '', 'Countries worked in': e.countries ?? '',
      Languages: e.languages.map(l => l.language).join(', '), Email: e.email ?? '', Phone: e.phone ?? '',
      Tenders: history.map(h => `BD ${h.bid.bd_no} ${h.bid.title} (${h.position || h.role || 'expert'}: ${h.state})`).join('; '),
    };
  });
  const input = (key: keyof ExpertFilter, label: string, type = 'text') => (
    <Input aria-label={label} placeholder={label} type={type} className="h-8 min-h-0 w-40 rounded-md px-2 py-1 text-xs md:text-xs" value={filter[key]} onChange={e => setFilter({ ...filter, [key]: e.target.value })} />
  );

  return (
    <div className="space-y-4">
      <KpiRow>
        <Kpi label="Experts" value={data.experts.length} note={`${rows.length} shown`} icon={Users} tone="navy" />
        <Kpi label="CV current" value={data.experts.filter(e => cvStatus(e, data.expertFiles) === 'current').length} note="Updated in the last 12 months" icon={FileCheck2} tone="green" />
        <Kpi label="CV missing or old" value={data.experts.filter(e => cvStatus(e, data.expertFiles) !== 'current').length} note="Ask for an updated CV" icon={FileWarning} tone="amber" />
        <Kpi label="On overlapping bids" value={data.experts.filter(e => overlapping(tenderHistory(e.id, data.bids))).length} note="On more than one running bid" icon={AlertTriangle} tone="red" />
      </KpiRow>
      <FilterBar onClear={Object.values(filter).some(Boolean) && (() => setFilter({ text: '', country: '', language: '', minYears: '', tender: '', relationship: '', sector: '', available: '' }))}
        actions={<>
          <ReportExportGate resource="crm">
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" disabled={!rows.length} onClick={() => void exportExperts(exportRows(), canEdit).catch((e: Error) => toast({ title: 'Could not create the Excel file', description: e.message, variant: 'destructive' }))} data-testid="button-export-experts">
              <FileSpreadsheet className="mr-1 h-3.5 w-3.5" />Excel
            </Button>
          </ReportExportGate>
          {canEdit && <Button type="button" size="sm" className="h-8 text-xs" onClick={() => choose('new')}><UserPlus className="mr-1 h-3.5 w-3.5" />New expert</Button>}
        </>}>
        {input('text', 'Name or skill')}{input('country', 'Country')}{input('language', 'Language')}{input('minYears', 'Minimum years', 'number')}{input('tender', 'Past tender or client')}
        <select aria-label="Professional sector" className={select} value={filter.sector} onChange={e => setFilter({ ...filter, sector: e.target.value })}>
          <option value="">Any professional sector</option>
          {[...new Set([...data.config.lists.expert_sectors, ...data.experts.flatMap(e => e.sectors ?? [])])].filter(Boolean).map(s => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="Availability" className={select} value={filter.available} onChange={e => setFilter({ ...filter, available: e.target.value })}>
          <option value="">Any availability</option>
          <option value="now">Available now</option>
        </select>
        <select aria-label="Relationship" className={select} value={filter.relationship} onChange={e => setFilter({ ...filter, relationship: e.target.value })}>
          <option value="">Any relationship</option>
          {Object.entries(RELATIONSHIPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </FilterBar>
      <TableCard>
        <table className="w-full text-sm">
          <thead className={tableHead}><tr>{['Expert', 'Profession', 'Professional sector', 'Years', 'Availability', ...(canEdit ? ['Rating'] : []), 'Relationship', 'Tenders', 'Latest result', 'CV'].map(h => <th key={h} className="p-2">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map(e => {
              const history = tenderHistory(e.id, data.bids);
              const cv = cvStatus(e, data.expertFiles);
              return (
                <tr key={e.id} className="cursor-pointer border-t hover:bg-muted/50" onClick={() => choose(e.id)}>
                  <td className="p-2"><button type="button" className="flex items-center gap-2 text-left font-medium"><ExpertPhoto name={e.full_name} path={latestPhoto(e.id, data.expertFiles)?.path} />{e.full_name}</button></td>
                  <td className="p-2">{e.profession}</td>
                  <td className="p-2">{e.sectors?.join(', ')}</td>
                  <td className="p-2">{e.years_experience}</td>
                  <td className="p-2">{availabilityLabel(e) || '—'}</td>
                  {canEdit && <td className="p-2">{data.expertPrivate?.[e.id]?.rating ? `${data.expertPrivate[e.id].rating}/5` : '—'}</td>}
                  <td className="p-2">{RELATIONSHIPS[e.relationship]}</td>
                  <td className="p-2">{history.length}{overlapping(history) && <Badge variant="outline" className="ml-2 border-amber-400 text-amber-700">On overlapping bids</Badge>}</td>
                  <td className="p-2">{history.length ? history[0].state : '—'}</td>
                  <td className="p-2">{cv === 'none' ? <span className="text-muted-foreground">No CV</span> : cv === 'old' ? <span className="font-semibold text-amber-700">Over 12 months old</span> : 'Current'}</td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={canEdit ? 10 : 9} className="p-6 text-center text-muted-foreground">{data.experts.length ? 'No expert matches these filters.' : 'No experts yet. Add one here, or name key experts on a bid and they are saved when it is sent for Go/No-Go.'}</td></tr>}
          </tbody>
        </table>
      </TableCard>
    </div>
  );
}

const Block = ({ title, icon, children }: { title: string; icon: LucideIcon; children: React.ReactNode }) => <Panel title={title} icon={icon} body="space-y-2">{children}</Panel>;

function ExpertDetail({ data, expert, canEdit, back, openBid, reload }: {
  data: BdData; expert: Expert; canEdit: boolean; back: () => void; openBid: (id: string) => void; reload: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<keyof typeof KINDS>('cv');
  const [position, setPosition] = useState('');
  const [withDob, setWithDob] = useState(false);
  const [withPhoto, setWithPhoto] = useState(true);
  const history = tenderHistory(expert.id, data.bids);
  const photo = latestPhoto(expert.id, data.expertFiles);
  const files = data.expertFiles.filter(f => f.expert_id === expert.id && f.kind !== 'photo').sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));
  const dob = data.expertDob[expert.id];
  const restricted = data.expertPrivate?.[expert.id];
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
    const stored = data.expertFiles.filter(f => f.expert_id === expert.id).map(f => f.path);
    if (stored.length) {
      const { error } = await db.storage.from('bd-experts').remove(stored);
      if (error) return fail('Not deleted', error.message);
    }
    const { error } = await db.rpc('bd_delete_expert', { p_id: expert.id });
    if (error) return fail('Not deleted', error.message);
    back();
    await reload();
  };
  const cv = async (style: CvStyle) => downloadCv(expert, style, { position, dob: withDob ? dob : null, tenders: history, photo: withPhoto && photo ? await loadPhoto(photo.path) : null })
    .catch((e: Error) => fail('Could not create the CV', e.message));

  const info: [string, unknown][] = [
    ['Profession', expert.profession], ['Professional sector', expert.sectors?.join(', ')], ['Specialisations', expert.specialisations], ['Years of experience', expert.years_experience],
    ['Qualifications', expert.qualifications], ['Languages', expert.languages.map(l => l.language).join(', ')], ['Countries worked in', expert.countries],
    ['Professional memberships', expert.memberships], ['Training and certificates', expert.training], ['Computer and other skills', expert.computer_skills],
    ['Publications', expert.publications], ['References', expert.referees],
    ['Email', expert.email], ['Phone', expert.phone], ['Nationality', expert.nationality], ['Country of residence', expert.residence],
    ['Relationship', RELATIONSHIPS[expert.relationship]], ['Partner firm', expert.partner_firm], ['Date of birth (restricted)', canEdit ? dob : null], ['Availability', availabilityLabel(expert)],
    ['Consent to store CV', expert.consent_on ? `${expert.consent_on}${expert.consent_note ? ` · ${expert.consent_note}` : ''}` : null],
  ];

  return (
    <div className="space-y-4">
      <Button type="button" variant="ghost" size="sm" onClick={back}><ArrowLeft className="mr-1 h-4 w-4" />All experts</Button>
      <div className="flex flex-wrap items-center gap-2">
        <ExpertPhoto name={expert.full_name} path={photo?.path} className="h-24 w-20" />
        <h2 className="mr-auto text-lg font-bold">{expert.full_name}</h2>
        {canEdit && <Button type="button" variant="outline" onClick={() => setEditing(true)}>Edit</Button>}
        {canEdit && !history.length && <Button type="button" variant="outline" onClick={() => void remove()}><Trash2 className="mr-1 h-4 w-4" />Delete</Button>}
      </div>
      {!expert.consent_on && <p className="flex items-center gap-1 text-sm text-amber-700"><AlertTriangle className="h-4 w-4" />No consent to store this person's CV is recorded.</p>}
      {cvStatus(expert, data.expertFiles) === 'old' && <p className="text-sm text-amber-700">The CV is more than 12 months old. Ask for an updated one.</p>}
      {overlapping(history) && <p className="text-sm text-amber-700">This person is proposed on more than one running bid.</p>}

      {expert.summary && <Block title="Executive summary" icon={FileText}><p className="whitespace-pre-wrap">{expert.summary}</p></Block>}

      <Block title="Profile" icon={IdCard}>
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {info.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([l, v]) => <div key={l}><dt className="text-xs text-muted-foreground">{l}</dt><dd>{String(v)}</dd></div>)}
        </dl>
      </Block>

      {expert.linkedin && <p><a className="underline" href={webLink(expert.linkedin)} target="_blank" rel="noopener noreferrer">LinkedIn or portfolio</a></p>}

      {canEdit && (restricted?.daily_rate != null || restricted?.rating || restricted?.notes) && (
        <Block title="Rate and performance (restricted)" icon={Lock}>
          {restricted.daily_rate != null && <p>Daily rate: {Number(restricted.daily_rate).toLocaleString()} {restricted.rate_currency}</p>}
          {!!restricted.rating && <p>Internal rating: {RATINGS[restricted.rating - 1]}</p>}
          {restricted.notes && <p className="whitespace-pre-wrap">{restricted.notes}</p>}
        </Block>
      )}

      <Block title={`Tender history (${history.length})`} icon={History}>
        {!history.length && <p className="text-muted-foreground">Not on any bid yet.</p>}
        {history.map((h, i) => (
          <button type="button" key={i} onClick={() => openBid(h.bid.id)} className="flex w-full flex-wrap items-center justify-between gap-2 border-t py-1 text-left hover:bg-muted">
            <span>BD {h.bid.bd_no} · {h.bid.title}<span className="block text-xs text-muted-foreground">{[h.bid.client_name, h.position, h.role, h.cv && `CV: ${h.cv}`, h.bid.created_at?.slice(0, 10), statusLabel(h.bid)].filter(Boolean).join(' · ')}</span></span>
            <Badge variant="outline">{h.state}</Badge>
          </button>
        ))}
      </Block>

      <Block title="CVs and documents" icon={FolderOpen}>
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
              {busy ? <Spinner /> : <Upload className="h-4 w-4" />}{busy ? 'Uploading…' : 'Upload file'}
              <input type="file" className="hidden" disabled={busy} onChange={e => { void upload(e.target.files); e.target.value = ''; }} />
            </label>
          </div>
        )}
      </Block>

      <Block title="Create a CV in Word" icon={FileText}>
        <p className="text-muted-foreground">Built from this record. Check the donor's current template before submitting.</p>
        <Input aria-label="Position on the tender" placeholder="Position on the tender (optional)" value={position} onChange={e => setPosition(e.target.value)} />
        {canEdit && dob && <label className="flex items-center gap-2"><input type="checkbox" checked={withDob} onChange={e => setWithDob(e.target.checked)} />Include date of birth</label>}
        {photo && <label className="flex items-center gap-2"><input type="checkbox" checked={withPhoto} onChange={e => setWithPhoto(e.target.checked)} />Include photo (some donors do not allow one)</label>}
        <ReportExportGate resource="crm">
          <div className="flex flex-wrap gap-2">
            <ActionButton variant="outline" onClick={() => cv('world_bank')} data-testid="button-export-cv-world-bank"><FileText className="mr-1 h-4 w-4" />World Bank style</ActionButton>
            <ActionButton variant="outline" onClick={() => cv('un')} data-testid="button-export-cv-un"><FileText className="mr-1 h-4 w-4" />UN personal history</ActionButton>
          </div>
        </ReportExportGate>
      </Block>
    </div>
  );
}

/** The photo as Word needs it, sized to fit a passport-style box. */
async function loadPhoto(path: string): Promise<CvPhoto | null> {
  try {
    const { data: blob, error } = await db.storage.from('bd-experts').download(path);
    if (error) return null;
    const image = await createImageBitmap(blob);
    const scale = Math.min(110 / image.width, 140 / image.height);
    return { data: await blob.arrayBuffer(), type: blob.type === 'image/png' ? 'png' : 'jpg', width: Math.round(image.width * scale), height: Math.round(image.height * scale) };
  } catch {
    return null;
  }
}

function ExpertForm({ data, expert, onBack, saved }: { data: BdData; expert: Expert | null; onBack: () => void; saved: (id: string) => Promise<void> }) {
  const { toast } = useToast();
  const [v, setV] = useState<Partial<Expert> & ExpertPrivate>(expert ? { ...expert, ...data.expertPrivate?.[expert.id] } : BLANK);
  const [dob, setDob] = useState(expert ? data.expertDob[expert.id] ?? '' : '');
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Expert> & ExpertPrivate) => setV(x => ({ ...x, ...patch }));
  const similar = duplicatesOf(v, data.experts ?? []);
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const current = expert ? latestPhoto(expert.id, data.expertFiles) : null;
  const required = data.config.expert_required;
  const mark = (key: string, label: string) => (required.includes(key) || key === 'full_name' ? `${label} *` : label);
  const pickPhoto = (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      return void toast({ title: 'Choose a JPG or PNG photo under 5 MB', variant: 'destructive' });
    }
    setPhoto({ file, url: URL.createObjectURL(file) });
  };
  const savePhoto = async (id: string, file: File) => {
    const path = `${id}/${Date.now()}__photo.${file.type === 'image/png' ? 'png' : 'jpg'}`;
    const stored = await db.storage.from('bd-experts').upload(path, file, { contentType: file.type });
    if (stored.error) return stored.error.message as string;
    const { error } = await db.from('bd_expert_files').insert({ expert_id: id, kind: 'photo', path, name: file.name });
    if (error) { await db.storage.from('bd-experts').remove([path]); return error.message as string; }
    // Only the newest photo is kept
    const old = data.expertFiles.filter(f => f.expert_id === id && f.kind === 'photo');
    if (old.length && !(await db.storage.from('bd-experts').remove(old.map(f => f.path))).error) {
      for (const f of old) await db.from('bd_expert_files').delete().eq('id', f.id);
    }
    return null;
  };
  const [imported, setImported] = useState<{ file: string; warnings: string[] } | null>(null);
  const [reading, setReading] = useState(false);
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [readingCv, setReadingCv] = useState(false);
  const readCv = async (file: File) => {
    setReadingCv(true);
    try {
      const sectors = data.config.lists.expert_sectors;
      const payload = await cvPayload(file);
      const { data: auth } = await db.auth.getSession();
      const response = await fetch('/api/read-cv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.session?.access_token ?? ''}` },
        body: JSON.stringify({ ...payload, sectors }),
      });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok || !answer.expert) throw new Error(answer.error ?? 'The CV could not be read. Try again.');
      const result = toExpert(answer.expert, sectors);
      if (!Object.keys(result.expert).length) throw new Error('Nothing could be read from this CV.');
      if (v.full_name?.trim() && !confirm('Replace what is in the form with the contents of this CV? Fields the CV does not give are kept.')) return;
      set(result.expert);
      if (result.dob) setDob(result.dob);
      setCvFile(file);
      setImported({ file: file.name, warnings: ['Read by AI. Check every section against the CV, as it can miss or misread details.'] });
    } catch (e) {
      toast({ title: 'Could not read the CV', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setReadingCv(false);
    }
  };
  const attachCv = async (id: string, file: File) => {
    const path = `${id}/${Date.now()}__cv${/\.[a-z0-9]+$/i.exec(file.name)?.[0] ?? ''}`;
    const stored = await db.storage.from('bd-experts').upload(path, file);
    if (stored.error) return stored.error.message as string;
    const { error } = await db.from('bd_expert_files').insert({ expert_id: id, kind: 'cv', path, name: file.name });
    if (error) { await db.storage.from('bd-experts').remove([path]); return error.message as string; }
    return null;
  };
  const getTemplate = async () => {
    try {
      // Dated, so a new download is not mistaken for an older copy
      const file = `PACT_expert_template_${todayIso()}_${new Date().toTimeString().slice(0, 5).replace(':', '')}.xlsx`;
      await downloadBook(await buildExpertTemplate(required, data.config.lists.expert_sectors), file);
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
      const result = readExpertTemplate(book, data.config.lists.expert_sectors);
      if (v.full_name?.trim() && !confirm('Replace what is in the form with the contents of this file? Fields left empty in the file are kept.')) return;
      set(result.expert);
      if (result.dob) setDob(result.dob);
      setImported({ file: file.name, warnings: result.warnings });
      toast({ title: 'File read into the form', description: 'Check the details, then save.', variant: 'success' });
    } catch (e) {
      toast({ title: 'Could not import', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setReading(false);
    }
  };
  const field = (key: keyof Expert, label: string, type = 'text') => (
    <label className="block space-y-1 text-xs font-medium">{mark(key, label)}
      <Input type={type} value={(v[key] as string | number) ?? ''} onChange={e => set({ [key]: e.target.value === '' ? null : type === 'number' ? Number(e.target.value) : e.target.value })} />
    </label>
  );
  const long = (key: 'summary' | 'specialisations' | 'qualifications' | 'countries' | 'memberships' | 'training' | 'computer_skills' | 'publications' | 'referees', label: string, rows = 2) => (
    <label className="block space-y-1 text-xs font-medium">{mark(key, label)}<Textarea rows={rows} value={v[key] ?? ''} onChange={e => set({ [key]: e.target.value })} /></label>
  );

  const save = async () => {
    if (!v.full_name?.trim()) return toast({ title: 'A name is required', variant: 'destructive' });
    const missing = missingExpertFields({ ...v, dob, photo: !!(photo || current) }, required);
    if (missing.length) return toast({ title: 'Required fields are empty', description: missing.join(', '), variant: 'destructive' });
    // Without the new SQL file these would be dropped without any message
    if (photo || v.availability || v.linkedin || v.daily_rate != null || v.rating || v.notes || v.sectors?.length || v.summary || v.training || v.computer_skills || v.publications || v.referees) {
      const check = await db.from('bd_experts').select('summary, sectors, availability').limit(1);
      if (check.error) return toast({ title: 'Not saved', description: 'Run supabase/migrations/20270107_bd_expert_details.sql in Supabase first, then save again.', variant: 'destructive' });
    }
    if (similar.length && !confirm(`This looks like ${similar.map(s => s.full_name).join(', ')}, already in the database. Save anyway?`)) return;
    setSaving(true);
    const { data: id, error } = await db.rpc('bd_save_expert', { p_expert: { ...v, daily_rate: v.daily_rate ?? null, rate_currency: v.rate_currency ?? null, rating: v.rating ?? null, notes: v.notes ?? null }, p_id: expert?.id ?? null, p_expected: expert?.updated_at ?? null, p_dob: dob || null });
    if (error) { setSaving(false); return toast({ title: 'Not saved', description: error.message, variant: 'destructive' }); }
    const photoError = photo ? await savePhoto(id, photo.file) : null;
    const cvError = cvFile ? await attachCv(id, cvFile) : null;
    if (cvError) toast({ title: 'The CV file was not attached', description: `${cvError}. Upload it on the expert page.`, variant: 'destructive' });
    setSaving(false);
    if (photoError) toast({ title: 'Expert saved, but not the photo', description: `${photoError}. Open the expert, press Edit and add it again.`, variant: 'destructive' });
    else toast({ title: 'Expert saved', variant: 'success' });
    await saved(id);
  };

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 shadow-sm">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="mr-1 h-4 w-4" />Back</Button>
        <h2 className="mr-auto text-lg font-bold">{expert ? `Edit ${expert.full_name}` : v.full_name?.trim() || 'New expert'}</h2>
        <ActionButton size="sm" loading={saving} onClick={save}><Save className="mr-1 h-4 w-4" />Save expert</ActionButton>
      </div>
      {!expert && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 dark:border-indigo-900 dark:bg-indigo-950/40">
          <FileText className="h-5 w-5 text-indigo-700" />
          <p className="min-w-[220px] flex-1 text-xs"><b className="block text-sm">Fill from any CV</b>Choose a PDF or Word CV in any layout. It is sent to Google's Gemini AI to be read, so make sure the person agreed. You check the form before anything is saved.</p>
          <label className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full bg-[#0F2041] px-4 text-xs font-semibold text-white hover:bg-[#1D3461]">
            {readingCv ? <Spinner /> : <Upload className="h-4 w-4" />}{readingCv ? 'Reading the CV… up to a minute' : 'Upload a CV'}
            <input type="file" aria-label="Upload a CV" accept=".pdf,.docx" className="sr-only" disabled={readingCv}
              onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void readCv(file); }} />
          </label>
        </div>
      )}
      {!expert && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3 dark:border-teal-900 dark:bg-teal-950/40">
          <FileSpreadsheet className="h-5 w-5 text-teal-700" />
          <p className="min-w-[220px] flex-1 text-xs"><b className="block text-sm">Fill it in Excel instead</b>Get the template, fill it for one expert, then import it. You check the form before anything is saved.</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void getTemplate()}><FileSpreadsheet className="mr-1 h-4 w-4" />Get Excel template</Button>
          <label className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-full bg-[#0F2041] px-4 text-xs font-semibold text-white hover:bg-[#1D3461]">
            {reading ? <Spinner /> : <Upload className="h-4 w-4" />}{reading ? 'Reading the file…' : 'Import from Excel'}
            <input type="file" aria-label="Import from Excel" accept=".xlsx" className="sr-only" disabled={reading}
              onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void importFile(file); }} />
          </label>
        </div>
      )}
      {imported && (
        <div className={`rounded-xl border p-3 text-xs ${imported.warnings.length ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/30' : 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30'}`} role="status">
          <p className="font-semibold">{imported.file}: {imported.warnings.length ? `imported, with ${imported.warnings.length} thing(s) to check` : 'imported'}. Not saved yet.</p>
          {imported.warnings.map(w => <p key={w}>• {w}</p>)}
        </div>
      )}
      {similar.length > 0 && <p className="flex items-center gap-1 text-sm text-amber-700"><AlertTriangle className="h-4 w-4" />Possible duplicate: {similar.map(s => s.full_name).join(', ')}</p>}
      <Block title="Identity and relationship" icon={IdCard}>
        <div className="flex items-center gap-3">
          <ExpertPhoto name={v.full_name ?? ''} path={current?.path} src={photo?.url} className="h-24 w-20" />
          <div className="space-y-1">
            <p className="text-xs font-medium">{mark('photo', 'Passport photo')}</p>
            <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium underline">
              <Upload className="h-4 w-4" />{photo || current ? 'Change photo' : 'Upload photo'}
              <input type="file" aria-label="Passport photo" accept="image/jpeg,image/png" className="sr-only" onChange={e => { pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <p className="text-xs text-muted-foreground">Passport-size picture of the face. JPG or PNG, up to 5 MB.</p>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {field('full_name', 'Full name')}{field('email', 'Email', 'email')}{field('phone', 'Phone')}{field('nationality', 'Nationality')}{field('residence', 'Country of residence')}
          <label className="block space-y-1 text-xs font-medium">{mark('dob', 'Date of birth (restricted)')}<Input type="date" value={dob} onChange={e => setDob(e.target.value)} /></label>
          <label className="block space-y-1 text-xs font-medium">Relationship
            <select className={`${select} w-full`} value={v.relationship} onChange={e => set({ relationship: e.target.value as Expert['relationship'] })}>
              {Object.entries(RELATIONSHIPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          {field('partner_firm', 'Partner firm')}{field('linkedin', 'LinkedIn or portfolio link')}{field('consent_on', 'Consent to store CV, given on', 'date')}{field('consent_note', 'How consent was given')}
        </div>
      </Block>
      <Block title="Availability" icon={CalendarClock}>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block space-y-1 text-xs font-medium">{mark('availability', 'Availability')}
            <select className={`${select} w-full`} value={v.availability ?? ''} onChange={e => set({ availability: (e.target.value || null) as Expert['availability'] })}>
              <option value="">Not known</option>
              {Object.entries(AVAILABILITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          {v.availability === 'from' && field('available_from', 'Available from', 'date')}
        </div>
      </Block>
      <Block title="Rate and performance (restricted)" icon={Lock}>
        <p className="text-xs text-muted-foreground">Only administrators, the BD lead and BD members can see these. They are never put in a CV.</p>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block space-y-1 text-xs font-medium">{mark('daily_rate', 'Daily rate')}
            <Input type="number" min={0} value={v.daily_rate ?? ''} onChange={e => set({ daily_rate: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <label className="block space-y-1 text-xs font-medium">Currency
            <Input maxLength={3} placeholder={data.config.approvals.currency} value={v.rate_currency ?? ''} onChange={e => set({ rate_currency: e.target.value.toUpperCase() || null })} />
          </label>
          <label className="block space-y-1 text-xs font-medium">Internal rating
            <select className={`${select} w-full`} value={v.rating ?? ''} onChange={e => set({ rating: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Not rated</option>
              {RATINGS.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
            </select>
          </label>
        </div>
        <label className="block space-y-1 text-xs font-medium">Notes on past performance<Textarea rows={3} value={v.notes ?? ''} onChange={e => set({ notes: e.target.value || null })} /></label>
      </Block>
      <Block title="Executive summary" icon={FileText}>
        {long('summary', 'A short profile: experience, strengths and fit', 5)}
      </Block>
      <Block title="Skills" icon={Wrench}>
        <div className="grid gap-3 md:grid-cols-2">
          {field('profession', 'Profession')}{field('years_experience', 'Years of experience', 'number')}
          <label className="block space-y-1 text-xs font-medium">{mark('sectors', 'Professional sector')}
            <select className={`${select} w-full`} value={v.sectors?.[0] ?? ''} onChange={e => set({ sectors: e.target.value ? [e.target.value] : [] })}>
              <option value="">Choose the field of this profession…</option>
              {[...new Set([...data.config.lists.expert_sectors, ...(v.sectors ?? [])])].filter(Boolean).map(s => <option key={s}>{s}</option>)}
            </select>
          </label>
          {long('specialisations', 'Specialisations')}{long('qualifications', 'Key qualifications')}{long('countries', 'Countries worked in')}{long('memberships', 'Professional memberships')}
          {long('training', 'Training and certificates')}{long('computer_skills', 'Computer and other skills')}{long('publications', 'Publications')}{long('referees', 'References (name, position, contact)')}
        </div>
      </Block>
      {EXPERT_LISTS.map(({ key, title, columns }) => {
        const rows: Row[] = v[key] ?? [];
        return (
          <Block key={key} title={mark(key, title)} icon={key === 'employment' ? Briefcase : GraduationCap}>
            {rows.map((r, i) => (
              <div key={i} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">{title} {i + 1}</span>
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label="Remove row" onClick={() => set({ [key]: rows.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {columns.map(([col, label, type]) => {
                    const long = col === 'duties' || col === 'description';
                    const props = {
                      'aria-label': `${title}: ${label}`, value: r[col] ?? '',
                      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set({ [key]: rows.map((x, j) => (j === i ? { ...x, [col]: e.target.value } : x)) }),
                    };
                    return (
                      <label key={col} className={`block space-y-1 text-xs font-medium ${long ? 'sm:col-span-2 lg:col-span-3' : ''}`}>{label}
                        {long ? <Textarea rows={3} {...props} /> : <Input type={type ?? 'text'} {...props} />}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => set({ [key]: [...rows, {}] })}><Plus className="mr-1 h-4 w-4" />Add row</Button>
          </Block>
        );
      })}
      <ActionButton loading={saving} onClick={save}><Save className="mr-1 h-4 w-4" />Save expert</ActionButton>
    </div>
  );
}
