import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import type { Bid } from '@/lib/bd/bids';
import { db } from './data';

export const CRM_STAGE_LABELS: Record<string, string> = {
  prospect: 'Prospect', proposal: 'Proposal', negotiation: 'Negotiation', won: 'Won', lost: 'Lost', not_pursued: 'Not pursued',
};
interface CrmInfo {
  linked: { id: string; title: string; stage: string; partner_id: string | null; partner_name: string | null; value_usd: number | null; description: string | null } | null;
  confirmed_new: boolean;
  matches: { id: string; title: string; stage: string; partner_name: string | null }[];
}

/** The bid's CRM opportunity, the duplicate check before Go/No-Go, and the project after a win. */
export function CrmPanel({ bid, canEdit, reload }: { bid: Bid; canEdit: boolean; reload: () => Promise<void> }) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [info, setInfo] = useState<CrmInfo | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await db.rpc('bd_crm_info', { p_id: bid.id });
    if (error || !data) return setInfo(null);
    setInfo(data);
    if (bid.status === 'won' && data.linked) {
      const found = await db.from('projects').select('id').eq('crm_opportunity_id', data.linked.id).limit(1);
      setProjectId(found.data?.[0]?.id ?? null);
    }
  }, [bid.id, bid.status]);
  useEffect(() => { void load(); }, [load, bid.updated_at]);

  // Nothing to show until the CRM SQL file has been run
  if (!info) return null;
  const editable = canEdit && (bid.status === 'draft' || bid.status === 'returned');

  const link = async (opportunity: string | null, confirmNew = false) => {
    setBusy(true);
    const { error } = await db.rpc('bd_link_opportunity', { p_id: bid.id, p_opportunity: opportunity, p_confirm_new: confirmNew });
    setBusy(false);
    if (error) return toast({ title: 'Not done', description: error.message, variant: 'destructive' });
    await reload();
    await load();
  };
  const createProject = () => {
    const o = info.linked!;
    const params = new URLSearchParams({ crm_opportunity_id: o.id, crm_opportunity_title: o.title });
    if (o.partner_id) params.set('crm_partner_id', o.partner_id);
    if (o.partner_name) params.set('crm_partner_name', o.partner_name);
    if (o.value_usd) params.set('crm_value_usd', String(o.value_usd));
    if (o.description) params.set('crm_description', o.description);
    navigate(`/projects/create?${params.toString()}`);
  };

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">CRM</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm">
        {info.linked ? (
          <>
            <p>Linked to <b>{info.linked.title}</b>{info.linked.partner_name ? ` · ${info.linked.partner_name}` : ''} · CRM stage: {CRM_STAGE_LABELS[info.linked.stage] ?? info.linked.stage}</p>
            <p className="text-xs text-muted-foreground">The stage follows this bid and cannot be changed in CRM.</p>
            {editable && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void link(null)}>Unlink</Button>}
            {bid.status === 'won' && (projectId
              ? <Button type="button" size="sm" onClick={() => navigate(`/projects/${projectId}`)}>View project</Button>
              : canEdit && <Button type="button" size="sm" onClick={createProject}>Create project</Button>)}
          </>
        ) : info.matches.length > 0 && !info.confirmed_new ? (
          <>
            <p className="font-semibold text-amber-700">CRM already has similar opportunities. Link one, or confirm this is new, before sending for Go/No-Go.</p>
            {info.matches.map(m => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-1">
                <span>{m.title}<span className="block text-xs text-muted-foreground">{m.partner_name ?? 'No donor'} · {CRM_STAGE_LABELS[m.stage] ?? m.stage}</span></span>
                {editable && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void link(m.id)}>Link</Button>}
              </div>
            ))}
            {editable && <Button type="button" size="sm" disabled={busy} onClick={() => void link(null, true)}>None of these, it is new</Button>}
          </>
        ) : (
          <p className="text-muted-foreground">
            {info.confirmed_new ? 'Confirmed as a new opportunity. ' : ''}Not linked yet. A CRM opportunity is created when the bid gets a Go.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
