import { useCallback, useEffect, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { storageName } from '@/lib/bd/documents';
import { uploadFile } from './upload';
import { ActionButton, Spinner } from './ui';
import { db, notifyBd } from './data';
import type { Bid, TaskRow } from '@/lib/bd/bids';

interface Entry {
  id: number; kind: 'file' | 'note' | 'submitted' | 'changes' | 'approved'; version: number | null; path: string | null;
  file_name: string | null; note: string | null; actor: string | null; created_at: string;
}
const WHAT = { note: 'Note', submitted: 'Sent for review', changes: 'Changes requested', approved: 'Approved' };

export function sectionStatus(t: TaskRow): [string, string] {
  if (t.done_at) return ['Done', 'bg-emerald-100 text-emerald-800'];
  if (t.stage === 'review') return ['Ready for review', 'bg-sky-100 text-sky-800'];
  if (t.stage === 'changes') return ['Changes requested', 'bg-amber-100 text-amber-800'];
  if (t.stage === 'in_progress') return ['In progress', 'bg-indigo-100 text-indigo-800'];
  return ['Not started', 'bg-muted text-muted-foreground'];
}

/** Drafts, notes and review of one writing task. The database decides who may do what. */
export function SectionWork({ bid, task, userId, canWork, reviewer, leads, writers, names, reload }: {
  bid: Bid; task: TaskRow; userId?: string; canWork: boolean; reviewer: boolean;
  leads: string[]; writers: string[]; names: Record<string, string>; reload: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState<number | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await db.from('bd_task_entries').select('*').eq('task_id', task.id).order('id');
    if (error) toast({ title: 'Could not load the section', description: error.message, variant: 'destructive' });
    setEntries(data ?? []);
  }, [task.id, toast]);
  useEffect(() => { void load(); }, [load, task]);

  const preparing = bid.status === 'preparation' && !task.done_at;
  const live = ['preparation', 'quality_check', 'final_signoff'].includes(bid.status);
  const versions = (entries ?? []).filter(e => e.kind === 'file').reverse();
  const history = (entries ?? []).filter(e => e.kind !== 'file').reverse();
  const who = (id: string | null) => (id && names[id]) || 'Unknown user';
  const when = (s: string) => new Date(s).toLocaleString();
  const fail = (message: string) => toast({ title: 'Not done', description: message, variant: 'destructive' });
  const tell = (to: string[], title: string, message: string) => {
    const others = [...new Set(to)].filter(id => id !== userId);
    if (others.length) notifyBd(others, bid, title, `${task.name}: ${message}`);
  };

  const act = async (action: string, done: string, extra: Record<string, string> = {}) => {
    setBusy(true);
    const { error } = await db.rpc('bd_section_action', { p_task: task.id, p_action: action, p_note: note || null, ...extra });
    setBusy(false);
    if (error) return fail(error.message);
    if (action === 'submit') tell(leads, 'BD section ready for review', 'please review it.');
    if (action === 'approve') tell(writers, 'BD section approved', note || 'no further changes needed.');
    if (action === 'changes') tell(writers, 'BD section needs changes', note);
    if (action === 'note') tell(userId && writers.includes(userId) ? leads : writers, 'BD section note', note);
    setNote('');
    toast({ title: done, variant: 'success' });
    await load();
    await reload();
  };
  const upload = async (file: File) => {
    setBusy(true);
    const path = `${bid.id}/tasks/${task.id}/${storageName(file.name)}`;
    const error = await uploadFile(path, file, setPercent);
    setPercent(null);
    if (error) { setBusy(false); return fail(error); }
    await act('file', 'New version saved', { p_path: path, p_file_name: file.name });
  };
  const download = async (e: Entry) => {
    const { data, error } = await db.storage.from('bd-attachments').createSignedUrl(e.path, 120, { download: e.file_name });
    if (error) return fail(error.message);
    window.location.assign(data.signedUrl);
  };

  if (!entries) return <p className="w-full text-xs text-muted-foreground">Loading…</p>;
  return (
    <div className="w-full space-y-3 rounded-md border bg-muted/30 p-3 text-sm">
      <div>
        <p className="text-xs font-semibold">Versions</p>
        {!versions.length && <p className="text-xs text-muted-foreground">No draft uploaded yet.</p>}
        {versions.map((e, i) => (
          <div key={e.id} className="flex items-center gap-2">
            <b>v{e.version}</b>
            <span className="min-w-0 flex-1 truncate">{e.file_name}{i === 0 && <span className="ml-1 text-xs text-emerald-700">(latest)</span>}
              <span className="block text-xs text-muted-foreground">{who(e.actor)} · {when(e.created_at)}{e.note ? ` · ${e.note}` : ''}</span>
            </span>
            <Button type="button" size="icon" variant="ghost" aria-label={`Download version ${e.version}`} onClick={() => void download(e)}><Download className="h-4 w-4" /></Button>
          </div>
        ))}
      </div>
      {history.length > 0 && (
        <div>
          <p className="text-xs font-semibold">Notes and review</p>
          {history.map(e => (
            <p key={e.id} className="text-xs"><b>{WHAT[e.kind as keyof typeof WHAT]}</b>{e.note ? `: ${e.note}` : ''} <span className="text-muted-foreground">· {who(e.actor)} · {when(e.created_at)}</span></p>
          ))}
        </div>
      )}
      {live && (canWork || reviewer) && (
        <div className="space-y-2">
          <Input aria-label={`Note on ${task.name}`} placeholder="What changed, or a note or comment" value={note} onChange={e => setNote(e.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            {preparing && canWork && (
              <label className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md border bg-background px-3 text-xs font-semibold">
                {busy ? <Spinner /> : <Upload className="h-4 w-4" />}{percent === null ? 'Upload new version' : `Uploading ${percent}%`}
                <input type="file" aria-label={`Upload a draft for ${task.name}`} className="sr-only" disabled={busy}
                  onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file); }} />
              </label>
            )}
            <ActionButton size="sm" variant="outline" disabled={busy || !note.trim()} onClick={() => act('note', 'Note added')}>Add note</ActionButton>
            {preparing && canWork && task.stage !== 'review' && versions.length > 0 && (
              <ActionButton size="sm" disabled={busy} onClick={() => act('submit', 'Sent for review')}>Send for review</ActionButton>
            )}
            {preparing && reviewer && task.stage === 'review' && (
              <>
                <ActionButton size="sm" disabled={busy} onClick={() => act('approve', 'Section approved')}>Approve: mark done</ActionButton>
                <ActionButton size="sm" variant="outline" disabled={busy || !note.trim()} onClick={() => act('changes', 'Sent back')}>Request changes</ActionButton>
              </>
            )}
          </div>
          {preparing && reviewer && task.stage === 'review' && <p className="text-xs text-muted-foreground">To request changes, first write what needs to change.</p>}
        </div>
      )}
    </div>
  );
}
