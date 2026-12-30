-- BD Pipeline stage 6: CRM connection (shared donors, linked opportunities, stage updates and locks).
-- Run after 20261231_bd_experts.sql. Safe to run more than once.

-- Allow the new CRM stage 'not_pursued' where the database restricts stage values.
do $$
declare c record; v_had boolean := false; v_type regtype;
begin
  select atttypid::regtype into v_type from pg_attribute where attrelid = 'public.crm_opportunities'::regclass and attname = 'stage';
  if exists (select 1 from pg_type where oid = v_type and typtype = 'e') then
    execute format('alter type %s add value if not exists ''not_pursued''', v_type);
  end if;
  for c in select conname from pg_constraint where conrelid = 'public.crm_opportunities'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) ~* '\mstage\M' loop
    execute format('alter table public.crm_opportunities drop constraint %I', c.conname);
    v_had := true;
  end loop;
  if v_had then
    alter table public.crm_opportunities add constraint crm_opportunities_stage_check
      check (stage in ('prospect','proposal','negotiation','won','lost','not_pursued')) not valid;
  end if;
end $$;

-- A linked donor or opportunity cannot be deleted.
alter table public.bd_bids
  add column if not exists partner_id uuid references public.crm_partners(id) on delete restrict,
  add column if not exists crm_opportunity_id uuid references public.crm_opportunities(id) on delete restrict,
  add column if not exists crm_confirmed_new boolean not null default false;

-- One running bid per opportunity.
create unique index if not exists bd_bids_one_active_per_opportunity on public.bd_bids (crm_opportunity_id)
  where status not in ('no_go','cancelled','lost','deadline_missed','shortlisted');

