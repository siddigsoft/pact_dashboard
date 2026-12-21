import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Building2,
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
  Loader2,
  MapPin,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  Target,
  Users,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
  AreaChart,
  Area,
} from 'recharts';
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
import { OdkCoverageMap } from '@/components/field-ops/OdkCoverageMap';
import { OdkTargetManagerDialog } from '@/components/field-ops/OdkTargetManagerDialog';
import { OdkSyncSettingsDialog } from '@/components/field-ops/OdkSyncSettingsDialog';
import { OdkHubTargetConfigDialog } from '@/components/field-ops/OdkHubTargetConfigDialog';
import { OdkDocumentsPanel } from '@/components/field-ops/OdkDocumentsPanel';

type SubView = 'overview' | 'matrix' | 'roster' | 'submissions' | 'documents';

const STATUS_BADGE: Record<CoverageStatus, { label: string; cls: string }> = {
  covered: { label: 'Covered', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  understaffed: { label: 'Understaffed', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  critical_gap: { label: 'Critical Gap (0)', cls: 'bg-red-50 text-red-700 border-red-200' },
};

const PIE_COLORS = ['#7c3aed', '#2563eb', '#059669', '#ea580c'];

function isMissingTableError(err: unknown): boolean {
  const msg = String((err as { message?: string; code?: string })?.message ?? '');
  const code = String((err as { code?: string })?.code ?? '');
  return code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table');
}

export default function OdkFieldTeamCoverage({ publicMode = false }: { publicMode?: boolean } = {}) {
  if (publicMode) {
    return <OdkDashboardInner publicMode canManage={false} />;
  }
  return <OdkDashboardAuthed />;
}

function OdkDashboardAuthed() {
  const { currentUser } = useUser();
  const { isSuperAdmin } = useSuperAdmin();
  const normalizedRole = (currentUser?.role ?? '').toLowerCase().replace(/[^a-z]/g, '');
  const canManage =
    isSuperAdmin ||
    ['superadmin', 'admin', 'ict', 'fom', 'fieldoperationmanager', 'fieldoperationmanagerfom', 'seniormanagement', 'countrydirector'].includes(normalizedRole);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <OdkDashboardInner publicMode={false} canManage={canManage} userId={currentUser?.id} />
    </div>
  );
}

function OdkDashboardInner({
  publicMode,
  canManage,
  userId,
}: {
  publicMode: boolean;
  canManage: boolean;
  userId?: string;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [subView, setSubView] = useState<SubView>('overview');
  const [hubFilter, setHubFilter] = useState('__all__');
  const [stateFilter, setStateFilter] = useState('__all__');
  const [statusFilter, setStatusFilter] = useState<'__all__' | CoverageStatus>('__all__');
  const [search, setSearch] = useState('');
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
  const [exportingExcel, setExportingExcel] = useState(false);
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
    retry: false,
  });

  const config = configQuery.data?.config ?? null;
  const migrationPending = configQuery.data?.migrationPending ?? false;

  const entitiesQuery = useQuery<OdkPersonnelRecord[]>({
    queryKey: ['odk-field-team-entities', config?.id],
    enabled: !!config?.id && !migrationPending,
    queryFn: async () => {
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
    queryKey: ['odk-field-team-submissions', config?.id],
    enabled: !!config?.id && !migrationPending,
    queryFn: async () => {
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

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['odk-sync-config'] });
    void qc.invalidateQueries({ queryKey: ['odk-field-team-entities'] });
    void qc.invalidateQueries({ queryKey: ['odk-field-team-submissions'] });
    void qc.invalidateQueries({ queryKey: ['odk-field-team-targets'] });
    void qc.invalidateQueries({ queryKey: ['odk-sync-runs'] });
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

  const entities = entitiesQuery.data ?? [];
  const submissions = submissionsQuery.data ?? [];
  const primaryRecords = entities.length > 0 ? entities : submissions;
  const targets = targetsQuery.data ?? [];
  const effectiveHubs = useMemo(() => getEffectiveOdkHubs(config), [config]);
  const stateTargetsMap = useMemo(() => config?.state_targets ?? {}, [config]);

  const analysis = useMemo(
    () => computeCoverageGaps(primaryRecords, targets, { customHubs: effectiveHubs, stateTargets: stateTargetsMap }),
    [primaryRecords, targets, effectiveHubs, stateTargetsMap],
  );
  const submissionAnalysis = useMemo(
    () => computeCoverageGaps(submissions, targets, { customHubs: effectiveHubs, stateTargets: stateTargetsMap }),
    [submissions, targets, effectiveHubs, stateTargetsMap],
  );
  const documentCount = useMemo(
    () => extractSubmissionDocuments(submissionAnalysis.resolvedRecords).length,
    [submissionAnalysis.resolvedRecords],
  );

  // Charts data
  const hubChartData = useMemo(
    () =>
      analysis.hubs.map(h => ({
        name: h.hubName.replace(' Hub', '').replace(' (Khartoum)', ''),
        Active: h.actualTotal,
        Target: h.targetTotal,
        Shortfall: h.shortfall,
      })),
    [analysis.hubs],
  );

  const rolePieData = useMemo(() => {
    const items = [
      { name: 'Supervisors', value: analysis.totals.supervisors },
      { name: 'Coordinators', value: analysis.totals.coordinators },
      { name: 'Enumerators', value: analysis.totals.enumerators },
      {
        name: 'Other',
        value: Math.max(
          0,
          analysis.totals.totalPersonnel -
            analysis.totals.supervisors -
            analysis.totals.coordinators -
            analysis.totals.enumerators,
        ),
      },
    ].filter(i => i.value > 0);
    return items;
  }, [analysis.totals]);

  const timelineData = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const r of submissions) {
      if (!r.timestamp) continue;
      const day = r.timestamp.slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-30)
      .map(([date, count]) => ({ date, Submissions: count }));
  }, [submissions]);

  const handleSyncNow = async () => {
    if (syncing || publicMode) return;
    setSyncing(true);
    try {
      const { data, errorMessage } = await invokeOdkSyncFunction(supabase as any, {
        action: 'sync',
        configSlug: config?.slug ?? 'field_team_2027',
        triggerType: 'manual',
      });
      if (errorMessage) {
        toast({ title: 'ODK Sync Attention Required', description: errorMessage, variant: 'destructive' });
        return;
      }
      toast({
        title: 'ODK Central synced',
        description: data?.message ?? `Synced ${data?.entitiesSynced ?? 0} entities and ${data?.submissionsSynced ?? 0} submissions.`,
      });
      invalidateAll();
    } catch (e) {
      toast({
        title: 'ODK Sync Failed',
        description: (e as Error).message || 'Could not reach the ODK sync Edge Function.',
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
      await exportOdkGapReportExcel(analysis, config?.display_name ?? 'PACT ODK Live Dashboard');
    } catch (e) {
      toast({ title: 'Excel export failed', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setExportingExcel(false);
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

  const activeMapState = useMemo(
    () => analysis.states.find(s => s.stateId === selectedMapStateId) ?? analysis.states[0] ?? null,
    [analysis.states, selectedMapStateId],
  );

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
              <span>Roster Entities: <strong>{entities.length}</strong></span>
              <span>·</span>
              <span>Live Submissions: <strong>{submissions.length}</strong></span>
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
                  Sync Now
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
              onClick={() => exportOdkGapReportPdf(analysis, config?.display_name)}
              className="bg-white text-slate-900 hover:bg-slate-100 gap-1.5 h-8 text-xs"
            >
              <Download className="w-3.5 h-3.5 text-indigo-700" />
              PDF
            </Button>
          </div>
        </div>
      </div>

      {/* Setup Banner */}
      {migrationPending && !publicMode && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs text-amber-900">
            <p className="font-semibold text-sm">Supabase Migration Required</p>
            <p>Run supabase/migrations/20261220_odk_field_team_sync.sql and supabase/migrations/20261221_odk_public_dashboard_access.sql in Supabase Studio.</p>
          </div>
        </div>
      )}

      {/* 5-Card Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Active Field Personnel</span>
            <Users className="w-4 h-4 text-teal-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1.5">{analysis.totals.totalPersonnel.toLocaleString()}</p>
          <p className="text-[11px] text-slate-500 mt-1">
            Sup: {analysis.totals.supervisors} · Coord: {analysis.totals.coordinators} · Enum: {analysis.totals.enumerators}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Hub &amp; State Presence</span>
            <Building2 className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1.5">
            {analysis.totals.hubsWithTeam}/{analysis.totals.totalHubs} <span className="text-sm font-medium text-slate-400">Hubs</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {analysis.totals.statesWithTeam} of {analysis.totals.totalStates} Sudan states active
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Locality Coverage</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-1.5">{analysis.totals.overallCoveragePct}%</p>
          <p className="text-[11px] text-slate-500 mt-1">
            {analysis.totals.coveredLocalities} covered · {analysis.totals.understaffedLocalities} partial · of {analysis.totals.totalLocalities}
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
          <p className="text-2xl font-bold text-red-700 mt-1.5">{analysis.totals.criticalGapLocalities}</p>
          <p className="text-[11px] text-red-600 mt-1">Localities with zero team · Click to inspect</p>
        </button>

        <button
          type="button"
          onClick={() => { setSubView('matrix'); setStatusFilter('understaffed'); }}
          className="text-left rounded-xl border border-amber-200 bg-amber-50/60 hover:bg-amber-50 p-4 shadow-sm transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-amber-800 font-semibold">
            <span>Target Shortfall</span>
            <Target className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-amber-800 mt-1.5">{analysis.totals.totalShortfall.toLocaleString()}</p>
          <p className="text-[11px] text-amber-700 mt-1">
            {analysis.totals.totalTarget > 0
              ? `Against ${analysis.totals.totalTarget.toLocaleString()} target headcount`
              : 'No locality targets set yet'}
          </p>
        </button>
      </div>

      {/* Navigation Tabs + Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'overview' as const, label: 'Live Map & Charts', icon: Globe2 },
            { id: 'matrix' as const, label: 'Hub & State Matrix', icon: BarChart3 },
            { id: 'roster' as const, label: `Personnel (${entities.length || submissions.length})`, icon: Users },
            { id: 'submissions' as const, label: `Submissions (${submissions.length})`, icon: FileText },
            { id: 'documents' as const, label: `Documents (${documentCount})`, icon: FolderOpen },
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

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[170px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search name, state, locality…"
              className="pl-8 h-8 text-xs"
            />
          </div>
          <Select value={hubFilter} onValueChange={v => { setHubFilter(v); setStateFilter('__all__'); }}>
            <SelectTrigger className="w-[150px] h-8 text-xs"><SelectValue placeholder="All Hubs" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All Hubs</SelectItem>
              {effectiveHubs.map(h => <SelectItem key={h.id} value={h.id}>{h.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={stateFilter} onValueChange={setStateFilter}>
            <SelectTrigger className="w-[150px] h-8 text-xs"><SelectValue placeholder="All States" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All States</SelectItem>
              {statesForHub.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {subView === 'matrix' && (
            <Select value={statusFilter} onValueChange={v => setStatusFilter(v as any)}>
              <SelectTrigger className="w-[150px] h-8 text-xs"><SelectValue placeholder="All Statuses" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All Statuses</SelectItem>
                <SelectItem value="critical_gap">Critical Gap (0)</SelectItem>
                <SelectItem value="understaffed">Understaffed</SelectItem>
                <SelectItem value="covered">Covered</SelectItem>
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {/* VIEW 1: Live Multi-Color Map + Executive Charts */}
      {subView === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <OdkCoverageMap
                states={analysis.states}
                records={analysis.resolvedRecords}
                customHubs={effectiveHubs}
                selectedStateId={activeMapState?.stateId ?? null}
                onSelectState={setSelectedMapStateId}
              />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col max-h-[555px] shadow-sm">
              {activeMapState ? (
                <>
                  <div className="pb-3 border-b border-slate-100">
                    <p className="text-[11px] uppercase tracking-wider text-teal-700 font-semibold">{activeMapState.hubName}</p>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">{activeMapState.stateName}</h3>
                    <div className="flex flex-wrap gap-3 mt-2 text-xs text-slate-600">
                      <span>Active: <strong className="text-slate-900">{activeMapState.actualTotal}</strong></span>
                      <span>Target: <strong className="text-slate-900">{activeMapState.targetTotal}</strong></span>
                      <span className="text-red-600 font-semibold">
                        0-Staff Gaps: {activeMapState.criticalGapLocalities}/{activeMapState.totalLocalities}
                      </span>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto divide-y divide-slate-100 mt-2">
                    {activeMapState.localities.map(loc => {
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
                <p className="text-xs text-slate-400">Select a state on the map to inspect locality gaps.</p>
              )}
            </div>
          </div>

          {/* Analytics Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Active Team vs. Target by Hub
              </h3>
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={hubChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="Active" fill="#0d9488" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Target" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Shortfall" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Role Distribution
              </h3>
              <div className="h-[240px]">
                {rolePieData.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={rolePieData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={3}>
                        {rolePieData.map((_, i) => (
                          <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    Sync ODK submissions to view role breakdown
                  </div>
                )}
              </div>
            </div>
          </div>

          {timelineData.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Live ODK Submissions Over Time
              </h3>
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={timelineData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip />
                    <Area type="monotone" dataKey="Submissions" stroke="#0f766e" fill="#99f6e4" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: Hub -> State -> Locality Gap Matrix */}
      {subView === 'matrix' && (
        <div className="space-y-3">
          <div className="flex items-center justify-end gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setExpandedHubs(Object.fromEntries(hubs.map(h => [h.id, true])));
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

      {/* VIEW 3 & 4: Personnel Roster / Live Submissions Table */}
      {(subView === 'roster' || subView === 'submissions') && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Full Name</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Hub</th>
                  <th className="text-left px-3 py-2.5 font-semibold">State</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Locality</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Role</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Gender</th>
                  <th className="text-left px-3 py-2.5 font-semibold">{subView === 'submissions' ? 'Submitted' : 'Updated'}</th>
                  <th className="text-right px-4 py-2.5 font-semibold">Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDirectory.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                      {primaryRecords.length === 0
                        ? 'No ODK records synced yet.'
                        : 'No records match your current filters.'}
                    </td>
                  </tr>
                ) : (
                  filteredDirectory.slice(0, 300).map(rec => (
                    <tr key={rec.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-semibold text-slate-800">{rec.full_name ?? '—'}</td>
                      <td className="px-3 py-2.5 text-slate-600">{rec.resolvedHubName}</td>
                      <td className="px-3 py-2.5 text-slate-700">{rec.resolvedStateName}</td>
                      <td className="px-3 py-2.5 text-slate-700">{rec.resolvedLocalityName}</td>
                      <td className="px-3 py-2.5 text-slate-600">{rec.role ?? '—'}</td>
                      <td className="px-3 py-2.5 text-slate-600">{rec.gender ?? '—'}</td>
                      <td className="px-3 py-2.5 text-slate-500">
                        {rec.timestamp ? new Date(rec.timestamp).toLocaleDateString() : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedRecord(rec)}
                          className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-semibold"
                        >
                          <Eye className="w-3.5 h-3.5" />View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 5: Uploaded Form Documents & Media */}
      {subView === 'documents' && (
        <OdkDocumentsPanel
          configSlug={config?.slug ?? 'field_team_2027'}
          submissions={submissionAnalysis.resolvedRecords}
        />
      )}

      {/* Locality Detail Modal */}
      {selectedLocality && (
        <Dialog open onOpenChange={() => setSelectedLocality(null)}>
          <DialogContent className="max-w-2xl max-h-[82vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-teal-600" />
                {selectedLocality.localityName} — {selectedLocality.stateName}
              </DialogTitle>
              <DialogDescription>
                {selectedLocality.hubName} · Active Team: {selectedLocality.actualTotal}
                {selectedLocality.targetTotal > 0 ? ` · Target: ${selectedLocality.targetTotal} · Shortfall: ${selectedLocality.shortfall}` : ''}
              </DialogDescription>
            </DialogHeader>
            {selectedLocality.records.length === 0 ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 space-y-1">
                <p className="font-semibold">Critical Coverage Gap — 0 Personnel Assigned</p>
                <p>No active field team personnel have been synced from ODK Central for {selectedLocality.localityName} yet.</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {selectedLocality.records.map(r => (
                  <div key={r.id} className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50">
                    <div>
                      <p className="text-xs font-semibold text-slate-800">{r.full_name ?? 'Unnamed personnel'}</p>
                      <p className="text-[11px] text-slate-500">
                        {[r.role, r.gender, !publicMode ? r.phone : null, !publicMode ? r.email : null].filter(Boolean).join(' · ') || 'No additional details'}
                      </p>
                    </div>
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setSelectedRecord(r)}>
                      Full ODK Record
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}

      {/* Full ODK Record Inspector Modal */}
      {selectedRecord && (
        <Dialog open onOpenChange={() => setSelectedRecord(null)}>
          <DialogContent className="max-w-2xl max-h-[82vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{selectedRecord.full_name ?? 'ODK Personnel Record'}</DialogTitle>
              <DialogDescription>
                {selectedRecord.resolvedHubName} · {selectedRecord.resolvedStateName} · {selectedRecord.resolvedLocalityName}
              </DialogDescription>
            </DialogHeader>
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
              {Object.entries(selectedRecord.raw_data ?? {})
                .filter(([k]) => !k.startsWith('@odata') && k !== '__system')
                .map(([key, val]) => (
                  <div key={key} className="grid grid-cols-3 gap-3 px-3 py-2">
                    <span className="font-medium text-slate-500 break-all">{key}</span>
                    <span className="col-span-2 text-slate-800 break-words">
                      {val == null ? '—' : typeof val === 'object' ? JSON.stringify(val) : String(val)}
                    </span>
                  </div>
                ))}
            </div>
          </DialogContent>
        </Dialog>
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
