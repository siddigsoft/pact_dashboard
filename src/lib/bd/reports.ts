import { IN_PROGRESS, OPEN, todayIso, type Bid, type TaskRow } from './bids';
import type { BdMember } from './settings';

export interface ActivityRow { bid_id: string; at: string; action: string }

/** Average days bids spent in each step, from the dates recorded on the bid and in its history. */
export function stageDurations(bids: Bid[], activity: ActivityRow[]) {
  const first = (id: string, test: (a: string) => boolean) =>
    activity.filter(a => a.bid_id === id && test(a.action)).map(a => a.at).sort()[0];
  const steps: [string, (b: Bid) => string | null | undefined, (b: Bid) => string | null | undefined][] = [
    ['Drafting', b => b.created_at, b => first(b.id, a => a === 'Submitted for Go/No-Go')],
    ['Go / No-Go', b => first(b.id, a => a === 'Submitted for Go/No-Go'), b => b.decided_at],
    ['Preparation', b => b.decided_at, b => first(b.id, a => a === 'Sent to quality check')],
    ['Quality check', b => first(b.id, a => a === 'Sent to quality check'), b => first(b.id, a => a === 'Quality check passed')],
    ['Final sign-off', b => first(b.id, a => a === 'Quality check passed'), b => b.signed_off_at],
    ['Submission', b => b.signed_off_at, b => b.client_submitted_at],
    ['Waiting for result', b => b.client_submitted_at, b => first(b.id, a => a.startsWith('Result: '))],
  ];
  return steps.map(([name, from, to]) => {
    const spans = bids.flatMap(b => {
      const a = from(b), z = to(b);
      const days = a && z ? (Date.parse(z) - Date.parse(a)) / 86400000 : -1;
      return days >= 0 ? [days] : [];
    });
    return { name, bids: spans.length, Days: spans.length ? Math.round((spans.reduce((s, d) => s + d, 0) / spans.length) * 10) / 10 : 0 };
  });
}

/** Result counts grouped by donor, country or category. */
export function resultsBy(bids: Bid[], key: 'client_name' | 'country' | 'category' | 'sector') {
  const groups = new Map<string, { name: string; Won: number; Lost: number; Open: number; 'Not pursued': number }>();
  // A bid with several sectors counts once in each
  const entries = bids.flatMap(b => (key === 'sector' ? (b.form?.sectors?.length ? b.form.sectors : ['Not set']) : [(b[key] as string) || 'Not set']).map(name => [name, b] as const));
  for (const [name, b] of entries) {
    const g = groups.get(name) ?? { name, Won: 0, Lost: 0, Open: 0, 'Not pursued': 0 };
    if (b.status === 'won') g.Won++;
    else if (['lost', 'deadline_missed'].includes(b.status)) g.Lost++;
    else if (['no_go', 'cancelled'].includes(b.status)) g['Not pursued']++;
    else g.Open++;
    groups.set(name, g);
  }
  const total = (g: { Won: number; Lost: number; Open: number; 'Not pursued': number }) => g.Won + g.Lost + g.Open + g['Not pursued'];
  return [...groups.values()].sort((a, b) => total(b) - total(a)).slice(0, 8);
}

export interface Workload {
  key: string; name: string; open: number; overdue: number; writing: { bid: Bid; section: string; deadline: string }[];
  bidIds: string[]; clash: boolean;
}

/** Open and overdue tasks and writing sections for each person. A role's task counts for everyone in the role unless it names a person. */
export function workload(bids: Bid[], tasks: TaskRow[], members: BdMember[], people: Record<string, string>, today = todayIso()): Workload[] {
  const rows = new Map<string, Workload & { priorities: Set<string> }>();
  const row = (name: string) => {
    const key = name.trim().toLowerCase();
    if (!rows.has(key)) rows.set(key, { key, name: name.trim(), open: 0, overdue: 0, writing: [], bidIds: [], clash: false, priorities: new Set() });
    return rows.get(key)!;
  };
  const touch = (r: Workload & { priorities: Set<string> }, bid: Bid) => {
    if (!r.bidIds.includes(bid.id)) r.bidIds.push(bid.id);
    r.priorities.add(bid.priority ?? '');
  };
  const running = new Map(bids.filter(b => IN_PROGRESS.includes(b.status)).map(b => [b.id, b]));
  for (const t of tasks) {
    const bid = running.get(t.bid_id);
    if (!bid || t.done_at || (bid.status === 'submitted' && t.kind !== 'clarification')) continue;
    for (const m of t.assignee ? [{ user_id: t.assignee }] : members.filter(m => m.role === t.owner)) {
      const r = row(people[m.user_id] ?? 'Unknown user');
      r.open++;
      if (t.due && t.due < today) r.overdue++;
      touch(r, bid);
    }
  }
  for (const bid of bids.filter(b => OPEN.includes(b.status))) {
    for (const w of bid.form?.writing ?? []) {
      if (!w.name?.trim()) continue;
      const r = row(w.name);
      r.writing.push({ bid, section: w.section ?? '', deadline: w.deadline ?? '' });
      touch(r, bid);
    }
  }
  // Low-priority work that competes with High-priority work for the same person
  return [...rows.values()].map(({ priorities, ...r }) => ({ ...r, clash: priorities.has('High') && priorities.has('Low') }))
    .sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.name.localeCompare(b.name));
}

/** Bids a person is involved in: created, submitted, decided, owns a task role on, or writes a section for. */
export function involves(bid: Bid & { created_by?: string | null; submitted_by?: string | null }, userId: string, tasks: TaskRow[], members: BdMember[],
  decisions: { bid_id: string; approver_id: string }[], people: Record<string, string>): boolean {
  const roles = new Set(members.filter(m => m.user_id === userId).map(m => m.role as string));
  const name = people[userId]?.trim().toLowerCase();
  return bid.created_by === userId || bid.submitted_by === userId
    || decisions.some(d => d.bid_id === bid.id && d.approver_id === userId)
    || tasks.some(t => t.bid_id === bid.id && (t.assignee ? t.assignee === userId : roles.has(t.owner)))
    || (!!name && (bid.form?.writing ?? []).some(w => w.name?.trim().toLowerCase() === name));
}
