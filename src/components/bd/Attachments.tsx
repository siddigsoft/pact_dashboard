import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Circle, Download, FileText, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { CLIENT_DOCS, checklistFor, readStoredName, storageName, type DocItem } from '@/lib/bd/documents';
import { LineSkeleton, Spinner } from './ui';
import { Progress } from '@/components/ui/progress';
import { db } from './data';
import { uploadFile } from './upload';

interface Stored { name: string; metadata?: { size?: number } | null }
interface Sending { id: string; name: string; key: string; percent: number }

const sizeText = (bytes?: number) => (!bytes ? '' : bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const OTHER = 'other';

/**
 * Bid files as a checklist of the documents such a submission usually needs.
 * Files are stored as <bid id>/<stored name>; the database decides who may read or change them.
 */
export function Attachments({ bidId, editable, canAdd = false, category, submissionType }: {
  bidId: string; editable: boolean; canAdd?: boolean; category?: string | null; submissionType?: string | null;
}) {
  const { toast } = useToast();
  const [files, setFiles] = useState<Stored[] | null>(null);
  const [sending, setSending] = useState<Sending[]>([]);
  const load = useCallback(async () => {
    const { data } = await db.storage.from('bd-attachments').list(bidId);
    // Section drafts sit in their own folder and are listed on their task
    setFiles((data ?? []).filter((f: Stored) => f.name !== 'tasks'));
  }, [bidId]);
  useEffect(() => { void load(); }, [load]);

  const mayAdd = editable || canAdd;
  const list = checklistFor(category, submissionType);
  const known = [...CLIENT_DOCS, ...list.docs];
  const keyOf = (f: Stored) => {
    const key = readStoredName(f.name).key;
    return key && known.some(d => d.key === key) ? key : OTHER;
  };
  const filesFor = (key: string) => (files ?? []).filter(f => keyOf(f) === key);
  const needed = list.docs.filter(d => !d.ifAsked);
  const ready = needed.filter(d => filesFor(d.key).length).length;

  const fail = (title: string, message: string) => toast({ title, description: message, variant: 'destructive' });
  const upload = async (chosen: File[], key: string) => {
    const queue = chosen.map((file, i) => ({ file, id: `${Date.now()}-${key}-${i}` }));
    setSending(s => [...s, ...queue.map(q => ({ id: q.id, name: q.file.name, key, percent: 0 }))]);
    let next = 0;
    const worker = async () => {
      while (next < queue.length) {
        const { file, id } = queue[next++];
        const error = await uploadFile(`${bidId}/${storageName(file.name, key === OTHER ? undefined : key)}`, file,
          percent => setSending(s => s.map(x => (x.id === id ? { ...x, percent } : x))));
        if (error) fail(`Could not upload ${file.name}`, error);
        else await load();
        setSending(s => s.filter(x => x.id !== id));
      }
    };
    // Up to three at once
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
  };
  const open = async (stored: string) => {
    const { data, error } = await db.storage.from('bd-attachments').createSignedUrl(`${bidId}/${stored}`, 120, { download: readStoredName(stored).name });
    if (error) return fail('Could not download', error.message);
    window.location.assign(data.signedUrl);
  };
  const remove = async (stored: string) => {
    if (!confirm('Remove this file?')) return;
    const { error } = await db.storage.from('bd-attachments').remove([`${bidId}/${stored}`]);
    if (error) fail('Could not remove', error.message);
    void load();
  };

  const row = (key: string, name: string, hint: string, ifAsked?: boolean) => {
    const attached = filesFor(key);
    const busy = sending.filter(s => s.key === key);
    return (
      <li key={key} className="flex gap-3 px-3 py-2.5">
        {attached.length ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Attached" />
          : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/50" aria-label="Not attached" />}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div>
            <p className="text-sm font-medium">{name}{ifAsked && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">If requested</span>}</p>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </div>
          {attached.map(f => {
            const info = readStoredName(f.name);
            const details = [sizeText(f.metadata?.size), info.at ? new Date(info.at).toLocaleDateString() : ''].filter(Boolean).join(' · ');
            return (
              <div key={f.name} className="flex items-center gap-2 rounded-md border bg-muted/40 py-1 pl-2 pr-1">
                <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-700" />
                <span className="min-w-0 flex-1 truncate text-xs font-medium">{info.name}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{details}</span>
                <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Download ${info.name}`} onClick={() => void open(f.name)}><Download className="h-3.5 w-3.5" /></Button>
                {editable && <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${info.name}`} onClick={() => void remove(f.name)}><Trash2 className="h-3.5 w-3.5" /></Button>}
              </div>
            );
          })}
          {busy.map(s => (
            <div key={s.id} className="space-y-1" role="status">
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner />{s.name}: {s.percent < 100 ? `${s.percent}%` : 'finishing…'}</p>
              <Progress value={s.percent} max={100} indicatorClassName="bg-teal-600" />
            </div>
          ))}
        </div>
        {mayAdd && (
          <label className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 self-start rounded-md border bg-background px-2.5 text-xs font-semibold hover:bg-muted">
            <Upload className="h-3.5 w-3.5" />{attached.length ? 'Add' : 'Upload'}
            <input type="file" multiple className="sr-only" aria-label={`Upload ${name}`} disabled={busy.length > 0}
              onChange={e => { const chosen = Array.from(e.target.files ?? []); e.target.value = ''; if (chosen.length) void upload(chosen, key); }} />
          </label>
        )}
      </li>
    );
  };
  const group = (title: string, docs: DocItem[]) => (
    <div className="overflow-hidden rounded-lg border">
      <p className="border-b bg-slate-100 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-[#0F2041] dark:bg-muted dark:text-foreground">{title}</p>
      <ul className="divide-y">{docs.map(d => row(d.key, d.name, d.hint, d.ifAsked))}</ul>
    </div>
  );

  if (!files) return <LineSkeleton lines={4} />;
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <p className="flex flex-wrap justify-between gap-1 text-xs"><span className="font-semibold">{list.title}: {ready} of {needed.length} usual documents attached</span>
          <span className="text-muted-foreground">A guide. Always follow the list in the notice itself.</span></p>
        <Progress value={ready} max={needed.length} indicatorClassName="bg-emerald-600" aria-label="Documents attached" />
      </div>
      {group('From the client', CLIENT_DOCS)}
      {group('PACT submission documents', list.docs)}
      <div className="overflow-hidden rounded-lg border">
        <ul>{row(OTHER, 'Other files', 'Anything not listed above')}</ul>
      </div>
    </div>
  );
}