create or replace function public.bd_find_partner(p_name text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from crm_partners
   where lower(trim(name)) = lower(trim(p_name)) order by created_at limit 1;
$$;
revoke all on function public.bd_find_partner(text) from public, anon, authenticated;

-- The donor chosen on the form, else the CRM partner with exactly the client's name.
create or replace function public.bd_set_partner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.partner_id := coalesce((select id from crm_partners where id::text = new.form->>'partner_id'), public.bd_find_partner(new.client_name));
  if tg_op = 'INSERT' and new.parent_id is not null and new.crm_opportunity_id is null then
    select crm_opportunity_id into new.crm_opportunity_id from bd_bids where id = new.parent_id;
  end if;
  return new;
end;
$$;
drop trigger if exists bd_bids_set_partner on public.bd_bids;
create trigger bd_bids_set_partner before insert or update of form, client_name on public.bd_bids
  for each row execute function public.bd_set_partner();

create or replace function public.bd_stage_for(p_status text)
returns text language sql immutable as $$
  select case
    when p_status in ('draft','smt_review','hold','returned') then 'prospect'
    when p_status in ('preparation','quality_check','final_signoff') then 'proposal'
    when p_status in ('submitted','shortlisted') then 'negotiation'
    when p_status = 'won' then 'won'
    when p_status in ('lost','deadline_missed') then 'lost'
    else 'not_pursued' end;
$$;

-- Creates the CRM opportunity on Go and keeps its stage in step with the bid.
create or replace function public.bd_sync_crm(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare b bd_bids; v_partner uuid; v_opp uuid;
begin
  select * into b from bd_bids where id = p_id;
  if b.crm_opportunity_id is null then
    if b.status not in ('preparation','quality_check','final_signoff','submitted','won','lost','shortlisted') then return; end if;
    v_partner := b.partner_id;
    if v_partner is null and coalesce(trim(b.client_name), '') <> '' then
      insert into crm_partners (name, type, status, created_by) values (trim(b.client_name), 'donor', 'active', coalesce(auth.uid(), b.created_by))
        returning id into v_partner;
    end if;
    insert into crm_opportunities (partner_id, title, value_usd, stage, expected_close_date, description, created_by)
    values (v_partner, b.title, case when b.currency = 'USD' then b.estimated_value end, public.bd_stage_for(b.status),
            b.deadline::date, nullif(b.form->>'about', ''), coalesce(auth.uid(), b.created_by))
    returning id into v_opp;
    update bd_bids set crm_opportunity_id = v_opp, partner_id = v_partner where id = p_id;
    insert into bd_activity (bid_id, actor, action) values (p_id, auth.uid(), 'CRM opportunity created');
    return;
  end if;
  -- The newest bid on an opportunity decides its stage (an RFP after a shortlisted EOI, or a re-advertised call).
  if exists (select 1 from bd_bids n where n.crm_opportunity_id = b.crm_opportunity_id and n.bd_no > b.bd_no) then return; end if;
  perform set_config('bd.sync', 'on', true);
  update crm_opportunities set stage = public.bd_stage_for(b.status), updated_at = now()
   where id = b.crm_opportunity_id and stage::text is distinct from public.bd_stage_for(b.status);
  perform set_config('bd.sync', '', true);
end;
$$;
revoke all on function public.bd_sync_crm(uuid) from public, anon, authenticated;

create or replace function public.bd_on_change_crm()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.bd_sync_crm(new.id);
  return null;
end;
$$;
drop trigger if exists bd_bids_crm_sync on public.bd_bids;
create trigger bd_bids_crm_sync after update of status on public.bd_bids for each row
  when (old.status is distinct from new.status) execute function public.bd_on_change_crm();
drop trigger if exists bd_bids_crm_sync_new on public.bd_bids;
create trigger bd_bids_crm_sync_new after insert on public.bd_bids for each row execute function public.bd_on_change_crm();

-- The CRM stage of a linked opportunity can only be changed by the BD Pipeline.
create or replace function public.bd_lock_crm_stage()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_no int;
begin
  if new.stage is distinct from old.stage and coalesce(current_setting('bd.sync', true), '') <> 'on' then
    select bd_no into v_no from bd_bids where crm_opportunity_id = old.id order by bd_no desc limit 1;
    if v_no is not null then raise exception 'This stage is set by the BD Pipeline (BD %)', v_no; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists bd_lock_crm_stage on public.crm_opportunities;
create trigger bd_lock_crm_stage before update of stage on public.crm_opportunities for each row execute function public.bd_lock_crm_stage();

-- CRM opportunities that may be the same as this bid: a shared word in the title with the same client,
-- or most of the title words matching.
create or replace function public.bd_crm_matches(p_id uuid)
returns table (id uuid, title text, stage text, partner_name text)
language sql stable security definer set search_path = public as $$
  with b as (select * from bd_bids where bd_bids.id = p_id),
  bw as (select distinct w from b, regexp_split_to_table(lower(b.title), '[^[:alnum:]]+') w where length(w) >= 4)
  select o.id, o.title::text, o.stage::text, p.name::text
    from b cross join crm_opportunities o
    left join crm_partners p on p.id = o.partner_id
    cross join lateral (select count(*) n from bw where bw.w in (select regexp_split_to_table(lower(o.title), '[^[:alnum:]]+'))) s
   where o.stage::text in ('prospect','proposal','negotiation')
     and not exists (select 1 from bd_bids x where x.crm_opportunity_id = o.id and x.id <> b.id
                       and x.status not in ('no_go','cancelled','lost','deadline_missed','shortlisted'))
     and ((s.n >= 1 and (o.partner_id = b.partner_id or lower(trim(p.name)) = lower(trim(b.client_name))))
       or (s.n >= 2 and s.n * 2 >= (select count(*) from bw))
       or lower(trim(o.title)) = lower(trim(b.title)))
   order by s.n desc, o.created_at desc limit 10;
$$;
revoke all on function public.bd_crm_matches(uuid) from public, anon, authenticated;

create or replace function public.bd_check_duplicate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'smt_review' and old.status in ('draft','returned') and new.crm_opportunity_id is null
     and not new.crm_confirmed_new and exists (select 1 from public.bd_crm_matches(new.id)) then
    raise exception 'CRM already has a similar opportunity. Link it, or confirm this is a new one, in the CRM section of the bid';
  end if;
  return new;
end;
$$;
drop trigger if exists bd_bids_check_duplicate on public.bd_bids;
create trigger bd_bids_check_duplicate before update of status on public.bd_bids for each row execute function public.bd_check_duplicate();

create or replace function public.bd_crm_info(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b bd_bids;
begin
  if public.bd_can_see_bid(p_id) is not true then raise exception 'Bid not found'; end if;
  select * into b from bd_bids where id = p_id;
  return jsonb_build_object(
    'linked', (select jsonb_build_object('id', o.id, 'title', o.title, 'stage', o.stage, 'partner_id', o.partner_id,
                 'partner_name', p.name, 'value_usd', o.value_usd, 'description', o.description)
                 from crm_opportunities o left join crm_partners p on p.id = o.partner_id where o.id = b.crm_opportunity_id),
    'confirmed_new', b.crm_confirmed_new,
    'matches', case when b.crm_opportunity_id is null and b.status in ('draft','returned')
                 then coalesce((select jsonb_agg(to_jsonb(m)) from public.bd_crm_matches(p_id) m), '[]') else '[]'::jsonb end);
end;
$$;

-- Link to an existing opportunity, unlink it, or confirm the bid is new.
create or replace function public.bd_link_opportunity(p_id uuid, p_opportunity uuid, p_confirm_new boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare b bd_bids;
begin
  b := public.bd_lock(p_id, array['draft','returned'], public.bd_can_edit(), 'the BD lead or a BD member');
  if p_opportunity is not null then
    if not exists (select 1 from crm_opportunities where id = p_opportunity and stage::text in ('prospect','proposal','negotiation')) then
      raise exception 'Only an open opportunity can be linked';
    end if;
    if exists (select 1 from bd_bids x where x.crm_opportunity_id = p_opportunity and x.id <> p_id
                 and x.status not in ('no_go','cancelled','lost','deadline_missed','shortlisted')) then
      raise exception 'That opportunity already has a running bid';
    end if;
  end if;
  update bd_bids set crm_opportunity_id = p_opportunity, crm_confirmed_new = p_opportunity is null and coalesce(p_confirm_new, false),
         updated_at = clock_timestamp() where id = p_id;
  perform public.bd_sync_crm(p_id);
  perform public.bd_log(p_id, case when p_opportunity is not null then 'CRM opportunity linked'
                                   when p_confirm_new then 'Confirmed as new, not in CRM' else 'CRM opportunity unlinked' end);
end;
$$;

-- "Start proposal" on a CRM opportunity: a filled-in, linked draft.
create or replace function public.bd_start_from_opportunity(p_opportunity uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare o record; v_partner text; cfg jsonb; v_id uuid;
begin
  if public.bd_can_edit() is not true then raise exception 'Only the BD lead and BD members can start a proposal'; end if;
  select * into o from crm_opportunities where id = p_opportunity for update;
  if not found then raise exception 'Opportunity not found'; end if;
  if o.stage::text not in ('prospect','proposal','negotiation') then raise exception 'Only an open opportunity can start a proposal'; end if;
  if exists (select 1 from bd_bids x where x.crm_opportunity_id = p_opportunity
               and x.status not in ('no_go','cancelled','lost','deadline_missed','shortlisted')) then
    raise exception 'This opportunity already has a running bid';
  end if;
  select config into cfg from bd_settings where id = 1;
  if cfg is null then raise exception 'Save the BD settings first'; end if;
  select name into v_partner from crm_partners where id = o.partner_id;
  insert into bd_bids (title, client_name, submission_type, estimated_value, currency, deadline, deadline_offset, start_date,
                       form, criteria, crm_opportunity_id, created_by)
  values (o.title, v_partner, 'Proposal', o.value_usd, 'USD',
          case when o.expected_close_date is not null then (o.expected_close_date::text || ' 17:00+02')::timestamptz end, '+02:00', current_date,
          jsonb_build_object('about', coalesce(o.description, ''), 'partner_id', o.partner_id),
          coalesce((select jsonb_agg(c || '{"answer": null, "note": ""}'::jsonb order by n)
                      from jsonb_array_elements(cfg->'scoring'->'criteria') with ordinality x(c, n)), '[]'::jsonb),
          p_opportunity, auth.uid())
  returning id into v_id;
  perform public.bd_log(v_id, 'Started from a CRM opportunity');
  return v_id;
end;
$$;

-- Which CRM opportunities have a bid (numbers and status only), so the CRM page can show and lock them.
create or replace function public.bd_crm_links()
returns table (opportunity_id uuid, bid_id uuid, bd_no int, status text)
language sql stable security definer set search_path = public as $$
  select distinct on (crm_opportunity_id) crm_opportunity_id, id, bd_no, status
    from bd_bids where crm_opportunity_id is not null order by crm_opportunity_id, bd_no desc;
$$;

-- One shared donor list; BD users can add to it without access to the rest of the CRM.
create or replace function public.bd_donors()
returns table (id uuid, name text) language sql stable security definer set search_path = public as $$
  select id, name::text from crm_partners where public.bd_can_view() order by name;
$$;
create or replace function public.bd_add_donor(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if public.bd_can_edit() is not true then raise exception 'Only the BD lead and BD members can add donors'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'A name is required'; end if;
  perform pg_advisory_xact_lock(hashtext('bd_add_donor:' || lower(trim(p_name))));
  v_id := public.bd_find_partner(p_name);
  if v_id is null then
    insert into crm_partners (name, type, status, created_by) values (trim(p_name), 'donor', 'active', auth.uid()) returning id into v_id;
  end if;
  return v_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['bd_crm_info(uuid)','bd_link_opportunity(uuid,uuid,boolean)','bd_start_from_opportunity(uuid)',
    'bd_crm_links()','bd_donors()','bd_add_donor(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Bids that already exist: link donors, and create opportunities for those past Go.
update public.bd_bids set form = form where partner_id is null;
do $$ declare r record; begin
  for r in select id from public.bd_bids where crm_opportunity_id is null
             and status in ('preparation','quality_check','final_signoff','submitted','won','shortlisted') order by bd_no loop
    perform public.bd_sync_crm(r.id);
  end loop;
end $$;

notify pgrst, 'reload schema';

select 'BD Pipeline stage 6 is ready' as result;
