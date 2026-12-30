-- BD Pipeline stage 3: register, bid form, Go/No-Go approvals, attachments.
-- Run after 20261230_bd_settings.sql. Safe to run more than once.

create table if not exists public.bd_bids (
  id uuid primary key default gen_random_uuid(),
  bd_no int generated always as identity,
  status text not null default 'draft' check (status in (
    'draft','smt_review','hold','returned','no_go','preparation','quality_check','final_signoff',
    'submitted','won','lost','shortlisted','cancelled','deadline_missed')),
  title text not null,
  client_name text,
  category text,
  submission_type text,
  priority text,
  country text,
  objective text,
  deadline timestamptz,
  deadline_offset text,
  estimated_value numeric check (estimated_value >= 0),
  currency text,
  new_client boolean not null default false,
  new_geography boolean not null default false,
  new_consortium boolean not null default false,
  above_threshold boolean not null default false,
  require_two boolean not null default false,
  require_two_reason text,
  weekend_working boolean not null default false,
  form jsonb not null default '{}'::jsonb,
  criteria jsonb not null default '[]'::jsonb,
  weights_reason text,
  tasks jsonb not null default '[]'::jsonb,
  task_responsible text,
  supporting_team text,
  start_date date,
  next_steps text,
  version int not null default 1,
  score int,
  rag text,
  approvals_needed int,
  conditions jsonb not null default '[]'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_at timestamptz,
  decided_at timestamptz
);

create table if not exists public.bd_decisions (
  bid_id uuid not null references public.bd_bids(id) on delete cascade,
  version int not null,
  slot text not null check (slot in ('single','business','executive','final')),
  approver_id uuid references auth.users(id) on delete set null,
  decision text not null check (decision in ('go','conditional_go','return','no_go')),
  comment text,
  conditions jsonb not null default '[]'::jsonb,
  decided_at timestamptz not null default now(),
  primary key (bid_id, version, slot)
);

-- The copy the approvers saw; never changed afterwards.
create table if not exists public.bd_versions (
  bid_id uuid not null references public.bd_bids(id) on delete cascade,
  version int not null,
  snapshot jsonb not null,
  submitted_at timestamptz not null default now(),
  primary key (bid_id, version)
);

create table if not exists public.bd_activity (
  id bigint generated always as identity primary key,
  bid_id uuid not null references public.bd_bids(id) on delete cascade,
  at timestamptz not null default now(),
  actor uuid references auth.users(id) on delete set null,
  action text not null,
  detail text
);

create or replace function public.bd_has_role(p_roles text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from bd_role_members m where m.user_id = auth.uid() and m.role = any(p_roles));
$$;

create or replace function public.bd_can_edit()
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_has_role(array['bd_lead','bd_member']);
$$;

-- BD team, approvers and admins see every bid; task owners see bids holding their tasks.
create or replace function public.bd_can_see_bid(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_is_admin()
      or public.bd_has_role(array['bd_lead','bd_member','approver_single','approver_single_backup','approver_business',
           'approver_business_backup','approver_executive','approver_executive_backup','final_signer'])
      or exists (select 1 from bd_bids b
                  cross join lateral jsonb_array_elements(b.tasks) t
                  join bd_role_members m on m.role = t->>'owner' and m.user_id = auth.uid()
                 where b.id = p_id and b.status not in ('draft','smt_review','hold','returned','no_go'));
$$;

create or replace function public.bd_my_access()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'admin', public.bd_is_admin(),
    'edit', public.bd_can_edit(),
    'view', public.bd_can_view(),
    'roles', coalesce((select jsonb_agg(role) from bd_role_members where user_id = auth.uid()), '[]'::jsonb));
$$;

alter table public.bd_bids enable row level security;
alter table public.bd_decisions enable row level security;
alter table public.bd_versions enable row level security;
alter table public.bd_activity enable row level security;
revoke all on public.bd_bids, public.bd_decisions, public.bd_versions, public.bd_activity from anon, authenticated;
grant select on public.bd_bids, public.bd_decisions, public.bd_versions, public.bd_activity to authenticated;

