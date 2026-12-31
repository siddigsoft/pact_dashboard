import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { dispatchNotification } from '@/lib/notify';
import { mergeBdConfig, type BdConfig, type BdMember } from '@/lib/bd/settings';
import type { Bid, TaskRow } from '@/lib/bd/bids';
import type { Expert, ExpertFile, ExpertPrivate } from '@/lib/bd/experts';

// The generated database types do not include the BD tables yet
export const db = supabase as any;

export interface Decision {
  bid_id: string; version: number; slot: string; approver_id: string; decision: string; comment: string | null;
  conditions: { text: string }[]; decided_at: string;
}
export interface BdData {
  bids: Bid[]; decisions: Decision[]; pending: { bid_id: string; slot: string }[];
  tasks: TaskRow[]; config: BdConfig; saved: boolean; members: BdMember[]; people: Record<string, string>;
  /** null until the experts SQL file has been run; the rest of the pipeline works without it. */
  /** The donor list shared with CRM; null until the CRM SQL file has been run. */
  donors: { id: string; name: string }[] | null;
  experts: Expert[] | null; expertFiles: ExpertFile[]; expertDob: Record<string, string>;
  /** Rate, rating and notes; empty for people who cannot edit experts. */
  expertPrivate?: Record<string, ExpertPrivate>;
}

export function useBdData() {
  const [data, setData] = useState<BdData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const fetchAll = useCallback(async () => {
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
    const [experts, files, dobs, donors] = await Promise.all([
      db.from('bd_experts').select('*').order('full_name'),
      db.from('bd_expert_files').select('*'),
      db.from('bd_expert_private').select('*'),
      db.rpc('bd_donors'),
    ]);
    setProblem(null);
    setData({
      donors: donors.error ? null : donors.data ?? [],
      experts: experts.error ? null : experts.data ?? [], expertFiles: files.data ?? [],
      expertDob: Object.fromEntries((dobs.data ?? []).filter((d: any) => d.date_of_birth).map((d: any) => [d.expert_id, d.date_of_birth])),
      expertPrivate: Object.fromEntries((dobs.data ?? []).map(({ expert_id, date_of_birth: _dob, ...rest }: any) => [expert_id, rest])),
      bids: bids.data ?? [], decisions: decisions.data ?? [], pending: pending.data ?? [], tasks: tasks.data ?? [],
      config: mergeBdConfig(settings.data?.config), saved: !!settings.data, members: members.data ?? [],
      people: Object.fromEntries((profiles.data ?? []).map((p: any) => [p.id, p.full_name || p.email])),
    });
  }, []);
  const reload = useCallback(async () => {
    setLoading(true);
    try { await fetchAll(); } finally { setLoading(false); }
  }, [fetchAll]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, problem, reload, loading };
}

export function notifyBd(recipientIds: string[], bid: Pick<Bid, 'id' | 'title'>, title: string, message: string) {
  void dispatchNotification({
    event: 'bd_pipeline', recipientIds, titleEn: title, titleAr: title,
    messageEn: `${bid.title}: ${message}`, messageAr: `${bid.title}: ${message}`,
    entityType: 'bd_bid', entityId: bid.id, actionUrl: `/bd-pipeline?bid=${bid.id}`,
  });
}
