import { useEffect, useState } from 'react';
import { Activity, Asterisk, CalendarDays, Gavel, History, List, ListChecks, Lock, Plus, Save, Target, Trash2, UserCheck, Users, X, type LucideIcon } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ActionButton, LoadingBar, Panel, ScreenSkeleton } from '@/components/bd/ui';
import { useToast } from '@/hooks/use-toast';
import { useAuthorization } from '@/hooks/use-authorization';
import {
  BD_ROLES, EXPERT_FIELDS, OPTIONAL_FIELDS, bdConfigErrors, bdPeopleWarnings, criteriaFor, mergeBdConfig, scheduleFor,
  type BdConfig, type BdMember, type BdRole, type BdTemplate,
} from '@/lib/bd/settings';
import { plainError, readAgain } from '@/lib/bd/retry';

interface Person { id: string; name: string; disabled: boolean }
const DISABLED = ['rejected', 'inactive', 'suspended', 'deactivated', 'disabled'];
interface LogRow { id: number; changed_at: string; changed_by: string | null }

// The generated database types do not include the BD tables yet
const db = supabase as any;

const APPROVER_ROLES: BdRole[] = ['approver_single', 'approver_business', 'approver_executive'];
const OWNER_ROLES: BdRole[] = ['owner_technical', 'owner_operations', 'owner_hr', 'owner_ict', 'owner_finance', 'owner_compliance'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm';

function Section({ title, help, icon, children }: { title: string; help?: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <Panel collapsible title={title} icon={icon} body="space-y-3">
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
      {children}
    </Panel>
  );
}

function Num({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="block text-xs font-medium space-y-1">
      {label}
      <Input type="number" min={0} value={value} onChange={e => onChange(Number(e.target.value))} />
    </label>
  );
}

export default function BdPipelineSettings({ onSaved }: { onSaved?: () => void } = {}) {
  const { toast } = useToast();
  const { isSuperAdmin, hasAnyRole } = useAuthorization();
  const isAdmin = isSuperAdmin() || hasAnyRole(['admin', 'Admin']);
  const [config, setConfig] = useState<BdConfig | null>(null);
  const [members, setMembers] = useState<BdMember[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [log, setLog] = useState<LogRow[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [slow, setSlow] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [checksFor, setChecksFor] = useState('');
  const [tasksFor, setTasksFor] = useState('');

  const load = async () => {
    setProblem(null);
    // The change history is only for reading, so the settings do not wait for it
    void readAgain<any>(() => db.from('bd_settings_log').select('id, changed_at, changed_by').order('id', { ascending: false }).limit(10))
      .then(history => { if (!history.error) setLog(history.data ?? []); });
    const [settings, roles, profiles] = await Promise.all([
      () => db.from('bd_settings').select('config, updated_at').eq('id', 1).maybeSingle(),
      () => db.from('bd_role_members').select('role, user_id'),
      () => db.from('profiles').select('id, full_name, email, status').order('full_name'),
    ].map(query => readAgain<any>(query)));
    const error = settings.error ?? roles.error ?? profiles.error;
    if (error) {
      setProblem(/bd_/.test(error.message) && /not find|does not exist|schema cache/i.test(error.message)
        ? 'The database is not ready. Run supabase/migrations/20261230_bd_settings.sql in Supabase, then reload.'
        : plainError(error.message));
      return;
    }
    setConfig(mergeBdConfig(settings.data?.config));
    setUpdatedAt(settings.data?.updated_at ?? null);
    setMembers(roles.data ?? []);
    setPeople((profiles.data ?? []).map((p: any) => ({ id: p.id, name: p.full_name || p.email || p.id, disabled: DISABLED.includes(p.status) })));
    setDirty(false);
  };

  useEffect(() => { if (isAdmin) void load(); }, [isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isAdmin) return <p className="p-6 text-sm">Only administrators can change BD Pipeline settings.</p>;
  if (problem) return (
    <div className="p-6 space-y-3">
      <p className="text-sm text-destructive">{problem}</p>
      <Button type="button" variant="outline" onClick={() => void load()}>Reload</Button>
    </div>
  );
  if (!config) return <ScreenSkeleton shape="form" />;

  const nameOf = (id: string | null) => people.find(p => p.id === id)?.name ?? 'Unknown user';
  const change = (patch: Partial<BdConfig>) => { setConfig({ ...config, ...patch }); setDirty(true); };
  const ids = (role: BdRole) => members.filter(m => m.role === role).map(m => m.user_id);
  const setRole = (role: BdRole, userIds: string[]) => {
    setMembers([...members.filter(m => m.role !== role), ...userIds.map(user_id => ({ role, user_id }))]);
    setDirty(true);
  };
  const errors = bdConfigErrors(config);
  const warnings = [
    ...members.filter(m => people.find(p => p.id === m.user_id)?.disabled ?? !people.some(p => p.id === m.user_id))
      .map(m => `${nameOf(m.user_id)} has a disabled or removed account. Choose a replacement for: ${BD_ROLES[m.role]}. Their open tasks move to the replacement.`),
    ...bdPeopleWarnings(members),
  ];

  const save = async () => {
    setSaving(true);
    const started = performance.now();
    const timer = setTimeout(() => setSlow(true), 4000);
    let result;
    try {
      result = await db.rpc('bd_save_settings', { p_config: config, p_members: members, p_expected: updatedAt });
    } finally {
      clearTimeout(timer);
      setSlow(false);
      setSaving(false);
    }
    const { data, error } = result;
    if (error) {
      toast({ title: 'Settings not saved', description: error.message, variant: 'destructive' });
      return;
    }
    setUpdatedAt(data);
    toast({ title: 'Settings saved', description: `Saved in ${((performance.now() - started) / 1000).toFixed(1)} seconds.`, variant: 'success' });
    void load();
    // The rest of the pipeline (form, Excel template) uses the new settings straight away
    onSaved?.();
  };

  const options = (exclude: string[] = []) =>
    people.filter(p => !exclude.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>);

  const onePerson = (role: BdRole) => (
    <div key={role} className="space-y-1">
      <label className="block text-xs font-medium">
        {BD_ROLES[role]}
        <select className={selectClass} value={ids(role)[0] ?? ''} onChange={e => setRole(role, e.target.value ? [e.target.value] : [])}>
          <option value="">Not chosen</option>
          {options()}
        </select>
      </label>
      {role.startsWith('approver') && ids(role)[0] && (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={config.away.includes(ids(role)[0])}
            onChange={e => change({ away: e.target.checked ? [...config.away, ids(role)[0]] : config.away.filter(x => x !== ids(role)[0]) })}
          />
          Out of office
        </label>
      )}
    </div>
  );

  const manyPeople = (role: BdRole) => (
    <div key={role} className="space-y-1">
      <label className="block text-xs font-medium">
        {BD_ROLES[role]}
        <select className={selectClass} value="" onChange={e => e.target.value && setRole(role, [...ids(role), e.target.value])}>
          <option value="">Add a person…</option>
          {options(ids(role))}
        </select>
      </label>
      <div className="flex flex-wrap gap-1.5">
        {ids(role).map(id => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
            {nameOf(id)}
            <button type="button" aria-label={`Remove ${nameOf(id)}`} onClick={() => setRole(role, ids(role).filter(x => x !== id))}>
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
    </div>
  );

  const { approvals: a, scoring, calendar, health, lists } = config;
  const criteria = criteriaFor(config, checksFor);
  const schedule = scheduleFor(config, tasksFor);
  const setTemplate = (category: string, patch: BdTemplate) => {
    const next = { ...config.templates?.[category], ...patch };
    const templates = { ...config.templates };
    if (next.criteria || next.schedule) templates[category] = next; else delete templates[category];
    change({ templates });
  };
  const setCriteria = (list: typeof criteria) => (checksFor ? setTemplate(checksFor, { criteria: list }) : change({ scoring: { ...scoring, criteria: list } }));
  const setSchedule = (list: typeof schedule) => (tasksFor ? setTemplate(tasksFor, { schedule: list }) : change({ schedule: list }));
  const categoryPicker = (label: string, value: string, set: (v: string) => void, own: boolean, reset: () => void) => (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={label} className={`${selectClass} w-auto`} value={value} onChange={e => set(e.target.value)}>
        <option value="">Default (all categories)</option>
        {lists.categories.filter(Boolean).map(c => <option key={c}>{c}</option>)}
      </select>
      {value && (own
        ? <Button type="button" size="sm" variant="ghost" onClick={reset}>Use the default again</Button>
        : <span className="text-xs text-muted-foreground">Uses the default until you change something here.</span>)}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 shadow-sm">
        <div>
          <h2 className="text-sm font-bold text-[#0F2041] dark:text-foreground">BD Pipeline settings</h2>
          <p className="text-xs text-muted-foreground">
            {saving ? (slow ? 'Still saving. The connection is slow, please keep this page open.' : 'Saving your settings…')
              : dirty ? 'You have unsaved changes.'
              : updatedAt ? `Saved ${new Date(updatedAt).toLocaleString()}. Changes apply to new decisions and tasks.` : 'Nothing saved yet. The approved defaults are filled in.'}
          </p>
        </div>
        <ActionButton size="sm" loading={saving} onClick={save} disabled={errors.length > 0 || (!dirty && !!updatedAt)}>
          {!saving && <Save className="h-4 w-4 mr-1" />}{saving ? 'Saving…' : 'Save settings'}
        </ActionButton>
      </div>

      <LoadingBar active={saving} />

      {errors.map(e => <p key={e} className="text-sm text-destructive">{e}</p>)}
      {warnings.length > 0 && (
        <ul className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs list-disc pl-7">
          {warnings.map(w => <li key={w}>{w}</li>)}
        </ul>
      )}

      <Section title="Approvers" icon={UserCheck} help="One approval for Green, familiar bids. Two for large, new, Amber or Red bids. Nobody approves their own bid.">
        <div className="grid gap-3 sm:grid-cols-2">
          {APPROVER_ROLES.flatMap(r => [onePerson(r), onePerson(`${r}_backup` as BdRole)])}
          {onePerson('final_signer')}
        </div>
      </Section>

      <Section title="BD team and task owners" icon={Users}>
        <div className="grid gap-3 sm:grid-cols-2">
          {onePerson('bd_lead')}
          {manyPeople('bd_member')}
          {OWNER_ROLES.map(manyPeople)}
        </div>
      </Section>

      <Section title="BD Pipeline only" icon={Lock}
        help="These people see the BD Pipeline page and nothing else: no menu and no other pages. Give each of them a role above, or they will not see any bids. Administrators are never limited. This limits screens, not what an account can read from the database.">
        <select aria-label="Add a person to BD Pipeline only" className={`${selectClass} sm:w-80`} value=""
          onChange={e => e.target.value && change({ only_users: [...config.only_users, e.target.value] })}>
          <option value="">Add a person…</option>
          {options(config.only_users)}
        </select>
        <div className="flex flex-wrap gap-1.5">
          {config.only_users.map(id => (
            <span key={id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
              {nameOf(id)}{!members.some(m => m.user_id === id) && <span className="text-amber-700">(no BD role)</span>}
              <button type="button" aria-label={`Remove ${nameOf(id)} from BD Pipeline only`} onClick={() => change({ only_users: config.only_users.filter(x => x !== id) })}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Sign-in link: <span className="select-all font-medium">{`${window.location.origin}/auth?redirect=%2Fbd-pipeline`}</span></p>
      </Section>

      <Section title="Approval rules" icon={Gavel} help="Leave the budget empty if budget should not require a second approval.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Num label="Response time (hours)" value={a.response_hours} onChange={n => change({ approvals: { ...a, response_hours: n } })} />
          <Num label="Response, short deadline (hours)" value={a.short_response_hours} onChange={n => change({ approvals: { ...a, short_response_hours: n } })} />
          <Num label="Short deadline (days or fewer)" value={a.short_deadline_days} onChange={n => change({ approvals: { ...a, short_deadline_days: n } })} />
          <label className="block text-xs font-medium space-y-1">
            Budget needing two approvals
            <Input type="number" min={0} placeholder="Optional" value={a.budget_threshold ?? ''}
              onChange={e => change({ approvals: { ...a, budget_threshold: e.target.value === '' ? null : Number(e.target.value) } })} />
          </label>
          <label className="block text-xs font-medium space-y-1">
            Currency
            <Input value={a.currency} maxLength={3} onChange={e => change({ approvals: { ...a, currency: e.target.value.toUpperCase() } })} />
          </label>
        </div>
      </Section>

      <Section title="Default selection checks and score" icon={Target} help="The starting template, for all bids or one category. Weights must add up to 100.">
        {categoryPicker('Checks for category', checksFor, setChecksFor, !!config.templates?.[checksFor]?.criteria, () => setTemplate(checksFor, { criteria: undefined }))}
        {criteria.map((c, i) => {
          const set = (patch: Partial<typeof c>) =>
            setCriteria(criteria.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          return (
            <div key={i} className="flex gap-2">
              <Input aria-label="Check question" value={c.label} onChange={e => set({ label: e.target.value })} />
              <Input aria-label="Weight" type="number" min={0} className="w-24" value={c.weight} onChange={e => set({ weight: Number(e.target.value) })} />
              <Button type="button" variant="ghost" size="icon" aria-label="Remove check"
                onClick={() => setCriteria(criteria.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm"
          onClick={() => setCriteria([...criteria, { label: '', weight: 0 }])}>
          <Plus className="h-4 w-4 mr-1" /> Add check
        </Button>
        <div className="grid gap-3 sm:grid-cols-2">
          <Num label="Green from (score)" value={scoring.green} onChange={n => change({ scoring: { ...scoring, green: n } })} />
          <Num label="Amber from (score); below is Red" value={scoring.amber} onChange={n => change({ scoring: { ...scoring, amber: n } })} />
        </div>
      </Section>

      <Section title="Calendar" icon={CalendarDays}>
        <div className="flex flex-wrap gap-3 text-sm">
          <span className="text-xs font-medium">Weekend days:</span>
          {DAYS.map((day, i) => (
            <label key={day} className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={calendar.weekend.includes(i)}
                onChange={e => change({ calendar: { ...calendar, weekend: e.target.checked ? [...calendar.weekend, i] : calendar.weekend.filter(d => d !== i) } })} />
              {day}
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium space-y-1">
            Add a holiday
            <Input type="date" value="" onChange={e => e.target.value && !calendar.holidays.includes(e.target.value)
              && change({ calendar: { ...calendar, holidays: [...calendar.holidays, e.target.value].sort() } })} />
          </label>
          <Num label="Suggest weekend work when days left are at most" value={calendar.weekend_work_days}
            onChange={n => change({ calendar: { ...calendar, weekend_work_days: n } })} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {calendar.holidays.map(h => (
            <span key={h} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
              {h}
              <button type="button" aria-label={`Remove ${h}`} onClick={() => change({ calendar: { ...calendar, holidays: calendar.holidays.filter(x => x !== h) } })}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      </Section>

      <Section title="Default task schedule" icon={ListChecks} help="Days before the donor deadline, for all bids or one category.">
        {categoryPicker('Tasks for category', tasksFor, setTasksFor, !!config.templates?.[tasksFor]?.schedule, () => setTemplate(tasksFor, { schedule: undefined }))}
        {schedule.map((t, i) => {
          const set = (patch: Partial<typeof t>) => setSchedule(schedule.map((x, j) => (j === i ? { ...x, ...patch } : x)));
          return (
            <div key={i} className="flex flex-wrap sm:flex-nowrap gap-2">
              <Input aria-label="Task name" value={t.name} onChange={e => set({ name: e.target.value })} />
              <select aria-label="Task owner" className={`${selectClass} sm:w-64`} value={t.owner} onChange={e => set({ owner: e.target.value as BdRole })}>
                {(Object.keys(BD_ROLES) as BdRole[]).map(r => <option key={r} value={r}>{BD_ROLES[r]}</option>)}
              </select>
              <Input aria-label="Days before deadline" type="number" min={0} className="w-20" value={t.days_before} onChange={e => set({ days_before: Number(e.target.value) })} />
              <Button type="button" variant="ghost" size="icon" aria-label="Remove task" onClick={() => setSchedule(schedule.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" onClick={() => setSchedule([...schedule, { name: '', owner: 'bd_lead', days_before: 2 }])}>
          <Plus className="h-4 w-4 mr-1" /> Add task
        </Button>
      </Section>

      <Section title="Dashboard health" icon={Activity}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Num label="Red: days left at most" value={health.red_days} onChange={n => change({ health: { ...health, red_days: n } })} />
          <Num label="Amber: days left at most" value={health.amber_days} onChange={n => change({ health: { ...health, amber_days: n } })} />
          <Num label="Amber: task due within (days)" value={health.amber_task_days} onChange={n => change({ health: { ...health, amber_task_days: n } })} />
        </div>
      </Section>

      <Section title="Lists" icon={List} help="One item per line.">
        <div className="grid gap-3 sm:grid-cols-3">
          {([['categories', 'Categories'], ['priorities', 'Priorities'], ['referrals', 'Referral sources'], ['countries', 'Countries'], ['sectors', 'Sectors'],
            ['client_types', 'Client types'], ['assignment_types', 'Assignment types'], ['durations', 'Durations'], ['languages', 'Proposal languages'],
            ['channels', 'Submission channels'], ['positions', 'Expert positions and roles'], ['expert_sectors', 'Professional sectors (experts)']] as const).map(([key, label]) => (
            <label key={key} className="block text-xs font-medium space-y-1">
              {label}
              <Textarea rows={8} value={lists[key].join('\n')}
                onChange={e => change({ lists: { ...lists, [key]: e.target.value.split('\n') } })}
                onBlur={() => change({ lists: { ...lists, [key]: lists[key].map(x => x.trim()).filter(Boolean) } })} />
            </label>
          ))}
        </div>
      </Section>

      <Section title="Required fields" icon={Asterisk}
        help="Project name, client, category, deadline and the selection checks are always required. Tick any other field that must also be filled before a bid is sent for Go/No-Go. Drafts can still be saved.">
        <div className="grid gap-2 sm:grid-cols-3">
          {OPTIONAL_FIELDS.map(([id, label]) => (
            <label key={id} className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={config.required.includes(id)}
                onChange={e => change({ required: e.target.checked ? [...config.required, id] : config.required.filter(x => x !== id) })} />
              {label}
            </label>
          ))}
        </div>
      </Section>

      <Section title="Required expert fields" icon={Asterisk}
        help="Full name is always required. Tick any other field that must be filled before an expert can be saved. These are also marked * in the expert Excel template.">
        <div className="grid gap-2 sm:grid-cols-3">
          {EXPERT_FIELDS.map(([id, label]) => (
            <label key={id} className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={config.expert_required.includes(id)}
                onChange={e => change({ expert_required: e.target.checked ? [...config.expert_required, id] : config.expert_required.filter(x => x !== id) })} />
              {label}
            </label>
          ))}
        </div>
      </Section>

      <Section title="Recent changes" icon={History}>
        {log.length === 0 ? <p className="text-xs text-muted-foreground">No changes saved yet.</p> : (
          <ul className="text-xs space-y-1">
            {log.map(row => <li key={row.id}>{new Date(row.changed_at).toLocaleString()} · {nameOf(row.changed_by)}</li>)}
          </ul>
        )}
      </Section>
    </div>
  );
}