drop policy if exists bd_bids_read on public.bd_bids;
create policy bd_bids_read on public.bd_bids for select to authenticated using (public.bd_can_see_bid(id));
drop policy if exists bd_decisions_read on public.bd_decisions;
create policy bd_decisions_read on public.bd_decisions for select to authenticated using (public.bd_can_see_bid(bid_id));
drop policy if exists bd_versions_read on public.bd_versions;
create policy bd_versions_read on public.bd_versions for select to authenticated using (public.bd_can_see_bid(bid_id));
drop policy if exists bd_activity_read on public.bd_activity;
create policy bd_activity_read on public.bd_activity for select to authenticated using (public.bd_can_see_bid(bid_id));

-- Create or edit a draft. Workflow fields cannot be set from the client.
create or replace function public.bd_save_bid(p_bid jsonb, p_id uuid default null, p_expected timestamptz default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  r bd_bids;
  old bd_bids;
begin
  if not public.bd_can_edit() then raise exception 'Only the BD lead and BD members can edit bids'; end if;
  if coalesce(trim(p_bid->>'title'), '') = '' then raise exception 'A project name is required'; end if;
  if p_id is not null then
    select * into old from bd_bids where id = p_id for update;
    if not found then raise exception 'Bid not found'; end if;
    if old.status not in ('draft','returned') then raise exception 'This bid can no longer be edited'; end if;
    if old.updated_at is distinct from p_expected then raise exception 'This bid was changed by someone else. Reload and try again'; end if;
  end if;
  r := jsonb_populate_record(null::bd_bids, p_bid);
  if p_id is null then
    insert into bd_bids (title, created_by) values (r.title, auth.uid()) returning id into p_id;
  end if;
  update bd_bids set
    title = r.title, client_name = r.client_name, category = r.category, submission_type = r.submission_type,
    priority = r.priority, country = r.country, objective = r.objective, deadline = r.deadline,
    deadline_offset = r.deadline_offset, estimated_value = r.estimated_value, currency = r.currency,
    new_client = coalesce(r.new_client, false), new_geography = coalesce(r.new_geography, false),
    new_consortium = coalesce(r.new_consortium, false), above_threshold = coalesce(r.above_threshold, false),
    require_two = coalesce(r.require_two, false), require_two_reason = r.require_two_reason,
    weekend_working = coalesce(r.weekend_working, false), form = coalesce(r.form, '{}'::jsonb),
    criteria = coalesce(r.criteria, '[]'::jsonb), weights_reason = r.weights_reason,
    tasks = coalesce(r.tasks, '[]'::jsonb), task_responsible = r.task_responsible,
    supporting_team = r.supporting_team, start_date = r.start_date, next_steps = r.next_steps,
    updated_at = clock_timestamp()
  where id = p_id;
  insert into bd_activity (bid_id, actor, action) values (p_id, auth.uid(), case when old.id is null then 'Created' else 'Edited' end);
  return p_id;
end;
$$;

-- "Challenges and next steps" stays editable after submission.
create or replace function public.bd_set_next_steps(p_id uuid, p_text text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.bd_can_edit() then raise exception 'Only the BD lead and BD members can update next steps'; end if;
  update bd_bids set next_steps = p_text, updated_at = clock_timestamp() where id = p_id;
  insert into bd_activity (bid_id, actor, action, detail) values (p_id, auth.uid(), 'Next steps updated', p_text);
end;
$$;

-- Score, colour and approval route are always calculated here.
create or replace function public.bd_submit(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b bd_bids;
  cfg jsonb;
  v_total numeric; v_score int; v_rag text; v_two boolean; v_threshold numeric; v_above boolean; v_version int;
begin
  if not public.bd_can_edit() then raise exception 'Only the BD lead and BD members can submit bids'; end if;
  select * into b from bd_bids where id = p_id for update;
  if not found then raise exception 'Bid not found'; end if;
  if b.status not in ('draft','returned') then raise exception 'This bid has already been submitted'; end if;
  select config into cfg from bd_settings where id = 1;
  if cfg is null then raise exception 'Save the BD settings first'; end if;
  if coalesce(trim(b.client_name), '') = '' or coalesce(b.category, '') = '' or b.deadline is null then
    raise exception 'Client, category and deadline are required';
  end if;
  if b.deadline <= now() then raise exception 'The deadline has passed'; end if;
  if jsonb_array_length(b.criteria) = 0 or exists (
       select 1 from jsonb_array_elements(b.criteria) c where jsonb_typeof(c->'answer') is distinct from 'boolean') then
    raise exception 'Answer every selection check';
  end if;
  select sum((c->>'weight')::numeric),
         round(sum(case when (c->>'answer')::boolean then (c->>'weight')::numeric else 0 end))
    into v_total, v_score from jsonb_array_elements(b.criteria) c;
  if v_total <> 100 or exists (select 1 from jsonb_array_elements(b.criteria) c where (c->>'weight')::numeric < 0) then
    raise exception 'Score weights must be 0 or more and add up to 100';
  end if;
  if (select coalesce(jsonb_agg(jsonb_build_array(c->>'label', (c->>'weight')::numeric)), '[]') from jsonb_array_elements(b.criteria) c)
     <> (select coalesce(jsonb_agg(jsonb_build_array(c->>'label', (c->>'weight')::numeric)), '[]') from jsonb_array_elements(cfg->'scoring'->'criteria') c)
     and coalesce(trim(b.weights_reason), '') = '' then
    raise exception 'Give a reason for changing the selection checks or weights';
  end if;
  if b.require_two and coalesce(trim(b.require_two_reason), '') = '' then
    raise exception 'Give a reason for asking two approvals';
  end if;

  v_rag := case when v_score >= (cfg->'scoring'->>'green')::numeric then 'green'
                when v_score >= (cfg->'scoring'->>'amber')::numeric then 'amber' else 'red' end;
  v_threshold := (cfg->'approvals'->>'budget_threshold')::numeric;
  v_above := v_threshold is not null and (b.above_threshold
             or (b.estimated_value is not null and b.currency = cfg->'approvals'->>'currency' and b.estimated_value > v_threshold));
  v_two := v_rag <> 'green' or b.new_client or b.new_geography or b.new_consortium or v_above or b.require_two;

  -- There must be someone other than the submitter to decide each slot.
  if exists (
    select 1 from unnest(case when v_two then array['business','executive'] else array['single'] end) s
     where not exists (select 1 from bd_role_members m
                        where m.role in ('approver_' || s, 'approver_' || s || '_backup')
                          and m.user_id <> auth.uid() and m.user_id is distinct from b.created_by)) then
    raise exception 'No eligible approver is set for this bid. Ask an administrator to check the BD settings';
  end if;

  v_version := case when b.status = 'returned' then b.version + 1 else b.version end;
  update bd_bids set status = 'smt_review', version = v_version, score = v_score, rag = v_rag,
         approvals_needed = case when v_two then 2 else 1 end, above_threshold = v_above,
         submitted_by = auth.uid(), submitted_at = clock_timestamp(), updated_at = clock_timestamp(),
         decided_at = null, conditions = '[]'::jsonb
   where id = p_id returning * into b;
  insert into bd_versions (bid_id, version, snapshot) values (p_id, v_version, to_jsonb(b));
  insert into bd_activity (bid_id, actor, action, detail)
    values (p_id, auth.uid(), 'Submitted for Go/No-Go', format('Score %s (%s), %s approval(s)', v_score, v_rag, b.approvals_needed));
  return jsonb_build_object('score', v_score, 'rag', v_rag, 'approvals_needed', b.approvals_needed);
end;
$$;

-- Hours between two times, leaving out weekend days and holidays.
create or replace function public.bd_working_hours(p_from timestamptz, p_to timestamptz, p_cfg jsonb, p_weekends_count boolean)
returns int language sql stable as $$
  select count(*)::int
    from generate_series(p_from + interval '1 hour', least(p_to, p_from + interval '60 days'), interval '1 hour') h
   where p_weekends_count or (
         not coalesce(p_cfg->'calendar'->'weekend', '[6,0]'::jsonb) @> to_jsonb(extract(dow from h)::int)
     and not coalesce(p_cfg->'calendar'->'holidays', '[]'::jsonb) ? to_char(h, 'YYYY-MM-DD'));
$$;

-- Which decision slot the signed-in user may fill on this bid right now, or null.
create or replace function public.bd_my_slot(p_id uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  b bd_bids; cfg jsonb; s text; v_primary uuid; v_limit numeric; v_late boolean; v_taken uuid;
begin
  select * into b from bd_bids where id = p_id;
  if not found or b.status not in ('smt_review','hold') or auth.uid() is null
     or auth.uid() = b.submitted_by or auth.uid() = b.created_by then
    return null;
  end if;
  if b.status = 'hold' then
    if public.bd_has_role(array['final_signer']) then return 'final'; end if;
    select slot into s from bd_decisions where bid_id = p_id and version = b.version and approver_id = auth.uid();
    return s;
  end if;
  select config into cfg from bd_settings where id = 1;
  v_limit := (cfg->'approvals'->>(case when b.deadline - b.submitted_at <= make_interval(days => (cfg->'approvals'->>'short_deadline_days')::int)
                                       then 'short_response_hours' else 'response_hours' end))::numeric;
  v_late := public.bd_working_hours(b.submitted_at, now(), cfg, b.weekend_working) >= v_limit;
  foreach s in array (case when b.approvals_needed = 2 then array['business','executive'] else array['single'] end) loop
    select approver_id into v_taken from bd_decisions where bid_id = p_id and version = b.version and slot = s;
    if found then continue; end if;
    -- one person never decides both halves of a two-approval bid
    if exists (select 1 from bd_decisions where bid_id = p_id and version = b.version and approver_id = auth.uid()) then
      return null;
    end if;
    if public.bd_has_role(array['approver_' || s]) then return s; end if;
    if public.bd_has_role(array['approver_' || s || '_backup']) then
      select user_id into v_primary from bd_role_members where role = 'approver_' || s limit 1;
      if v_primary is null or v_late or coalesce(cfg->'away', '[]'::jsonb) ? v_primary::text
         or v_primary = b.submitted_by or v_primary = b.created_by then
        return s;
      end if;
    end if;
  end loop;
  return null;
end;
$$;

create or replace function public.bd_my_pending()
returns table (bid_id uuid, slot text) language sql stable security definer set search_path = public as $$
  select id, public.bd_my_slot(id) from bd_bids
   where status in ('smt_review','hold') and public.bd_my_slot(id) is not null;
$$;

create or replace function public.bd_decide(p_id uuid, p_version int, p_decision text, p_comment text default null, p_conditions jsonb default '[]'::jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare
  b bd_bids; v_slot text; v_status text; v_count int; v_go int; v_nogo int; v_return int;
begin
  select * into b from bd_bids where id = p_id for update;
  if not found then raise exception 'Bid not found'; end if;
  if b.version <> p_version then raise exception 'This bid has a newer version. Reload it first'; end if;
  v_slot := public.bd_my_slot(p_id);
  if v_slot is null then raise exception 'You cannot decide on this bid'; end if;
  if p_decision not in ('go','conditional_go','return','no_go') then raise exception 'Unknown decision'; end if;
  if (p_decision <> 'go' or b.status = 'hold') and coalesce(trim(p_comment), '') = '' then
    raise exception 'A comment is required';
  end if;
  if p_decision = 'conditional_go' and (jsonb_typeof(p_conditions) <> 'array' or jsonb_array_length(p_conditions) = 0) then
    raise exception 'Add at least one condition';
  end if;

  insert into bd_decisions (bid_id, version, slot, approver_id, decision, comment, conditions)
  values (p_id, b.version, v_slot, auth.uid(), p_decision, p_comment,
          case when p_decision = 'conditional_go' then p_conditions else '[]'::jsonb end)
  on conflict (bid_id, version, slot) do update set approver_id = excluded.approver_id, decision = excluded.decision,
     comment = excluded.comment, conditions = excluded.conditions, decided_at = now();
  insert into bd_activity (bid_id, actor, action, detail) values (p_id, auth.uid(), 'Decision: ' || p_decision, p_comment);

  if v_slot = 'final' then
    v_status := case p_decision when 'return' then 'returned' when 'no_go' then 'no_go' else 'preparation' end;
  else
    select count(*), count(*) filter (where decision in ('go','conditional_go')),
           count(*) filter (where decision = 'no_go'), count(*) filter (where decision = 'return')
      into v_count, v_go, v_nogo, v_return
      from bd_decisions where bid_id = p_id and version = b.version and slot <> 'final';
    v_status := case
      when v_return > 0 then 'returned'
      when v_count < b.approvals_needed then b.status
      when v_go = v_count then 'preparation'
      when v_nogo = v_count then 'no_go'
      else 'hold' end;
  end if;

  update bd_bids set status = v_status, updated_at = clock_timestamp(),
         decided_at = case when v_status in ('preparation','no_go','returned') then now() else null end,
         conditions = case when v_status <> 'preparation' then '[]'::jsonb else coalesce((
             select jsonb_agg(c) from bd_decisions d cross join lateral jsonb_array_elements(d.conditions) c
              where d.bid_id = p_id and d.version = b.version
                and (v_slot <> 'final' or d.slot = 'final')), '[]'::jsonb) end
   where id = p_id;
  return v_status;
end;
$$;

create or replace function public.bd_reopen(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.bd_is_admin() then raise exception 'Only administrators can reopen a No-Go'; end if;
  update bd_bids set status = 'returned', updated_at = clock_timestamp() where id = p_id and status = 'no_go';
  if not found then raise exception 'Only a No-Go bid can be reopened'; end if;
  insert into bd_activity (bid_id, actor, action) values (p_id, auth.uid(), 'Reopened');
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['bd_has_role(text[])','bd_can_edit()','bd_can_see_bid(uuid)','bd_my_access()',
    'bd_save_bid(jsonb,uuid,timestamptz)','bd_set_next_steps(uuid,text)','bd_submit(uuid)',
    'bd_working_hours(timestamptz,timestamptz,jsonb,boolean)','bd_my_slot(uuid)','bd_my_pending()',
    'bd_decide(uuid,int,text,text,jsonb)','bd_reopen(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Private file storage for RFPs, ToRs and other attachments: <bid id>/<file>
insert into storage.buckets (id, name, public) values ('bd-attachments', 'bd-attachments', false) on conflict (id) do nothing;

create or replace function public.bd_can_change_files(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_can_edit() and exists (
    select 1 from bd_bids b where b.id::text = split_part(p_name, '/', 1) and b.status in ('draft','returned'));
$$;
create or replace function public.bd_can_read_files(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from bd_bids b where b.id::text = split_part(p_name, '/', 1) and public.bd_can_see_bid(b.id));
$$;
grant execute on function public.bd_can_change_files(text), public.bd_can_read_files(text) to authenticated;

drop policy if exists bd_files_read on storage.objects;
create policy bd_files_read on storage.objects for select to authenticated
  using (bucket_id = 'bd-attachments' and public.bd_can_read_files(name));
drop policy if exists bd_files_add on storage.objects;
create policy bd_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'bd-attachments' and public.bd_can_change_files(name));
drop policy if exists bd_files_remove on storage.objects;
create policy bd_files_remove on storage.objects for delete to authenticated
  using (bucket_id = 'bd-attachments' and public.bd_can_change_files(name));

notify pgrst, 'reload schema';

select 'BD Pipeline stage 3 is ready' as result;
