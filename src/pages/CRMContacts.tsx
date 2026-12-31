import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAppContext } from '@/context/AppContext';
import {
  Users, Plus, Phone, Mail, Building2,
  Edit2, Trash2, Loader2, RefreshCw, Star, X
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

interface Contact {
  id: string;
  partner_id: string | null;
  name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  is_primary: boolean;
  notes: string | null;
  created_at: string;
  partner_name?: string;
}

interface Partner { id: string; name: string; }

const BLANK: Omit<Contact, 'id' | 'created_at' | 'partner_name'> = {
  partner_id: null, name: '', title: null, email: null, phone: null, is_primary: false, notes: null,
};

export default function CRMContacts() {
  const { currentUser } = useAppContext();
  const { toast } = useToast();
  const { checkPermission } = useAuthorization();
  const { isFilterVisible } = useCurrentUserAccess();
  const canCreate = checkPermission('crm', 'create');
  const canUpdate = checkPermission('crm', 'update');
  const canDelete = checkPermission('crm', 'delete');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [partnerFilter, setPartnerFilter] = useState('all');

  useEffect(() => {
    if (!isFilterVisible('crm-contacts.search')) setSearch('');
    if (!isFilterVisible('crm-contacts.partner')) setPartnerFilter('all');
  }, [isFilterVisible]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(BLANK);

  const load = async () => {
    setLoading(true);
    const [{ data: cs }, { data: ps }] = await Promise.all([
      supabase.from('crm_contacts').select('*').order('name'),
      supabase.from('crm_partners').select('id, name').order('name'),
    ]);
    const partnerMap: Record<string, string> = {};
    (ps || []).forEach((p: any) => { partnerMap[p.id] = p.name; });
    setContacts((cs || []).map((c: any) => ({ ...c, partner_name: c.partner_id ? partnerMap[c.partner_id] : null })));
    setPartners(ps || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    let res = contacts;
    if (partnerFilter !== 'all') res = res.filter(c => c.partner_id === partnerFilter);
    if (search.trim()) {
      const q = search.toLowerCase();
      res = res.filter(c =>
        c.name.toLowerCase().includes(q) ||
        (c.title || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.partner_name || '').toLowerCase().includes(q)
      );
    }
    return res;
  }, [contacts, search, partnerFilter]);

  const openNew = () => { setEditing(null); setForm(BLANK); setDialogOpen(true); };
  const openEdit = (c: Contact) => { setEditing(c); setForm({ ...c }); setDialogOpen(true); };

  const save = async () => {
    if (!form.name.trim()) { toast({ title: 'Name is required', variant: 'destructive' }); return; }
    if (!(editing ? canUpdate : canCreate)) {
      toast({ title: 'Not authorized', description: 'You do not have permission to change CRM contacts.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const payload = { ...form, partner_id: form.partner_id || null };
      if (editing) {
        const { error } = await supabase.from('crm_contacts').update(payload).eq('id', editing.id);
        if (error) throw error;
        toast({ title: 'Contact updated' });
      } else {
        const { error } = await supabase.from('crm_contacts').insert({ ...payload, created_by: currentUser?.id });
        if (error) throw error;
        toast({ title: 'Contact added' });
      }
      setDialogOpen(false);
      load();
    } catch (e: any) {
      toast({ title: 'Error saving contact', description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this contact?')) return;
    if (!canDelete) {
      toast({ title: 'Not authorized', description: 'You do not have permission to delete CRM contacts.', variant: 'destructive' });
      return;
    }
    const { error } = await supabase.from('crm_contacts').delete().eq('id', id);
    if (error) toast({ title: 'Error deleting', variant: 'destructive' });
    else { toast({ title: 'Contact deleted' }); load(); }
  };

  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="space-y-4">
      <KpiRow>
        <Kpi label="Contacts" value={contacts.length} note={`${filtered.length} shown`} icon={Users} tone="navy" />
        <Kpi label="Primary contacts" value={contacts.filter(c => c.is_primary).length} note="Marked as the main contact" icon={Star} tone="teal" />
        <Kpi label="With email" value={contacts.filter(c => c.email).length} note="Can be emailed" icon={Mail} tone="green" />
        <Kpi label="No partner" value={contacts.filter(c => !c.partner_id).length} note="Not linked to an organisation" icon={Building2} tone="amber" />
      </KpiRow>

      <FilterBar actions={<>
        <Button type="button" size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={load} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin motion-reduce:animate-none' : ''}`} />Refresh
            </Button>
        {canCreate && <Button type="button" size="sm" className="h-8 text-xs gap-1.5" onClick={openNew}><Plus className="h-3.5 w-3.5" />Add Contact</Button>}
      </>}>
          {isFilterVisible('crm-contacts.search') && (
            <Input aria-label="Search contacts..." placeholder="Search contacts..." value={search} onChange={e => setSearch(e.target.value)} className="h-8 min-h-0 w-56 rounded-md px-2 py-1 text-xs md:text-xs" />
          )}
          {isFilterVisible('crm-contacts.partner') && (
            <Select value={partnerFilter} onValueChange={setPartnerFilter}>
              <SelectTrigger className="h-8 min-h-0 w-52 rounded-md text-xs"><SelectValue placeholder="All Partners" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Partners</SelectItem>
                {partners.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
      </FilterBar>

      {loading && !contacts.length ? (
        <TableCard><div className="p-4"><LineSkeleton lines={8} /></div></TableCard>
      ) : filtered.length === 0 ? (
        <TableCard>
          <div className="py-10 text-center text-sm text-muted-foreground">
            <p>{contacts.length === 0 ? 'No contacts yet' : 'No contacts match your search'}</p>
            {contacts.length === 0 && canCreate && <Button type="button" size="sm" className="mt-3 h-8 text-xs gap-1.5" onClick={openNew}><Plus className="h-3.5 w-3.5" />Add first contact</Button>}
          </div>
        </TableCard>
      ) : (
        <TableCard>
          <table className="w-full text-sm">
            <thead className={tableHead}><tr>{['Name', 'Job title', 'Partner', 'Email', 'Phone', ''].map((h, i) => <th key={i} className="p-2">{h}</th>)}</tr></thead>
            <tbody>
              {filtered.map(c => (
                <tr key={c.id} className="border-t hover:bg-muted/50">
                  <td className="p-2 font-medium">
                    <span className="flex items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1D3461] text-[11px] font-semibold text-white">{c.name.split(' ').map(n => n[0]).slice(0, 2).join('')}</span>
                      {c.name}
                      {c.is_primary && <Badge variant="outline" className="border-amber-400 text-amber-700">Primary</Badge>}
                    </span>
                  </td>
                  <td className="p-2">{c.title || '—'}</td>
                  <td className="p-2">{c.partner_name || '—'}</td>
                  <td className="p-2">{c.email ? <a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a> : '—'}</td>
                  <td className="whitespace-nowrap p-2">{c.phone ? <a href={`tel:${c.phone}`} className="hover:underline">{c.phone}</a> : '—'}</td>
                  <td className="whitespace-nowrap p-2 text-right">
                    {canUpdate && <button type="button" aria-label="Edit contact" title="Edit contact" onClick={() => openEdit(c)} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><Edit2 className="h-3.5 w-3.5" /></button>}
                    {canDelete && <button type="button" aria-label="Delete contact" title="Delete contact" onClick={() => remove(c.id)} className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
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
            <DialogTitle>{editing ? 'Edit Contact' : 'Add Contact'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Full Name *</Label>
              <Input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Jane Doe" />
            </div>
            <div>
              <Label>Job Title</Label>
              <Input value={form.title || ''} onChange={e => set('title', e.target.value)} placeholder="Programme Officer" />
            </div>
            <div>
              <Label>Partner / Organisation</Label>
              <Select value={form.partner_id || 'none'} onValueChange={v => set('partner_id', v === 'none' ? null : v)}>
                <SelectTrigger><SelectValue placeholder="Select partner" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No partner</SelectItem>
                  {partners.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Email</Label>
                <Input type="email" value={form.email || ''} onChange={e => set('email', e.target.value)} placeholder="jane@org.com" />
              </div>
              <div>
                <Label>Phone</Label>
                <Input value={form.phone || ''} onChange={e => set('phone', e.target.value)} placeholder="+249..." />
              </div>
            </div>
            <div>
              <Label>Notes</Label>
              <Textarea rows={3} value={form.notes || ''} onChange={e => set('notes', e.target.value)} placeholder="Additional notes..." />
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.is_primary} onChange={e => set('is_primary', e.target.checked)} className="rounded" />
              <span className="text-sm">Primary contact for this partner</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              {editing ? 'Update' : 'Add Contact'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
