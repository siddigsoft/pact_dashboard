import { Suspense, lazy, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Handshake, Building2, Users, MessageSquare, TrendingUp, LayoutDashboard } from 'lucide-react';
import { TourButton } from '@/components/onboarding/TourButton';
import { BD_BUTTONS, ScreenSkeleton } from '@/components/bd/ui';

const CRMDashboardPanel   = lazy(() => import('./CRMDashboard'));
const CRMPartnersPanel    = lazy(() => import('./CRMPartners'));
const CRMContactsPanel    = lazy(() => import('./CRMContacts'));
const CRMEngagementsPanel = lazy(() => import('./CRMEngagements'));
const CRMPipelinePanel    = lazy(() => import('./CRMOpportunities'));

type CRMTab = 'dashboard' | 'partners' | 'contacts' | 'engagements' | 'pipeline';

const TABS: { id: CRMTab; label: string; icon: React.ElementType; description: string }[] = [
  { id: 'dashboard', label: 'CRM Dashboard', icon: LayoutDashboard, description: 'Summary of partners, contacts, open opportunities, pipeline value and recent engagements.' },
  { id: 'partners', label: 'Partners & Donors', icon: Building2, description: 'The partner registry: contact details, type, status, engagements and linked projects.' },
  { id: 'contacts', label: 'Contacts', icon: Users, description: 'People at partner organisations: title, email, phone and primary contact.' },
  { id: 'engagements', label: 'Engagements', icon: MessageSquare, description: 'Meetings, calls, emails and visits with partners, with notes.' },
  { id: 'pipeline', label: 'Pipeline', icon: TrendingUp, description: 'Funding and partnership opportunities from prospect to won.' },
];

const LS_KEY = 'hub_last_tab_crm';

const PanelMap: Record<CRMTab, React.LazyExoticComponent<any>> = {
  dashboard:   CRMDashboardPanel,
  partners:    CRMPartnersPanel,
  contacts:    CRMContactsPanel,
  engagements: CRMEngagementsPanel,
  pipeline:    CRMPipelinePanel,
};

const isTab = (value: string | null): value is CRMTab => TABS.some(t => t.id === value);

export default function CRMHub() {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  const saved = localStorage.getItem(LS_KEY);
  const activeTab: CRMTab = isTab(rawTab) ? rawTab : isTab(saved) ? saved : 'dashboard';
  const active = TABS.find(t => t.id === activeTab)!;
  const Body = PanelMap[activeTab];

  useEffect(() => {
    if (rawTab !== activeTab) setParams({ tab: activeTab }, { replace: true });
  }, [rawTab, activeTab, setParams]);

  const setTab = (t: CRMTab) => {
    localStorage.setItem(LS_KEY, t);
    setParams({ tab: t }, { replace: true });
  };

  return (
    <div className={`space-y-4 p-4 md:p-6 ${BD_BUTTONS}`}>
      <div className="rounded-xl bg-gradient-to-r from-[#0F2041] via-[#1D3461] to-[#0f5e59] p-5 text-white shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-200">
              <Handshake className="h-3 w-3" />Partner relationships
            </span>
            <h1 className="mt-1.5 text-xl font-bold tracking-tight sm:text-2xl">PACT CRM</h1>
            <p className="text-xs text-slate-200">{active.description}</p>
          </div>
          <div className="hidden shrink-0 rounded-md bg-white sm:block"><TourButton slug="crm" variant="inline" /></div>
        </div>
      </div>
      <nav id="tour-hub-sections" aria-label="CRM pages" className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-2 shadow-sm">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={activeTab === id ? 'page' : undefined} onClick={() => setTab(id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${activeTab === id ? 'bg-[#0F2041] text-white' : 'text-muted-foreground hover:bg-muted'}`}>
            <Icon className="h-4 w-4" />{label}
          </button>
        ))}
      </nav>
      <div id="tour-hub-tab-bar">
        <Suspense fallback={<ScreenSkeleton shape={activeTab === 'dashboard' ? 'dashboard' : 'table'} />}>
          <Body />
        </Suspense>
      </div>
    </div>
  );
}
