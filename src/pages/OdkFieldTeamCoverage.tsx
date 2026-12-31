import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Globe2,
  History,
  Loader2,
  MapPin,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/context/user/UserContext';
import { useSuperAdmin } from '@/context/superAdmin/SuperAdminContext';
import { supabase } from '@/integrations/supabase/client';
import { hubs, sudanStates } from '@/data/sudanStates';
import {
  computeCoverageGaps,
  exportOdkGapReportExcel,
  exportOdkGapReportPdf,
  extractSubmissionDocuments,
  getEffectiveOdkHubs,
  invokeOdkSyncFunction,
  type CoverageStatus,
  type LocalityGapRow,
  type OdkPersonnelRecord,
  type OdkSyncConfig,
  type OdkSyncRun,
  type OdkTargetRecord,
  type ResolvedPersonnelRecord,
} from '@/components/field-ops/odkFieldTeamUtils';
import {
  computeBiAnalytics,
  filterRecordsByDateAndType,
  sliceCoverageAnalysis,
  type DateRangePreset,
  type SubmissionTypeFilter,
} from '@/components/field-ops/odkAnalyticsEngine';
import { OdkCoverageMap } from '@/components/field-ops/OdkCoverageMap';
import { OdkTargetManagerDialog } from '@/components/field-ops/OdkTargetManagerDialog';
import { OdkSyncSettingsDialog } from '@/components/field-ops/OdkSyncSettingsDialog';
import { OdkHubTargetConfigDialog } from '@/components/field-ops/OdkHubTargetConfigDialog';
import { OdkDocumentsPanel } from '@/components/field-ops/OdkDocumentsPanel';
import { OdkUpdatesPanel } from '@/components/field-ops/OdkUpdatesPanel';
import { OdkPublicUpdatesPanel, type PublicOdkRecord } from '@/components/field-ops/OdkPublicUpdatesPanel';
import { EXPERIENCE_LEVELS, GENDERS, experienceLabel, genderLabel } from '@/components/field-ops/odkDemographics';
import { parseOdkForm, setOdkFormDictionary } from '@/components/field-ops/odkFormDictionary';
import { enrichUpdateSubmissions } from '@/components/field-ops/odkUpdateForms';
import { useOdkAutoRefresh } from '@/components/field-ops/useOdkAutoRefresh';
import {
  computeOdkChangeHistory,
  getChangesForRecord,
  type ServerOdkChangeLogRow,
} from '@/components/field-ops/odkChangeTracker';
import { AoLeaderboardStrip, OdkExecutiveAnalyticsPanel } from '@/components/field-ops/OdkExecutiveAnalyticsPanel';
import { OdkReadinessQualityPanel } from '@/components/field-ops/OdkReadinessQualityPanel';
import { OdkLocalityDetailModal, OdkRecordInspectorModal } from '@/components/field-ops/OdkLocalityDetailModal';
import {
  exportAnalyticsTabExcel,
  exportAnalyticsTabPdf,
  exportDirectoryTabExcel,
  exportDirectoryTabPdf,
  exportDocumentsTabExcel,
  exportDocumentsTabPdf,
  exportMatrixTabExcel,
  exportMatrixTabPdf,
  exportOverviewTabExcel,
  exportOverviewTabPdf,
  exportReadinessTabExcel,
  exportReadinessTabPdf,
} from '@/components/field-ops/odkTabExports';

type SubView = 'overview' | 'analytics' | 'readiness' | 'matrix' | 'roster' | 'submissions' | 'updates' | 'documents';

