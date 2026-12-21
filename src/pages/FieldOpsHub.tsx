import { Suspense } from 'react';
import { lazyWithRetry as lazy } from '@/lib/chunk-load-recovery';
import { useSearchParams } from 'react-router-dom';
import {
  Loader2, ClipboardList, ClipboardCheck, Activity, Map, MapPin, Compass, Radio,
} from 'lucide-react';
import { HubLayout } from '@/components/ui/hub-layout';

const MonitoringFormPanel     = lazy(() => import('./MonitoringForm'));
const CoverageMapPanel        = lazy(() => import('./CoverageMap'));
const FieldTeamPanel          = lazy(() => import('./FieldTeam'));
const OdkFieldTeamPanel       = lazy(() => import('./OdkFieldTeamCoverage'));
const AdvancedMapPanel        = lazy(() => import('./AdvancedMap'));
const FieldOpManagerPanel     = lazy(() => import('./FieldOperationManager'));

type FOSection = 'monitoring' | 'teams';
type FOTab =
  | 'monitoring-form' | 'coverage-map'
  | 'field-team' | 'odk-field-team' | 'map' | 'field-operation-manager';

interface TabDef { id: FOTab; label: string; icon: React.ElementType; description: string }
interface SectionDef { id: FOSection; label: string; icon: React.ElementType; color: string; description: string; tabs: TabDef[] }

const SECTIONS: SectionDef[] = [
  {
    id: 'monitoring', label: 'Monitoring', icon: ClipboardList, color: '#0284c7',
    description: 'Plan and record field monitoring activities — data collection forms and MMP coverage tracking.',
    tabs: [
      {
        id: 'monitoring-form', label: 'Monitoring Form', icon: ClipboardCheck,
        description: 'Submit structured monitoring data for a site visit — answer indicator questions, attach photos, record observations, and save offline.',
      },
      {
        id: 'coverage-map', label: 'MMP Coverage Map', icon: MapPin,
        description: 'Visual map overlay showing MMP site coverage status — completed, pending, and uncovered sites for the active cycle across all locations.',
      },
    ],
  },
  {
    id: 'teams', label: 'Teams & Maps', icon: Activity, color: '#059669',
    description: 'Manage field team composition and visualise operational geography across hubs and sites.',
    tabs: [
      {
        id: 'field-team', label: 'Field Team', icon: Activity,
        description: 'View and manage field team rosters — staff assignments per hub, data collector lists, role confirmations, and deployment readiness.',
      },
      {
        id: 'odk-field-team', label: 'ODK Field Team', icon: Radio,
        description: 'Live auto-synced ODK Central field team roster and submissions — track staffing coverage and gaps across every hub, state, and locality.',
      },
      {
        id: 'map', label: 'Field Map', icon: Map,
        description: 'Interactive geographic map showing all registered sites, hubs, and field team positions with filtering by state, locality, and programme.',
      },
      {
        id: 'field-operation-manager', label: 'Field Operation Manager', icon: Compass,
        description: 'Centralised operations console for FOMs — view all active cycles, monitor data collection progress, manage permit workflows, and coordinate across hubs.',
      },
    ],
  },
];

const ALL_TABS = SECTIONS.flatMap(s => s.tabs.map(t => ({ ...t, sectionId: s.id, sectionColor: s.color })));
const DEFAULT_TAB: FOTab = 'monitoring-form';

const PanelMap: Record<FOTab, React.LazyExoticComponent<any>> = {
  'monitoring-form': MonitoringFormPanel,
  'coverage-map': CoverageMapPanel,
  'field-team': FieldTeamPanel,
  'odk-field-team': OdkFieldTeamPanel,
  'map': AdvancedMapPanel,
  'field-operation-manager': FieldOpManagerPanel,
};

const Spinner = () => (
  <div className="flex items-center justify-center py-24">
    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
  </div>
);

export default function FieldOpsHub() {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') as FOTab | null;
  const _savedFO = localStorage.getItem('hub_last_tab_field_ops') as FOTab | null;
  const _defaultFO: FOTab = (_savedFO && ALL_TABS.find(t => t.id === _savedFO)) ? _savedFO : DEFAULT_TAB;
  const activeTab: FOTab = ALL_TABS.find(t => t.id === rawTab) ? (rawTab as FOTab) : _defaultFO;

  const activeTabDef = ALL_TABS.find(t => t.id === activeTab)!;
  const activeSection = SECTIONS.find(s => s.id === activeTabDef.sectionId)!;

  const setTab = (tab: FOTab) => {
    localStorage.setItem('hub_last_tab_field_ops', tab);
    const next = new URLSearchParams(params);
    next.set('tab', tab);
    setParams(next, { replace: true });
  };

  const Panel = PanelMap[activeTab];

  return (
    <HubLayout
      title="Field Operations Hub"
      subtitle="Monitoring · Teams & Maps"
      hubIcon={Compass}
      sections={SECTIONS}
      activeSectionId={activeSection.id}
      activeTabId={activeTab}
      activeTabDescription={activeTabDef.description}
      tourSlug="field-ops"
      onSectionClick={id => setTab(id as FOTab)}
      onTabClick={id => setTab(id as FOTab)}
    >
      <Suspense fallback={<Spinner />}>
        <Panel />
      </Suspense>
    </HubLayout>
  );
}
