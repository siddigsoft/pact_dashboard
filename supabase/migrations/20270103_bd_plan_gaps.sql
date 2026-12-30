-- BD Pipeline: remaining plan items (automatic "Deadline missed", score checks per category).
-- Run after 20270102_bd_reminders.sql. Safe to run more than once.

alter table public.bd_bids
  add column if not exists missed_from text,          -- status before the system marked it missed
  add column if not exists missed_waived timestamptz; -- deadline the BD lead said was not missed

-- Hourly: a bid whose deadline has passed without a recorded submission becomes "Deadline missed".
create or replace function public.bd_mark_missed(p_now timestamptz default now())
returns int language plpgsql security definer set search_path = public as $$
declare b record; v_count int := 0; v_lead uuid[]; v_send boolean;
begin
  select array(select user_id from bd_role_members where role = 'bd_lead') into v_lead;
  select exists (select 1 from bd_reminder_config where id = 1 and enabled) into v_send;
  for b in select id, bd_no, title, status from bd_bids
            where status in ('draft','returned','smt_review','hold','preparation','quality_check','final_signoff')
              and deadline < p_now and missed_waived is distinct from deadline
            for update skip locked
  loop
    update bd_bids set status = 'deadline_missed', missed_from = b.status, outcome_reason = null where id = b.id;
    insert into bd_activity (bid_id, actor, action) values (b.id, null, 'Marked "Deadline missed" automatically');
    if v_send and coalesce(array_length(v_lead, 1), 0) > 0 then
      perform public.bd_send_notification(v_lead, 'BD deadline missed',
        format('BD %s %s was marked "Deadline missed". Open it to give the reason, or reopen it if it was submitted or the deadline changed.', b.bd_no, b.title), b.id);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.bd_mark_missed(timestamptz) from public, anon, authenticated;

-- The BD lead gives the reason, or reopens a bid that was marked by mistake.
create or replace function public.bd_resolve_missed(p_id uuid, p_reason text, p_reopen boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare b bd_bids;
begin
  if public.bd_has_role(array['bd_lead']) is not true then raise exception 'Only the BD lead can do this'; end if;
  select * into b from bd_bids where id = p_id for update;
  if not found or b.status <> 'deadline_missed' then raise exception 'This bid is not marked "Deadline missed"'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  if p_reopen then
    if b.missed_from is null then raise exception 'Only a bid marked automatically can be reopened'; end if;
    if exists (select 1 from bd_bids c where c.parent_id = p_id) then raise exception 'A follow-on record already exists for this bid'; end if;
    update bd_bids set status = b.missed_from, missed_from = null, missed_waived = deadline, outcome_reason = null where id = p_id;
    perform bd_log(p_id, 'Reopened after "Deadline missed"', p_reason);
  else
    update bd_bids set outcome_reason = p_reason where id = p_id;
    perform bd_log(p_id, 'Reason for missed deadline', p_reason);
  end if;
end;
$$;
revoke all on function public.bd_resolve_missed(uuid, text, boolean) from public, anon;
grant execute on function public.bd_resolve_missed(uuid, text, boolean) to authenticated;

-- "Send for Go/No-Go" compares the bid's checks with the list for its category, when one is set.
do $$
declare def text := pg_get_functiondef('public.bd_submit(uuid)'::regprocedure);
  plain text := $x$jsonb_array_elements(cfg->'scoring'->'criteria') c$x$;
  by_category text := $x$jsonb_array_elements(coalesce(cfg->'templates'->b.category->'criteria', cfg->'scoring'->'criteria')) c$x$;
begin
  if position(by_category in def) > 0 then return; end if;
  if position(plain in def) = 0 then raise exception 'bd_submit is not the expected version. Send a screenshot.'; end if;
  execute replace(def, plain, by_category);
end $$;

-- Hourly timer (works whether or not reminders are turned on).
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'bd-missed';
  perform cron.schedule('bd-missed', '2 * * * *', 'select public.bd_mark_missed()');
exception when others then
  raise warning 'The hourly timer could not be set up: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';

select case when to_regclass('cron.job') is null then 'Saved, but the timer is NOT set up. Send a screenshot.'
            else 'BD Pipeline plan gaps are ready' end as result;