const STATUS_BADGE: Record<CoverageStatus, { label: string; cls: string }> = {
  covered: { label: 'Covered', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  understaffed: { label: 'Understaffed', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  critical_gap: { label: 'Critical Gap (0)', cls: 'bg-red-50 text-red-700 border-red-200' },
};

function isMissingTableError(err: unknown): boolean {
  const msg = String((err as { message?: string; code?: string })?.message ?? '');
  const code = String((err as { code?: string })?.code ?? '');
  return code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table');
}

/** The public report only ever receives anonymous coverage fields. */
async function fetchPublicOdkRecords(kind: 'entities' | 'submissions'): Promise<OdkPersonnelRecord[]> {
  const { data, error } = await (supabase as any).rpc('odk_public_records', { p_kind: kind });
  if (error) throw error;
  return ((data ?? []) as any[]).map(row => ({
    ...row,
    source: kind === 'entities' ? ('entity' as const) : ('submission' as const),
    full_name: row.staff_no ? `Staff ${row.staff_no}` : 'Unlisted staff',
    phone: null,
    email: null,
  }));
}

// The anonymous feed cannot support exports for the other tabs
const LIMITED_EXPORT_VIEWS: SubView[] = ['overview', 'matrix'];

export default function OdkFieldTeamCoverage({ publicMode = false }: { publicMode?: boolean } = {}) {
  if (publicMode) {
    return <OdkDashboardInner publicMode canManage={false} canAccessDocuments={false} />;
  }
  return <OdkDashboardAuthed />;
}

function OdkDashboardAuthed() {
  const { currentUser } = useUser();
  const { isSuperAdmin } = useSuperAdmin();
  const normalizedRole = (currentUser?.role ?? '').toLowerCase().replace(/[^a-z]/g, '');
  const normalizedMultiRoles = (currentUser?.roles ?? []).map(r => String(r).toLowerCase().replace(/[^a-z]/g, ''));
  const allNormalizedRoles = new Set([normalizedRole, ...normalizedMultiRoles].filter(Boolean));
  const canManage =
    isSuperAdmin ||
    ['superadmin', 'admin', 'ict', 'fom', 'fieldoperationmanager', 'fieldoperationmanagerfom', 'seniormanagement', 'countrydirector'].some(r =>
      allNormalizedRoles.has(r),
    );
  const canAccessDocuments = isSuperAdmin || allNormalizedRoles.has('superadmin') || allNormalizedRoles.has('admin');

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <OdkDashboardInner
        publicMode={false}
        canManage={canManage}
        canAccessDocuments={canAccessDocuments}
        userId={currentUser?.id}
      />
    </div>
  );
}

function OdkDashboardInner({
  publicMode,
  canManage,
  canAccessDocuments,
  userId,
}: {
  publicMode: boolean;
  canManage: boolean;
  canAccessDocuments: boolean;
  userId?: string;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [subView, setSubView] = useState<SubView>('overview');
  // Only managers may see personal records; everyone else gets the public feed
  const limited = publicMode || !canManage;

  useEffect(() => {
    if (!canAccessDocuments && subView === 'documents') {
      setSubView('overview');
    }
  }, [canAccessDocuments, subView]);
  const [hubFilter, setHubFilter] = useState('__all__');
  const [stateFilter, setStateFilter] = useState('__all__');
  const [statusFilter, setStatusFilter] = useState<'__all__' | CoverageStatus>('__all__');
  const [dateRange, setDateRange] = useState<DateRangePreset>('all');
  const [submissionType, setSubmissionType] = useState<SubmissionTypeFilter>('all');
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('__all__');
  const [experienceFilter, setExperienceFilter] = useState('__all__');
  const [expandedHubs, setExpandedHubs] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(hubs.map(h => [h.id, true])),
  );
  const [expandedStates, setExpandedStates] = useState<Record<string, boolean>>({});
  const [selectedMapStateId, setSelectedMapStateId] = useState<string | null>(null);
  const [selectedLocality, setSelectedLocality] = useState<LocalityGapRow | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<ResolvedPersonnelRecord | null>(null);
  const [hubTargetsOpen, setHubTargetsOpen] = useState(false);
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncElapsedSec, setSyncElapsedSec] = useState(0);
  const [lastSyncDetail, setLastSyncDetail] = useState<{ status: 'success' | 'partial' | 'error'; message: string; at: string } | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingTabExcel, setExportingTabExcel] = useState(false);
  const [mapLocalityFilter, setMapLocalityFilter] = useState<'all' | 'active' | 'gaps'>('all');
  const [realtimeLive, setRealtimeLive] = useState(false);

  const configQuery = useQuery<{ config: OdkSyncConfig | null; migrationPending: boolean }>({
    queryKey: ['odk-sync-config'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('odk_sync_configs' as any)
        .select('*')
        .eq('slug', 'field_team_2027')
        .maybeSingle();
      if (error) {
        if (isMissingTableError(error)) return { config: null, migrationPending: true };
        throw error;
      }
      return { config: (data as unknown as OdkSyncConfig) ?? null, migrationPending: false };
    },
    staleTime: 30_000,
    retry: 2,
    refetchOnWindowFocus: true,
  });

  const config = configQuery.data?.config ?? null;
  const migrationPending = configQuery.data?.migrationPending ?? false;

  const entitiesQuery = useQuery<OdkPersonnelRecord[]>({
    queryKey: ['odk-field-team-entities', config?.id, limited],
    enabled: !!config?.id && !migrationPending,
    queryFn: async () => {
      if (limited) return fetchPublicOdkRecords('entities');
      const { data, error } = await supabase
        .from('odk_field_team_entities' as any)
        .select('*')
        .eq('config_id', config!.id)
        .order('odk_updated_at', { ascending: false })
        .limit(5000);
      if (error) throw error;
      return ((data ?? []) as any[]).map(row => ({
        id: row.id,
        source: 'entity' as const,
        external_id: row.entity_uuid,
        full_name: row.full_name ?? row.label ?? null,
        hub_raw: row.hub_raw,
        state_raw: row.state_raw,
        locality_raw: row.locality_raw,
        hub_id: row.hub_id,
        state_id: row.state_id,
        locality_id: row.locality_id,
        role: row.role,
        gender: row.gender,
        phone: row.phone,
        email: row.email,
        employment_status: row.employment_status,
        timestamp: row.odk_updated_at ?? row.odk_created_at ?? row.synced_at,
        raw_data: row.raw_data ?? {},
      }));
    },
    staleTime: 15_000,
  });

  const submissionsQuery = useQuery<OdkPersonnelRecord[]>({
    queryKey: ['odk-field-team-submissions', config?.id, limited],
    enabled: !!config?.id && !migrationPending,
    queryFn: async () => {
      if (limited) return fetchPublicOdkRecords('submissions');
      const { data, error } = await supabase
        .from('odk_field_team_submissions' as any)
        .select('*')
        .eq('config_id', config!.id)
        .order('submitted_at', { ascending: false })
        .limit(5000);
      if (error) throw error;
      return ((data ?? []) as any[]).map(row => ({
        id: row.id,
        source: 'submission' as const,
        external_id: row.instance_id,
        full_name: row.full_name,
        hub_raw: row.hub_raw,
        state_raw: row.state_raw,
        locality_raw: row.locality_raw,
        hub_id: row.hub_id,
        state_id: row.state_id,
        locality_id: row.locality_id,
        role: row.role,
        gender: row.gender,
        phone: row.phone,
        email: row.email,
        employment_status: row.employment_status,
        review_state: row.review_state,
        submitter_name: row.submitter_name,
        timestamp: row.submitted_at ?? row.synced_at,
        raw_data: row.raw_data ?? {},
      }));
    },
    staleTime: 15_000,
  });

  const targetsQuery = useQuery<OdkTargetRecord[]>({
    queryKey: ['odk-field-team-targets', config?.id],
    enabled: !!config?.id && !migrationPending,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('odk_field_team_targets' as any)
        .select('*')
        .eq('config_id', config!.id);
      if (error) throw error;
      return (data ?? []) as unknown as OdkTargetRecord[];
    },
    staleTime: 30_000,
  });

  const runsQuery = useQuery<OdkSyncRun[]>({
    queryKey: ['odk-sync-runs', config?.id],
    enabled: !!config?.id && !migrationPending && !publicMode,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('odk_sync_runs' as any)
        .select('*')
        .eq('config_id', config!.id)
        .order('started_at', { ascending: false })
        .limit(12);
      if (error) throw error;
      return (data ?? []) as unknown as OdkSyncRun[];
    },
    staleTime: 20_000,
  });

  const changeLogsQuery = useQuery<ServerOdkChangeLogRow[]>({
    queryKey: ['odk-field-team-change-log', config?.id],
    enabled: !!config?.id && !migrationPending && !limited,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('odk_field_team_change_log' as any)
        .select('id, record_source, record_key, person_name, field_key, field_label, change_type, old_value, new_value, detected_at')
        .eq('config_id', config!.id)
        .order('detected_at', { ascending: false })
        .limit(500);
      if (error) {
        if (isMissingTableError(error)) return [];
        throw error;
      }
      return (data ?? []) as unknown as ServerOdkChangeLogRow[];
    },
    staleTime: 20_000,
    retry: false,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['odk-sync-config'] });
    void qc.invalidateQueries({ queryKey: ['odk-field-team-entities'] });
    void qc.invalidateQueries({ queryKey: ['odk-field-team-submissions'] });
    void qc.invalidateQueries({ queryKey: ['odk-field-team-targets'] });
    void qc.invalidateQueries({ queryKey: ['odk-sync-runs'] });
    void qc.invalidateQueries({ queryKey: ['odk-field-team-change-log'] });
  };

  useEffect(() => {
    if (!config?.id || migrationPending) return;
    const channel = supabase
      .channel(`odk-dashboard-live-${config.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'odk_field_team_entities' }, () => {
        void qc.invalidateQueries({ queryKey: ['odk-field-team-entities'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'odk_field_team_submissions' }, () => {
        void qc.invalidateQueries({ queryKey: ['odk-field-team-submissions'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'odk_field_team_change_log' }, () => {
        void qc.invalidateQueries({ queryKey: ['odk-field-team-change-log'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'odk_sync_configs' }, () => {
        void qc.invalidateQueries({ queryKey: ['odk-sync-config'] });
        void qc.invalidateQueries({ queryKey: ['odk-sync-runs'] });
      })
      .subscribe(status => {
        setRealtimeLive(status === 'SUBSCRIBED');
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [config?.id, migrationPending, qc]);

  useOdkAutoRefresh(migrationPending ? undefined : config?.slug);

  const entities = entitiesQuery.data ?? [];
  const submissions = useMemo(
    () => enrichUpdateSubmissions(submissionsQuery.data ?? [], entitiesQuery.data ?? []),
    [submissionsQuery.data, entitiesQuery.data],
  );
  const rawPrimary = entities.length > 0 ? entities : submissions;
  const targets = targetsQuery.data ?? [];
  const effectiveHubs = useMemo(() => getEffectiveOdkHubs(config), [config]);
  const stateTargetsMap = useMemo(() => config?.state_targets ?? {}, [config]);

  // Apply Date Range + Submission Type filters globally (Power BI cross-filtering)
  // The anonymous public feed carries neither answer, so it is never filtered by them
  const matchesPerson = useCallback(
    (r: OdkPersonnelRecord) =>
      limited ||
      ((genderFilter === '__all__' || genderLabel(r) === genderFilter) &&
        (experienceFilter === '__all__' || experienceLabel(r) === experienceFilter)),
    [limited, genderFilter, experienceFilter],
  );
  const filteredPrimary = useMemo(
    () => filterRecordsByDateAndType(rawPrimary, dateRange, submissionType).filter(matchesPerson),
    [rawPrimary, dateRange, submissionType, matchesPerson],
  );
  const filteredSubmissionsRaw = useMemo(
    () => filterRecordsByDateAndType(submissions, dateRange, submissionType).filter(matchesPerson),
    [submissions, dateRange, submissionType, matchesPerson],
  );

  const analysis = useMemo(
    () => computeCoverageGaps(filteredPrimary, targets, { customHubs: effectiveHubs, stateTargets: stateTargetsMap }),
    [filteredPrimary, targets, effectiveHubs, stateTargetsMap],
  );
  const submissionAnalysis = useMemo(
    () => computeCoverageGaps(filteredSubmissionsRaw, targets, { customHubs: effectiveHubs, stateTargets: stateTargetsMap }),
    [filteredSubmissionsRaw, targets, effectiveHubs, stateTargetsMap],
  );

  // Slice coverage analysis + BI analytics by Area Office / State cross-filter
  const scopedAnalysis = useMemo(
    () => sliceCoverageAnalysis(analysis, hubFilter, stateFilter),
    [analysis, hubFilter, stateFilter],
  );

  // Slice records by Hub/State cross-filter for map & documents
  const crossFilteredMapRecords = scopedAnalysis.resolvedRecords;

  const crossFilteredSubmissions = useMemo(
    () =>
      submissionAnalysis.resolvedRecords.filter(r => {
        if (hubFilter !== '__all__' && r.resolvedHubId !== hubFilter) return false;
        if (stateFilter !== '__all__' && r.resolvedStateId !== stateFilter) return false;
        return true;
      }),
    [submissionAnalysis.resolvedRecords, hubFilter, stateFilter],
  );

  // Global BI keeps all Area Office leaderboard cards visible for one-click cross-filtering
  const globalBi = useMemo(
    () => computeBiAnalytics(analysis, submissionAnalysis.resolvedRecords, effectiveHubs),
    [analysis, submissionAnalysis.resolvedRecords, effectiveHubs],
  );

  // Scoped BI drives KPI cards, charts, readiness funnel, and data quality for the active AO/State
  const bi = useMemo(
    () =>
      hubFilter === '__all__' && stateFilter === '__all__'
        ? globalBi
        : computeBiAnalytics(scopedAnalysis, crossFilteredSubmissions, effectiveHubs),
    [hubFilter, stateFilter, globalBi, scopedAnalysis, crossFilteredSubmissions, effectiveHubs],
  );

  const documentCount = useMemo(
    () => extractSubmissionDocuments(crossFilteredSubmissions).length,
    [crossFilteredSubmissions],
  );

  const formQuery = useQuery({
    queryKey: ['odk-form-definition', config?.id],
    enabled: !!config?.id && !limited,
    queryFn: async () => {
      // Optional: before its SQL script is run, codes are simply shown as they are
      const { data } = await supabase
        .from('odk_form_definitions' as any)
        .select('form_xml')
        .eq('config_id', config!.id)
        .maybeSingle();
      return (data as { form_xml?: string } | null)?.form_xml ?? null;
    },
    staleTime: 60_000,
    refetchInterval: q => (q.state.data ? 600_000 : 60_000),
  });
  const formWording = useMemo(() => {
    const next = !limited && formQuery.data ? parseOdkForm(formQuery.data) : {};
    setOdkFormDictionary(next);
    return next;
  }, [formQuery.data, limited]);

  const changeHistory = useMemo(
    () => computeOdkChangeHistory(limited ? [] : submissionAnalysis.resolvedRecords, limited ? [] : changeLogsQuery.data ?? [], canAccessDocuments, !limited),
    [submissionAnalysis.resolvedRecords, changeLogsQuery.data, canAccessDocuments, limited, formWording],
  );

  const publicUpdates = limited
    ? (crossFilteredSubmissions as PublicOdkRecord[]).filter(r => (r.sections?.length ?? 0) > 0)
    : [];

  const hasActiveFilters =
    hubFilter !== '__all__' ||
    stateFilter !== '__all__' ||
    dateRange !== 'all' ||
    submissionType !== 'all' ||
    genderFilter !== '__all__' ||
    experienceFilter !== '__all__' ||
    statusFilter !== '__all__' ||
    search.trim().length > 0;

  const clearAllFilters = () => {
    setHubFilter('__all__');
    setStateFilter('__all__');
    setStatusFilter('__all__');
    setDateRange('all');
    setSubmissionType('all');
    setGenderFilter('__all__');
    setExperienceFilter('__all__');
    setSearch('');
  };

  useEffect(() => {
    if (!syncing) {
      setSyncElapsedSec(0);
      return;
    }
    const t0 = Date.now();
    const timer = window.setInterval(() => {
      setSyncElapsedSec(Math.floor((Date.now() - t0) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [syncing]);

  const handleSyncNow = async () => {
    if (syncing || publicMode) return;
    setSyncing(true);
    setSyncElapsedSec(0);
    const t0 = Date.now();
    try {
      const { data, errorMessage } = await invokeOdkSyncFunction(supabase as any, {
        action: 'sync',
        configSlug: config?.slug ?? 'field_team_2027',
        triggerType: 'manual',
      });
      if (errorMessage) {
        setLastSyncDetail({ status: 'error', message: errorMessage, at: new Date().toLocaleTimeString() });
        toast({ title: 'ODK Sync Attention Required', description: errorMessage, variant: 'destructive' });
        return;
      }
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
      const summary =
        data?.message ??
        `Synced ${data?.entitiesSynced ?? 0} entities and ${data?.submissionsSynced ?? 0} submissions in ${elapsedSec}s.`;
      setLastSyncDetail({
        status: data?.status === 'partial' ? 'partial' : 'success',
        message: summary,
        at: new Date().toLocaleTimeString(),
      });
      await Promise.all([
        qc.refetchQueries({ queryKey: ['odk-sync-config'] }),
        qc.refetchQueries({ queryKey: ['odk-field-team-entities'] }),
        qc.refetchQueries({ queryKey: ['odk-field-team-submissions'] }),
        qc.refetchQueries({ queryKey: ['odk-sync-runs'] }),
      ]);
      toast({
        title: 'ODK Central synced',
        description: summary,
      });
    } catch (e) {
      const msg = (e as Error).message || 'Could not reach the ODK sync Edge Function.';
      setLastSyncDetail({ status: 'error', message: msg, at: new Date().toLocaleTimeString() });
      toast({
        title: 'ODK Sync Failed',
        description: msg,
        variant: 'destructive',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyPublicLink = async () => {
    const url = `${window.location.origin}/odk-report`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: 'Public dashboard link copied', description: url });
    } catch {
      toast({ title: 'Public dashboard link', description: url });
    }
  };

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      await exportOdkGapReportExcel(scopedAnalysis, config?.display_name ?? 'PACT ODK Live Dashboard');
    } catch (e) {
      toast({ title: 'Excel export failed', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setExportingExcel(false);
    }
  };

  const tabDisplayNames: Record<SubView, string> = {
    overview: 'Overview & Map',
    analytics: 'Deep Analytics',
    readiness: 'Readiness & Quality',
    matrix: 'Hub & State Matrix',
    roster: 'Personnel',
    submissions: 'Submissions',
    updates: 'Updates (Old vs New)',
    documents: 'Documents',
  };

  const activeHubLabel = hubFilter !== '__all__' ? effectiveHubs.find(h => h.id === hubFilter)?.name ?? hubFilter : null;
  const activeStateLabel = stateFilter !== '__all__' ? sudanStates.find(s => s.id === stateFilter)?.name ?? stateFilter : null;

  const exportScopeLabel = [
    activeHubLabel ?? 'All Area Offices',
    activeStateLabel ?? null,
    dateRange !== 'all' ? dateRange.toUpperCase() : null,
    genderFilter !== '__all__' ? `Gender: ${genderFilter}` : null,
    experienceFilter !== '__all__' ? `PACT experience: ${experienceFilter}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const handleTabExportExcel = async () => {
    setExportingTabExcel(true);
    try {
      const title = config?.display_name ?? 'PACT ODK Live Dashboard';
      if (subView === 'overview') {
        await exportOverviewTabExcel(scopedAnalysis, title);
      } else if (subView === 'analytics') {
        await exportAnalyticsTabExcel(bi, scopedAnalysis, exportScopeLabel);
      } else if (subView === 'readiness') {
        await exportReadinessTabExcel(bi, crossFilteredSubmissions, exportScopeLabel);
      } else if (subView === 'matrix') {
        await exportMatrixTabExcel(filteredHubs, scopedAnalysis.resolvedRecords, exportScopeLabel);
      } else if (subView === 'roster' || subView === 'submissions') {
        await exportDirectoryTabExcel(filteredDirectory, bi, subView, publicMode);
      } else if (subView === 'documents' && canAccessDocuments) {
        await exportDocumentsTabExcel(extractSubmissionDocuments(crossFilteredSubmissions), exportScopeLabel);
      }
    } catch (e) {
      toast({ title: 'Tab Excel export failed', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setExportingTabExcel(false);
    }
  };

  const handleTabExportPdf = () => {
    const title = config?.display_name ?? 'PACT ODK Live Dashboard';
    if (subView === 'overview') {
      exportOverviewTabPdf(scopedAnalysis, title);
    } else if (subView === 'analytics') {
      exportAnalyticsTabPdf(bi, scopedAnalysis, exportScopeLabel);
    } else if (subView === 'readiness') {
      exportReadinessTabPdf(bi, crossFilteredSubmissions, exportScopeLabel);
    } else if (subView === 'matrix') {
      exportMatrixTabPdf(filteredHubs, scopedAnalysis.resolvedRecords, exportScopeLabel);
    } else if (subView === 'roster' || subView === 'submissions') {
      exportDirectoryTabPdf(filteredDirectory, bi, subView, exportScopeLabel);
    } else if (subView === 'documents' && canAccessDocuments) {
      exportDocumentsTabPdf(extractSubmissionDocuments(crossFilteredSubmissions), exportScopeLabel);
    }
  };

  const filteredHubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return analysis.hubs
      .filter(h => hubFilter === '__all__' || h.hubId === hubFilter)
      .map(h => {
        const states = h.states
          .filter(st => stateFilter === '__all__' || st.stateId === stateFilter)
          .map(st => {
            const locs = st.localities.filter(l => {
              if (statusFilter !== '__all__' && l.status !== statusFilter) return false;
              if (q && !`${l.hubName} ${l.stateName} ${l.localityName} ${l.localityNameAr ?? ''}`.toLowerCase().includes(q)) {
                return false;
              }
              return true;
            });
            return { ...st, localities: locs };
          })
          .filter(st => st.localities.length > 0);
        return { ...h, states };
      })
      .filter(h => h.states.length > 0);
  }, [analysis.hubs, hubFilter, stateFilter, statusFilter, search]);

  const statesForHub = useMemo(() => {
    if (hubFilter === '__all__') return sudanStates;
    const h = effectiveHubs.find(item => item.id === hubFilter);
    return h ? sudanStates.filter(s => h.states.includes(s.id)) : sudanStates;
  }, [hubFilter, effectiveHubs]);

  const filteredDirectory = useMemo(() => {
    const sourceList = subView === 'submissions' ? submissionAnalysis.resolvedRecords : analysis.resolvedRecords;
    const q = search.trim().toLowerCase();
    return sourceList.filter(r => {
      if (hubFilter !== '__all__' && r.resolvedHubId !== hubFilter) return false;
      if (stateFilter !== '__all__' && r.resolvedStateId !== stateFilter) return false;
      if (q) {
        const hay = `${r.full_name ?? ''} ${r.resolvedHubName} ${r.resolvedStateName} ${r.resolvedLocalityName} ${r.role ?? ''} ${r.phone ?? ''} ${r.email ?? ''} ${r.submitter_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [subView, analysis.resolvedRecords, submissionAnalysis.resolvedRecords, hubFilter, stateFilter, search]);

  const activeMapState = useMemo(() => {
    if (stateFilter !== '__all__') {
      const s = scopedAnalysis.states.find(st => st.stateId === stateFilter);
      if (s) return s;
    }
    if (selectedMapStateId) {
      const s = scopedAnalysis.states.find(st => st.stateId === selectedMapStateId);
      if (s) return s;
    }
    return scopedAnalysis.states.find(s => s.actualTotal > 0) ?? scopedAnalysis.states[0] ?? null;
  }, [scopedAnalysis.states, selectedMapStateId, stateFilter]);

  const targetProgressPct =
    scopedAnalysis.totals.totalTarget > 0
      ? Math.min(100, Math.round((scopedAnalysis.totals.totalPersonnel / scopedAnalysis.totals.totalTarget) * 100))
      : scopedAnalysis.totals.overallCoveragePct;

  return (
    <div className="space-y-5">
      {/* Executive Header */}
      <div className="rounded-xl border border-slate-200 bg-gradient-to-r from-[#0F2041] via-[#1D3461] to-[#0f5e59] text-white p-5 shadow-sm">
        <div className="flex flex-col gap-3.5">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/15 text-emerald-200">
                <Radio className={`w-3 h-3 ${realtimeLive ? 'text-emerald-300 animate-pulse' : 'text-slate-300'}`} />
                {realtimeLive ? 'Live · Realtime Auto-Update' : 'ODK Central Live Dashboard'}
              </span>
              <span className="text-xs text-slate-200/90">
                {config ? `${config.base_url.replace(/^https?:\/\//, '')} · Project ${config.project_id} · ${config.form_id}` : 'odk.pactorg.com · Project 7 · PFT_2025_12_09'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              {config?.display_name ?? 'PACT ODK Field Team Submissions Dashboard'}
            </h1>
            <p className="text-xs text-slate-200/90 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-teal-200" />
                Last synced: {config?.last_sync_at ? new Date(config.last_sync_at).toLocaleString() : 'Not synced yet'}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                Roster Entities:{' '}
                {entitiesQuery.isLoading ? (
                  <Loader2 className="w-3 h-3 animate-spin text-teal-200" />
                ) : (
                  <strong>{entities.length}</strong>
                )}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                Live Submissions:{' '}
                {submissionsQuery.isLoading ? (
                  <Loader2 className="w-3 h-3 animate-spin text-teal-200" />
                ) : (
                  <strong>{submissions.length}</strong>
                )}
              </span>
              {bi.velocity.submittedToday > 0 && (
                <>
                  <span>·</span>
                  <span className="text-emerald-200 font-semibold">+{bi.velocity.submittedToday} today</span>
                </>
              )}
              {(lastSyncDetail?.message || config?.last_sync_message) && (
                <>
                  <span>·</span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      (lastSyncDetail?.status ?? config?.last_sync_status) === 'error'
                        ? 'bg-rose-500/25 text-rose-100 border border-rose-300/30'
                        : (lastSyncDetail?.status ?? config?.last_sync_status) === 'partial'
                        ? 'bg-amber-500/25 text-amber-100 border border-amber-300/30'
                        : 'bg-emerald-500/20 text-emerald-100 border border-emerald-300/25'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    {lastSyncDetail?.message ?? config?.last_sync_message}
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10">
            {!publicMode && (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={syncing || migrationPending}
                  onClick={() => void handleSyncNow()}
                  className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold gap-1.5 h-8 text-xs"
                  data-testid="btn-odk-sync-now"
                >
                  {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  {syncing ? `Syncing… ${syncElapsedSec > 0 ? `${syncElapsedSec}s` : ''}` : 'Sync Now'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleCopyPublicLink()}
                  className="bg-white/15 hover:bg-white/25 text-white border border-white/20 gap-1.5 h-8 text-xs"
                  data-testid="btn-odk-share-public"
                >
                  <Share2 className="w-3.5 h-3.5" />Share Public Link
                </Button>
                <a
                  href="/odk-report"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-medium"
                >
                  <ExternalLink className="w-3.5 h-3.5" />Public View
                </a>
              </>
            )}
            {!publicMode && canManage && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setHubTargetsOpen(true)}
                  className="bg-white/15 hover:bg-white/25 text-white border border-white/20 gap-1.5 h-8 text-xs"
                  data-testid="btn-odk-hubs-targets"
                >
                  <Target className="w-3.5 h-3.5" />Hubs &amp; Targets
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setSettingsOpen(true)}
                  className="bg-white/15 hover:bg-white/25 text-white border border-white/20 gap-1.5 h-8 text-xs"
                  data-testid="btn-odk-settings"
                >
                  <Settings2 className="w-3.5 h-3.5" />ODK Settings
                </Button>
              </>
            )}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={exportingExcel}
              onClick={() => void handleExportExcel()}
              className="bg-white text-slate-900 hover:bg-slate-100 gap-1.5 h-8 text-xs"
            >
              {exportingExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />}
              Excel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => exportOdkGapReportPdf(scopedAnalysis, config?.display_name)}
              className="bg-white text-slate-900 hover:bg-slate-100 gap-1.5 h-8 text-xs"
            >
              <Download className="w-3.5 h-3.5 text-indigo-700" />
              PDF
            </Button>
          </div>
        </div>
      </div>

      {/* Setup / Connection / Live Data Banners */}
      {(configQuery.isLoading || entitiesQuery.isLoading || submissionsQuery.isLoading) && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 flex items-center justify-between gap-2.5 text-xs font-medium text-teal-900 shadow-sm">
          <span className="inline-flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-teal-600 shrink-0" />
            {configQuery.isLoading
              ? 'Loading live ODK Area Offices, targets, and configuration…'
              : 'Loading live ODK roster entities and submissions from Supabase…'}
          </span>
          {config?.last_entity_count != null && config.last_entity_count > 0 && (
            <span className="text-[11px] text-teal-700 font-semibold">
              Last sync: {config.last_entity_count} entities · {config.last_submission_count ?? 0} submissions
            </span>
          )}
        </div>
      )}

      {syncing && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-950 shadow-sm">
          <span className="inline-flex items-center gap-2 font-medium">
            <Loader2 className="w-4 h-4 animate-spin text-emerald-600 shrink-0" />
            Syncing live data from ODK Central (pulling roster entities &amp; form submissions in parallel)…
          </span>
          <span className="font-mono text-[11px] font-semibold text-emerald-700 tabular-nums">
            {syncElapsedSec}s elapsed
          </span>
        </div>
      )}

      {(entitiesQuery.isError || submissionsQuery.isError) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-rose-900">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Could not load live ODK roster / submissions</p>
              <p className="text-rose-700 mt-0.5">
                {String((entitiesQuery.error as Error)?.message ?? (submissionsQuery.error as Error)?.message ?? 'Network or permission error while reading Supabase.')}
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => invalidateAll()}
            className="h-8 text-xs border-rose-300 text-rose-800 hover:bg-rose-100"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />Retry
          </Button>
        </div>
      )}

      {configQuery.isError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-rose-900">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Could not load saved ODK configuration</p>
              <p className="text-rose-700 mt-0.5">
                {(configQuery.error as Error)?.message || 'Temporary connection error while fetching Area Offices and submissions.'}
              </p>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void configQuery.refetch()} className="h-8 text-xs bg-white">
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" />Retry
          </Button>
        </div>
      )}

      {migrationPending && !publicMode && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs text-amber-900">
            <p className="font-semibold text-sm">Supabase Migration Required</p>
            <p>Run supabase/migrations/20261220_odk_field_team_sync.sql and supabase/migrations/20261221_odk_hubs_and_attachments.sql in Supabase Studio.</p>
          </div>
        </div>
      )}

      {/* Active Cross-Filter Banner */}
      {(activeHubLabel || activeStateLabel) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0F2041]/20 bg-[#0F2041]/5 px-4 py-2 text-xs text-[#0F2041]">
          <div className="flex flex-wrap items-center gap-2 font-medium">
            <span className="font-bold uppercase tracking-wider text-[10px] px-2 py-0.5 rounded-full bg-[#0F2041] text-white">
              Cross-Filter Active
            </span>
            {activeHubLabel && <span>Area Office: <strong>{activeHubLabel}</strong></span>}
            {activeStateLabel && <span>· State: <strong>{activeStateLabel}</strong></span>}
            <span className="text-slate-500">
              (Showing {scopedAnalysis.totals.totalPersonnel} personnel across {scopedAnalysis.totals.totalStates} {scopedAnalysis.totals.totalStates === 1 ? 'state' : 'states'})
            </span>
          </div>
          <button
            type="button"
            onClick={() => { setHubFilter('__all__'); setStateFilter('__all__'); }}
            className="inline-flex items-center gap-1 font-semibold text-[#0F2041] hover:underline"
          >
            <X className="w-3.5 h-3.5" />Show All Area Offices
          </button>
        </div>
      )}

      {/* 5-Card Executive BI KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Active Personnel</span>
            <Users className="w-4 h-4 text-teal-600" />
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-1.5">
            <p className="text-2xl font-bold text-slate-900">{scopedAnalysis.totals.totalPersonnel.toLocaleString()}</p>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
              +{bi.velocity.submittedLast7d} / 7d
            </span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full rounded-full bg-teal-600" style={{ width: `${Math.max(scopedAnalysis.totals.totalPersonnel > 0 ? 6 : 0, targetProgressPct)}%` }} />
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {scopedAnalysis.totals.totalTarget > 0
              ? `${targetProgressPct}% of ${scopedAnalysis.totals.totalTarget.toLocaleString()} target`
              : `Today: ${bi.velocity.submittedToday} · Avg ${bi.velocity.dailyAvg7d}/day`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSubView('readiness')}
          className="text-left rounded-xl border border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50 p-4 shadow-sm transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-emerald-800 font-semibold">
            <span>Ready to Deploy</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-1.5">{bi.readiness.readyPct}%</p>
          <div className="mt-2 h-1.5 rounded-full bg-emerald-100 overflow-hidden">
            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${bi.readiness.readyPct}%` }} />
          </div>
          <p className="text-[11px] text-emerald-700 mt-1">
            {bi.readiness.readyCount} cleared{!limited && ` · Quality: ${bi.dataQuality.healthScorePct}%`}
          </p>
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>AO &amp; State Presence</span>
            <Building2 className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1.5">
            {scopedAnalysis.totals.hubsWithTeam}/{scopedAnalysis.totals.totalHubs} <span className="text-sm font-medium text-slate-400">AOs</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-2">
            {scopedAnalysis.totals.statesWithTeam} of {scopedAnalysis.totals.totalStates} states · {scopedAnalysis.totals.overallCoveragePct}% coverage
          </p>
        </div>

        <button
          type="button"
          onClick={() => { setSubView('matrix'); setStatusFilter('critical_gap'); }}
          className="text-left rounded-xl border border-red-200 bg-red-50/60 hover:bg-red-50 p-4 shadow-sm transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-red-700 font-semibold">
            <span>Critical Gaps (0 Staff)</span>
            <AlertTriangle className="w-4 h-4 text-red-600" />
          </div>
          <p className="text-2xl font-bold text-red-700 mt-1.5">{scopedAnalysis.totals.criticalGapLocalities}</p>
          <p className="text-[11px] text-red-600 mt-2">Localities with zero team · Inspect</p>
        </button>

        <button
          type="button"
          onClick={() => setSubView('analytics')}
          className="text-left rounded-xl border border-amber-200 bg-amber-50/60 hover:bg-amber-50 p-4 shadow-sm transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-amber-800 font-semibold">
            <span>Target Shortfall</span>
            <Target className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-amber-800 mt-1.5">{scopedAnalysis.totals.totalShortfall.toLocaleString()}</p>
          <p className="text-[11px] text-amber-700 mt-2">
            {bi.velocity.projectedDaysToTarget !== null
              ? `Est. ${bi.velocity.projectedDaysToTarget}d at current pace`
              : scopedAnalysis.totals.totalTarget > 0
                ? `Against ${scopedAnalysis.totals.totalTarget.toLocaleString()} target`
                : 'Set State Targets in Hubs & Targets'}
          </p>
        </button>
      </div>

      {/* Navigation Tabs + Global BI Filter Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'overview' as const, label: 'Overview & Map', icon: Globe2 },
              { id: 'analytics' as const, label: 'Deep Analytics', icon: TrendingUp },
              { id: 'readiness' as const, label: `Readiness & Quality${!limited && bi.dataQuality.totalFlags > 0 ? ` (${bi.dataQuality.totalFlags})` : ''}`, icon: ShieldCheck },
              { id: 'matrix' as const, label: 'Hub & State Matrix', icon: BarChart3 },
              { id: 'roster' as const, label: `Personnel (${scopedAnalysis.resolvedRecords.length})`, icon: Users },
              { id: 'submissions' as const, label: `Submissions (${crossFilteredSubmissions.length})`, icon: FileText },
              { id: 'updates' as const, label: `Updates (${limited ? publicUpdates.length : changeHistory.comparisonPairs.length})`, icon: History },
              ...(canAccessDocuments
                ? [{ id: 'documents' as const, label: `Documents (${documentCount})`, icon: FolderOpen }]
                : []),
            ].map(t => {
              const Icon = t.icon;
              const active = subView === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubView(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    active ? 'bg-[#0F2041] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Context-Aware Tab Export Buttons (matching header Excel / PDF style) */}
          {(!limited || LIMITED_EXPORT_VIEWS.includes(subView)) && <div className="flex items-center gap-1.5 shrink-0">
            <span className="hidden xl:inline text-[11px] font-medium text-slate-400 mr-0.5">
              Export {tabDisplayNames[subView]}:
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={exportingTabExcel}
              onClick={() => void handleTabExportExcel()}
              title={`Export ${tabDisplayNames[subView]} as Excel`}
              className="bg-white text-slate-900 border border-slate-200 hover:bg-slate-50 shadow-sm gap-1.5 h-8 text-xs font-semibold"
              data-testid="btn-odk-tab-export-excel"
            >
              {exportingTabExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />}
              Excel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={handleTabExportPdf}
              title={`Export ${tabDisplayNames[subView]} as PDF`}
              className="bg-white text-slate-900 border border-slate-200 hover:bg-slate-50 shadow-sm gap-1.5 h-8 text-xs font-semibold"
              data-testid="btn-odk-tab-export-pdf"
            >
              <Download className="w-3.5 h-3.5 text-indigo-700" />
              PDF
            </Button>
          </div>}
        </div>

        {/* Global Cross-Filters Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 mr-0.5">
              <Calendar className="w-3.5 h-3.5" />Period:
            </span>
            {([
              { id: 'all', label: 'All Time' },
              { id: 'today', label: 'Today' },
              { id: '7d', label: '7 Days' },
              { id: '30d', label: '30 Days' },
            ] as const).map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => setDateRange(p.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  dateRange === p.id ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}

            <span className="text-slate-300 mx-1">|</span>
            {([
              { id: 'all', label: 'All Types' },
              { id: 'new', label: 'New' },
              { id: 'update', label: 'Update' },
            ] as const).map(st => (
              <button
                key={st.id}
                type="button"
                onClick={() => setSubmissionType(st.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  submissionType === st.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[165px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search name, state, locality…"
                className="pl-8 h-8 text-xs"
              />
            </div>
            <Select value={hubFilter} onValueChange={v => { setHubFilter(v); setStateFilter('__all__'); }}>
              <SelectTrigger className="w-[145px] h-8 text-xs"><SelectValue placeholder="All Hubs" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All Area Offices</SelectItem>
                {effectiveHubs.map(h => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={stateFilter} onValueChange={setStateFilter}>
              <SelectTrigger className="w-[145px] h-8 text-xs"><SelectValue placeholder="All States" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All States</SelectItem>
                {statesForHub.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {!limited && (
              <>
                <Select value={genderFilter} onValueChange={setGenderFilter}>
                  <SelectTrigger aria-label="Gender" className="w-[130px] h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">All Genders</SelectItem>
                    {GENDERS.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={experienceFilter} onValueChange={setExperienceFilter}>
                  <SelectTrigger aria-label="PACT experience" className="w-[175px] h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">All PACT Experience</SelectItem>
                    {EXPERIENCE_LEVELS.map(x => <SelectItem key={x} value={x}>{x}</SelectItem>)}
                  </SelectContent>
                </Select>
              </>
            )}
            {subView === 'matrix' && (
              <Select value={statusFilter} onValueChange={v => setStatusFilter(v as any)}>
                <SelectTrigger className="w-[140px] h-8 text-xs"><SelectValue placeholder="All Statuses" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All Statuses</SelectItem>
                  <SelectItem value="critical_gap">Critical Gap (0)</SelectItem>
                  <SelectItem value="understaffed">Understaffed</SelectItem>
                  <SelectItem value="covered">Covered</SelectItem>
                </SelectContent>
              </Select>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
              >
                <X className="w-3 h-3" />Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* VIEW 1: Executive Overview + Live Street-Level Map */}
      {subView === 'overview' && !configQuery.isLoading && (
        <div className="space-y-5">
          <AoLeaderboardStrip
            bi={bi}
            leaderboard={globalBi.aoLeaderboard}
            activeHubFilter={hubFilter}
            onSelectHub={h => { setHubFilter(h); setStateFilter('__all__'); }}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <OdkCoverageMap
                states={scopedAnalysis.states}
                records={crossFilteredMapRecords}
                customHubs={effectiveHubs}
                activeHubFilter={hubFilter}
                selectedStateId={activeMapState?.stateId ?? null}
                readinessByRecordId={bi.readiness.byRecordId}
                onSelectState={stId => { setSelectedMapStateId(stId); }}
                onSelectHub={h => { setHubFilter(h); setStateFilter('__all__'); }}
                onInspectRecord={limited ? undefined : setSelectedRecord}
                onInspectLocality={setSelectedLocality}
              />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col max-h-[600px] shadow-sm">
              {/* Quick State Switcher Pills inside the current AO / view */}
              {scopedAnalysis.states.length > 1 && (
                <div className="flex items-center gap-1 overflow-x-auto pb-2.5 mb-2.5 border-b border-slate-100">
                  {scopedAnalysis.states.map(st => {
                    const isSel = activeMapState?.stateId === st.stateId;
                    return (
                      <button
                        key={st.stateId}
                        type="button"
                        onClick={() => setSelectedMapStateId(st.stateId)}
                        className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                          isSel
                            ? 'bg-[#0F2041] text-white'
                            : st.actualTotal > 0
                              ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {st.stateName} ({st.actualTotal})
                      </button>
                    );
                  })}
                </div>
              )}

              {activeMapState ? (
                <>
                  <div className="pb-3 border-b border-slate-100 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-teal-700 font-semibold">{activeMapState.hubName}</p>
                        <h3 className="text-base font-bold text-slate-900 mt-0.5">{activeMapState.stateName}</h3>
                      </div>
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                        {activeMapState.coveragePct}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-teal-600 transition-all"
                        style={{ width: `${Math.min(100, Math.max(activeMapState.actualTotal > 0 ? 6 : 0, activeMapState.coveragePct))}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                      <span>Active: <strong className="text-slate-900">{activeMapState.actualTotal}</strong></span>
                      <span>Target: <strong className="text-slate-900">{activeMapState.targetTotal}</strong></span>
                      <span className="text-red-600 font-semibold">
                        0-Staff: {activeMapState.criticalGapLocalities}/{activeMapState.totalLocalities}
                      </span>
                    </div>

                    {/* Locality Quick Filter */}
                    <div className="flex items-center gap-1 pt-1">
                      {([
                        { id: 'all', label: `All (${activeMapState.localities.length})` },
                        { id: 'active', label: `Staffed (${activeMapState.localities.filter(l => l.actualTotal > 0).length})` },
                        { id: 'gaps', label: `0-Staff (${activeMapState.criticalGapLocalities})` },
                      ] as const).map(f => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setMapLocalityFilter(f.id)}
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                            mapLocalityFilter === f.id ? 'bg-[#0F2041] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto divide-y divide-slate-100 mt-2">
                    {activeMapState.localities
                      .filter(loc => {
                        if (mapLocalityFilter === 'active') return loc.actualTotal > 0;
                        if (mapLocalityFilter === 'gaps') return loc.actualTotal === 0;
                        return true;
                      })
                      .map(loc => {
                        const lb = STATUS_BADGE[loc.status];
                        return (
                          <button
                            key={loc.localityId}
                            type="button"
                            onClick={() => setSelectedLocality(loc)}
                            className="w-full py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 px-1.5 rounded text-left"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-800 truncate">{loc.localityName}</p>
                              <p className="text-[11px] text-slate-400">
                                Active: {loc.actualTotal}{loc.targetTotal > 0 ? ` / Target ${loc.targetTotal}` : ''}
                              </p>
                            </div>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${lb.cls}`}>
                              {lb.label}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-400">Select a state or pin to inspect locality gaps.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: Deep BI Analytics */}
      {subView === 'analytics' && (
        <OdkExecutiveAnalyticsPanel
          limited={limited}
          bi={bi}
          analysis={scopedAnalysis}
          leaderboard={globalBi.aoLeaderboard}
          activeHubFilter={hubFilter}
          activeStateFilter={stateFilter}
          onSelectHub={h => { setHubFilter(h); setStateFilter('__all__'); }}
          onSelectState={s => setStateFilter(s)}
        />
      )}

      {/* VIEW 3: Deployment Readiness & Data Quality */}
      {subView === 'readiness' && (
        <OdkReadinessQualityPanel bi={bi} onInspectRecord={setSelectedRecord} limited={limited} />
      )}

      {/* VIEW 4: Hub -> State -> Locality Gap Matrix */}
      {subView === 'matrix' && (
        <div className="space-y-3">
          <div className="flex items-center justify-end gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setExpandedHubs(Object.fromEntries(effectiveHubs.map(h => [h.id, true])));
                setExpandedStates(Object.fromEntries(sudanStates.map(s => [s.id, true])));
              }}
              className="text-indigo-600 hover:underline font-medium"
            >
              Expand all
            </button>
            <span className="text-slate-300">|</span>
            <button type="button" onClick={() => setExpandedStates({})} className="text-slate-500 hover:underline">
              Collapse localities
            </button>
          </div>

          {filteredHubs.map(hub => {
            const hubOpen = expandedHubs[hub.hubId] ?? true;
            const badge = STATUS_BADGE[hub.status];
            return (
              <div key={hub.hubId} className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
                <button
                  type="button"
                  onClick={() => setExpandedHubs(prev => ({ ...prev, [hub.hubId]: !hubOpen }))}
                  className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50/90 hover:bg-slate-100/70 border-b border-slate-200 text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    {hubOpen ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
                    <span className="font-bold text-sm text-slate-900">{hub.hubName}</span>
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${badge.cls}`}>{badge.label}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                    <span>Active: <strong className="text-slate-900">{hub.actualTotal}</strong></span>
                    <span>Target: <strong className="text-slate-900">{hub.targetTotal}</strong></span>
                    <span>Shortfall: <strong className={hub.shortfall > 0 ? 'text-amber-700' : 'text-emerald-700'}>{hub.shortfall}</strong></span>
                    <span>Critical Gaps: <strong className={hub.criticalGapLocalities > 0 ? 'text-red-600' : 'text-emerald-700'}>{hub.criticalGapLocalities}/{hub.totalLocalities}</strong></span>
                  </div>
                </button>

                {hubOpen && (
                  <div className="divide-y divide-slate-100">
                    {hub.states.map(st => {
                      const stOpen = expandedStates[st.stateId] ?? (statusFilter !== '__all__' || search.trim().length > 0);
                      const stBadge = STATUS_BADGE[st.status];
                      return (
                        <div key={st.stateId}>
                          <button
                            type="button"
                            onClick={() => setExpandedStates(prev => ({ ...prev, [st.stateId]: !stOpen }))}
                            className="w-full flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 hover:bg-slate-50 text-left"
                          >
                            <div className="flex items-center gap-2">
                              {stOpen ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                              <MapPin className="w-3.5 h-3.5 text-teal-600" />
                              <span className="font-semibold text-xs text-slate-800">{st.stateName}</span>
                              {st.stateNameAr && <span className="text-xs text-slate-400">{st.stateNameAr}</span>}
                              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${stBadge.cls}`}>{stBadge.label}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                              <span>Team: <strong className="text-slate-800">{st.actualTotal}</strong>{st.targetTotal > 0 ? ` / ${st.targetTotal}` : ''}</span>
                              <span>Sup/Coord/Enum: <strong className="text-slate-700">{st.supervisors}/{st.coordinators}/{st.enumerators}</strong></span>
                              <span className={st.criticalGapLocalities > 0 ? 'text-red-600 font-semibold' : 'text-emerald-700 font-semibold'}>
                                {st.criticalGapLocalities} critical gap(s)
                              </span>
                            </div>
                          </button>

                          {stOpen && (
                            <div className="bg-slate-50/50 border-t border-slate-100 overflow-x-auto">
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-200">
                                    <th className="text-left pl-11 pr-3 py-1.5">Locality</th>
                                    <th className="text-left px-3 py-1.5">Status</th>
                                    <th className="text-center px-2 py-1.5">Active</th>
                                    <th className="text-center px-2 py-1.5">Target</th>
                                    <th className="text-center px-2 py-1.5">Shortfall</th>
                                    <th className="text-center px-2 py-1.5">Sup / Coord / Enum</th>
                                    <th className="text-center px-2 py-1.5">M / F</th>
                                    <th className="text-right pr-4 py-1.5">Team</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 bg-white">
                                  {st.localities.map(loc => {
                                    const lb = STATUS_BADGE[loc.status];
                                    return (
                                      <tr key={loc.localityId} className="hover:bg-slate-50">
                                        <td className="pl-11 pr-3 py-2 font-medium text-slate-800">
                                          {loc.localityName}
                                          {loc.localityNameAr && <span className="text-slate-400 font-normal ml-2">{loc.localityNameAr}</span>}
                                        </td>
                                        <td className="px-3 py-2">
                                          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${lb.cls}`}>{lb.label}</span>
                                        </td>
                                        <td className="px-2 py-2 text-center font-bold text-slate-900">{loc.actualTotal}</td>
                                        <td className="px-2 py-2 text-center text-slate-600">{loc.targetTotal || '—'}</td>
                                        <td className={`px-2 py-2 text-center font-semibold ${loc.shortfall > 0 ? 'text-amber-700' : 'text-slate-400'}`}>
                                          {loc.shortfall > 0 ? `-${loc.shortfall}` : '—'}
                                        </td>
                                        <td className="px-2 py-2 text-center text-slate-600">
                                          {loc.supervisors} / {loc.coordinators} / {loc.enumerators}
                                        </td>
                                        <td className="px-2 py-2 text-center text-slate-600">
                                          {loc.maleCount} / {loc.femaleCount}
                                        </td>
                                        <td className="pr-4 py-2 text-right">
                                          <button
                                            type="button"
                                            onClick={() => setSelectedLocality(loc)}
                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                                          >
                                            <Eye className="w-3.5 h-3.5" />
                                            {loc.actualTotal > 0 ? 'Inspect' : 'Gap detail'}
                                          </button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 5 & 6: Personnel Roster / Live Submissions Table */}
      {(subView === 'roster' || subView === 'submissions') && (
        <div className="space-y-3">
          {changeHistory.changes.length > 0 && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-indigo-950">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    Recent Form &amp; Document Updates Detected
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                    {changeHistory.updatedPersonCount} staff updated · {changeHistory.changes.length} field change{changeHistory.changes.length === 1 ? '' : 's'}
                  </span>
                  {canAccessDocuments && changeHistory.documentChangeCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      {changeHistory.documentChangeCount} document update{changeHistory.documentChangeCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-indigo-700">Click View on any row to see full Old → New history</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {changeHistory.changes.slice(0, 6).map(ch => (
                  <span
                    key={ch.id}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-indigo-200/80 text-[11px] text-slate-700 shadow-2xs"
                  >
                    <strong className="text-slate-900">{ch.personName}:</strong>
                    <span>{ch.fieldLabel}</span>
                    {ch.changeType === 'info_updated' && ch.newValue ? (
                      <span className="text-teal-700 font-semibold max-w-[130px] truncate">→ {ch.newValue}</span>
                    ) : (
                      <span className="text-emerald-700 font-semibold">
                        ({ch.changeType === 'document_replaced' ? 'doc replaced' : 'new doc'})
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">{limited ? 'Staff' : 'Full Name'}</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Area Office</th>
                  <th className="text-left px-3 py-2.5 font-semibold">State</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Locality</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Role</th>
                  {!limited && <th className="text-left px-3 py-2.5 font-semibold">Gender</th>}
                  {!limited && <th className="text-left px-3 py-2.5 font-semibold">PACT Experience</th>}
                  <th className="text-center px-3 py-2.5 font-semibold">Readiness</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{subView === 'submissions' ? 'Submitted' : 'Updated'}</th>
                  {!limited && <th className="text-right px-4 py-2.5 font-semibold">Record</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDirectory.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-12 text-center text-slate-400">
                      {rawPrimary.length === 0
                        ? 'No ODK records synced yet.'
                        : 'No records match your current filters.'}
                    </td>
                  </tr>
                ) : (
                  filteredDirectory.slice(0, 300).map(rec => {
                    // Public rows show the person's readiness; submission ids differ from roster ids
                    const person = limited ? entities.find(e => e.full_name === rec.full_name) : undefined;
                    const readiness = bi.readiness.byRecordId.get(person?.id ?? rec.id);
                    const recChanges = getChangesForRecord(rec, changeHistory.changes, changeHistory.changesByPersonKey);
                    const hasDocUpdate = canAccessDocuments && recChanges.some(c => c.changeType === 'document_replaced' || c.changeType === 'document_uploaded');
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-semibold text-slate-800">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{rec.full_name ?? '—'}</span>
                            {recChanges.length > 0 && (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200"
                                title={recChanges.slice(0, 5).map(c => `${c.fieldLabel}: ${c.oldValue ?? '—'} → ${c.newValue ?? '—'}`).join('\n')}
                              >
                                Updated · {recChanges.length}
                              </span>
                            )}
                            {hasDocUpdate && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                Doc Updated
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{rec.resolvedHubName}</td>
                        <td className="px-3 py-2.5 text-slate-700">{rec.resolvedStateName}</td>
                        <td className="px-3 py-2.5 text-slate-700">{rec.resolvedLocalityName}</td>
                        <td className="px-3 py-2.5 text-slate-600">{rec.role ?? '—'}</td>
                        {!limited && <td className="px-3 py-2.5 text-slate-600">{genderLabel(rec)}</td>}
                        {!limited && <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{experienceLabel(rec)}</td>}
                        <td className="px-3 py-2.5 text-center">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            readiness?.isReady
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}>
                            {readiness ? `${readiness.scorePct}%` : '—'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-500">
                          {rec.timestamp ? new Date(rec.timestamp).toLocaleDateString() : '—'}
                        </td>
                        {!limited && <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedRecord(rec)}
                            className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-semibold"
                          >
                            <Eye className="w-3.5 h-3.5" />View
                          </button>
                        </td>}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

      {/* VIEW 6B: Dedicated Updates (Old Data vs Updated Data) Tab */}
      {subView === 'updates' && limited && <OdkPublicUpdatesPanel records={publicUpdates} />}
      {subView === 'updates' && !limited && (
        <OdkUpdatesPanel
          changes={changeHistory.changes}
          comparisonPairs={changeHistory.comparisonPairs}
          canAccessDocuments={canAccessDocuments}
        />
      )}

      {/* VIEW 7: Uploaded Form Documents & Media (Admin / Super Admin only) */}
      {subView === 'documents' && canAccessDocuments && (
        <OdkDocumentsPanel
          configSlug={config?.slug ?? 'field_team_2027'}
          submissions={crossFilteredSubmissions}
        />
      )}

      {/* Locality Detail Modal */}
      {selectedLocality && (
        <OdkLocalityDetailModal
          locality={selectedLocality}
          submissions={submissionAnalysis.resolvedRecords}
          bi={globalBi}
          configSlug={config?.slug ?? 'field_team_2027'}
          publicMode={limited}
          canAccessDocuments={canAccessDocuments}
          onClose={() => setSelectedLocality(null)}
          onInspectRecord={r => setSelectedRecord(r)}
        />
      )}

      {/* Full ODK Record Inspector Modal */}
      {selectedRecord && (
        <OdkRecordInspectorModal
          record={selectedRecord}
          submissions={submissionAnalysis.resolvedRecords}
          bi={globalBi}
          configSlug={config?.slug ?? 'field_team_2027'}
          canManage={canManage}
          canAccessDocuments={canAccessDocuments}
          publicMode={publicMode}
          changes={getChangesForRecord(selectedRecord, changeHistory.changes, changeHistory.changesByPersonKey)}
          onReviewUpdated={invalidateAll}
          onClose={() => setSelectedRecord(null)}
        />
      )}

      {/* Admin Dialogs (never rendered in publicMode) */}
      {!publicMode && (
        <>
          <OdkHubTargetConfigDialog
            open={hubTargetsOpen}
            onOpenChange={setHubTargetsOpen}
            config={config}
            states={analysis.states}
            userId={userId}
            onSaved={updatedConfig => {
              if (updatedConfig) {
                qc.setQueryData(['odk-sync-config'], { config: updatedConfig, migrationPending: false });
              }
              invalidateAll();
            }}
            onOpenLocalityTargets={() => setTargetsOpen(true)}
          />
          <OdkTargetManagerDialog
            open={targetsOpen}
            onOpenChange={setTargetsOpen}
            configId={config?.id ?? null}
            localities={analysis.localities}
            userId={userId}
            onSaved={invalidateAll}
          />
          <OdkSyncSettingsDialog
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            config={config}
            recentRuns={runsQuery.data ?? []}
            userId={userId}
            onUpdated={invalidateAll}
          />
        </>
      )}
    </div>
  );
}
