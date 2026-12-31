import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAppContext } from '@/context/AppContext';
import { format, parseISO } from 'date-fns';
import {
  MessageSquare, Plus, Users,
  Edit2, Trash2, Loader2, RefreshCw, CalendarDays, Building2
} from 'lucide-react';
import { BD_BUTTONS, FilterBar, Kpi, KpiRow, LineSkeleton, TableCard, tableHead } from '@/components/bd/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useAuthorization } from '@/hooks/use-authorization';
import { useCurrentUserAccess } from '@/context/CurrentUserAccessContext';

interface Engagement {
  id: string;
  partner_id: string | null;
  type: string;
  subject: string;
  notes: string | null;
  date: string;
  created_by: string | null;
  created_at: string;
  partner_name?: string;
}

interface Partner { id: string; name: string; }

const ENGAGEMENT_TYPES = [
  { value: 'meeting', label: 'Meeting', emoji: '🤝' },
  { value: 'call', label: 'Phone Call', emoji: '📞' },
  { value: 'email', label: 'Email', emoji: '✉️' },
  { value: 'visit', label: 'Site Visit', emoji: '🏢' },
  { value: 'report', label: 'Report Submission', emoji: '📋' },
  { value: 'proposal', label: 'Proposal', emoji: '📄' },
];

const TYPE_BADGE: Record<string, string> = {
  meeting: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30',
  call: 'bg-green-100 text-green-700 dark:bg-green-900/30',
  email: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30',
  visit: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30',
  report: 'bg-gray-100 text-gray-700 dark:bg-gray-900/30',
  proposal: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30',
};

const BLANK = { partner_id: null as string | null, type: 'meeting', subject: '', notes: null as string | null, date: new Date().toISOString().split('T')[0] };

