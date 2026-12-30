-- BD Pipeline: each section in a bid's writing plan becomes a task for the named person at Go.
-- Run after 20270103_bd_plan_gaps.sql. Safe to run more than once.
-- The role tasks and the approval steps do not change.

alter table public.bd_tasks
  add column if not exists assignee uuid references auth.users(id) on delete set null;
create index if not exists bd_tasks_assignee_idx on public.bd_tasks (assignee) where assignee is not null;

-- One task per writing-plan row. A name that matches exactly one active account is assigned to that
-- person; any other name (for example an outside expert) stays with the BD lead.
create or replace function public.bd_create_writing_tasks(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  b bd_bids; w record; v_ids uuid[]; v_due date;
begin
  select * into b from bd_bids where id = p_id;
  if exists (select 1 from bd_tasks where bid_id = p_id and name like 'Writing: %') then return; end if;
  for w in
    select trim(coalesce(x.value->>'name', '')) as person, trim(coalesce(x.value->>'section', '')) as section,
           coalesce(x.value->>'deadline', '') as due, x.ordinality as n
      from jsonb_array_elements(coalesce(b.form->'writing', '[]'::jsonb)) with ordinality x
     order by x.ordinality
  loop
    continue when w.person = '' and w.section = '';
    select array_agg(p.id) into v_ids from profiles p
     where w.person <> ''
       and lower(w.person) in (lower(trim(coalesce(p.full_name, ''))), lower(trim(coalesce(p.email, ''))))
       and coalesce(p.status, '') not in ('rejected','inactive','suspended','deactivated','disabled')
       and exists (select 1 from auth.users u where u.id = p.id);
    -- No date given: five days before the deadline. Never in the past or after the deadline.
    v_due := case when w.due ~ '^\d{4}-\d{2}-\d{2}$' then w.due::date else b.deadline::date - 5 end;
    v_due := greatest(current_date, least(v_due, b.deadline::date));
    insert into bd_tasks (bid_id, name, owner, assignee, due, position, kind)
    values (p_id,
            'Writing: ' || coalesce(nullif(w.section, ''), 'section not named')
              || case when coalesce(array_length(v_ids, 1), 0) <> 1 and w.person <> '' then ' (' || w.person || ')' else '' end,
            'bd_lead', case when array_length(v_ids, 1) = 1 then v_ids[1] end, v_due, 40 + w.n::int, 'work');
  end loop;
end;
$$;
revoke all on function public.bd_create_writing_tasks(uuid) from public, anon, authenticated;

create or replace function public.bd_create_tasks(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  b bd_bids; cfg jsonb; v_end date; v_count int; v_late boolean;
begin
  select * into b from bd_bids where id = p_id;
  select config into cfg from bd_settings where id = 1;
  if not exists (select 1 from bd_tasks where bid_id = p_id and kind <> 'condition') then
    insert into bd_tasks (bid_id, name, owner, due, position, kind)
    select p_id, t.value->>'name', t.value->>'owner', nullif(t.value->>'due', '')::date, t.ordinality::int,
           case when t.value->>'owner' = 'final_signer' then 'signoff'
                when t.value->>'name' ilike 'submission%' then 'submission'
                when t.value->>'name' ilike '%quality check%' then 'qa'
                else 'work' end
      from jsonb_array_elements(b.tasks) with ordinality t;
    -- Short bid: if a date has already passed at Go, spread the tasks up to two days before the deadline.
    v_end := greatest(current_date, b.deadline::date - 2);
    select count(*), bool_or(due < current_date) into v_count, v_late from bd_tasks where bid_id = p_id and kind <> 'condition';
    if v_late then
      update bd_tasks x set due = (
        select d::date from generate_series(
            (current_date + floor((r.n - 1) * (v_end - current_date)::numeric / greatest(v_count - 1, 1))::int)::timestamp,
            current_date::timestamp, interval '-1 day') d
         where b.weekend_working or (
               not coalesce(cfg->'calendar'->'weekend', '[6,0]'::jsonb) @> to_jsonb(extract(dow from d)::int)
           and not coalesce(cfg->'calendar'->'holidays', '[]'::jsonb) ? to_char(d, 'YYYY-MM-DD'))
         order by d desc limit 1)
      from (select id, row_number() over (order by position) as n from bd_tasks where bid_id = p_id and kind <> 'condition') r
      where x.id = r.id;
      update bd_tasks set due = current_date where bid_id = p_id and due is null and kind <> 'condition';
      insert into bd_activity (bid_id, action) values (p_id, 'Short bid: task dates spread from the Go date');
    end if;
    perform public.bd_create_writing_tasks(p_id);
  end if;
  delete from bd_tasks where bid_id = p_id and kind = 'condition' and done_at is null;
  insert into bd_tasks (bid_id, name, owner, due, position, kind)
  select p_id, c->>'text', 'bd_lead', greatest(current_date, b.deadline::date - 3), 100, 'condition'
    from jsonb_array_elements(b.conditions) c;
end;
$$;
revoke all on function public.bd_create_tasks(uuid) from public, anon, authenticated;

-- The BD lead changes who a writing task belongs to. Empty means the role.
create or replace function public.bd_task_assign(p_task uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t bd_tasks; b bd_bids;
begin
  select * into t from bd_tasks where id = p_task;
  if not found then raise exception 'Task not found'; end if;
  b := bd_lock(t.bid_id, array['preparation','quality_check','final_signoff','submitted'],
               public.bd_has_role(array['bd_lead']) or public.bd_is_admin(), 'the BD lead or an administrator');
  update bd_tasks set assignee = p_user where id = p_task;
  perform bd_log(b.id, 'Task person changed', t.name);
end;
$$;
revoke all on function public.bd_task_assign(uuid, uuid) from public, anon;
grant execute on function public.bd_task_assign(uuid, uuid) to authenticated;

create or replace function public.bd_task_done(p_task uuid, p_done boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t bd_tasks; b bd_bids;
begin
  select * into t from bd_tasks where id = p_task;
  if not found then raise exception 'Task not found'; end if;
  b := bd_lock(t.bid_id, case when t.kind = 'clarification' then array['submitted'] else array['preparation','quality_check','final_signoff'] end,
               public.bd_has_role(case when t.assignee is null then array['bd_lead', t.owner] else array['bd_lead'] end)
                 or coalesce(t.assignee = auth.uid(), false) or public.bd_is_admin(), 'the task owner or BD lead');
  if t.kind in ('qa','signoff','submission') then raise exception 'This step is completed by its own button'; end if;
  if b.signed_off_at is not null and t.kind <> 'clarification' then raise exception 'The bid is already signed off'; end if;
  update bd_tasks set done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end,
         note = coalesce(p_note, note) where id = p_task;
  -- Reopening work sends the bid back to preparation
  if not p_done and t.kind = 'work' and b.status <> 'preparation' then
    update bd_tasks set done_at = null, done_by = null where bid_id = b.id and kind = 'qa';
    update bd_bids set status = 'preparation' where id = b.id;
  end if;
  perform bd_log(b.id, case when p_done then 'Task done' else 'Task reopened' end, t.name);
end;
$$;

create or replace function public.bd_can_see_bid(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_is_admin()
      or public.bd_has_role(array['bd_lead','bd_member','approver_single','approver_single_backup','approver_business',
           'approver_business_backup','approver_executive','approver_executive_backup','final_signer'])
      or exists (select 1 from bd_tasks t join bd_role_members m on m.role = t.owner and m.user_id = auth.uid()
                  where t.bid_id = p_id)
      or exists (select 1 from bd_tasks t where t.bid_id = p_id and t.assignee = auth.uid());
$$;

-- A writer who is on no BD role can open the BD Pipeline and sees only the bids they write for.
create or replace function public.bd_is_writer()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from bd_tasks where assignee = auth.uid());
$$;
revoke all on function public.bd_is_writer() from public, anon;
grant execute on function public.bd_is_writer() to authenticated;

drop policy if exists bd_settings_read on public.bd_settings;
create policy bd_settings_read on public.bd_settings for select to authenticated using (public.bd_can_view() or public.bd_is_writer());
drop policy if exists bd_role_members_read on public.bd_role_members;
create policy bd_role_members_read on public.bd_role_members for select to authenticated using (public.bd_can_view() or public.bd_is_writer());

create or replace function public.bd_my_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'admin', public.bd_is_admin(),
    'edit', public.bd_can_edit(),
    'view', public.bd_can_view() or public.bd_is_writer(),
    'user', auth.uid(),
    'roles', coalesce((select jsonb_agg(role) from bd_role_members where user_id = auth.uid()), '[]'::jsonb));
$$;

-- Reminders go to the named person instead of the whole role.
create or replace function public.bd_due_reminders(p_now timestamptz)
returns table (key text, recipients uuid[], title text, message text, bid_id uuid, marks text[])
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  cfg jsonb;
  v_local timestamp := (p_now at time zone 'UTC') + interval '2 hours';  -- Sudan time
  v_today date := ((p_now at time zone 'UTC') + interval '2 hours')::date;
  v_holiday boolean;
begin
  select config into cfg from bd_settings where id = 1;
  if cfg is null then return; end if;

  -- 1. Approvers: a reminder half way through the response time, then the backup.
  return query
  with pending as (
    select b.*, s.slot,
           public.bd_working_hours(b.submitted_at, p_now, cfg, b.weekend_working) as hours,
           coalesce((cfg->'approvals'->>case when b.deadline::date - b.submitted_at::date <= coalesce((cfg->'approvals'->>'short_deadline_days')::int, 14)
                      then 'short_response_hours' else 'response_hours' end)::int, 48) as allowed
      from bd_bids b
      cross join lateral unnest(case when b.approvals_needed = 2 then array['business','executive'] else array['single'] end) s(slot)
     where b.status = 'smt_review'
       and not exists (select 1 from bd_decisions d where d.bid_id = b.id and d.version = b.version and d.slot = s.slot)
  ), due as (
    select p.*, case when p.hours >= p.allowed then 'backup' when p.hours * 2 >= p.allowed then 'remind' end as step from pending p
  )
  select concat_ws('|', 'approval', d.id, d.version, d.slot, d.step),
         array(select m.user_id from bd_role_members m
                where m.role = 'approver_' || d.slot || case when d.step = 'backup' then '_backup' else '' end
                  and m.user_id is distinct from d.submitted_by and m.user_id is distinct from d.created_by),
         case when d.step = 'backup' then 'BD bid needs a backup decision' else 'Reminder: BD bid waiting for your decision' end,
         format('BD %s %s: waiting %s working hours for Go / No-Go.', d.bd_no, d.title, d.hours),
         d.id, null::text[]
    from due d where d.step is not null;

  -- 2. Deadline passed without submission: tell the BD lead once.
  return query
  select concat_ws('|', 'missed', b.id, extract(epoch from b.deadline)::bigint),
         array(select user_id from bd_role_members where role = 'bd_lead'),
         'BD deadline missed',
         format('BD %s %s: the deadline has passed. Record "Deadline missed" with a reason, or change the deadline.', b.bd_no, b.title),
         b.id, null::text[]
    from bd_bids b
   where b.status in ('draft','returned','smt_review','hold','preparation','quality_check','final_signoff') and b.deadline < p_now;

  -- 3. One daily summary per person, from 07:00, for tasks due in 7 days, in 2 days or overdue.
  if extract(hour from v_local) < 7 then return; end if;
  v_holiday := coalesce(cfg->'calendar'->'weekend', '[6,0]'::jsonb) @> to_jsonb(extract(dow from v_today)::int)
            or coalesce(cfg->'calendar'->'holidays', '[]'::jsonb) ? to_char(v_today, 'YYYY-MM-DD');
  return query
  with open_tasks as (
    select t.id, t.name, t.owner, t.assignee, t.due, b.bd_no, b.title, b.priority, b.weekend_working
      from bd_tasks t join bd_bids b on b.id = t.bid_id
     where t.done_at is null and t.due is not null and t.due <= v_today + 7
       and (b.status in ('preparation','quality_check','final_signoff') or (b.status = 'submitted' and t.kind = 'clarification'))
       and (not v_holiday or b.weekend_working)
  ), mine as (
    select m.user_id, t.* from open_tasks t join bd_role_members m on m.role = t.owner where t.assignee is null
    union
    select t.assignee, t.* from open_tasks t where t.assignee is not null
    union
    -- Escalation: the BD lead also sees everyone's overdue tasks
    select m.user_id, t.* from open_tasks t join bd_role_members m on m.role = 'bd_lead' where t.due < v_today
  ), wanted as (
    select x.*, concat_ws('|', 'week', x.id, x.due, x.user_id) as week_key from mine x
  ), included as (
    select w.* from wanted w
     where w.due <= v_today + 2 or w.priority = 'High'
        or not exists (select 1 from bd_reminder_log l where l.key = w.week_key)
  )
  select concat_ws('|', 'daily', v_today, i.user_id),
         array[i.user_id],
         format('BD tasks: %s to follow up', count(*)),
         string_agg(format('%s: %s (BD %s %s, %s)', case when i.due < v_today then 'Overdue' when i.due = v_today then 'Due today' else 'Due soon' end,
                    i.name, i.bd_no, i.title, to_char(i.due, 'DD Mon')), '; ' order by i.due, i.bd_no),
         null::uuid,
         array_agg(i.week_key) filter (where i.due > v_today + 2)
    from included i group by i.user_id;
end;
$$;
revoke all on function public.bd_due_reminders(timestamptz) from public, anon, authenticated;

-- Bids already being prepared get their writing tasks now.
do $$ declare r record; begin
  for r in select id from public.bd_bids where status = 'preparation' loop
    perform public.bd_create_writing_tasks(r.id);
  end loop;
end $$;

notify pgrst, 'reload schema';

-- Result to send back.
select count(*) filter (where assignee is not null) as writing_tasks_with_a_person,
       count(*) filter (where name like 'Writing: %') as writing_tasks
  from public.bd_tasks;
