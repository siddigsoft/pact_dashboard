import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface BdCrmLink { opportunity_id: string; bid_id: string; bd_no: number; status: string }
const ENDED = ['no_go', 'cancelled', 'lost', 'deadline_missed', 'shortlisted'];

/** Which CRM opportunities have a BD bid. Empty until the BD CRM SQL file has been run. */
export function useBdCrmLinks() {
  const [links, setLinks] = useState<Record<string, BdCrmLink>>({});
  const reload = useCallback(async () => {
    const { data, error } = await (supabase as any).rpc('bd_crm_links');
    if (!error && Array.isArray(data)) setLinks(Object.fromEntries(data.map((l: BdCrmLink) => [l.opportunity_id, l])));
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return links;
}

/** A new proposal can start on an open opportunity that has no running bid. */
export const canStartProposal = (stage: string, link?: BdCrmLink) =>
  ['prospect', 'proposal', 'negotiation'].includes(stage) && (!link || ENDED.includes(link.status));
