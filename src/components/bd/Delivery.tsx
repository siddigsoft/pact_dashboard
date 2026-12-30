import { useState } from 'react';
import { Check, ListChecks, Plus, PenLine, SearchCheck, Send, Stamp, ThumbsUp, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ActionButton, Panel } from './ui';
import type { BdAccess } from '@/hooks/use-bd-access';
import { SectionWork, sectionStatus } from './SectionWork';
import { STAGES, ownerLabel, progress, stageIndex, todayIso, type Bid, type TaskRow } from '@/lib/bd/bids';
import { BD_ROLES, type BdRole } from '@/lib/bd/settings';
import { db, notifyBd, type BdData } from './data';

type Run = (call: PromiseLike<{ data: any; error: any }>, done: string, after?: (result: any) => void) => Promise<void>;
const select = 'h-9 rounded-md border border-input bg-background px-2 text-sm';
/** One icon per stage, in the order of STAGES. */
const STAGE_ICONS = [ThumbsUp, PenLine, SearchCheck, Stamp, Send, Trophy];
const OWNERS = (['bd_lead', 'bd_member', 'owner_technical', 'owner_operations', 'owner_hr', 'owner_ict', 'owner_finance', 'owner_compliance', 'final_signer'] as BdRole[]);
const BEFORE_SUBMISSION = ['draft', 'returned', 'smt_review', 'hold', 'preparation', 'quality_check', 'final_signoff'];
const RESULT_LABELS: Record<string, string> = { won: 'Won', lost: 'Lost', shortlisted: 'Shortlisted', deadline_missed: 'Deadline missed', cancelled: 'Cancelled' };
type Action = 'submission' | 'result' | 'deadline' | 'clarification' | null;

