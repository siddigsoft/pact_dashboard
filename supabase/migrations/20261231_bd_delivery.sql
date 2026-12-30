-- BD Pipeline stage 4: tasks, quality check, final sign-off, submission and results.
-- Run after 20261231_bd_bids.sql. Safe to run more than once.

alter table public.bd_bids
  add column if not exists signed_off_at timestamptz,
  add column if not exists signed_off_by uuid references auth.users(id) on delete set null,
  add column if not exists client_submitted_at timestamptz,
  add column if not exists submission_method text,
  add column if not exists submission_proof text,
  add column if not exists outcome_reason text,
  add column if not exists lessons text,
  add column if not exists partner_review boolean not null default false,
  add column if not exists parent_id uuid references public.bd_bids(id) on delete set null;

create table if not exists public.bd_tasks (
  id uuid primary key default gen_random_uuid(),
  bid_id uuid not null references public.bd_bids(id) on delete cascade,
  name text not null,
  owner text not null,
  due date,
  kind text not null default 'work' check (kind in ('work','qa','signoff','submission','condition','clarification')),
  done_at timestamptz,
  done_by uuid references auth.users(id) on delete set null,
  note text,
  position int not null default 0
);
create index if not exists bd_tasks_bid_idx on public.bd_tasks (bid_id);

alter table public.bd_tasks enable row level security;
revoke all on public.bd_tasks from anon, authenticated;
grant select on public.bd_tasks to authenticated;
drop policy if exists bd_tasks_read on public.bd_tasks;
create policy bd_tasks_read on public.bd_tasks for select to authenticated using (public.bd_can_see_bid(bid_id));

