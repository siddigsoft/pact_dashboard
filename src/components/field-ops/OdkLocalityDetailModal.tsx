import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  Copy,
  Download,
  Eye,
  FileImage,
  FileSpreadsheet,
  History,
  Languages,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { OdkImageEditor } from './OdkImageEditor';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  extractSubmissionDocuments,
  invokeOdkSyncFunction,
  type LocalityGapRow,
  type OdkSubmissionDocument,
  type ResolvedPersonnelRecord,
} from './odkFieldTeamUtils';
import { supabase } from '@/integrations/supabase/client';
import type { OdkBiAnalytics } from './odkAnalyticsEngine';
import { flattenOdkRecordForDisplay, formatOdkFieldName } from './odkFormFieldLabels';
import {
  fetchOdkAttachmentCached,
  getCachedOdkAttachment,
  type CachedOdkAttachment,
} from './odkAttachmentCache';
import { exportDirectoryTabExcel, exportDirectoryTabPdf } from './odkTabExports';
import type { OdkChangeLogItem } from './odkChangeTracker';

const NOISE_VALUES = new Set(['no', 'yes', 'none', 'n/a', 'na', 'null', 'undefined', '-', '—', 'ok']);

function cleanDisplayMeta(val: string | null | undefined): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed || NOISE_VALUES.has(trimmed.toLowerCase())) return null;
  return trimmed;
}