export function Delivery({ bid, data, access, busy, run, open, reload }: {
  bid: Bid; data: BdData; access: BdAccess; busy: boolean; run: Run; open: (id: string) => void;
  reload: () => Promise<void>;
}) {
  const [section, setSection] = useState<string | null>(null);
  // Undefined until the section SQL file has been run
  const isSection = (t: TaskRow) => t.stage !== undefined && t.name.startsWith('Writing: ');
  const mine = (t: TaskRow) => (t.assignee ? t.assignee === access.user : access.roles.includes(t.owner));
  const tasks = data.tasks.filter(t => t.bid_id === bid.id);
  const has = (role: string) => access.roles.includes(role);
  const lead = has('bd_lead');
  const people = (role: string) => data.members.filter(m => m.role === role).map(m => m.user_id);
  const names = (role: string) => people(role).map(id => data.people[id] ?? 'Unknown user').join(', ') || 'not chosen';
  const [comment, setComment] = useState('');
  const [action, setAction] = useState<Action>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [task, setTask] = useState<{ id: string | null; name: string; owner: BdRole; due: string; person?: string } | null>(null);
  const everyone = Object.entries(data.people).sort((a, b) => a[1].localeCompare(b[1]));
  const personName = (id: string) => data.people[id] ?? 'Unknown user';
  // Writing tasks can be moved between people
  const writing = !!task?.id && !!task.name.startsWith('Writing:');
  const field = (key: string, label: string, type = 'text') => (
    <label className="block text-xs font-medium space-y-1">{label}<Input type={type} value={f[key] ?? ''} onChange={e => setF({ ...f, [key]: e.target.value })} /></label>
  );
  const close = () => { setAction(null); setF({}); setComment(''); };
  const call = (name: string, args: Record<string, unknown>, done: string, after?: (r: any) => void) =>
    run(db.rpc(name, args), done, r => { close(); setTask(null); after?.(r); });

  const p = progress(tasks);
  const reached = stageIndex(bid);
  const live = ['preparation', 'quality_check', 'final_signoff', 'submitted'].includes(bid.status);
  const linked = data.bids.find(b => b.parent_id === bid.id);
  const parent = data.bids.find(b => b.id === bid.parent_id);
  const openWork = tasks.some(t => t.kind === 'work' && !t.done_at);
  const openConditions = tasks.some(t => t.kind === 'condition' && !t.done_at);
  const canTick = (t: TaskRow) => !['qa', 'signoff', 'submission'].includes(t.kind) && ((!isSection(t) && mine(t)) || lead || access.admin)
    && (t.kind === 'clarification' ? bid.status === 'submitted' : live && bid.status !== 'submitted' && !bid.signed_off_at);
  const results = [
    ...(lead && bid.status === 'submitted' ? ['won', 'lost', ...(bid.submission_type === 'EOI' ? ['shortlisted'] : [])] : []),
    ...(lead && BEFORE_SUBMISSION.includes(bid.status) && bid.deadline && Date.parse(bid.deadline) < Date.now() ? ['deadline_missed'] : []),
    ...((lead || access.admin) && [...BEFORE_SUBMISSION, 'submitted'].includes(bid.status) ? ['cancelled'] : []),
  ];

  return (
    <Panel collapsible title="Progress tracker" subtitle="Stages from Go to result, with tasks and actions" icon={ListChecks} body="space-y-3">
        <ol className="grid grid-cols-3 gap-y-5 py-3 md:grid-cols-6">
          {STAGES.map((s, i) => {
            const state = i < reached ? 'done' : i === reached && reached > 0 ? 'now' : 'next';
            const Icon = STAGE_ICONS[i];
            return (
              <li key={s} className="relative flex flex-col items-center gap-2 text-center" aria-current={state === 'now' ? 'step' : undefined}>
                {i > 0 && <span aria-hidden className={`absolute right-1/2 top-[30px] hidden h-1 w-full md:block ${i <= reached ? 'bg-teal-600' : 'bg-slate-200 dark:bg-muted'}`} />}
                <span className={`relative z-[1] flex h-16 w-16 items-center justify-center rounded-full ${state === 'done' ? 'bg-teal-600 text-white shadow-md' : state === 'now' ? 'bg-[#1D3461] text-white shadow-md ring-4 ring-[#1D3461]/25' : 'border-2 border-slate-200 bg-card text-slate-400 dark:border-muted'}`}>
                  <Icon className="h-7 w-7" />
                  {state === 'done' && <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-card bg-emerald-500"><Check className="h-3 w-3" aria-label="Done" /></span>}
                </span>
                <span className={`text-sm ${state === 'next' ? 'text-muted-foreground' : 'font-semibold text-[#0F2041] dark:text-foreground'}`}>{s}</span>
              </li>
            );
          })}
        </ol>
        {parent && <p>Linked to <button type="button" className="underline" onClick={() => open(parent.id)}>BD {parent.bd_no} · {parent.title}</button></p>}
        {linked && <p>Follow-on record: <button type="button" className="underline" onClick={() => open(linked.id)}>BD {linked.bd_no}</button></p>}
        {bid.client_submitted_at && <p>Submitted {new Date(bid.client_submitted_at).toLocaleString()} · {bid.submission_method} · {bid.submission_proof}</p>}
        {bid.outcome_reason && <p>Reason: {bid.outcome_reason}</p>}
        {bid.lessons && <p>Lessons learned: {bid.lessons}</p>}

        {tasks.length > 0 && (
          <div className="space-y-1">
            <div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-primary" style={{ width: `${p.percent}%` }} /></div>
            <p className="text-xs text-muted-foreground">{p.done} of {p.total} tasks ({p.percent}%)</p>
            {tasks.map(t => (
              <div key={t.id} className="flex flex-wrap items-center gap-2 border-t py-1">
                <input type="checkbox" aria-label={`Done: ${t.name}`} checked={!!t.done_at} disabled={busy || !canTick(t)}
                  onChange={e => void call('bd_task_done', { p_task: t.id, p_done: e.target.checked }, e.target.checked ? 'Task done' : 'Task reopened')} />
                <span className={`flex-1 min-w-[200px] ${t.done_at ? 'line-through text-muted-foreground' : ''}`}>
                  {t.kind === 'condition' && <b>Condition: </b>}{t.name}
                  <span className="block text-xs text-muted-foreground">{t.assignee ? personName(t.assignee) : `${ownerLabel(t.owner)}: ${names(t.owner)}`}</span>
                </span>
                <span className={`text-xs ${!t.done_at && t.due && t.due < todayIso() ? 'text-red-700 font-bold' : ''}`}>{t.due ?? 'no date'}</span>
                {isSection(t) && (
                  <>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${sectionStatus(t)[1]}`}>{sectionStatus(t)[0]}</span>
                    <button type="button" className="text-xs font-semibold underline" aria-expanded={section === t.id}
                      onClick={() => setSection(section === t.id ? null : t.id)}>{section === t.id ? 'Close section' : 'Open section'}</button>
                  </>
                )}
                {(lead || access.admin) && live && !t.done_at && (
                  <button type="button" className="text-xs underline" onClick={() => setTask({ id: t.id, name: t.name, owner: t.owner, due: t.due ?? '', person: t.assignee ?? '' })}>Edit</button>
                )}
                {isSection(t) && section === t.id && (
                  <SectionWork bid={bid} task={t} userId={access.user} canWork={mine(t) || lead || access.admin} reviewer={lead || access.admin}
                    leads={people('bd_lead')} writers={t.assignee ? [t.assignee] : people(t.owner)} names={data.people} reload={reload} />
                )}
              </div>
            ))}
            {(lead || access.admin) && bid.status === 'preparation' && !task && (
              <Button type="button" size="sm" variant="outline" onClick={() => setTask({ id: null, name: '', owner: 'bd_lead', due: '' })}><Plus className="h-4 w-4 mr-1" /> Add task</Button>
            )}
            {task && (
              <div className="flex flex-wrap gap-2 rounded-md border p-2">
                <Input aria-label="Task name" className="flex-1 min-w-[200px]" value={task.name} onChange={e => setTask({ ...task, name: e.target.value })} />
                <select aria-label="Task owner" className={select} value={task.owner} onChange={e => setTask({ ...task, owner: e.target.value as BdRole })}>
                  {OWNERS.map(o => <option key={o} value={o}>{BD_ROLES[o]}</option>)}
                </select>
                <Input type="date" aria-label="Task due date" className="w-40" value={task.due} onChange={e => setTask({ ...task, due: e.target.value })} />
                {writing && (
                  <select aria-label="Task person" className={select} value={task.person ?? ''} onChange={e => setTask({ ...task, person: e.target.value })}>
                    <option value="">No person: the role above</option>
                    {everyone.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  </select>
                )}
                <ActionButton size="sm" disabled={busy} onClick={() => {
                  const before = tasks.find(t => t.id === task.id)?.assignee ?? '';
                  const after = task.person ?? before;
                  const save = () => call('bd_task_save', { p_bid: bid.id, p_task: task.id, p_name: task.name, p_owner: task.owner, p_due: task.due || null }, 'Task saved',
                    () => notifyBd(after ? [after] : people(task.owner), bid, task.id ? 'BD task changed' : 'BD task assigned to you', `${task.name}${task.due ? `, due ${task.due}` : ''}`));
                  return writing && after !== before
                    ? run(db.rpc('bd_task_assign', { p_task: task.id, p_user: after || null }), 'Person changed', () => void save())
                    : save();
                }}>Save task</ActionButton>
                <Button type="button" size="sm" variant="ghost" onClick={() => setTask(null)}>Close</Button>
              </div>
            )}
          </div>
        )}

        {bid.status === 'preparation' && access.edit && (
          <ActionButton disabled={busy || openWork} onClick={() => call('bd_send_to_quality', { p_id: bid.id }, 'Sent to quality check',
            () => notifyBd(people('bd_lead'), bid, 'BD quality check needed', 'all preparation tasks are done.'))}>
            {openWork ? 'Finish the tasks to send to quality check' : 'Send to quality check'}
          </ActionButton>
        )}

        {bid.status === 'quality_check' && lead && (
          <div className="space-y-2 rounded-md border p-3">
            <p className="font-semibold">Quality check: consistency, safeguarding, formatting, annexes</p>
            <Textarea aria-label="Quality check comment" placeholder="Comment (required to send back)" value={comment} onChange={e => setComment(e.target.value)} />
            <div className="flex gap-2">
              <ActionButton disabled={busy} onClick={() => call('bd_quality', { p_id: bid.id, p_pass: true, p_comment: comment || null }, 'Quality check passed',
                () => notifyBd(people('final_signer'), bid, 'BD bid waiting for your final sign-off', 'the quality check passed.'))}>Pass</ActionButton>
              <ActionButton variant="outline" disabled={busy} onClick={() => call('bd_quality', { p_id: bid.id, p_pass: false, p_comment: comment || null }, 'Sent back')}>Send back</ActionButton>
            </div>
          </div>
        )}

        {bid.status === 'final_signoff' && !bid.signed_off_at && has('final_signer') && (
          <div className="space-y-2 rounded-md border p-3">
            <p className="font-semibold">Final sign-off</p>
            {openConditions && <p className="text-amber-700">Resolve every Go condition before approving.</p>}
            <Textarea aria-label="Sign-off comment" placeholder="Comment (required to send back)" value={comment} onChange={e => setComment(e.target.value)} />
            <div className="flex gap-2">
              <ActionButton disabled={busy || openConditions} onClick={() => call('bd_signoff', { p_id: bid.id, p_approve: true, p_comment: comment || null }, 'Signed off',
                () => notifyBd(people('bd_lead'), bid, 'BD bid signed off', 'it is ready to submit.'))}>Approve</ActionButton>
              <ActionButton variant="outline" disabled={busy} onClick={() => call('bd_signoff', { p_id: bid.id, p_approve: false, p_comment: comment || null }, 'Sent back',
                () => notifyBd(people('bd_lead'), bid, 'BD bid sent back at sign-off', comment))}>Send back</ActionButton>
            </div>
          </div>
        )}
        {bid.status === 'final_signoff' && !bid.signed_off_at && !has('final_signer') && <p>Waiting for final sign-off: {names('final_signer')}</p>}
        {bid.status === 'final_signoff' && !bid.signed_off_at && has('final_signer') && <p className="text-xs text-muted-foreground">You cannot sign off a bid you created or submitted.</p>}

        {bid.status === 'deadline_missed' && lead && (
          <div className="space-y-2 rounded-md border border-rose-200 p-3">
            <p className="font-semibold">Deadline missed{bid.outcome_reason ? '' : ': a reason is required'}</p>
            {bid.missed_from && <p className="text-xs text-muted-foreground">Marked automatically. If it was sent on time or the deadline moved, reopen it, then record that.</p>}
            <Textarea aria-label="Missed deadline reason" placeholder="Reason" value={comment} onChange={e => setComment(e.target.value)} />
            <div className="flex gap-2">
              <ActionButton disabled={busy || !comment.trim()} onClick={() => call('bd_resolve_missed', { p_id: bid.id, p_reason: comment, p_reopen: false }, 'Reason saved')}>Save reason</ActionButton>
              {bid.missed_from && <ActionButton variant="outline" disabled={busy || !comment.trim()} onClick={() => call('bd_resolve_missed', { p_id: bid.id, p_reason: comment, p_reopen: true }, 'Bid reopened')}>Reopen bid</ActionButton>}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-t pt-3 empty:hidden">
          {bid.status === 'final_signoff' && bid.signed_off_at && lead && <Button type="button" onClick={() => setAction('submission')}>Record submission</Button>}
          {bid.status === 'submitted' && lead && <Button type="button" variant="outline" onClick={() => setAction('clarification')}>Clarification requested</Button>}
          {results.length > 0 && <Button type="button" variant="outline" onClick={() => setAction('result')}>Record result or cancel</Button>}
          {lead && BEFORE_SUBMISSION.includes(bid.status) && <Button type="button" variant="outline" onClick={() => setAction('deadline')}>Change deadline</Button>}
          {access.edit && [...BEFORE_SUBMISSION].includes(bid.status) && (
            <ActionButton variant="outline" disabled={busy} onClick={() => call('bd_set_partner_review', { p_id: bid.id, p_on: !bid.partner_review }, 'Saved')}>
              {bid.partner_review ? 'Partner review finished' : 'Flag partner review'}
            </ActionButton>
          )}
          {access.edit && !linked && ['shortlisted', 'lost', 'no_go', 'cancelled', 'deadline_missed'].includes(bid.status) && (
            <ActionButton variant="outline" disabled={busy} onClick={() => call('bd_copy_bid', { p_id: bid.id }, 'Linked record created', id => open(id))}>
              {bid.status === 'shortlisted' ? 'Open the RFP record' : 'Re-advertised: open linked record'}
            </ActionButton>
          )}
        </div>

        {action && (
          <div className="space-y-2 rounded-md border p-3">
            {action === 'submission' && (
              <>
                <div className="grid gap-2 sm:grid-cols-3">{field('at', 'Date and time (your time)', 'datetime-local')}{field('method', 'Method (portal, email, hand)')}{field('proof', 'Proof (reference number)')}</div>
                <ActionButton disabled={busy || !f.at || !f.method || !f.proof} onClick={() => call('bd_record_submission', { p_id: bid.id, p_at: new Date(f.at).toISOString(), p_method: f.method, p_proof: f.proof }, 'Submission recorded')}>Save submission</ActionButton>
              </>
            )}
            {action === 'result' && (
              <>
                <select aria-label="Result" className={select} value={f.outcome ?? ''} onChange={e => setF({ ...f, outcome: e.target.value })}>
                  <option value="">Choose…</option>
                  {results.map(r => <option key={r} value={r}>{RESULT_LABELS[r]}</option>)}
                </select>
                {field('reason', f.outcome === 'won' ? 'Reason (optional)' : 'Reason (required)')}
                {field('lessons', 'Lessons learned')}
                <ActionButton disabled={busy || !f.outcome} onClick={() => confirm(`Record "${RESULT_LABELS[f.outcome]}"? This cannot be undone.`)
                  && call('bd_record_result', { p_id: bid.id, p_outcome: f.outcome, p_reason: f.reason || null, p_lessons: f.lessons || null }, 'Result recorded')}>Save result</ActionButton>
              </>
            )}
            {action === 'deadline' && (
              <>
                <p className="text-xs text-muted-foreground">Time zone: UTC{bid.deadline_offset}. Open task dates move by the same number of days.</p>
                {field('deadline', 'New deadline', 'datetime-local')}{field('reason', 'Reason')}
                <ActionButton disabled={busy || !f.deadline || !f.reason} onClick={() => call('bd_change_deadline', { p_id: bid.id, p_deadline: `${f.deadline}:00${bid.deadline_offset ?? '+00:00'}`, p_offset: bid.deadline_offset, p_reason: f.reason }, 'Deadline changed',
                  () => notifyBd([...new Set(tasks.flatMap(t => (t.assignee ? [t.assignee] : people(t.owner))))], bid, 'BD deadline changed', f.reason))}>Save deadline</ActionButton>
              </>
            )}
            {action === 'clarification' && (
              <>
                {field('note', 'What is asked')}{field('due', 'Answer due', 'date')}
                <ActionButton disabled={busy || !f.note || !f.due} onClick={() => call('bd_clarification', { p_id: bid.id, p_due: f.due, p_note: f.note }, 'Clarification task added')}>Add task</ActionButton>
              </>
            )}
            <Button type="button" size="sm" variant="ghost" onClick={close}>Close</Button>
          </div>
        )}
    </Panel>
  );
}
