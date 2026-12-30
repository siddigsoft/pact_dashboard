-- BD Pipeline: drafts with version history, progress notes, status and review on each writing task.
-- Run after 20270104_bd_writing_tasks.sql. Safe to run more than once.

do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bd_tasks' and column_name = 'assignee') then
    raise exception 'Run 20270104_bd_writing_tasks.sql first';
  end if;
end $$;

-- Empty means not started (or in progress once something is added); done tasks have done_at.
alter table public.bd_tasks add column if not exists stage text check (stage in ('in_progress','review','changes'));

-- Everything that happens on a section. Rows are only added, never edited or removed.
create table if not exists public.bd_task_entries (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.bd_tasks(id) on delete cascade,
  bid_id uuid not null references public.bd_bids(id) on delete cascade,
  kind text not null check (kind in ('file','note','submitted','changes','approved')),
  version int,
  path text unique,
  file_name text,
  note text,
  actor uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists bd_task_entries_task_idx on public.bd_task_entries (task_id, id);
alter table public.bd_task_entries enable row level security;
revoke all on public.bd_task_entries from anon, authenticated;
grant select on public.bd_task_entries to authenticated;
drop policy if exists bd_task_entries_read on public.bd_task_entries;
create policy bd_task_entries_read on public.bd_task_entries for select to authenticated using (public.bd_can_see_bid(bid_id));

-- The named person (or, with no person, the role), the BD lead and administrators work on a section.
create or replace function public.bd_can_work_task(p_task uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from bd_tasks t where t.id = p_task and t.name like 'Writing: %' and (
    coalesce(t.assignee = auth.uid(), false)
    or (t.assignee is null and public.bd_has_role(array[t.owner]))
    or public.bd_has_role(array['bd_lead']) or public.bd_is_admin()));
$$;

-- Files live at <bid id>/tasks/<task id>/<file>, in the same private storage as other bid files.
create or replace function public.bd_can_add_task_file(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from bd_tasks t join bd_bids b on b.id = t.bid_id
                  where split_part(p_name, '/', 2) = 'tasks' and t.id::text = split_part(p_name, '/', 3)
                    and b.id::text = split_part(p_name, '/', 1) and t.done_at is null
                    and b.status = 'preparation' and public.bd_can_work_task(t.id));
$$;
revoke all on function public.bd_can_work_task(uuid), public.bd_can_add_task_file(text) from public, anon;
grant execute on function public.bd_can_work_task(uuid), public.bd_can_add_task_file(text) to authenticated;
drop policy if exists bd_task_files_add on storage.objects;
create policy bd_task_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'bd-attachments' and public.bd_can_add_task_file(name));

