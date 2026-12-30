import { useEffect, useState } from 'react';
import { ArrowLeft, ClipboardList, Gavel, History, MessageSquare, Paperclip, Pencil, Send, Target, Users, CalendarDays, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ActionButton, LineSkeleton, Panel } from './ui';
import { useToast } from '@/hooks/use-toast';
import type { BdAccess } from '@/hooks/use-bd-access';
import { STATUS_LABELS, daysLeft, deadlineLocal, goLabel, ownerLabel, statusLabel, type Bid, type Row } from '@/lib/bd/bids';
import { criteriaFor, missingRequired, type BdRole } from '@/lib/bd/settings';
import { Delivery } from './Delivery';
import { CrmPanel } from './CrmPanel';
import { Attachments } from './Attachments';
import { UpdateDelivery } from './UpdateDelivery';
import { db, notifyBd, type BdData } from './data';

const DECISIONS: Record<string, string> = { go: 'Go', conditional_go: 'Conditional Go', return: 'Return', no_go: 'No-Go' };
const SLOTS: Record<string, string> = { single: 'Approver', business: 'Business or technical lead', executive: 'Executive or finance lead', final: 'Final signer' };

const COLUMN_LABELS: Record<string, string> = {
  name: 'Name', position: 'Position', profession: 'Profession', role: 'Role', experience: 'Experience', cv: 'CV', task: 'Phase or task', deliverable: 'Deliverable',
  duration: 'Duration', payment: 'Payment %', competency: 'Core competency', country: 'Country', contact: 'Contact', section: 'Section', deadline: 'Deadline', affiliation: 'Affiliation',
};
const Block = ({ title, subtitle, icon, children }: { title: string; subtitle?: string; icon: LucideIcon; children: React.ReactNode }) => <Panel title={title} subtitle={subtitle} icon={icon} body="space-y-2" collapsible>{children}</Panel>;

