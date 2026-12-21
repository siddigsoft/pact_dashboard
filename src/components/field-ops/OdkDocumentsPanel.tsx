import { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  File,
  FileImage,
  FileText,
  FolderOpen,
  Loader2,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import {
  extractSubmissionDocuments,
  invokeOdkSyncFunction,
  type OdkSubmissionDocument,
  type ResolvedPersonnelRecord,
} from './odkFieldTeamUtils';

interface OdkDocumentsPanelProps {
  configSlug: string;
  submissions: ResolvedPersonnelRecord[];
}

interface PreviewState {
  doc: OdkSubmissionDocument;
  dataUrl: string;
  contentType: string;
}

export function OdkDocumentsPanel({ configSlug, submissions }: OdkDocumentsPanelProps) {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'image' | 'pdf' | 'document'>('all');
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);

  const docs = useMemo(() => extractSubmissionDocuments(submissions), [submissions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter(d => {
      if (kindFilter !== 'all' && d.kind !== kindFilter) return false;
      if (q) {
        const hay = `${d.filename} ${d.fieldName} ${d.record.full_name ?? ''} ${d.record.resolvedStateName} ${d.record.resolvedLocalityName} ${d.record.resolvedHubName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [docs, kindFilter, search]);

  const fetchAttachment = async (doc: OdkSubmissionDocument, mode: 'preview' | 'download') => {
    setLoadingId(`${doc.id}:${mode}`);
    try {
      const { data, errorMessage } = await invokeOdkSyncFunction(supabase as any, {
        action: 'download_attachment',
        configSlug,
        instanceId: doc.instanceId,
        filename: doc.filename,
      });
      if (errorMessage || !data?.base64) {
        toast({
          title: 'Could not load ODK document',
          description: errorMessage || 'Ensure the latest odk-field-team-sync Edge Function is deployed.',
          variant: 'destructive',
        });
        return;
      }
      const contentType = String(data.contentType || 'application/octet-stream');
      const dataUrl = `data:${contentType};base64,${data.base64}`;
      if (mode === 'download') {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = doc.filename;
        a.click();
      } else {
        setPreview({ doc, dataUrl, contentType });
      }
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            { id: 'all', label: `All Files (${docs.length})` },
            { id: 'image', label: `Photos (${docs.filter(d => d.kind === 'image').length})` },
            { id: 'pdf', label: `PDFs (${docs.filter(d => d.kind === 'pdf').length})` },
            { id: 'document', label: `Other Docs (${docs.filter(d => d.kind === 'document').length})` },
          ] as const).map(f => (
            <button
              key={f.id}
              type="button"
              onClick={() => setKindFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                kindFilter === f.id ? 'bg-[#0F2041] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search filename, person, state…"
            className="pl-8 h-8 text-xs"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center space-y-2">
          <FolderOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">
            {docs.length === 0 ? 'No uploaded form documents found yet' : 'No documents match your filter'}
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Any photos, IDs, CVs, PDFs, or files attached to ODK Central form submissions appear here automatically as soon as submissions sync.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map(doc => {
            const Icon = doc.kind === 'image' ? FileImage : doc.kind === 'pdf' ? FileText : File;
            const iconCls =
              doc.kind === 'image'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : doc.kind === 'pdf'
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : 'bg-indigo-50 text-indigo-700 border-indigo-200';
            const isPreviewLoading = loadingId === `${doc.id}:preview`;
            const isDownloadLoading = loadingId === `${doc.id}:download`;
            return (
              <div key={doc.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-slate-300 transition-colors flex flex-col justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${iconCls}`}>
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate" title={doc.filename}>{doc.filename}</p>
                    <p className="text-[11px] text-slate-500 truncate">Field: {doc.fieldName}</p>
                    <p className="text-[11px] font-medium text-slate-700 mt-1 truncate">
                      {doc.record.full_name ?? 'ODK Submission'}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate">
                      {doc.record.resolvedHubName} · {doc.record.resolvedStateName} · {doc.record.resolvedLocalityName}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  {(doc.kind === 'image' || doc.kind === 'pdf') && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isPreviewLoading}
                      onClick={() => void fetchAttachment(doc, 'preview')}
                      className="h-7 text-xs gap-1"
                    >
                      {isPreviewLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Eye className="w-3 h-3" />}
                      Preview
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    disabled={isDownloadLoading}
                    onClick={() => void fetchAttachment(doc, 'download')}
                    className="h-7 text-xs gap-1 bg-[#0F2041] hover:bg-[#1D3461]"
                  >
                    {isDownloadLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                    Download
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {preview && (
        <Dialog open onOpenChange={() => setPreview(null)}>
          <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
            <DialogHeader>
              <DialogTitle className="truncate">{preview.doc.filename}</DialogTitle>
              <DialogDescription>
                {preview.doc.record.full_name ?? 'ODK Submission'} · {preview.doc.record.resolvedStateName} ({preview.doc.fieldName})
              </DialogDescription>
            </DialogHeader>
            <div className="flex-1 min-h-[420px] max-h-[70vh] overflow-auto rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center p-2">
              {preview.contentType.startsWith('image/') ? (
                <img src={preview.dataUrl} alt={preview.doc.filename} className="max-h-[66vh] w-auto rounded object-contain" />
              ) : preview.contentType.includes('pdf') ? (
                <iframe src={preview.dataUrl} title={preview.doc.filename} className="w-full h-[66vh] rounded border-0" />
              ) : (
                <p className="text-xs text-slate-500">Preview not available for this file type. Click Download below.</p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setPreview(null)}>Close</Button>
              <a
                href={preview.dataUrl}
                download={preview.doc.filename}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F2041] text-white text-xs font-semibold hover:bg-[#1D3461]"
              >
                <Download className="w-3.5 h-3.5" />Download File
              </a>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