export default function CRMEngagements() {
  const { currentUser } = useAppContext();
  const { toast } = useToast();
  const { checkPermission } = useAuthorization();
  const { isFilterVisible } = useCurrentUserAccess();
  const canCreate = checkPermission('crm', 'create');
  const canUpdate = checkPermission('crm', 'update');
  const canDelete = checkPermission('crm', 'delete');
  const [engagements, setEngagements] = useState<Engagement[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [partnerFilter, setPartnerFilter] = useState('all');

  useEffect(() => {
    if (!isFilterVisible('crm-engagements.search')) setSearch('');
    if (!isFilterVisible('crm-engagements.type')) setTypeFilter('all');
    if (!isFilterVisible('crm-engagements.partner')) setPartnerFilter('all');
  }, [isFilterVisible]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Engagement | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ ...BLANK });

  const load = async () => {
    setLoading(true);
    const [{ data: es }, { data: ps }] = await Promise.all([
      supabase.from('crm_engagements').select('*').order('date', { ascending: false }).limit(500),
      supabase.from('crm_partners').select('id, name').order('name'),
    ]);
    const pMap: Record<string, string> = {};
    (ps || []).forEach((p: any) => { pMap[p.id] = p.name; });
    setEngagements((es || []).map((e: any) => ({ ...e, partner_name: e.partner_id ? pMap[e.partner_id] : null })));
    setPartners(ps || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    let res = engagements;
    if (typeFilter !== 'all') res = res.filter(e => e.type === typeFilter);
    if (partnerFilter !== 'all') res = res.filter(e => e.partner_id === partnerFilter);
    if (search.trim()) {
      const q = search.toLowerCase();
      res = res.filter(e =>
        e.subject.toLowerCase().includes(q) ||
        (e.notes || '').toLowerCase().includes(q) ||
        (e.partner_name || '').toLowerCase().includes(q)
      );
    }
    return res;
  }, [engagements, search, typeFilter, partnerFilter]);

  const openNew = () => { setEditing(null); setForm({ ...BLANK }); setDialogOpen(true); };
  const openEdit = (e: Engagement) => { setEditing(e); setForm({ partner_id: e.partner_id, type: e.type, subject: e.subject, notes: e.notes, date: e.date }); setDialogOpen(true); };

  const save = async () => {
    if (!form.subject.trim()) { toast({ title: 'Subject is required', variant: 'destructive' }); return; }
    if (!(editing ? canUpdate : canCreate)) {
      toast({ title: 'Not authorized', description: 'You do not have permission to change CRM engagements.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const payload = { ...form, partner_id: form.partner_id || null };
      if (editing) {
        const { error } = await supabase.from('crm_engagements').update(payload).eq('id', editing.id);
        if (error) throw error;
        toast({ title: 'Engagement updated' });
      } else {
        const { error } = await supabase.from('crm_engagements').insert({ ...payload, created_by: currentUser?.id });
        if (error) throw error;
        toast({ title: 'Engagement logged' });
      }
      setDialogOpen(false);
      load();
    } catch (e: any) {
      toast({ title: 'Error saving', description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this engagement?')) return;
    if (!canDelete) {
      toast({ title: 'Not authorized', description: 'You do not have permission to delete CRM engagements.', variant: 'destructive' });
      return;
    }
    const { error } = await supabase.from('crm_engagements').delete().eq('id', id);
    if (error) toast({ title: 'Error deleting', variant: 'destructive' });
    else { toast({ title: 'Engagement deleted' }); load(); }
  };

  const setF = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }));

  const thisMonth = new Date().toISOString().slice(0, 7);

  return (
    <div className="space-y-4">
      <KpiRow>
        <Kpi label="Engagements" value={engagements.length} note={`${filtered.length} shown`} icon={MessageSquare} tone="navy" />
        <Kpi label="This month" value={engagements.filter(e => e.date?.startsWith(thisMonth)).length} note="Dated this month" icon={CalendarDays} tone="teal" />
        <Kpi label="Partners engaged" value={new Set(engagements.map(e => e.partner_id).filter(Boolean)).size} note="With at least one engagement" icon={Building2} tone="green" />
        <Kpi label="Meetings" value={engagements.filter(e => e.type === 'meeting').length} note="Logged as meetings" icon={Users} tone="amber" />
      </KpiRow>

      <FilterBar actions={<>
        <Button type="button" size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={load} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />Refresh
            </Button>
        {canCreate && <Button type="button" size="sm" className="h-8 text-xs gap-1.5" onClick={openNew}><Plus className="h-3.5 w-3.5" />Log Engagement</Button>}
      </>}>
          {isFilterVisible('crm-engagements.search') && (
            <Input aria-label="Search engagements..." placeholder="Search engagements..." value={search} onChange={e => setSearch(e.target.value)} className="h-8 min-h-0 w-56 rounded-md px-2 py-1 text-xs md:text-xs" />
          )}
          {isFilterVisible('crm-engagements.type') && (
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="h-8 min-h-0 w-44 rounded-md text-xs"><SelectValue placeholder="All Types" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                {ENGAGEMENT_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.emoji} {t.label}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {isFilterVisible('crm-engagements.partner') && (
            <Select value={partnerFilter} onValueChange={setPartnerFilter}>
              <SelectTrigger className="h-8 min-h-0 w-52 rounded-md text-xs"><SelectValue placeholder="All Partners" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Partners</SelectItem>
                {partners.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
      </FilterBar>

      {loading && !engagements.length ? (
        <TableCard><div className="p-4"><LineSkeleton lines={8} /></div></TableCard>
      ) : filtered.length === 0 ? (
        <TableCard>
          <div className="py-10 text-center text-sm text-muted-foreground">
            <p>{engagements.length === 0 ? 'No engagements logged yet' : 'No engagements match your search'}</p>
            {engagements.length === 0 && canCreate && <Button type="button" size="sm" className="mt-3 h-8 text-xs gap-1.5" onClick={openNew}><Plus className="h-3.5 w-3.5" />Log first engagement</Button>}
          </div>
        </TableCard>
      ) : (
        <TableCard>
          <table className="w-full text-sm">
            <thead className={tableHead}><tr>{['Date', 'Type', 'Subject', 'Partner', ''].map((h, i) => <th key={i} className="p-2">{h}</th>)}</tr></thead>
            <tbody>
              {filtered.map(e => (
                <tr key={e.id} className="border-t align-top hover:bg-muted/50">
                  <td className="whitespace-nowrap p-2">{e.date ? format(parseISO(e.date), 'MMM d, yyyy') : '—'}</td>
                  <td className="p-2"><span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${TYPE_BADGE[e.type] || 'bg-gray-100 text-gray-700'}`}>{ENGAGEMENT_TYPES.find(t => t.value === e.type)?.label || e.type}</span></td>
                  <td className="p-2">
                    <p className="font-medium">{e.subject}</p>
                    {e.notes && <p className="line-clamp-2 text-xs text-muted-foreground">{e.notes}</p>}
                  </td>
                  <td className="p-2">{e.partner_name || '—'}</td>
                  <td className="whitespace-nowrap p-2 text-right">
                    {canUpdate && <button type="button" aria-label="Edit engagement" title="Edit engagement" onClick={() => openEdit(e)} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><Edit2 className="h-3.5 w-3.5" /></button>}
                    {canDelete && <button type="button" aria-label="Delete engagement" title="Delete engagement" onClick={() => remove(e.id)} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}

      {/* Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className={`max-w-md ${BD_BUTTONS}`}>
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Engagement' : 'Log Engagement'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Type</Label>
              <Select value={form.type} onValueChange={v => setF('type', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ENGAGEMENT_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.emoji} {t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Subject *</Label>
              <Input value={form.subject} onChange={e => setF('subject', e.target.value)} placeholder="Q2 coordination meeting" />
            </div>
            <div>
              <Label>Partner</Label>
              <Select value={form.partner_id || 'none'} onValueChange={v => setF('partner_id', v === 'none' ? null : v)}>
                <SelectTrigger><SelectValue placeholder="Select partner" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No partner</SelectItem>
                  {partners.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Date</Label>
              <Input type="date" value={form.date} onChange={e => setF('date', e.target.value)} />
            </div>
            <div>
              <Label>Notes</Label>
              <Textarea rows={4} value={form.notes || ''} onChange={e => setF('notes', e.target.value)} placeholder="Key outcomes, action items..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              {editing ? 'Update' : 'Log Engagement'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
