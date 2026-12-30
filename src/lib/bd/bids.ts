import { scheduleFor } from './settings';
/** BD bids: shared types and the calculations shown before the database confirms them. */
import { BD_ROLES, type BdConfig, type BdRole } from './settings';

export type Row = Record<string, string>;
export interface Criterion { label: string; weight: number; answer: boolean | null; note: string }
export interface BidTask { name: string; owner: BdRole; due: string }
export interface TaskRow {
  id: string; bid_id: string; name: string; owner: BdRole; due: string | null; kind: string;
  done_at: string | null; done_by: string | null; note: string | null; position: number;
  /** A named person (writing sections); otherwise everyone in the owner role. */
  assignee?: string | null;
  /** Writing tasks only: in_progress, review or changes. */
  stage?: string | null;
}
export interface BidFormData {
  partner_id?: string | null;
  referrals: string[]; assignment_type: string; sectors?: string[]; client_type?: string; language?: string; channel?: string; duration: string; about: string; purpose: string; rationale: string; sow: string;
  experts: Row[]; support: Row[]; deliverables: Row[]; partners: Row[]; writing: Row[];
}
export interface Bid {
  id: string; bd_no: number; status: string; title: string; client_name: string | null; category: string | null;
  submission_type: string | null; priority: string | null; country: string | null; objective: string | null;
  deadline: string | null; deadline_offset: string | null; estimated_value: number | null; currency: string | null;
  new_client: boolean; new_geography: boolean; new_consortium: boolean; above_threshold: boolean;
  require_two: boolean; require_two_reason: string | null; weekend_working: boolean;
  form: Partial<BidFormData>; criteria: Criterion[]; weights_reason: string | null; tasks: BidTask[];
  task_responsible: string | null; supporting_team: string | null; start_date: string | null; next_steps: string | null;
  version: number; score: number | null; rag: string | null; approvals_needed: number | null;
  signed_off_at?: string | null; client_submitted_at?: string | null; submission_method?: string | null; submission_proof?: string | null;
  missed_from?: string | null;
  outcome_reason?: string | null; lessons?: string | null; partner_review?: boolean; parent_id?: string | null;
  partner_id?: string | null; crm_opportunity_id?: string | null;
  conditions: { text: string }[]; created_at: string; updated_at: string; submitted_at: string | null; decided_at: string | null;
}

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft', smt_review: 'SMT review', hold: 'On hold (split)', returned: 'Returned', no_go: 'No-Go (not pursued)',
  preparation: 'Preparation', quality_check: 'Quality check', final_signoff: 'Final sign-off', submitted: 'Submitted',
  won: 'Won', lost: 'Lost', shortlisted: 'Shortlisted', cancelled: 'Cancelled', deadline_missed: 'Deadline missed',
};
export const SELECTED = ['preparation', 'quality_check', 'final_signoff'];
export const OPEN = ['draft', 'smt_review', 'hold', 'returned', ...SELECTED];
/** Bids followed on the progress view: everything with a Go that has no result yet. */
export const IN_PROGRESS = [...SELECTED, 'submitted'];
export const statusLabel = (b: Pick<Bid, 'status' | 'signed_off_at'>) =>
  b.status === 'final_signoff' && b.signed_off_at ? 'Signed off, ready to submit' : STATUS_LABELS[b.status] ?? b.status;
export const STAGES = ['Go', 'Preparation', 'Quality check', 'Final sign-off', 'Submitted', 'Result'];
/** How many tracker stages are complete. */
export function stageIndex(b: Pick<Bid, 'status' | 'signed_off_at' | 'client_submitted_at'>): number {
  if (['won', 'lost', 'shortlisted'].includes(b.status)) return 6;
  if (b.status === 'submitted') return 5;
  if (b.status === 'final_signoff') return b.signed_off_at ? 4 : 3;
  if (b.status === 'quality_check') return 2;
  return b.status === 'preparation' ? 1 : 0;
}
export const progress = (tasks: TaskRow[]) => {
  const done = tasks.filter(t => t.done_at).length;
  return { done, total: tasks.length, percent: tasks.length ? Math.round((done / tasks.length) * 100) : 0 };
};

export function goLabel(b: Bid): string {
  if (b.status === 'no_go') return 'No-Go';
  if (['draft', 'returned'].includes(b.status)) return 'Not submitted';
  if (['smt_review', 'hold'].includes(b.status)) return 'Pending';
  return b.conditions?.length ? 'Conditional Go' : 'Go';
}

