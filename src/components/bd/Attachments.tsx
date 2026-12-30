import { useCallback, useEffect, useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { LineSkeleton, Spinner } from './ui';
import { Progress } from '@/components/ui/progress';
import { db } from './data';

/** A unique, plain-ASCII storage name that still reads like the original. */
export function storageName(name: string) {
  const ext = /\.[a-z0-9]{1,8}$/i.exec(name)?.[0] ?? '';
  const stem = name.slice(0, name.length - ext.length).replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'file';
  return `${Date.now()}__${stem}${ext}`;
}

/** Files are stored as <bid id>/<time>__<name>; the database decides who may read or change them. */
export function Attachments({ bidId, editable, canAdd = false }: { bidId: string; editable: boolean; canAdd?: boolean }) {
  const { toast } = useToast();
  const [files, setFiles] = useState<{ name: string }[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const bucket = db.storage.from('bd-attachments');
  const load = useCallback(async () => {
    const { data } = await db.storage.from('bd-attachments').list(bidId);
    // Section drafts sit in their own folder and are listed on their task
    setFiles((data ?? []).filter((f: { name: string }) => f.name !== 'tasks'));
  }, [bidId]);
  useEffect(() => { void load(); }, [load]);

  const fail = (title: string, message: string) => toast({ title, description: message, variant: 'destructive' });
  const upload = async (list: FileList | null) => {
    const chosen = Array.from(list ?? []);
    for (const [index, file] of chosen.entries()) {
      setProgress({ done: index, total: chosen.length });
      const { error } = await bucket.upload(`${bidId}/${storageName(file.name)}`, file);
      if (error) fail(`Could not upload ${file.name}`, error.message);
    }
    await load();
    setProgress(null);
  };
  const open = async (name: string) => {
    const { data, error } = await bucket.createSignedUrl(`${bidId}/${name}`, 120, { download: name.replace(/^\d+__/, '') });
    if (error) return fail('Could not download', error.message);
    window.location.assign(data.signedUrl);
  };
  const remove = async (name: string) => {
    if (!confirm('Remove this file?')) return;
    const { error } = await bucket.remove([`${bidId}/${name}`]);
    if (error) fail('Could not remove', error.message);
    void load();
  };

  return (
    <div className="space-y-2">
      {!files && <LineSkeleton lines={2} />}
      {files?.length === 0 && <p className="text-xs text-muted-foreground">No files attached.</p>}
      {files?.map(f => (
        <div key={f.name} className="flex items-center gap-2 text-sm">
          <span className="truncate">{f.name.replace(/^\d+__/, '')}</span>
          <Button type="button" size="icon" variant="ghost" aria-label="Download file" onClick={() => void open(f.name)}><Download className="h-4 w-4" /></Button>
          {editable && <Button type="button" size="icon" variant="ghost" aria-label="Remove file" onClick={() => void remove(f.name)}><Trash2 className="h-4 w-4" /></Button>}
        </div>
      ))}
      {progress && (
        <div className="max-w-sm space-y-1" role="status">
          <Progress value={progress.done} max={progress.total} indicatorClassName="bg-teal-600" />
          <p className="text-xs text-muted-foreground">Uploading file {Math.min(progress.done + 1, progress.total)} of {progress.total}…</p>
        </div>
      )}
      {(editable || canAdd) && (
        <label className="inline-flex items-center gap-1 text-sm font-medium cursor-pointer underline">
          {progress ? <Spinner /> : <Upload className="h-4 w-4" />} {editable ? 'Attach RFP, ToR or other files' : 'Add proof or supporting files'}
          <input type="file" multiple disabled={!!progress} className="hidden" onChange={e => { void upload(e.target.files); e.target.value = ''; }} />
        </label>
      )}
    </div>
  );
}