function getInitials(name: string | null | undefined): string {
  const clean = (name ?? '').trim();
  if (!clean) return 'OD';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Matches a roster entity or submission record to its corresponding ODK submission
 * so we ALWAYS use a real submission instanceId (never an entity UUID, which 404s
 * on ODK Central's /submissions/:instanceId/attachments/:filename endpoint).
 */
function findLinkedSubmissionDocs(
  rec: ResolvedPersonnelRecord,
  allSubmissions: ResolvedPersonnelRecord[],
): Array<OdkSubmissionDocument & { formatted: ReturnType<typeof formatOdkFieldName> }> {
  // Only trust direct extraction when the record itself is a real submission
  if (rec.source === 'submission') {
    const direct = extractSubmissionDocuments([rec]);
    if (direct.length > 0) {
      return direct.map(d => ({ ...d, formatted: formatOdkFieldName(d.fieldName) }));
    }
  }

  // For entity records, extract any filenames present so we can match the exact submission
  const entityFilenames = new Set(extractSubmissionDocuments([rec]).map(d => d.filename.toLowerCase()));
  const normName = (rec.full_name ?? '').trim().toLowerCase();
  const normPhone = (rec.phone ?? '').replace(/\D/g, '');

  const matchedSub =
    (entityFilenames.size > 0
      ? allSubmissions.find(sub =>
          extractSubmissionDocuments([sub]).some(d => entityFilenames.has(d.filename.toLowerCase())),
        )
      : undefined) ??
    allSubmissions.find(sub => {
      if (sub.id === rec.id || sub.external_id === rec.external_id) return true;
      if (normPhone && normPhone.length >= 7 && (sub.phone ?? '').replace(/\D/g, '') === normPhone) return true;
      if (normName && (sub.full_name ?? '').trim().toLowerCase() === normName && sub.resolvedLocalityId === rec.resolvedLocalityId) {
        return true;
      }
      if (normName && (sub.full_name ?? '').trim().toLowerCase() === normName) return true;
      return false;
    });

  if (!matchedSub) return [];
  return extractSubmissionDocuments([matchedSub]).map(d => ({
    ...d,
    formatted: formatOdkFieldName(d.fieldName),
  }));
}

function findProfilePhotoDoc(
  docs: Array<OdkSubmissionDocument & { formatted: ReturnType<typeof formatOdkFieldName> }>,
) {
  return (
    docs.find(d => /\bm00\b|photo|portrait|selfie|avatar/i.test(d.fieldName)) ??
    docs.find(d => d.kind === 'image' && !/signature|k00|k01/i.test(d.fieldName)) ??
    null
  );
}

function PersonAvatar({
  name,
  photoDoc,
  configSlug,
  size = 'md',
  onClickPhoto,
}: {
  name: string | null | undefined;
  photoDoc: (OdkSubmissionDocument & { formatted: ReturnType<typeof formatOdkFieldName> }) | null;
  configSlug: string;
  size?: 'md' | 'lg';
  onClickPhoto?: () => void;
}) {
  const [asset, setAsset] = useState<CachedOdkAttachment | null>(() =>
    photoDoc ? getCachedOdkAttachment(photoDoc.id) : null,
  );
  const [loading, setLoading] = useState(false);

  const photoDocId = photoDoc?.id ?? null;
  const photoInstanceId = photoDoc?.instanceId ?? null;
  const photoFilename = photoDoc?.filename ?? null;

  useEffect(() => {
    if (!photoDocId || !photoInstanceId || !photoFilename) {
      setAsset(null);
      setLoading(false);
      return;
    }
    const existing = getCachedOdkAttachment(photoDocId);
    if (existing) {
      setAsset(existing);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void fetchOdkAttachmentCached({
      docId: photoDocId,
      configSlug,
      instanceId: photoInstanceId,
      filename: photoFilename,
    }).then(({ asset: loaded }) => {
      if (active) {
        setAsset(loaded);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [photoDocId, photoInstanceId, photoFilename, configSlug]);

  const dim = size === 'lg' ? 'w-16 h-16 text-lg' : 'w-12 h-12 text-sm';

  if (asset?.contentType.startsWith('image/')) {
    return (
      <button
        type="button"
        onClick={onClickPhoto}
        title="Click to view profile photo"
        className={`${dim} rounded-full overflow-hidden border-2 border-teal-500/40 shadow-sm shrink-0 bg-slate-100 hover:ring-2 hover:ring-teal-500 transition-all`}
      >
        <img src={asset.objectUrl} alt={name ?? 'Profile'} className="w-full h-full object-cover" />
      </button>
    );
  }

  return (
    <div
      className={`${dim} rounded-full bg-gradient-to-br from-[#0F2041] to-[#0f766e] text-white font-bold flex items-center justify-center shrink-0 shadow-sm relative`}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin text-teal-200" /> : getInitials(name)}
    </div>
  );
}

interface QuickDocPreview {
  doc: OdkSubmissionDocument & { formatted: ReturnType<typeof formatOdkFieldName> };
  asset: CachedOdkAttachment | null;
}

export function OdkLocalityDetailModal({
  locality,
  submissions,
  bi,
  configSlug,
  publicMode,
  canAccessDocuments = false,
  onClose,
  onInspectRecord,
}: {
  locality: LocalityGapRow;
  submissions: ResolvedPersonnelRecord[];
  bi: OdkBiAnalytics;
  configSlug: string;
  publicMode: boolean;
  canAccessDocuments?: boolean;
  onClose: () => void;
  onInspectRecord: (rec: ResolvedPersonnelRecord) => void;
}) {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [quickPreview, setQuickPreview] = useState<QuickDocPreview | null>(null);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return locality.records;
    return locality.records.filter(r =>
      `${r.full_name ?? ''} ${r.role ?? ''} ${r.phone ?? ''} ${r.email ?? ''}`.toLowerCase().includes(q),
    );
  }, [locality.records, search]);

  const readyCount = useMemo(
    () => locality.records.filter(r => bi.readiness.byRecordId.get(r.id)?.isReady).length,
    [locality.records, bi.readiness.byRecordId],
  );

  const openQuickDoc = async (doc: OdkSubmissionDocument & { formatted: ReturnType<typeof formatOdkFieldName> }) => {
    if (!canAccessDocuments) return;
    const existing = getCachedOdkAttachment(doc.id);
    setQuickPreview({ doc, asset: existing });
    if (!existing) {
      const { asset, errorMessage } = await fetchOdkAttachmentCached({
        docId: doc.id,
        configSlug,
        instanceId: doc.instanceId,
        filename: doc.filename,
      });
      if (!asset && errorMessage) {
        toast({ title: 'Could not load attachment', description: errorMessage, variant: 'destructive' });
        setQuickPreview(null);
        return;
      }
      setQuickPreview({ doc, asset });
    }
  };

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      await exportDirectoryTabExcel(filteredRecords, bi, 'roster', publicMode);
    } finally {
      setExportingExcel(false);
    }
  };

  const handleExportPdf = () => {
    exportDirectoryTabPdf(
      filteredRecords,
      bi,
      'roster',
      `${locality.hubName} · ${locality.stateName} · ${locality.localityName}`,
    );
  };

  const copyPhone = async (id: string, phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <>
      <Dialog open onOpenChange={onClose}>
        <DialogContent className="z-[300] max-w-3xl max-h-[86vh] flex flex-col p-0 overflow-hidden">
          {/* Branded Header */}
          <div className="px-5 py-4 bg-gradient-to-r from-[#0F2041] to-[#0f5e59] text-white">
            <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
              <DialogHeader className="text-left space-y-1">
                <DialogTitle className="flex items-center gap-2 text-lg font-bold text-white">
                  <MapPin className="w-4 h-4 text-emerald-300 shrink-0" />
                  {locality.localityName} — {locality.stateName}
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-200/90">
                  {locality.hubName} · Active Team: <strong className="text-white">{locality.actualTotal}</strong>
                  {locality.targetTotal > 0 ? ` · Target: ${locality.targetTotal} · Shortfall: ${locality.shortfall}` : ''}
                </DialogDescription>
              </DialogHeader>

              {!publicMode && locality.records.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={exportingExcel}
                    onClick={() => void handleExportExcel()}
                    className="bg-white text-slate-900 hover:bg-slate-100 h-7 text-xs gap-1 font-semibold"
                  >
                    {exportingExcel ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />}
                    Excel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={handleExportPdf}
                    className="bg-white text-slate-900 hover:bg-slate-100 h-7 text-xs gap-1 font-semibold"
                  >
                    <Download className="w-3.5 h-3.5 text-indigo-700" />
                    PDF
                  </Button>
                </div>
              )}
            </div>

            {/* Summary KPI Pills */}
            <div className="grid grid-cols-3 gap-2 mt-3.5 text-xs">
              <div className="rounded-lg bg-white/10 border border-white/15 px-3 py-1.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-200/80 block">Active Staff</span>
                <span className="font-bold text-sm text-white">
                  {locality.actualTotal}{locality.targetTotal > 0 ? ` / ${locality.targetTotal}` : ''}
                </span>
              </div>
              <div className="rounded-lg bg-white/10 border border-white/15 px-3 py-1.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-200/80 block">Ready to Deploy</span>
                <span className="font-bold text-sm text-emerald-300">
                  {readyCount} / {locality.actualTotal}
                </span>
              </div>
              <div className="rounded-lg bg-white/10 border border-white/15 px-3 py-1.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-200/80 block">Coverage Status</span>
                <span className="font-bold text-sm text-white capitalize">
                  {locality.status === 'critical_gap' ? 'Critical Gap (0)' : locality.status === 'understaffed' ? 'Understaffed' : 'Covered'}
                </span>
              </div>
            </div>
          </div>

          {/* Search bar for localities with multiple people */}
          {!publicMode && locality.records.length > 1 && (
            <div className="px-5 pt-3 pb-1 bg-slate-50 border-b border-slate-200">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search team members in this locality…"
                  className="pl-8 h-8 text-xs bg-white"
                />
              </div>
            </div>
          )}

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 bg-slate-50/70 space-y-3">
            {publicMode && locality.records.length > 0 ? (
              <p className="text-xs text-slate-500 text-center py-8">Individual team members are visible to managers only.</p>
            ) : locality.records.length === 0 ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-xs text-red-800 space-y-1.5">
                <p className="font-bold text-sm">Critical Coverage Gap — 0 Personnel Assigned</p>
                <p>No active field team personnel have been synced from ODK Central for {locality.localityName} yet.</p>
              </div>
            ) : filteredRecords.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">No team members match your search.</p>
            ) : (
              filteredRecords.map(r => {
                const readiness = bi.readiness.byRecordId.get(r.id);
                const docs = canAccessDocuments ? findLinkedSubmissionDocs(r, submissions) : [];
                const photoDoc = canAccessDocuments ? findProfilePhotoDoc(docs) : null;
                const cleanRole = cleanDisplayMeta(r.role);
                const cleanGender = cleanDisplayMeta(r.gender);
                const cleanPhone = !publicMode ? cleanDisplayMeta(r.phone) : null;
                const cleanEmail = !publicMode ? cleanDisplayMeta(r.email) : null;

                return (
                  <div
                    key={r.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:border-slate-300 transition-colors space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <PersonAvatar
                          name={r.full_name}
                          photoDoc={photoDoc}
                          configSlug={configSlug}
                          onClickPhoto={() => photoDoc && void openQuickDoc(photoDoc)}
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-slate-900 truncate">{r.full_name ?? 'Unnamed Personnel'}</p>
                            {readiness && (
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  readiness.isReady
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}
                              >
                                <ShieldCheck className="w-3 h-3" />
                                {readiness.isReady ? `${readiness.scorePct}% Ready` : `${readiness.scorePct}% Pending`}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                            {cleanRole && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                                <User className="w-3 h-3" />{cleanRole}
                              </span>
                            )}
                            {cleanGender && (
                              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">{cleanGender}</span>
                            )}
                            {readiness?.languages && readiness.languages.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-slate-500">
                                <Languages className="w-3 h-3 text-teal-600" />
                                {readiness.languages.join(', ')}
                              </span>
                            )}
                          </div>

                          {(cleanPhone || cleanEmail) && (
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 pt-0.5">
                              {cleanPhone && (
                                <button
                                  type="button"
                                  onClick={() => void copyPhone(r.id, cleanPhone)}
                                  className="inline-flex items-center gap-1 hover:text-teal-700 font-medium"
                                  title="Click to copy mobile number"
                                >
                                  <Phone className="w-3 h-3 text-teal-600" />
                                  {cleanPhone}
                                  {copiedId === r.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-2.5 h-2.5 text-slate-400" />}
                                </button>
                              )}
                              {cleanEmail && (
                                <span className="inline-flex items-center gap-1 text-slate-500">
                                  <Mail className="w-3 h-3 text-slate-400" />{cleanEmail}
                                </span>
                              )}
                            </div>
                          )}

                          {readiness?.trainingCerts && readiness.trainingCerts.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <Award className="w-3 h-3 text-amber-600 shrink-0" />
                              {readiness.trainingCerts.slice(0, 4).map(cert => (
                                <span key={cert} className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/70">
                                  {cert}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs font-semibold gap-1.5 shrink-0"
                        onClick={() => onInspectRecord(r)}
                      >
                        <Eye className="w-3.5 h-3.5 text-indigo-600" />
                        Full ODK Record
                      </Button>
                    </div>

                    {/* Quick Document Chips */}
                    {docs.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-1">
                          Attachments ({docs.length}):
                        </span>
                        {docs.map(doc => (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => void openQuickDoc(doc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 hover:bg-[#0F2041] hover:text-white text-slate-700 transition-colors"
                          >
                            <FileImage className="w-3 h-3" />
                            {doc.formatted.shortTag}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Instant Inline Attachment Lightbox */}
      {quickPreview && (
        <Dialog open onOpenChange={() => setQuickPreview(null)}>
          <DialogContent className="z-[400] max-w-3xl max-h-[88vh] flex flex-col">
            <DialogHeader>
              <DialogTitle>{quickPreview.doc.formatted.fieldLabel}</DialogTitle>
              <DialogDescription>
                {quickPreview.doc.record.full_name ?? 'ODK Submission'} · {quickPreview.doc.formatted.sectionLabel}
              </DialogDescription>
            </DialogHeader>
            <div className="flex-1 min-h-[360px] max-h-[64vh] rounded-lg bg-slate-900 flex items-start justify-center p-3 overflow-auto">
              {!quickPreview.asset ? (
                <div className="flex flex-col items-center gap-2 text-slate-300 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-teal-400" />
                  Loading image…
                </div>
              ) : quickPreview.asset.contentType.startsWith('image/') ? (
                <OdkImageEditor
                  key={quickPreview.asset.objectUrl}
                  src={quickPreview.asset.objectUrl}
                  alt={quickPreview.doc.formatted.fieldLabel}
                  fileName={`${quickPreview.doc.formatted.fieldLabel} - ${quickPreview.doc.record.full_name ?? 'ODK'}`}
                />
              ) : (
                <iframe
                  src={quickPreview.asset.objectUrl}
                  title={quickPreview.doc.formatted.fieldLabel}
                  className="w-full h-[60vh] rounded bg-white border-0"
                />
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function OdkRecordInspectorModal({
  record,
  submissions,
  bi,
  configSlug,
  canManage = false,
  canAccessDocuments = false,
  publicMode = false,
  changes = [],
  onReviewUpdated,
  onClose,
}: {
  record: ResolvedPersonnelRecord;
  submissions: ResolvedPersonnelRecord[];
  bi: OdkBiAnalytics;
  configSlug: string;
  canManage?: boolean;
  canAccessDocuments?: boolean;
  publicMode?: boolean;
  changes?: OdkChangeLogItem[];
  onReviewUpdated?: () => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [quickPreview, setQuickPreview] = useState<QuickDocPreview | null>(null);
  const [reviewSaving, setReviewSaving] = useState<string | null>(null);
  const [localReviewState, setLocalReviewState] = useState<string | null>(record.review_state ?? null);

  const docs = useMemo(
    () => (canAccessDocuments ? findLinkedSubmissionDocs(record, submissions) : []),
    [record, submissions, canAccessDocuments],
  );
  const photoDoc = useMemo(() => (canAccessDocuments ? findProfilePhotoDoc(docs) : null), [docs, canAccessDocuments]);
  const readiness = bi.readiness.byRecordId.get(record.id);
  const sections = useMemo(() => flattenOdkRecordForDisplay(record.raw_data), [record.raw_data]);

  const linkedSubmissionInstanceId = useMemo(() => {
    if (record.source === 'submission') return record.external_id;
    const recName = (record.full_name ?? '').trim().toLowerCase();
    const recPhone = (record.phone ?? '').replace(/\D/g, '');
    const match = submissions.find(s => {
      if (recName && (s.full_name ?? '').trim().toLowerCase() === recName) return true;
      if (recPhone && recPhone.length >= 7 && (s.phone ?? '').replace(/\D/g, '').endsWith(recPhone.slice(-7))) return true;
      return false;
    });
    return match?.external_id ?? null;
  }, [record, submissions]);

  const handleSetReviewState = async (reviewState: 'approved' | 'hasIssues' | 'rejected') => {
    if (!linkedSubmissionInstanceId || reviewSaving) return;
    setReviewSaving(reviewState);
    try {
      const { errorMessage } = await invokeOdkSyncFunction(supabase as any, {
        action: 'set_review_state',
        configSlug,
        instanceId: linkedSubmissionInstanceId,
        reviewState,
      });
      if (errorMessage) {
        toast({ title: 'Could not update ODK review state', description: errorMessage, variant: 'destructive' });
        return;
      }
      setLocalReviewState(reviewState);
      toast({
        title: 'ODK Central review state updated',
        description: `Submission marked as "${reviewState === 'approved' ? 'Approved' : reviewState === 'hasIssues' ? 'Has Issues' : 'Rejected'}" in ODK Central.`,
      });
      onReviewUpdated?.();
    } finally {
      setReviewSaving(null);
    }
  };

  const openQuickDoc = async (doc: OdkSubmissionDocument & { formatted: ReturnType<typeof formatOdkFieldName> }) => {
    if (!canAccessDocuments) return;
    const existing = getCachedOdkAttachment(doc.id);
    setQuickPreview({ doc, asset: existing });
    if (!existing) {
      const { asset, errorMessage } = await fetchOdkAttachmentCached({
        docId: doc.id,
        configSlug,
        instanceId: doc.instanceId,
        filename: doc.filename,
      });
      if (!asset && errorMessage) {
        toast({ title: 'Could not load attachment', description: errorMessage, variant: 'destructive' });
        setQuickPreview(null);
        return;
      }
      setQuickPreview({ doc, asset });
    }
  };

  return (
    <>
      <Dialog open onOpenChange={onClose}>
        <DialogContent className="z-[300] max-w-2xl max-h-[86vh] overflow-y-auto space-y-4">
          <div className="flex items-start gap-3.5 pr-6">
            <PersonAvatar
              name={record.full_name}
              photoDoc={photoDoc}
              configSlug={configSlug}
              size="lg"
              onClickPhoto={() => photoDoc && void openQuickDoc(photoDoc)}
            />
            <DialogHeader className="text-left space-y-1 flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="text-lg">{record.full_name ?? 'ODK Personnel Record'}</DialogTitle>
                {readiness && (
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      readiness.isReady
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    <ShieldCheck className="w-3 h-3" />
                    {readiness.isReady ? `${readiness.scorePct}% Ready` : `${readiness.scorePct}% Pending`}
                  </span>
                )}
              </div>
              <DialogDescription className="text-xs">
                {record.resolvedHubName} · {record.resolvedStateName} · {record.resolvedLocalityName}
              </DialogDescription>
              {docs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                  {docs.map(doc => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => void openQuickDoc(doc)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 hover:bg-[#0F2041] hover:text-white text-slate-700 transition-colors"
                    >
                      <FileImage className="w-3 h-3" />
                      {doc.formatted.shortTag}
                    </button>
                  ))}
                </div>
              )}
              {!publicMode && canManage && linkedSubmissionInstanceId && (
                <div className="flex flex-wrap items-center gap-1.5 pt-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
                    ODK Review:
                  </span>
                  {(
                    [
                      { id: 'approved', label: 'Approve', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-600 hover:text-white', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                      { id: 'hasIssues', label: 'Has Issues', cls: 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-500 hover:text-white', activeCls: 'bg-amber-500 text-white border-amber-500' },
                      { id: 'rejected', label: 'Reject', cls: 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-600 hover:text-white', activeCls: 'bg-rose-600 text-white border-rose-600' },
                    ] as const
                  ).map(btn => {
                    const isActive = (localReviewState ?? '').toLowerCase() === btn.id.toLowerCase();
                    const isSaving = reviewSaving === btn.id;
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        disabled={Boolean(reviewSaving)}
                        onClick={() => void handleSetReviewState(btn.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                          isActive ? btn.activeCls : btn.cls
                        }`}
                      >
                        {isSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                        {btn.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </DialogHeader>
          </div>

          {/* Field & Document Change History (Old -> New) */}
          {changes.length > 0 && (
            <div className="border border-indigo-200 rounded-lg overflow-hidden bg-indigo-50/30">
              <div className="bg-indigo-50 px-3 py-2 border-b border-indigo-200 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-900">
                  <History className="w-3.5 h-3.5 text-indigo-600" />
                  Tracked Updates &amp; Document Changes ({changes.length})
                </span>
                <span className="text-[10px] font-medium text-indigo-700">Newest first</span>
              </div>
              <div className="divide-y divide-indigo-100 max-h-56 overflow-y-auto text-xs bg-white">
                {changes.slice(0, 25).map(ch => {
                  const isDocChange = ch.changeType === 'document_replaced' || ch.changeType === 'document_uploaded';
                  return (
                    <div key={ch.id} className="px-3 py-2 flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-slate-800 truncate">{ch.fieldLabel}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full shrink-0 ${
                              ch.changeType === 'document_replaced'
                                ? 'bg-amber-100 text-amber-800'
                                : ch.changeType === 'document_uploaded'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-indigo-100 text-indigo-800'
                            }`}
                          >
                            {ch.changeType === 'document_replaced'
                              ? 'Doc Replaced'
                              : ch.changeType === 'document_uploaded'
                              ? 'New Doc'
                              : 'Updated'}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {new Date(ch.detectedAt).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {ch.oldValue ? (
                          <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 line-through max-w-[45%] truncate" title={ch.oldValue}>
                            {isDocChange ? 'Previous file' : ch.oldValue}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">Empty</span>
                        )}
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold max-w-[48%] truncate" title={ch.newValue ?? ''}>
                          {isDocChange ? 'New upload synced' : ch.newValue ?? '—'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-3">
            {sections.map(section => (
              <div key={section.sectionTitle} className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="bg-slate-50 px-3 py-1.5 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  {section.sectionTitle}
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {section.entries.map((entry, idx) => (
                    <div key={`${entry.label}-${idx}`} className="grid grid-cols-3 gap-3 px-3 py-2">
                      <span className="font-medium text-slate-500">{entry.label}</span>
                      <span className="col-span-2 text-slate-800 break-words">{entry.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {quickPreview && (
        <Dialog open onOpenChange={() => setQuickPreview(null)}>
          <DialogContent className="z-[400] max-w-3xl max-h-[88vh] flex flex-col">
            <DialogHeader>
              <DialogTitle>{quickPreview.doc.formatted.fieldLabel}</DialogTitle>
              <DialogDescription>
                {quickPreview.doc.record.full_name ?? 'ODK Submission'} · {quickPreview.doc.formatted.sectionLabel}
              </DialogDescription>
            </DialogHeader>
            <div className="flex-1 min-h-[360px] max-h-[64vh] rounded-lg bg-slate-900 flex items-start justify-center p-3 overflow-auto">
              {!quickPreview.asset ? (
                <div className="flex flex-col items-center gap-2 text-slate-300 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-teal-400" />
                  Loading image…
                </div>
              ) : quickPreview.asset.contentType.startsWith('image/') ? (
                <OdkImageEditor
                  key={quickPreview.asset.objectUrl}
                  src={quickPreview.asset.objectUrl}
                  alt={quickPreview.doc.formatted.fieldLabel}
                  fileName={`${quickPreview.doc.formatted.fieldLabel} - ${quickPreview.doc.record.full_name ?? 'ODK'}`}
                />
              ) : (
                <iframe
                  src={quickPreview.asset.objectUrl}
                  title={quickPreview.doc.formatted.fieldLabel}
                  className="w-full h-[60vh] rounded bg-white border-0"
                />
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