create or replace function public.bd_can_see_bid(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_is_admin()
      or public.bd_has_role(array['bd_lead','bd_member','approver_single','approver_single_backup','approver_business',
           'approver_business_backup','approver_executive','approver_executive_backup','final_signer'])
      or exists (select 1 from bd_tasks t join bd_role_members m on m.role = t.owner and m.user_id = auth.uid()
                  where t.bid_id = p_id);
$$;

-- Tasks and conditions are created when a bid gets its Go.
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
  end if;
  delete from bd_tasks where bid_id = p_id and kind = 'condition' and done_at is null;
  insert into bd_tasks (bid_id, name, owner, due, position, kind)
  select p_id, c->>'text', 'bd_lead', greatest(current_date, b.deadline::date - 3), 100, 'condition'
    from jsonb_array_elements(b.conditions) c;
end;
$$;
revoke all on function public.bd_create_tasks(uuid) from public, anon, authenticated;

create or replace function public.bd_on_go()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'preparation' and old.status in ('smt_review','hold') then
    perform public.bd_create_tasks(new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists bd_bids_on_go on public.bd_bids;
create trigger bd_bids_on_go after update of status on public.bd_bids for each row execute function public.bd_on_go();

-- Bids that already had a Go before this file was run.
do $$ declare r record; begin
  for r in select id from public.bd_bids b where status = 'preparation' and not exists (select 1 from public.bd_tasks t where t.bid_id = b.id) loop
    perform public.bd_create_tasks(r.id);
  end loop;
end $$;

-- Locks the bid and checks who is acting and at which stage.
create or replace function public.bd_lock(p_id uuid, p_statuses text[], p_allowed boolean, p_who text)
returns public.bd_bids language plpgsql security definer set search_path = public as $$
declare b bd_bids;
begin
  if p_allowed is not true then raise exception 'Only % can do this', p_who; end if;
  select * into b from bd_bids where id = p_id for update;
  if not found then raise exception 'Bid not found'; end if;
  if not b.status = any(p_statuses) then raise exception 'This is not possible at the current stage'; end if;
  return b;
end;
$$;
revoke all on function public.bd_lock(uuid, text[], boolean, text) from public, anon, authenticated;

create or replace function public.bd_log(p_id uuid, p_action text, p_detail text default null)
returns void language sql security definer set search_path = public as $$
  insert into bd_activity (bid_id, actor, action, detail) values (p_id, auth.uid(), p_action, p_detail);
  update bd_bids set updated_at = clock_timestamp() where id = p_id;
$$;
revoke all on function public.bd_log(uuid, text, text) from public, anon, authenticated;

create or replace function public.bd_task_done(p_task uuid, p_done boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t bd_tasks; b bd_bids;
begin
  select * into t from bd_tasks where id = p_task;
  if not found then raise exception 'Task not found'; end if;
  b := bd_lock(t.bid_id, case when t.kind = 'clarification' then array['submitted'] else array['preparation','quality_check','final_signoff'] end,
               public.bd_has_role(array['bd_lead', t.owner]) or public.bd_is_admin(), 'the task owner or BD lead');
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

create or replace function public.bd_task_save(p_bid uuid, p_task uuid, p_name text, p_owner text, p_due date)
returns void language plpgsql security definer set search_path = public as $$
declare b bd_bids;
begin
  b := bd_lock(p_bid, array['preparation','quality_check','final_signoff','submitted'],
               public.bd_has_role(array['bd_lead']) or public.bd_is_admin(), 'the BD lead or an administrator');
  if coalesce(trim(p_name), '') = '' then raise exception 'A task name is required'; end if;
  if not p_owner in ('bd_lead','bd_member','final_signer','owner_technical','owner_operations','owner_hr','owner_ict','owner_finance','owner_compliance') then
    raise exception 'Unknown task owner';
  end if;
  if p_task is null then
    if b.status <> 'preparation' then raise exception 'Tasks can only be added during preparation'; end if;
    insert into bd_tasks (bid_id, name, owner, due, position) values (p_bid, p_name, p_owner, p_due, 50);
  else
    update bd_tasks set name = p_name, owner = p_owner, due = p_due where id = p_task and bid_id = p_bid;
  end if;
  perform bd_log(p_bid, 'Task saved', p_name);
end;
$$;

create or replace function public.bd_send_to_quality(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform bd_lock(p_id, array['preparation'], public.bd_can_edit(), 'the BD lead or a BD member');
  if exists (select 1 from bd_tasks where bid_id = p_id and kind = 'work' and done_at is null) then
    raise exception 'Finish all preparation tasks first';
  end if;
  update bd_bids set status = 'quality_check' where id = p_id;
  perform bd_log(p_id, 'Sent to quality check');
end;
$$;

create or replace function public.bd_quality(p_id uuid, p_pass boolean, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform bd_lock(p_id, array['quality_check'], public.bd_has_role(array['bd_lead']), 'the BD lead');
  if not p_pass and coalesce(trim(p_comment), '') = '' then raise exception 'Say what needs to change'; end if;
  if p_pass then
    update bd_tasks set done_at = now(), done_by = auth.uid() where bid_id = p_id and kind = 'qa';
  end if;
  update bd_bids set status = case when p_pass then 'final_signoff' else 'preparation' end where id = p_id;
  perform bd_log(p_id, case when p_pass then 'Quality check passed' else 'Quality check sent back' end, p_comment);
end;
$$;

create or replace function public.bd_signoff(p_id uuid, p_approve boolean, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare b bd_bids;
begin
  b := bd_lock(p_id, array['final_signoff'], public.bd_has_role(array['final_signer']), 'the final signer');
  if auth.uid() = b.created_by or auth.uid() = b.submitted_by then raise exception 'You cannot sign off your own bid'; end if;
  if b.signed_off_at is not null then raise exception 'This bid is already signed off'; end if;
  if not p_approve and coalesce(trim(p_comment), '') = '' then raise exception 'Say what needs to change'; end if;
  if p_approve then
    if exists (select 1 from bd_tasks where bid_id = p_id and kind = 'condition' and done_at is null) then
      raise exception 'All Go conditions must be resolved first';
    end if;
    update bd_tasks set done_at = now(), done_by = auth.uid() where bid_id = p_id and kind = 'signoff';
    update bd_bids set signed_off_at = now(), signed_off_by = auth.uid() where id = p_id;
  else
    update bd_tasks set done_at = null, done_by = null where bid_id = p_id and kind = 'qa';
    update bd_bids set status = 'preparation' where id = p_id;
  end if;
  perform bd_log(p_id, case when p_approve then 'Final sign-off given' else 'Final sign-off sent back' end, p_comment);
end;
$$;

create or replace function public.bd_record_submission(p_id uuid, p_at timestamptz, p_method text, p_proof text)
returns void language plpgsql security definer set search_path = public as $$
declare b bd_bids;
begin
  b := bd_lock(p_id, array['final_signoff'], public.bd_has_role(array['bd_lead']), 'the BD lead');
  if b.signed_off_at is null then raise exception 'Final sign-off is needed before submission'; end if;
  if p_at is null or coalesce(trim(p_method), '') = '' or coalesce(trim(p_proof), '') = '' then
    raise exception 'Date and time, method and proof are required';
  end if;
  if p_at > now() + interval '5 minutes' then raise exception 'The submission time is in the future'; end if;
  if p_at > b.deadline then raise exception 'That is after the deadline. Change the deadline if it was extended, or record Deadline missed'; end if;
  update bd_tasks set done_at = now(), done_by = auth.uid() where bid_id = p_id and kind = 'submission';
  update bd_bids set status = 'submitted', client_submitted_at = p_at, submission_method = p_method, submission_proof = p_proof where id = p_id;
  perform bd_log(p_id, 'Submitted to client', p_method || ' · ' || p_proof);
end;
$$;

create or replace function public.bd_record_result(p_id uuid, p_outcome text, p_reason text default null, p_lessons text default null)
returns void language plpgsql security definer set search_path = public as $$
declare b bd_bids; v_from text[];
begin
  v_from := case
    when p_outcome in ('won','lost','shortlisted') then array['submitted']
    when p_outcome = 'deadline_missed' then array['draft','returned','smt_review','hold','preparation','quality_check','final_signoff']
    when p_outcome = 'cancelled' then array['draft','returned','smt_review','hold','preparation','quality_check','final_signoff','submitted']
  end;
  if v_from is null then raise exception 'Unknown result'; end if;
  b := bd_lock(p_id, v_from, public.bd_has_role(array['bd_lead']) or (p_outcome = 'cancelled' and public.bd_is_admin()), 'the BD lead');
  if p_outcome <> 'won' and coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  if p_outcome = 'shortlisted' and b.submission_type is distinct from 'EOI' then raise exception 'Only an EOI can be shortlisted'; end if;
  if p_outcome = 'deadline_missed' and (b.deadline is null or b.deadline > now()) then raise exception 'The deadline has not passed yet'; end if;
  update bd_bids set status = p_outcome, outcome_reason = p_reason, lessons = p_lessons where id = p_id;
  perform bd_log(p_id, 'Result: ' || replace(p_outcome, '_', ' '), p_reason);
end;
$$;

-- Deadline moved by the client: open task dates move with it.
create or replace function public.bd_change_deadline(p_id uuid, p_deadline timestamptz, p_offset text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare b bd_bids; v_days int;
begin
  b := bd_lock(p_id, array['draft','returned','smt_review','hold','preparation','quality_check','final_signoff'],
               public.bd_has_role(array['bd_lead']), 'the BD lead');
  if p_deadline is null or p_deadline <= now() then raise exception 'The new deadline must be in the future'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  v_days := p_deadline::date - b.deadline::date;
  update bd_tasks set due = greatest(current_date, due + v_days) where bid_id = p_id and done_at is null;
  update bd_bids set deadline = p_deadline, deadline_offset = p_offset,
         tasks = coalesce((select jsonb_agg(t || jsonb_build_object('due', greatest(current_date, (t->>'due')::date + v_days)) order by n)
                             from jsonb_array_elements(tasks) with ordinality x(t, n)), '[]'::jsonb)
   where id = p_id;
  perform bd_log(p_id, 'Deadline changed', format('%s → %s. %s', to_char(b.deadline, 'DD Mon YYYY HH24:MI TZ'), to_char(p_deadline, 'DD Mon YYYY HH24:MI TZ'), p_reason));
end;
$$;

create or replace function public.bd_clarification(p_id uuid, p_due date, p_note text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform bd_lock(p_id, array['submitted'], public.bd_has_role(array['bd_lead']), 'the BD lead');
  if p_due is null or coalesce(trim(p_note), '') = '' then raise exception 'Say what is asked and by when'; end if;
  insert into bd_tasks (bid_id, name, owner, due, position, kind) values (p_id, 'Clarification: ' || p_note, 'bd_lead', p_due, 200, 'clarification');
  perform bd_log(p_id, 'Clarification requested', p_note);
end;
$$;

create or replace function public.bd_set_partner_review(p_id uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.bd_can_edit() then raise exception 'Only the BD team can do this'; end if;
  update bd_bids set partner_review = p_on where id = p_id;
  perform bd_log(p_id, case when p_on then 'Partner review started' else 'Partner review finished' end);
end;
$$;

-- A linked new record: a re-advertised call, or the RFP that follows a shortlisted EOI.
create or replace function public.bd_copy_bid(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare b bd_bids; v_id uuid;
begin
  if not public.bd_can_edit() then raise exception 'Only the BD team can do this'; end if;
  select * into b from bd_bids where id = p_id for update;
  if not found or b.status not in ('shortlisted','lost','no_go','cancelled','deadline_missed') then
    raise exception 'Only a closed or shortlisted bid can be copied';
  end if;
  if exists (select 1 from bd_bids where parent_id = p_id) then raise exception 'A linked record already exists'; end if;
  insert into bd_bids (title, client_name, category, submission_type, priority, country, objective, estimated_value, currency,
                       form, criteria, task_responsible, supporting_team, parent_id, created_by, start_date)
  values (b.title, b.client_name, case when b.status = 'shortlisted' then 'RFP' else b.category end,
          case when b.status = 'shortlisted' then 'Proposal' else b.submission_type end, b.priority, b.country, b.objective,
          b.estimated_value, b.currency, b.form,
          coalesce((select jsonb_agg(c || '{"answer": null}'::jsonb order by n) from jsonb_array_elements(b.criteria) with ordinality x(c, n)), '[]'::jsonb),
          b.task_responsible, b.supporting_team, p_id, auth.uid(), current_date)
  returning id into v_id;
  perform bd_log(v_id, 'Created from BD ' || b.bd_no);
  perform bd_log(p_id, 'Linked record created');
  return v_id;
end;
$$;

-- Proof and supporting files can be added after the Go; only drafts allow removal.
create or replace function public.bd_can_add_files(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_can_edit() and exists (select 1 from bd_bids b where b.id::text = split_part(p_name, '/', 1)
    and b.status in ('draft','returned','preparation','quality_check','final_signoff','submitted'));
$$;
drop policy if exists bd_files_add on storage.objects;
create policy bd_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'bd-attachments' and public.bd_can_add_files(name));

do $$
declare f text;
begin
  foreach f in array array['bd_task_done(uuid,boolean,text)','bd_task_save(uuid,uuid,text,text,date)','bd_send_to_quality(uuid)',
    'bd_quality(uuid,boolean,text)','bd_signoff(uuid,boolean,text)','bd_record_submission(uuid,timestamptz,text,text)',
    'bd_record_result(uuid,text,text,text)','bd_change_deadline(uuid,timestamptz,text,text)','bd_clarification(uuid,date,text)',
    'bd_set_partner_review(uuid,boolean)','bd_copy_bid(uuid)','bd_can_add_files(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

select 'BD Pipeline stage 4 is ready' as result;