export function scoreBid(criteria: Criterion[], scoring: BdConfig['scoring']) {
  const weights = criteria.reduce((s, c) => s + c.weight, 0);
  if (!criteria.length || weights !== 100 || criteria.some(c => c.answer === null)) return null;
  const score = Math.round(criteria.reduce((s, c) => s + (c.answer ? c.weight : 0), 0));
  return { score, rag: score >= scoring.green ? 'green' : score >= scoring.amber ? 'amber' : 'red' };
}

export function approvalsNeeded(b: Partial<Bid>, config: BdConfig): number | null {
  const result = scoreBid(b.criteria ?? [], config.scoring);
  if (!result) return null;
  const threshold = config.approvals.budget_threshold;
  const above = threshold !== null && (!!b.above_threshold
    || (b.currency === config.approvals.currency && (b.estimated_value ?? 0) > threshold));
  return result.rag !== 'green' || b.new_client || b.new_geography || b.new_consortium || above || b.require_two ? 2 : 1;
}

export const todayIso = () => new Date().toLocaleDateString('en-CA');
const toDay = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000);
const fromDay = (day: number) => new Date(day * 86400000).toISOString().slice(0, 10);

/** Date and time of the deadline in the donor's own time zone, as yyyy-mm-ddThh:mm. */
export function deadlineLocal(deadline: string | null, offset: string | null): string {
  if (!deadline) return '';
  const m = /^([+-])(\d\d):(\d\d)$/.exec(offset ?? '+00:00');
  const minutes = m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  return new Date(Date.parse(deadline) + minutes * 60000).toISOString().slice(0, 16);
}

export function daysLeft(b: Pick<Bid, 'deadline' | 'deadline_offset'>, today = todayIso()): number | null {
  return b.deadline ? toDay(deadlineLocal(b.deadline, b.deadline_offset).slice(0, 10)) - toDay(today) : null;
}

/** Suggested due dates: days before the deadline, off weekends and holidays; short bids are spread out. */
export function suggestTasks(deadline: string, today: string, config: BdConfig, weekendWorking: boolean, category?: string | null): BidTask[] {
  const schedule = scheduleFor(config, category);
  if (!deadline || !schedule.length) return [];
  const end = toDay(deadline);
  const start = toDay(today);
  const most = Math.max(...schedule.map(t => t.days_before));
  const least = Math.min(...schedule.map(t => t.days_before));
  const short = end - start < most;
  const works = (day: number) => !config.calendar.holidays.includes(fromDay(day))
    && (weekendWorking || !config.calendar.weekend.includes(new Date(day * 86400000).getUTCDay()));
  return schedule.map(t => {
    let day = short
      ? start + Math.round(((most - t.days_before) / Math.max(1, most - least)) * Math.max(0, end - least - start))
      : end - t.days_before;
    while (day > start && !works(day)) day--;
    return { name: t.name, owner: t.owner, due: fromDay(Math.max(day, start)) };
  });
}

/** Red/Amber/Green. `staffed` lists the owner roles that have a person. */
export function bidHealth(b: Bid, config: BdConfig, today = todayIso(), tasks: TaskRow[] = [], staffed?: Set<string>): 'Red' | 'Amber' | 'Green' {
  if (b.status === 'submitted') {
    const asked = tasks.filter(t => t.kind === 'clarification' && !t.done_at);
    return asked.some(t => t.due && t.due < today) ? 'Red' : asked.length ? 'Amber' : 'Green';
  }
  const left = daysLeft(b, today);
  const open = tasks.filter(t => !t.done_at);
  if (open.some(t => t.due && t.due < today) || (left !== null && left <= config.health.red_days && !b.signed_off_at)) return 'Red';
  const soon = open.some(t => t.due && toDay(t.due) - toDay(today) <= config.health.amber_task_days);
  const unowned = !!staffed && open.some(t => !t.assignee && !staffed.has(t.owner));
  const condition = tasks.length ? open.some(t => t.kind === 'condition') : !!b.conditions?.length;
  return soon || unowned || condition || (left !== null && left <= config.health.amber_days && !b.signed_off_at) ? 'Amber' : 'Green';
}

export const nextTask = (tasks: TaskRow[]) =>
  tasks.filter(t => !t.done_at).sort((x, y) => (x.due ?? '9999').localeCompare(y.due ?? '9999') || x.position - y.position)[0];

export const ownerLabel = (role: BdRole) => BD_ROLES[role] ?? role;

export const money = (rows: Pick<Bid, 'estimated_value' | 'currency'>[]) => {
  const totals: Record<string, number> = {};
  rows.forEach(r => { if (r.estimated_value) totals[r.currency || ''] = (totals[r.currency || ''] ?? 0) + Number(r.estimated_value); });
  return Object.entries(totals).map(([c, v]) => `${c} ${v.toLocaleString()}`).join(' + ') || '—';
};