export function BidDetail({ bid, data, access, onBack, onEdit, reload, open }: {
  bid: Bid; data: BdData; access: BdAccess; onBack: () => void; onEdit: () => void; reload: () => Promise<void>;
  open: (id: string) => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [decision, setDecision] = useState('go');
  const [comment, setComment] = useState('');
  const [conditions, setConditions] = useState('');
  const [next, setNext] = useState(bid.next_steps ?? '');
  const [activity, setActivity] = useState<{ id: number; at: string; actor: string; action: string; detail: string | null }[] | null>(null);
  const editable = access.edit && ['draft', 'returned'].includes(bid.status);
  const slot = data.pending.find(p => p.bid_id === bid.id)?.slot;
  const decisions = data.decisions.filter(d => d.bid_id === bid.id);
  const who = (id: string) => data.people[id] ?? 'Unknown user';
  const primary = (role: string) => data.members.filter(m => m.role === role).map(m => m.user_id);

  useEffect(() => {
    db.from('bd_activity').select('*').eq('bid_id', bid.id).order('id', { ascending: false }).limit(50)
      .then(({ data: rows }: any) => setActivity(rows ?? []));
  }, [bid.id, bid.updated_at]);

  const run = async (call: PromiseLike<{ data: any; error: any }>, done: string, after?: (result: any) => void) => {
    setBusy(true);
    const { data: result, error } = await call;
    setBusy(false);
    if (error) { toast({ title: 'Not done', description: error.message, variant: 'destructive' }); return; }
    toast({ title: done, variant: 'success' });
    after?.(result);
    await reload();
  };

  const unfilled = missingRequired(bid, data.config);
  const submit = () => unfilled.length
    ? toast({ title: 'Fill the required fields first', description: unfilled.join(', '), variant: 'destructive' })
    : run(db.rpc('bd_submit', { p_id: bid.id }), 'Sent for Go/No-Go', result => {
    const roles = result.approvals_needed === 2 ? ['approver_business', 'approver_executive'] : ['approver_single'];
    // The backup is told straight away when the approver is away
    const approvers = roles.flatMap(role => primary(role).every(id => data.config.away.includes(id)) ? primary(`${role}_backup`) : primary(role));
    notifyBd(approvers, bid, 'BD bid waiting for your decision', 'please give your Go / No-Go.');
  });
  const decide = () => run(
    db.rpc('bd_decide', {
      p_id: bid.id, p_version: bid.version, p_decision: decision, p_comment: comment || null,
      p_conditions: conditions.split('\n').map(t => t.trim()).filter(Boolean).map(text => ({ text })),
    }),
    'Decision recorded',
    status => {
      const team = [...primary('bd_lead'), ...primary('bd_member')];
      if (status === 'preparation') {
        notifyBd([...new Set(bid.tasks.flatMap(t => primary(t.owner)))], bid, 'BD bid selected: you have tasks', 'open the bid to see your tasks and dates.');
        // Writers are chosen by the database at Go, so read them back
        void db.from('bd_tasks').select('assignee, name, due').eq('bid_id', bid.id)
          .then(({ data: rows }: { data: { assignee?: string | null; name: string; due: string | null }[] | null }) => {
            for (const t of rows ?? []) if (t.assignee) notifyBd([t.assignee], bid, 'BD writing task for you', `${t.name}${t.due ? `, due ${t.due}` : ''}`);
          });
      }
      const people = status === 'hold' ? [...team, ...decisions.filter(d => d.version === bid.version).map(d => d.approver_id)] : team;
      notifyBd(people, bid, `BD bid: ${STATUS_LABELS[status]}`, status === 'hold' ? 'the approvers disagree; please arrange a 10-minute call.' : `decision recorded (${DECISIONS[decision]}).`);
      setComment(''); setConditions('');
    });

  const f = bid.form ?? {};
  const info: [string, unknown][] = [
    ['Client', bid.client_name], ['Client type', f.client_type], ['Country', bid.country], ['Sectors', f.sectors?.join(', ')],
    ['Proposal language', f.language], ['Submission channel', f.channel], ['Category', bid.category], ['Submission type', bid.submission_type],
    ['Priority', bid.priority], ['Deadline', bid.deadline && `${deadlineLocal(bid.deadline, bid.deadline_offset).replace('T', ' ')} (UTC${bid.deadline_offset})`],
    ['Estimated value', bid.estimated_value && `${bid.currency} ${Number(bid.estimated_value).toLocaleString()}`],
    ['Objective', bid.objective], ['Assignment type', f.assignment_type], ['Duration', f.duration], ['Referred by', f.referrals?.join(', ')],
    ['Task responsible', bid.task_responsible], ['Supporting team', bid.supporting_team],
  ];
  // The same answers under the default weights, when every check matches one of them
  const standard = criteriaFor(data.config, bid.category);
  const matched = bid.criteria.map(c => ({ ...c, weight: standard.find(d => d.label === c.label)?.weight }));
  const defaultScore = matched.length === standard.length && matched.every(c => c.weight !== undefined && c.answer !== null)
    ? matched.reduce((sum, c) => sum + (c.answer ? c.weight! : 0), 0) : null;
  const left = daysLeft(bid);
  const facts: [string, string, string?][] = [
    ['Client', bid.client_name ?? '', bid.country ?? undefined],
    ['Deadline', bid.deadline ? deadlineLocal(bid.deadline, bid.deadline_offset).replace('T', ' ') : '',
      left === null ? undefined : left < 0 ? 'Passed' : `${left} day(s) left`],
    ['Estimated value', bid.estimated_value ? `${bid.currency} ${Number(bid.estimated_value).toLocaleString()}` : ''],
    ['Priority', bid.priority ?? '', bid.task_responsible ? `Lead: ${bid.task_responsible}` : undefined],
  ];
  const tables: [string, Row[] | undefined][] = [['Key experts', f.experts], ['Supporting roles', f.support], ['Deliverables', f.deliverables], ['Consortium partners', f.partners], ['Writing assignments', f.writing]];

  return (
    <div className="space-y-4">
      <Button type="button" variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="h-4 w-4 mr-1" /> Back</Button>
      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-l-4 border-teal-600 p-4">
          <div className="min-w-0 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">{bid.submission_type ?? 'Opportunity'}{bid.category ? ` · ${bid.category}` : ''}</p>
            <h2 className="text-xl font-bold text-[#0F2041] dark:text-foreground">BD {bid.bd_no} · {bid.title}</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge className="bg-[#1D3461] text-white hover:bg-[#1D3461]">{statusLabel(bid)}</Badge>
              {bid.partner_review && <Badge variant="outline">Partner review</Badge>}
              {bid.score !== null && <Badge variant="outline">Score {bid.score} · {bid.rag?.toUpperCase()} · {bid.approvals_needed} approval(s)</Badge>}
              {bid.version > 1 && <Badge variant="outline">Version {bid.version}</Badge>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {editable && <Button type="button" variant="outline" onClick={onEdit}><Pencil className="h-4 w-4 mr-1" /> Edit</Button>}
            {editable && <ActionButton disabled={busy || !data.saved} onClick={submit}><Send className="h-4 w-4 mr-1" /> Send for Go/No-Go</ActionButton>}
            {access.admin && bid.status === 'no_go' && <Button type="button" variant="outline" disabled={busy} onClick={() => confirm('Reopen this No-Go?') && void run(db.rpc('bd_reopen', { p_id: bid.id }), 'Reopened')}>Reopen</Button>}
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-px border-t bg-border lg:grid-cols-4">
          {facts.map(([label, value, note]) => (
            <div key={label} className="bg-slate-50 px-4 py-2.5 dark:bg-muted">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
              <dd className="truncate text-sm font-semibold text-[#0F2041] dark:text-foreground">{value || '—'}</dd>
              {note && <dd className="text-[11px] text-muted-foreground">{note}</dd>}
            </div>
          ))}
        </dl>
      </div>
      {editable && !data.saved && <p className="text-xs text-destructive">An administrator must save the BD settings before bids can be sent.</p>}

      {slot && (
        <Block title={`Your decision (${SLOTS[slot]})`} icon={Gavel}>
          {bid.status === 'hold' && <p className="text-amber-700">The approvers disagree. Record what was agreed after the call.</p>}
          <div className="flex flex-wrap gap-2">
            {Object.entries(DECISIONS).map(([k, l]) => <Button key={k} type="button" size="sm" variant={decision === k ? 'default' : 'outline'} onClick={() => setDecision(k)}>{l}</Button>)}
          </div>
          <Textarea aria-label="Comment" placeholder={decision === 'go' && bid.status !== 'hold' ? 'Comment (optional)' : 'Comment (required)'} value={comment} onChange={e => setComment(e.target.value)} />
          {decision === 'conditional_go' && <Textarea aria-label="Conditions" placeholder="Conditions, one per line" value={conditions} onChange={e => setConditions(e.target.value)} />}
          <ActionButton disabled={busy} onClick={decide}>Record decision</ActionButton>
        </Block>
      )}

      {decisions.length > 0 && (
        <Block title={`Decisions · ${goLabel(bid)}`} icon={Gavel}>
          {decisions.map(d => (
            <p key={`${d.version}-${d.slot}`}>
              <b>{DECISIONS[d.decision]}</b> · {who(d.approver_id)} ({SLOTS[d.slot]}), version {d.version}, {new Date(d.decided_at).toLocaleString()}
              {d.comment && <span className="block text-muted-foreground">{d.comment}</span>}
              {d.conditions?.map(c => <span key={c.text} className="block">• {c.text}</span>)}
            </p>
          ))}
        </Block>
      )}

      <CrmPanel bid={bid} canEdit={access.edit} reload={reload} />

      <Delivery bid={bid} data={data} access={access} busy={busy} run={run} open={open} reload={reload} />

      <Block title="Opportunity details" subtitle="Client, scope, dates and value" icon={ClipboardList}>
        <dl className="grid overflow-hidden rounded-lg border sm:grid-cols-2 lg:grid-cols-3">
          {info.map(([l, v]) => (
            <div key={l} className="-mb-px -mr-px border-b border-r px-3 py-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{l}</dt>
              <dd className={v ? 'font-medium' : 'text-muted-foreground'}>{v ? String(v) : '—'}</dd>
            </div>
          ))}
        </dl>
        {([['About', f.about], ['Purpose', f.purpose], ['Rationale', f.rationale], ['Scope of work', f.sow]] as const).filter(([, v]) => v).map(([l, v]) => (
          <div key={l} className="rounded-lg border-l-4 border-teal-600 bg-muted/40 px-3 py-2"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{l}</p><p className="whitespace-pre-wrap">{v}</p></div>
        ))}
      </Block>

      <Block title="Selection checks" subtitle="Answers used for the Go/No-Go score" icon={Target}>
        <ul className="divide-y overflow-hidden rounded-lg border">
          {bid.criteria.map((c, i) => (
            <li key={i} className="flex items-center gap-3 px-3 py-2">
              <span className={`w-10 shrink-0 rounded-md py-0.5 text-center text-xs font-bold ${c.answer === null ? 'bg-muted text-muted-foreground' : c.answer ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{c.answer === null ? '—' : c.answer ? 'Yes' : 'No'}</span>
              <span className="min-w-0 flex-1">{c.label}{c.note && <span className="block text-xs text-muted-foreground">{c.note}</span>}</span>
              <span className="shrink-0 text-xs font-semibold text-muted-foreground">Weight {c.weight}</span>
            </li>
          ))}
        </ul>
        {defaultScore !== null && bid.score !== null && defaultScore !== bid.score && <p>Score with the default weights: {defaultScore} (with this bid's weights: {bid.score})</p>}
        {bid.weights_reason && <p className="text-muted-foreground">Checks changed from the default: {bid.weights_reason}</p>}
        {[bid.new_client && 'New client', bid.new_geography && 'New country or area', bid.new_consortium && 'New consortium partner', bid.above_threshold && 'Above budget threshold', bid.require_two && `Two approvals requested: ${bid.require_two_reason}`].filter(Boolean).map(t => <p key={String(t)}>• {t}</p>)}
      </Block>

      {tables.some(([, rows]) => rows?.length) && (
        <Block title="Team and delivery" subtitle="Experts, roles, deliverables and partners" icon={Users}>
          {tables.filter(([, rows]) => rows?.length).map(([title, rows]) => {
            const columns = [...new Set(rows!.flatMap(r => Object.keys(r).filter(k => k !== 'expert_id' && r[k])))];
            return (
              <div key={title} className="space-y-1">
                <p className="font-semibold text-[#0F2041] dark:text-foreground">{title}</p>
                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-100 text-left text-[11px] uppercase tracking-wide text-[#0F2041] dark:bg-muted dark:text-foreground">
                      <tr>{columns.map(c => <th key={c} className="px-3 py-1.5">{COLUMN_LABELS[c] ?? c}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y">{rows!.map((r, i) => <tr key={i}>{columns.map(c => <td key={c} className="px-3 py-1.5 align-top">{r[c] || '—'}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </Block>
      )}

      {access.edit && ['preparation', 'won'].includes(bid.status) && <UpdateDelivery bid={bid} data={data} reload={reload} />}

      {!data.tasks.some(t => t.bid_id === bid.id) && (
        <Block title="Suggested task dates" subtitle="Worked back from the deadline" icon={CalendarDays}>
          {bid.tasks.length === 0 && <p className="text-muted-foreground">No dates yet.</p>}
          {bid.tasks.map((t, i) => <p key={i}>{t.due} · {t.name} · <span className="text-muted-foreground">{ownerLabel(t.owner)}: {data.members.filter(m => m.role === (t.owner as BdRole)).map(m => who(m.user_id)).join(', ') || 'not chosen'}</span></p>)}
          {bid.weekend_working && <p className="text-amber-700">Weekend working (online) is on.</p>}
        </Block>
      )}

      <Block title="Documents and files" subtitle="Notice, ToR and submission documents" icon={Paperclip}><Attachments bidId={bid.id} category={bid.category} submissionType={bid.submission_type} editable={editable} canAdd={access.edit && !!['preparation', 'quality_check', 'final_signoff', 'submitted'].includes(bid.status)} /></Block>

      <Block title="Challenges and next steps" subtitle="Current issues and what happens next" icon={MessageSquare}>
        {access.edit ? (
          <>
            <Textarea aria-label="Challenges and next steps" value={next} onChange={e => setNext(e.target.value)} />
            <ActionButton size="sm" variant="outline" disabled={busy || next === (bid.next_steps ?? '')} onClick={() => run(db.rpc('bd_set_next_steps', { p_id: bid.id, p_text: next }), 'Saved')}>Save</ActionButton>
          </>
        ) : <p className="whitespace-pre-wrap">{bid.next_steps || '—'}</p>}
      </Block>

      <Block title="Activity history" subtitle="Who did what, and when" icon={History}>
        {!activity && <LineSkeleton />}
        {activity && (
          <ol className="ml-1.5 space-y-3 border-l-2 border-slate-200 dark:border-border">
            {activity.map(a => (
              <li key={a.id} className="relative pl-4">
                <span className="absolute -left-[5px] top-1.5 h-2 w-2 rounded-full bg-teal-600" />
                <p className="text-sm font-medium">{a.action}{a.detail ? ` · ${a.detail}` : ''}</p>
                <p className="text-xs text-muted-foreground">{who(a.actor)} · {new Date(a.at).toLocaleString()}</p>
              </li>
            ))}
          </ol>
        )}
      </Block>
    </div>
  );
}
