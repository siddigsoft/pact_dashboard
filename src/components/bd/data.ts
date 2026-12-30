import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { dispatchNotification } from '@/lib/notify';
import { mergeBdConfig, type BdConfig, type BdMember } from '@/lib/bd/settings';
import type { Bid, TaskRow } from '@/lib/bd/bids';

// The generated database types do not include the BD tables yet
export const db = supabase as any;

export interface Decision {
  bid_id: string; version: number; slot: string; approver_id: string; decision: string; comment: string | null;
  conditions: { text: string }[]; decided_at: string;
}
export interface BdData {
  bids: Bid[]; decisions: Decision[]; pending: { bid_id: string; slot: string }[];
  tasks: TaskRow[]; config: BdConfig; saved: boolean; members: BdMember[]; people: Record<string, string>;
}

export function useBdData() {
  const [data, setData] = useState<BdData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const results = await Promise.all([
      db.from('bd_bids').select('*').order('bd_no', { ascending: false }),
      db.from('bd_decisions').select('*').order('decided_at'),
      db.rpc('bd_my_pending'),
      db.from('bd_settings').select('config').eq('id', 1).maybeSingle(),
      db.from('bd_role_members').select('role, user_id'),
      db.from('profiles').select('id, full_name, email'),
      db.from('bd_tasks').select('*').order('position'),
    ]);
    const error = results.find(r => r.error)?.error;
    if (error) {
      setProblem(/not find|does not exist|schema cache/i.test(error.message)
        ? 'The database is not ready. Run the BD Pipeline SQL files in Supabase (settings, bids, then delivery), then reload.'
        : error.message);
      return;
    }
    const [bids, decisions, pending, settings, members, profiles, tasks] = results;
    setProblem(null);
    setData({
      bids: bids.data ?? [], decisions: decisions.data ?? [], pending: pending.data ?? [], tasks: tasks.data ?? [],
      config: mergeBdConfig(settings.data?.config), saved: !!settings.data, members: members.data ?? [],
      people: Object.fromEntries((profiles.data ?? []).map((p: any) => [p.id, p.full_name || p.email])),
    });
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { data, problem, reload };
}

export function notifyBd(recipientIds: string[], bid: Pick<Bid, 'id' | 'title'>, title: string, message: string) {
  void dispatchNotification({
    event: 'bd_pipeline', recipientIds, titleEn: title, titleAr: title,
    messageEn: `${bid.title}: ${message}`, messageAr: `${bid.title}: ${message}`,
    entityType: 'bd_bid', entityId: bid.id, actionUrl: `/bd-pipeline?bid=${bid.id}`,
  });
}