create or replace function public.bd_can_change_files(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_can_edit() and exists (
    select 1 from bd_bids b where b.id::text = split_part(p_name, '/', 1) and b.status in ('draft','returned'))
    and split_part(p_name, '/', 2) <> 'tasks';  -- section versions are never removed
$$;

-- One function for the four things a person does with a section.
--   file: a new version   note: a progress comment   submit: ready for review
--   approve / changes: the BD lead's review
create or replace function public.bd_section_action(p_task uuid, p_action text, p_note text default null, p_path text default null, p_file_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t bd_tasks; b bd_bids; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_version int; v_reviewer boolean;
begin
  select * into t from bd_tasks where id = p_task;
  if not found or t.name not like 'Writing: %' then raise exception 'Writing task not found'; end if;
  v_reviewer := public.bd_has_role(array['bd_lead']) or public.bd_is_admin();
  b := bd_lock(t.bid_id, case when p_action = 'note' then array['preparation','quality_check','final_signoff'] else array['preparation'] end,
               case when p_action in ('approve','changes') then v_reviewer else public.bd_can_work_task(p_task) end,
               case when p_action in ('approve','changes') then 'the BD lead or an administrator' else 'the named writer or BD lead' end);
  select * into t from bd_tasks where id = p_task for update;
  if p_action <> 'note' and t.done_at is not null then raise exception 'This section is already done. The BD lead can reopen it'; end if;

  if p_action = 'file' then
    if p_path is null or p_path not like b.id || '/tasks/' || t.id || '/%' or coalesce(trim(p_file_name), '') = ''
       or not exists (select 1 from storage.objects o where o.bucket_id = 'bd-attachments' and o.name = p_path) then
      raise exception 'The file was not uploaded';
    end if;
    select coalesce(max(version), 0) + 1 into v_version from bd_task_entries where task_id = p_task;
    insert into bd_task_entries (task_id, bid_id, kind, version, path, file_name, note, actor)
    values (p_task, b.id, 'file', v_version, p_path, p_file_name, v_note, auth.uid());
    update bd_tasks set stage = 'in_progress' where id = p_task;
    perform bd_log(b.id, 'Section draft uploaded', format('%s, v%s', t.name, v_version));
  elsif p_action = 'note' then
    if v_note is null then raise exception 'Write a note first'; end if;
    insert into bd_task_entries (task_id, bid_id, kind, note, actor) values (p_task, b.id, 'note', v_note, auth.uid());
    if t.stage is null and t.done_at is null then update bd_tasks set stage = 'in_progress' where id = p_task; end if;
  elsif p_action = 'submit' then
    if t.stage = 'review' then raise exception 'This section is already waiting for review'; end if;
    if not exists (select 1 from bd_task_entries where task_id = p_task and kind = 'file') then raise exception 'Upload a draft first'; end if;
    insert into bd_task_entries (task_id, bid_id, kind, note, actor) values (p_task, b.id, 'submitted', v_note, auth.uid());
    update bd_tasks set stage = 'review' where id = p_task;
    perform bd_log(b.id, 'Section sent for review', t.name);
  elsif p_action in ('approve','changes') then
    if t.stage is distinct from 'review' then raise exception 'This section is not waiting for review'; end if;
    if p_action = 'changes' and v_note is null then raise exception 'Say what needs to change'; end if;
    insert into bd_task_entries (task_id, bid_id, kind, note, actor)
    values (p_task, b.id, case when p_action = 'approve' then 'approved' else 'changes' end, v_note, auth.uid());
    if p_action = 'approve' then
      update bd_tasks set stage = null, done_at = now(), done_by = auth.uid() where id = p_task;
    else
      update bd_tasks set stage = 'changes' where id = p_task;
    end if;
    perform bd_log(b.id, case when p_action = 'approve' then 'Section approved' else 'Section sent back' end, t.name);
  else
    raise exception 'Unknown action';
  end if;
end;
$$;
revoke all on function public.bd_section_action(uuid, text, text, text, text) from public, anon;
grant execute on function public.bd_section_action(uuid, text, text, text, text) to authenticated;

-- Only the BD lead or an administrator ticks a writing task done.
create or replace function public.bd_task_done(p_task uuid, p_done boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t bd_tasks; b bd_bids;
begin
  select * into t from bd_tasks where id = p_task;
  if not found then raise exception 'Task not found'; end if;
  b := bd_lock(t.bid_id, case when t.kind = 'clarification' then array['submitted'] else array['preparation','quality_check','final_signoff'] end,
               public.bd_has_role(case when t.assignee is null then array['bd_lead', t.owner] else array['bd_lead'] end)
                 or coalesce(t.assignee = auth.uid(), false) or public.bd_is_admin(), 'the task owner or BD lead');
  if p_done and t.name like 'Writing: %' and not (public.bd_has_role(array['bd_lead']) or public.bd_is_admin()) then
    raise exception 'Send the section for review; the BD lead marks it done';
  end if;
  if t.kind in ('qa','signoff','submission') then raise exception 'This step is completed by its own button'; end if;
  if b.signed_off_at is not null and t.kind <> 'clarification' then raise exception 'The bid is already signed off'; end if;
  update bd_tasks set done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end, stage = null,
         note = coalesce(p_note, note) where id = p_task;
  -- Reopening work sends the bid back to preparation
  if not p_done and t.kind = 'work' and b.status <> 'preparation' then
    update bd_tasks set done_at = null, done_by = null where bid_id = b.id and kind = 'qa';
    update bd_bids set status = 'preparation' where id = b.id;
  end if;
  perform bd_log(b.id, case when p_done then 'Task done' else 'Task reopened' end, t.name);
end;
$$;

-- A section waiting for review reminds the BD lead, not the writer.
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
    select t.id, t.name, t.owner, t.assignee, t.stage, t.due, b.bd_no, b.title, b.priority, b.weekend_working
      from bd_tasks t join bd_bids b on b.id = t.bid_id
     where t.done_at is null and t.due is not null and t.due <= v_today + 7
       and (b.status in ('preparation','quality_check','final_signoff') or (b.status = 'submitted' and t.kind = 'clarification'))
       and (not v_holiday or b.weekend_working)
  ), mine as (
    select m.user_id, t.* from open_tasks t join bd_role_members m on m.role = t.owner where t.assignee is null and t.stage is distinct from 'review'
    union
    select t.assignee, t.* from open_tasks t where t.assignee is not null and t.stage is distinct from 'review'
    union
    -- A section waiting for review is the BD lead's to follow up
    select m.user_id, t.* from open_tasks t join bd_role_members m on m.role = 'bd_lead' where t.stage = 'review'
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

notify pgrst, 'reload schema';

-- Result to send back.
select 'BD writing sections are ready' as result;
