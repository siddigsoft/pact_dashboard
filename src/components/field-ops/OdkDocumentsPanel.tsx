import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  File,
  FileImage,
  FileText,
  FolderOpen,
  Loader2,
  RotateCw,
  Search,
  ZoomIn,
  ZoomOut,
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
import { formatOdkFieldName } from './odkFormFieldLabels';

interface OdkDocumentsPanelProps {
  configSlug: string;
  submissions: ResolvedPersonnelRecord[];
}

interface CachedAttachment {
  objectUrl: string;
  contentType: string;
  sizeBytes: number;
}

// Persistent session cache so thumbnails, previews, and downloads are instant (0ms on repeat)
const attachmentBlobCache = new Map<string, CachedAttachment>();
const inFlightFetches = new Map<string, Promise<CachedAttachment | null>>();

function base64ToBlobUrl(base64: string, contentType: string): CachedAttachment {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: contentType });
  return {
    objectUrl: URL.createObjectURL(blob),
    contentType,
    sizeBytes: len,
  };
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildDownloadFilename(doc: OdkSubmissionDocument, fieldLabel: string): string {
  const extMatch = doc.filename.match(/(\.[a-z0-9]{2,5})$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const person = (doc.record.full_name ?? 'ODK').replace(/[^a-zA-Z0-9\u0600-\u06FF]+/g, '_').replace(/^_|_$/g, '');
  const label = fieldLabel.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (!person && !label) return doc.filename;
  return `${person}_${label}${ext}`;
}

export function OdkDocumentsPanel({ configSlug, submissions }: OdkDocumentsPanelProps) {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'image' | 'pdf' | 'document'>('all');
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [cacheVersion, setCacheVersion] = useState(0);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  const docs = useMemo(() => {
    return extractSubmissionDocuments(submissions).map(doc => ({
      ...doc,
      formatted: formatOdkFieldName(doc.fieldName),
    }));
  }, [submissions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter(d => {
      if (kindFilter !== 'all' && d.kind !== kindFilter) return false;
      if (q) {
        const hay = `${d.formatted.fieldLabel} ${d.formatted.sectionLabel} ${d.formatted.shortTag} ${d.filename} ${d.record.full_name ?? ''} ${d.record.resolvedStateName} ${d.record.resolvedLocalityName} ${d.record.resolvedHubName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [docs, kindFilter, search]);

  const loadAttachment = useCallback(
    async (doc: OdkSubmissionDocument, silent = false): Promise<CachedAttachment | null> => {
      const existing = attachmentBlobCache.get(doc.id);
      if (existing) return existing;

      const inflight = inFlightFetches.get(doc.id);
      if (inflight) return inflight;

      const promise = (async () => {
        const { data, errorMessage } = await invokeOdkSyncFunction(supabase as any, {
          action: 'download_attachment',
          configSlug,
          instanceId: doc.instanceId,
          filename: doc.filename,
        });
        if (errorMessage || !data?.base64) {
          if (!silent) {
            toast({
              title: 'Could not load ODK document',
              description: errorMessage || 'Ensure the latest odk-field-team-sync Edge Function is deployed.',
              variant: 'destructive',
            });
          }
          return null;
        }
        const contentType = String(data.contentType || 'application/octet-stream');
        const cached = base64ToBlobUrl(String(data.base64), contentType);
        attachmentBlobCache.set(doc.id, cached);
        setCacheVersion(v => v + 1);
        return cached;
      })().finally(() => {
        inFlightFetches.delete(doc.id);
      });

      inFlightFetches.set(doc.id, promise);
      return promise;
    },
    [configSlug, toast],
  );

  // Auto-prefetch thumbnails for visible image cards (up to 12 at a time, 4 concurrent) so cards & preview are instant
  useEffect(() => {
    const toPrefetch = filtered
      .filter(d => d.kind === 'image' && !attachmentBlobCache.has(d.id))
      .slice(0, 12);
    if (toPrefetch.length === 0) return;

    let cancelled = false;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(4, toPrefetch.length) }, async () => {
      while (!cancelled && cursor < toPrefetch.length) {
        const item = toPrefetch[cursor++];
        await loadAttachment(item, true);
      }
    });
    void Promise.all(workers);

    return () => {
      cancelled = true;
    };
  }, [filtered, loadAttachment]);

  // Keyboard navigation inside lightbox
  useEffect(() => {
    if (previewIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        setPreviewIndex(prev => (prev !== null && prev < filtered.length - 1 ? prev + 1 : prev));
        setZoom(1);
        setRotation(0);
      } else if (e.key === 'ArrowLeft') {
        setPreviewIndex(prev => (prev !== null && prev > 0 ? prev - 1 : prev));
        setZoom(1);
        setRotation(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewIndex, filtered.length]);

  // Ensure active preview & adjacent slide are loaded immediately
  const activePreviewDoc = previewIndex !== null ? filtered[previewIndex] ?? null : null;
  const activePreviewAsset = activePreviewDoc ? attachmentBlobCache.get(activePreviewDoc.id) ?? null : null;

  useEffect(() => {
    if (previewIndex === null) return;
    const current = filtered[previewIndex];
    if (current && !attachmentBlobCache.has(current.id)) {
      void loadAttachment(current, false);
    }
    const next = filtered[previewIndex + 1];
    if (next && next.kind === 'image' && !attachmentBlobCache.has(next.id)) {
      void loadAttachment(next, true);
    }
  }, [previewIndex, filtered, loadAttachment]);

  const openPreview = (index: number) => {
    setZoom(1);
    setRotation(0);
    setPreviewIndex(index);
    const doc = filtered[index];
    if (doc && !attachmentBlobCache.has(doc.id)) {
      void loadAttachment(doc, false);
    }
  };

  const handleDownload = async (doc: (typeof docs)[number]) => {
    setLoadingId(`${doc.id}:download`);
    try {
      const asset = await loadAttachment(doc, false);
      if (!asset) return;
      const a = document.createElement('a');
      a.href = asset.objectUrl;
      a.download = buildDownloadFilename(doc, doc.formatted.fieldLabel);
      a.click();
    } finally {
      setLoadingId(null);
    }
  };

  // Reference cacheVersion so React re-renders thumbnails as soon as each preload completes
  void cacheVersion;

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
        <div className="relative min-w-[230px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search ID, signature, person, state…"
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
            Any photos, IDs, signatures, CVs, or PDFs attached to ODK Central submissions appear here automatically as soon as submissions sync.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filtered.map((doc, idx) => {
            const Icon = doc.kind === 'image' ? FileImage : doc.kind === 'pdf' ? FileText : File;
            const cached = attachmentBlobCache.get(doc.id);
            const isDownloadLoading = loadingId === `${doc.id}:download`;
            const canPreview = doc.kind === 'image' || doc.kind === 'pdf';

            return (
              <div
                key={doc.id}
                onMouseEnter={() => {
                  if (canPreview && !attachmentBlobCache.has(doc.id)) {
                    void loadAttachment(doc, true);
                  }
                }}
                className="group rounded-xl border border-slate-200 bg-white shadow-sm hover:border-slate-300 hover:shadow-md transition-all overflow-hidden flex flex-col justify-between"
              >
                {/* Live Thumbnail / Document Header */}
                <button
                  type="button"
                  disabled={!canPreview}
                  onClick={() => canPreview && openPreview(idx)}
                  className={`relative w-full h-40 bg-slate-100 overflow-hidden flex items-center justify-center text-left ${
                    canPreview ? 'cursor-pointer' : 'cursor-default'
                  }`}
                >
                  {doc.kind === 'image' && cached ? (
                    <img
                      src={cached.objectUrl}
                      alt={doc.formatted.fieldLabel}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  ) : doc.kind === 'image' ? (
                    <div className="flex flex-col items-center gap-1.5 text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
                      <span className="text-[11px] font-medium">Loading preview…</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-slate-500">
                      <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center shadow-sm">
                        <Icon className="w-6 h-6 text-indigo-600" />
                      </div>
                      <span className="text-[11px] font-medium">{doc.kind === 'pdf' ? 'PDF Document' : 'Attached File'}</span>
                    </div>
                  )}

                  {/* Form Field Badge */}
                  <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#0F2041]/85 text-white backdrop-blur-sm shadow-sm">
                    {doc.formatted.shortTag}
                  </span>

                  {cached && (
                    <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md text-[10px] font-medium bg-black/60 text-white">
                      {formatFileSize(cached.sizeBytes)}
                    </span>
                  )}

                  {canPreview && (
                    <div className="absolute inset-0 bg-[#0F2041]/0 group-hover:bg-[#0F2041]/25 transition-colors flex items-center justify-center">
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/95 text-[#0F2041] text-xs font-semibold shadow">
                        <Eye className="w-3.5 h-3.5" />Quick Preview
                      </span>
                    </div>
                  )}
                </button>

                {/* Human-Readable Metadata */}
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-bold text-slate-900 truncate" title={doc.formatted.fieldLabel}>
                      {doc.formatted.fieldLabel}
                    </p>
                    <p className="text-[11px] text-teal-700 font-medium truncate">
                      {doc.formatted.sectionLabel}
                    </p>
                    <p className="text-xs font-semibold text-slate-700 pt-1 truncate">
                      {doc.record.full_name ?? 'ODK Submission'}
                    </p>
                    <p className="text-[10px] text-slate-400 truncate">
                      {doc.record.resolvedHubName} · {doc.record.resolvedStateName} · {doc.record.resolvedLocalityName}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                    {canPreview ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openPreview(idx)}
                        className="h-7 text-xs gap-1 flex-1"
                      >
                        <Eye className="w-3 h-3" />Preview
                      </Button>
                    ) : (
                      <span className="text-[10px] text-slate-400">Download to view</span>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={isDownloadLoading}
                      onClick={() => void handleDownload(doc)}
                      className="h-7 text-xs gap-1 bg-[#0F2041] hover:bg-[#1D3461] flex-1"
                    >
                      {isDownloadLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                      Download
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Enhanced Fast Lightbox Preview */}
      {activePreviewDoc && (
        <Dialog open onOpenChange={() => setPreviewIndex(null)}>
          <DialogContent className="max-w-5xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
              <DialogHeader className="text-left space-y-0.5 min-w-0">
                <DialogTitle className="text-base font-bold text-slate-900 truncate">
                  {activePreviewDoc.formatted.fieldLabel}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500 truncate">
                  {activePreviewDoc.record.full_name ?? 'ODK Submission'} · {activePreviewDoc.record.resolvedHubName} · {activePreviewDoc.record.resolvedStateName} ({activePreviewDoc.formatted.sectionLabel})
                </DialogDescription>
              </DialogHeader>

              {/* Toolbar: Zoom, Rotate, Prev/Next */}
              <div className="flex items-center gap-1.5 mr-6">
                {activePreviewDoc.kind === 'image' && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 w-7 p-0"
                      title="Zoom out"
                      onClick={() => setZoom(z => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </Button>
                    <button
                      type="button"
                      onClick={() => { setZoom(1); setRotation(0); }}
                      className="text-[11px] font-semibold text-slate-600 px-1.5 hover:text-slate-900"
                      title="Reset zoom & rotation"
                    >
                      {Math.round(zoom * 100)}%
                    </button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 w-7 p-0"
                      title="Zoom in"
                      onClick={() => setZoom(z => Math.min(3, Number((z + 0.25).toFixed(2))))}
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 w-7 p-0"
                      title="Rotate 90°"
                      onClick={() => setRotation(r => (r + 90) % 360)}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </Button>
                  </>
                )}
                {filtered.length > 1 && (
                  <div className="flex items-center gap-1 ml-1 pl-2 border-l border-slate-200">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 w-7 p-0"
                      disabled={previewIndex === 0}
                      onClick={() => {
                        setZoom(1);
                        setRotation(0);
                        setPreviewIndex(i => (i !== null && i > 0 ? i - 1 : i));
                      }}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </Button>
                    <span className="text-[11px] font-semibold text-slate-600 px-1">
                      {(previewIndex ?? 0) + 1} / {filtered.length}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 w-7 p-0"
                      disabled={previewIndex === filtered.length - 1}
                      onClick={() => {
                        setZoom(1);
                        setRotation(0);
                        setPreviewIndex(i => (i !== null && i < filtered.length - 1 ? i + 1 : i));
                      }}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {/* Viewer Canvas */}
            <div className="flex-1 min-h-[440px] max-h-[68vh] overflow-auto bg-slate-900/95 flex items-center justify-center p-4">
              {!activePreviewAsset ? (
                <div className="flex flex-col items-center gap-2 text-slate-300">
                  <Loader2 className="w-7 h-7 animate-spin text-teal-400" />
                  <span className="text-xs font-medium">Loading document from ODK Central…</span>
                </div>
              ) : activePreviewAsset.contentType.startsWith('image/') ? (
                <img
                  src={activePreviewAsset.objectUrl}
                  alt={activePreviewDoc.formatted.fieldLabel}
                  style={{
                    transform: `scale(${zoom}) rotate(${rotation}deg)`,
                    transition: 'transform 150ms ease',
                  }}
                  className="max-h-[62vh] max-w-full rounded shadow-xl object-contain"
                />
              ) : activePreviewAsset.contentType.includes('pdf') ? (
                <iframe
                  src={activePreviewAsset.objectUrl}
                  title={activePreviewDoc.formatted.fieldLabel}
                  className="w-full h-[64vh] rounded border-0 bg-white"
                />
              ) : (
                <p className="text-xs text-slate-300">Preview not available for this file type. Click Download below.</p>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                {activePreviewAsset ? `${formatFileSize(activePreviewAsset.sizeBytes)} · ` : ''}
                Use ← / → arrow keys to browse files
              </span>
              <div className="flex items-center gap-2">
                {activePreviewAsset && (
                  <a
                    href={activePreviewAsset.objectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />Open Full Tab
                  </a>
                )}
                {activePreviewAsset && (
                  <a
                    href={activePreviewAsset.objectUrl}
                    download={buildDownloadFilename(activePreviewDoc, activePreviewDoc.formatted.fieldLabel)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F2041] text-white text-xs font-semibold hover:bg-[#1D3461]"
                  >
                    <Download className="w-3.5 h-3.5" />Download
                  </a>
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
