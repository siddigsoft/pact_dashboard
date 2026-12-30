/** BD bids: shared types and the calculations shown before the database confirms them. */
import { BD_ROLES, type BdConfig, type BdRole } from './settings';

export type Row = Record<string, string>;
export interface Criterion { label: string; weight: number; answer: boolean | null; note: string }
export interface BidTask { name: string; owner: BdRole; due: string }
export interface BidFormData {
  referrals: string[]; assignment_type: string; duration: string; about: string; purpose: string; rationale: string; sow: string;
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
  conditions: { text: string }[]; created_at: string; updated_at: string; submitted_at: string | null; decided_at: string | null;
}

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft', smt_review: 'SMT review', hold: 'On hold (split)', returned: 'Returned', no_go: 'No-Go (not pursued)',
  preparation: 'Preparation', quality_check: 'Quality check', final_signoff: 'Final sign-off', submitted: 'Submitted',
  won: 'Won', lost: 'Lost', shortlisted: 'Shortlisted', cancelled: 'Cancelled', deadline_missed: 'Deadline missed',
};
export const SELECTED = ['preparation', 'quality_check', 'final_signoff'];
export const OPEN = ['draft', 'smt_review', 'hold', 'returned', ...SELECTED];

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
export function suggestTasks(deadline: string, today: string, config: BdConfig, weekendWorking: boolean): BidTask[] {
  if (!deadline || !config.schedule.length) return [];
  const end = toDay(deadline);
  const start = toDay(today);
  const most = Math.max(...config.schedule.map(t => t.days_before));
  const least = Math.min(...config.schedule.map(t => t.days_before));
  const short = end - start < most;
  const works = (day: number) => !config.calendar.holidays.includes(fromDay(day))
    && (weekendWorking || !config.calendar.weekend.includes(new Date(day * 86400000).getUTCDay()));
  return config.schedule.map(t => {
    let day = short
      ? start + Math.round(((most - t.days_before) / Math.max(1, most - least)) * Math.max(0, end - least - start))
      : end - t.days_before;
    while (day > start && !works(day)) day--;
    return { name: t.name, owner: t.owner, due: fromDay(Math.max(day, start)) };
  });
}

export function bidHealth(b: Bid, config: BdConfig, today = todayIso()): 'Red' | 'Amber' | 'Green' {
  const left = daysLeft(b, today);
  if (left !== null && left <= config.health.red_days) return 'Red';
  if ((left !== null && left <= config.health.amber_days) || b.conditions?.length) return 'Amber';
  return 'Green';
}

export const nextTask = (b: Bid, today = todayIso()) =>
  [...(b.tasks ?? [])].filter(t => t.due >= today).sort((x, y) => x.due.localeCompare(y.due))[0];

export const ownerLabel = (role: BdRole) => BD_ROLES[role] ?? role;

export const money = (rows: Pick<Bid, 'estimated_value' | 'currency'>[]) => {
  const totals: Record<string, number> = {};
  rows.forEach(r => { if (r.estimated_value) totals[r.currency || ''] = (totals[r.currency || ''] ?? 0) + Number(r.estimated_value); });
  return Object.entries(totals).map(([c, v]) => `${c} ${v.toLocaleString()}`).join(' + ') || '—';
};
