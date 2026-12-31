import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { format } from 'date-fns';
import {
  Handshake, Users, MessageSquare, TrendingUp, Plus,
  Building2, ArrowRight, DollarSign, Target,
  RefreshCw, Loader2, CheckCircle2
} from 'lucide-react';
import { FilterBar, Kpi, LoadingBar, Panel } from '@/components/bd/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';

const TYPE_COLORS: Record<string, string> = {
  donor: 'bg-blue-500',
  partner: 'bg-green-500',
  contractor: 'bg-orange-500',
  un_agency: 'bg-purple-500',
  ngo: 'bg-teal-500',
  government: 'bg-red-500',
};

const STAGE_COLORS: Record<string, string> = {
  prospect: 'bg-gray-400',
  proposal: 'bg-blue-400',
  negotiation: 'bg-yellow-400',
  won: 'bg-green-500',
  lost: 'bg-red-400',
  not_pursued: 'bg-slate-400',
};

const ENGAGEMENT_EMOJI: Record<string, string> = {
  meeting: '🤝',
  call: '📞',
  email: '✉️',
  visit: '🏢',
  report: '📋',
  proposal: '📄',
};

function fmtCurrency(v: number) {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}

export default function CRMDashboard() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({ totalPartners: 0, activePartners: 0, totalContacts: 0, totalEngagements: 0, openOpportunities: 0, pipelineValue: 0 });
  const [recentEngagements, setRecentEngagements] = useState<any[]>([]);
  const [partnerDist, setPartnerDist] = useState<{ type: string; count: number }[]>([]);
  const [recentPartners, setRecentPartners] = useState<any[]>([]);
  const [topOpportunities, setTopOpportunities] = useState<any[]>([]);

  const load = async () => {
    setLoading(true);
    try {
      const [
        { data: partners },
        { data: contacts },
        { data: engagements },
        { data: opportunities },
      ] = await Promise.all([
        supabase.from('crm_partners').select('id, name, type, status, country, created_at').order('created_at', { ascending: false }),
        supabase.from('crm_contacts').select('id'),
        supabase.from('crm_engagements').select('id, subject, type, date, partner_id').order('date', { ascending: false }).limit(50),
        supabase.from('crm_opportunities').select('id, title, stage, value_usd, partner_id'),
      ]);

      const partnerMap: Record<string, string> = {};
      (partners || []).forEach((p: any) => { partnerMap[p.id] = p.name; });

      const dist: Record<string, number> = {};
      (partners || []).forEach((p: any) => { dist[p.type] = (dist[p.type] || 0) + 1; });

      const openOpps = (opportunities || []).filter((o: any) => !['won', 'lost', 'not_pursued'].includes(o.stage));
      const pipelineValue = openOpps.reduce((s: number, o: any) => s + (o.value_usd || 0), 0);

      setStats({
        totalPartners: (partners || []).length,
        activePartners: (partners || []).filter((p: any) => p.status === 'active').length,
        totalContacts: (contacts || []).length,
        totalEngagements: (engagements || []).length,
        openOpportunities: openOpps.length,
        pipelineValue,
      });

      setRecentEngagements(
        (engagements || []).slice(0, 6).map((e: any) => ({ ...e, partner_name: partnerMap[e.partner_id] || 'Unknown' }))
      );
      setPartnerDist(Object.entries(dist).map(([type, count]) => ({ type, count: count as number })).sort((a, b) => b.count - a.count));
      setRecentPartners((partners || []).slice(0, 5));
      setTopOpportunities(
        openOpps.sort((a: any, b: any) => (b.value_usd || 0) - (a.value_usd || 0)).slice(0, 5)
          .map((o: any) => ({ ...o, partner_name: partnerMap[o.partner_id] || null }))
      );
    } catch {
      toast({ title: 'Failed to load CRM data', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const kpis = [
    { label: 'Total Partners', value: stats.totalPartners, note: 'In the registry', tone: 'navy' as const, icon: Building2, path: '/crm/partners' },
    { label: 'Active Partners', value: stats.activePartners, note: 'Current relationships', tone: 'green' as const, icon: CheckCircle2, path: '/crm/partners' },
    { label: 'Contacts', value: stats.totalContacts, note: 'People on record', tone: 'teal' as const, icon: Users, path: '/crm/contacts' },
    { label: 'Engagements', value: stats.totalEngagements, note: 'Latest 50 at most', tone: 'navy' as const, icon: MessageSquare, path: '/crm/engagements' },
    { label: 'Open Deals', value: stats.openOpportunities, note: 'Still in progress', tone: 'amber' as const, icon: Target, path: '/crm/opportunities' },
    { label: 'Pipeline Value', value: fmtCurrency(stats.pipelineValue), note: 'Open deals, USD', tone: 'green' as const, icon: DollarSign, path: '/crm/opportunities' },
  ];

  return (
    <div className="space-y-4">
      <FilterBar label="Overview" icon={Handshake} actions={
        <Button type="button" size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={load} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />Refresh
            </Button>
      } />
      <LoadingBar active={loading} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map(k => <Kpi key={k.label} label={k.label} value={loading ? '—' : k.value} note={k.note} icon={k.icon} tone={k.tone} onClick={() => navigate(k.path)} />)}
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Recent Engagements */}
          <Panel title="Recent Engagements" icon={MessageSquare} className="lg:col-span-2">
              {loading ? (
                <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
              ) : recentEngagements.length === 0 ? (
                <p className="text-center py-8 text-muted-foreground text-sm">No engagements yet</p>
              ) : recentEngagements.map((e) => (
                <div key={e.id} onClick={() => navigate('/crm/engagements')}
                  className="flex items-center gap-3 p-3 rounded-lg hover:bg-muted/50 transition-colors cursor-pointer">
                  <span className="text-lg shrink-0">{ENGAGEMENT_EMOJI[e.type] || '📌'}</span>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{e.subject}</p>
                    <p className="text-xs text-muted-foreground truncate">{e.partner_name}</p>
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0">{format(new Date(e.date), 'MMM d')}</span>
                </div>
              ))}
              <div className="flex justify-end pt-1">
                <Button variant="ghost" size="sm" onClick={() => navigate('/crm/engagements')} className="h-7 text-xs">
                View all <ArrowRight className="h-3 w-3 ml-1" />
              </Button>
              </div>
          </Panel>

          {/* Partner Types */}
          <Panel title="Partner Types" icon={Building2} body="space-y-3">
              {loading ? (
                <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
              ) : partnerDist.length === 0 ? (
                <p className="text-center py-8 text-muted-foreground text-sm">No partners yet</p>
              ) : partnerDist.map((d) => {
                const pct = stats.totalPartners > 0 ? Math.round((d.count / stats.totalPartners) * 100) : 0;
                return (
                  <div key={d.type} className="space-y-1">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground capitalize">{d.type.replace('_', ' ')}</span>
                      <span className="font-medium">{d.count}</span>
                    </div>
                    <div className="w-full bg-muted rounded-full h-1.5">
                      <div className={`h-1.5 rounded-full ${TYPE_COLORS[d.type] || 'bg-gray-400'}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
          </Panel>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Recent Partners */}
          <Panel title="Recent Partners" icon={Users}>
              {loading ? (
                <div className="flex items-center justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
              ) : recentPartners.length === 0 ? (
                <div className="text-center py-6 text-muted-foreground text-sm">
                  No partners yet
                  <Button className="mt-3 flex mx-auto" size="sm" onClick={() => navigate('/crm/partners')}>
                    <Plus className="h-4 w-4 mr-1" /> Add Partner
                  </Button>
                </div>
              ) : recentPartners.map((p) => (
                <div key={p.id} onClick={() => navigate('/crm/partners')}
                  className="flex items-center gap-3 p-3 rounded-lg hover:bg-muted/50 cursor-pointer transition-colors">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center shrink-0">
                    <Building2 className="h-4 w-4 text-blue-600" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{p.name}</p>
                    <p className="text-xs text-muted-foreground">{p.country || 'No country'}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant="outline" className="text-xs capitalize">{p.type.replace('_', ' ')}</Badge>
                    <div className={`w-2 h-2 rounded-full ${p.status === 'active' ? 'bg-green-500' : p.status === 'prospect' ? 'bg-yellow-500' : 'bg-gray-400'}`} />
                  </div>
                </div>
              ))}
              <div className="flex justify-end pt-1">
                <Button variant="ghost" size="sm" onClick={() => navigate('/crm/partners')} className="h-7 text-xs">
                View all <ArrowRight className="h-3 w-3 ml-1" />
              </Button>
              </div>
          </Panel>

          {/* Open Pipeline */}
          <Panel title="Open Pipeline" icon={TrendingUp}>
              {loading ? (
                <div className="flex items-center justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
              ) : topOpportunities.length === 0 ? (
                <div className="text-center py-6 text-muted-foreground text-sm">
                  No open opportunities
                  <Button className="mt-3 flex mx-auto" size="sm" onClick={() => navigate('/crm/opportunities')}>
                    <Plus className="h-4 w-4 mr-1" /> Add Opportunity
                  </Button>
                </div>
              ) : topOpportunities.map((o) => (
                <div key={o.id} onClick={() => navigate('/crm/opportunities')}
                  className="flex items-center gap-3 p-3 rounded-lg hover:bg-muted/50 cursor-pointer transition-colors">
                  <div className={`w-1.5 h-10 rounded-full shrink-0 ${STAGE_COLORS[o.stage] || 'bg-gray-400'}`} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{o.title}</p>
                    <p className="text-xs text-muted-foreground truncate">{o.partner_name || 'No partner'}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold">{o.value_usd ? fmtCurrency(o.value_usd) : '—'}</p>
                    <p className="text-xs text-muted-foreground capitalize">{o.stage.replace('_', ' ')}</p>
                  </div>
                </div>
              ))}
              <div className="flex justify-end pt-1">
                <Button variant="ghost" size="sm" onClick={() => navigate('/crm/opportunities')} className="h-7 text-xs">
                View all <ArrowRight className="h-3 w-3 ml-1" />
              </Button>
              </div>
          </Panel>
        </div>

        {/* Quick Actions */}
        <Panel title="Quick Actions" icon={Plus}>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: 'Add Partner', icon: Building2, cls: 'bg-blue-50 dark:bg-blue-900/20 text-blue-600', path: '/crm/partners' },
                { label: 'Log Engagement', icon: MessageSquare, cls: 'bg-green-50 dark:bg-green-900/20 text-green-600', path: '/crm/engagements' },
                { label: 'Add Contact', icon: Users, cls: 'bg-purple-50 dark:bg-purple-900/20 text-purple-600', path: '/crm/contacts' },
                { label: 'New Opportunity', icon: TrendingUp, cls: 'bg-orange-50 dark:bg-orange-900/20 text-orange-600', path: '/crm/opportunities' },
              ].map((qa) => (
                <button key={qa.label} onClick={() => navigate(qa.path)}
                  className={`${qa.cls} rounded-xl p-4 text-left hover:opacity-80 transition-opacity flex items-center gap-3`}>
                  <qa.icon className="h-5 w-5 shrink-0" />
                  <span className="text-sm font-medium">{qa.label}</span>
                </button>
              ))}
            </div>
          </Panel>
      </div>
    </div>
  );
}
