-- BD Pipeline stage 7: reminders, daily summaries and escalation.
-- Run after 20270101_bd_crm.sql. Safe to run more than once.
-- Nothing is sent until an administrator turns reminders on in BD Pipeline -> Settings.

create table if not exists public.bd_reminder_config (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  url text,
  key text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  last_run_at timestamptz,
  last_sent int
);
insert into public.bd_reminder_config (id) values (1) on conflict (id) do nothing;

-- Every reminder is recorded, so it is not repeated.
create table if not exists public.bd_reminder_log (
  key text primary key,
  sent_at timestamptz not null default now(),
  request_id bigint
);
alter table public.bd_reminder_config enable row level security;
alter table public.bd_reminder_log enable row level security;
revoke all on public.bd_reminder_config, public.bd_reminder_log from anon, authenticated;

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
    select t.id, t.name, t.owner, t.due, b.bd_no, b.title, b.priority, b.weekend_working
      from bd_tasks t join bd_bids b on b.id = t.bid_id
     where t.done_at is null and t.due is not null and t.due <= v_today + 7
       and (b.status in ('preparation','quality_check','final_signoff') or (b.status = 'submitted' and t.kind = 'clarification'))
       and (not v_holiday or b.weekend_working)
  ), mine as (
    select m.user_id, t.* from open_tasks t join bd_role_members m on m.role = t.owner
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

-- Sends through the app's existing notification service (in-app and email).
create or replace function public.bd_send_notification(p_recipients uuid[], p_title text, p_message text, p_bid uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare c bd_reminder_config; v_id bigint;
begin
  select * into c from bd_reminder_config where id = 1;
  select net.http_post(
    url := c.url || '/functions/v1/dispatch-notification',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || c.key, 'apikey', c.key),
    body := jsonb_build_object('event_type', 'bd_pipeline', 'recipient_ids', to_jsonb(p_recipients),
              'title_en', p_title, 'title_ar', p_title, 'message_en', p_message, 'message_ar', p_message,
              'entity_type', 'bd_bid', 'entity_id', p_bid,
              'action_url', case when p_bid is null then '/bd-pipeline' else '/bd-pipeline?bid=' || p_bid end)
  ) into v_id;
  return v_id;
end;
$$;
revoke all on function public.bd_send_notification(uuid[], text, text, uuid) from public, anon, authenticated;

create or replace function public.bd_run_reminders(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = public as $$
declare r record; v_count int := 0; v_request bigint;
begin
  if not exists (select 1 from bd_reminder_config where id = 1 and enabled) then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('bd_run_reminders'));
  for r in select * from public.bd_due_reminders(p_now) loop
    continue when coalesce(array_length(r.recipients, 1), 0) = 0;
    insert into bd_reminder_log (key, sent_at) values (r.key, p_now) on conflict (key) do nothing;
    continue when not found;
    v_request := public.bd_send_notification(r.recipients, r.title, r.message, r.bid_id);
    update bd_reminder_log set request_id = v_request where key = r.key;
    insert into bd_reminder_log (key, sent_at) select unnest(r.marks), p_now on conflict (key) do nothing;
    v_count := v_count + 1;
  end loop;
  update bd_reminder_config set last_run_at = p_now, last_sent = v_count where id = 1;
  return v_count;
end;
$$;
revoke all on function public.bd_run_reminders(timestamptz) from public, anon, authenticated;

create or replace function public.bd_set_reminders(p_enabled boolean, p_url text, p_key text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.bd_is_admin() is not true then raise exception 'Only an administrator can change reminders'; end if;
  if p_enabled and (coalesce(p_url, '') !~ '^https://[a-z0-9-]+\.supabase\.co/?$' or coalesce(p_key, '') = '') then
    raise exception 'The app could not supply its server address';
  end if;
  update bd_reminder_config set enabled = p_enabled, url = rtrim(coalesce(p_url, url), '/'), key = coalesce(p_key, key),
         updated_by = auth.uid(), updated_at = now() where id = 1;
end;
$$;

create or replace function public.bd_test_reminder()
returns bigint language plpgsql security definer set search_path = public as $$
begin
  if public.bd_is_admin() is not true then raise exception 'Only an administrator can send a test'; end if;
  if not exists (select 1 from bd_reminder_config where id = 1 and enabled) then raise exception 'Turn reminders on first'; end if;
  return public.bd_send_notification(array[auth.uid()], 'BD Pipeline test reminder', 'If you can read this, BD reminders are working.', null);
end;
$$;

create or replace function public.bd_reminder_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c bd_reminder_config; v_scheduled boolean := false; v_failed text;
begin
  if public.bd_is_admin() is not true then raise exception 'Only an administrator can see this'; end if;
  select * into c from bd_reminder_config where id = 1;
  begin
    execute 'select exists (select 1 from cron.job where jobname = ''bd-reminders'')' into v_scheduled;
  exception when others then v_scheduled := false; end;
  begin
    -- The sender's most recent error, if any, over the last day
    execute $q$select coalesce(r.status_code::text, r.error_msg) from net._http_response r
              join public.bd_reminder_log l on l.request_id = r.id
             where r.created > now() - interval '1 day' and (r.status_code is null or r.status_code >= 300)
             order by r.created desc limit 1$q$ into v_failed;
  exception when others then v_failed := null; end;
  return jsonb_build_object('enabled', c.enabled, 'scheduled', v_scheduled, 'last_run_at', c.last_run_at, 'last_sent', c.last_sent, 'last_error', v_failed);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['bd_set_reminders(boolean,text,text)','bd_test_reminder()','bd_reminder_status()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Hourly timer.
do $$
begin
  create extension if not exists pg_net;
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'bd-reminders';
  perform cron.schedule('bd-reminders', '5 * * * *', 'select public.bd_run_reminders()');
exception when others then
  raise warning 'The hourly timer could not be set up: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';

select case when to_regclass('cron.job') is null then 'Stage 7 saved, but the timer is NOT set up. Send a screenshot.'
            else 'BD Pipeline stage 7 is ready' end as result;
