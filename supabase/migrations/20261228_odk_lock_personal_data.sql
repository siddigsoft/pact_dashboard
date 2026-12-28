-- Lock down ODK personal data.
--  1. Signed-out visitors can no longer read raw ODK records or change history.
--  2. Raw records require an approved (or ODK manager) account.
--  3. The public report gets anonymous coverage fields only.
--  4. PINs are removed from stored data, now and on every future sync.

begin;

create or replace function public.can_view_odk_field_team()
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_odk_field_team() or exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and lower(coalesce(p.status::text, '')) in ('approved', 'active')
  );
$$;

-- Replace every existing SELECT policy on the personal-data tables
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public' and cmd = 'SELECT'
      and tablename in ('odk_field_team_entities', 'odk_field_team_submissions', 'odk_field_team_change_log')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy odk_ft_entities_read on public.odk_field_team_entities
  for select to authenticated using (public.can_view_odk_field_team());
create policy odk_ft_submissions_read on public.odk_field_team_submissions
  for select to authenticated using (public.can_view_odk_field_team());
create policy odk_change_log_select_auth on public.odk_field_team_change_log
  for select to authenticated using (public.can_view_odk_field_team());

revoke select on public.odk_field_team_entities, public.odk_field_team_submissions,
  public.odk_field_team_change_log from anon;

-- ---------------------------------------------------------------- PIN removal
create or replace function public.odk_strip_pins(j jsonb)
returns jsonb language sql immutable as $$
  select case jsonb_typeof(j)
    when 'object' then coalesce((
      select jsonb_object_agg(key, public.odk_strip_pins(value))
      from jsonb_each(j)
      -- only PIN values: the SECTION_ID_PIN group itself links Update forms
      where key !~* '(^|_)pin(_|$)' or jsonb_typeof(value) = 'object'), '{}'::jsonb)
    when 'array' then coalesce((
      select jsonb_agg(public.odk_strip_pins(value)) from jsonb_array_elements(j)), '[]'::jsonb)
    else j
  end;
$$;

create or replace function public.odk_strip_pins_trigger()
returns trigger language plpgsql as $$
begin
  new.raw_data := public.odk_strip_pins(new.raw_data);
  return new;
end $$;

drop trigger if exists odk_strip_pins on public.odk_field_team_entities;
create trigger odk_strip_pins before insert or update on public.odk_field_team_entities
  for each row execute function public.odk_strip_pins_trigger();
drop trigger if exists odk_strip_pins on public.odk_field_team_submissions;
create trigger odk_strip_pins before insert or update on public.odk_field_team_submissions
  for each row execute function public.odk_strip_pins_trigger();

-- Keep PIN values out of the change history (rows are silently skipped)
create or replace function public.odk_skip_pin_change()
returns trigger language plpgsql as $$
begin
  if new.field_key ~* '(^|_|\.)pin(_|$)' then return null; end if;
  return new;
end $$;
drop trigger if exists odk_skip_pin_change on public.odk_field_team_change_log;
create trigger odk_skip_pin_change before insert or update on public.odk_field_team_change_log
  for each row execute function public.odk_skip_pin_change();

update public.odk_field_team_entities set raw_data = public.odk_strip_pins(raw_data);
update public.odk_field_team_submissions set raw_data = public.odk_strip_pins(raw_data);
delete from public.odk_field_team_change_log where field_key ~* '(^|_|\.)pin(_|$)';

-- ------------------------------------------------------ Anonymous public feed
create or replace function public.odk_leaf(j jsonb, k text)
returns text language sql immutable as $$
  select nullif(btrim(jsonb_path_query_first(j, ('$.**."' || k || '"')::jsonpath) #>> '{}'), '');
$$;

-- Only the listed fields leave the database. Documents, banking and
-- declarations are reduced to "present / confirmed" markers.
create or replace function public.odk_public_fields(j jsonb)
returns jsonb language sql immutable as $$
  select jsonb_strip_nulls(
    coalesce((select jsonb_object_agg(k, public.odk_leaf(j, k)) from unnest(array[
      'B05_label','B06_label','submission_type','L00_account_active',
      'N03_decl_psea','N04_decl_data_protection','N05_decl_integrity',
      'N06_decl_security_conduct','N07a_decl_accuracy','N07b_decl_verify']) k), '{}'::jsonb)
    || jsonb_build_object(
      'K00', case when public.odk_leaf(j, 'K00') is not null then 'provided' end,
      'K01', case when public.odk_leaf(j, 'K01') is not null then 'provided' end,
      'N09_hand_signature', case when public.odk_leaf(j, 'N09_hand_signature') is not null then 'provided' end
    ));
$$;

create or replace function public.odk_public_records(p_kind text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(r), '[]'::jsonb) from (
    select md5(e.id::text) as id, md5(e.entity_uuid) as external_id,
      e.hub_raw, e.state_raw, e.locality_raw, e.hub_id, e.state_id, e.locality_id,
      e.role, e.gender, e.employment_status,
      coalesce(e.odk_updated_at, e.odk_created_at, e.synced_at) as "timestamp",
      public.odk_public_fields(e.raw_data) as raw_data
    from public.odk_field_team_entities e
    join public.odk_sync_configs c on c.id = e.config_id and c.slug = 'field_team_2027'
    where p_kind = 'entities'
    union all
    select md5(s.id::text), md5(s.instance_id),
      coalesce(s.hub_raw, p.hub_raw), coalesce(s.state_raw, p.state_raw),
      coalesce(s.locality_raw, p.locality_raw), coalesce(s.hub_id, p.hub_id),
      coalesce(s.state_id, p.state_id), coalesce(s.locality_id, p.locality_id),
      coalesce(s.role, p.role), coalesce(s.gender, p.gender), s.employment_status,
      coalesce(s.submitted_at, s.synced_at),
      public.odk_public_fields(s.raw_data)
    from public.odk_field_team_submissions s
    join public.odk_sync_configs c on c.id = s.config_id and c.slug = 'field_team_2027'
    left join public.odk_field_team_entities p
      on p.config_id = s.config_id
      and p.entity_uuid = s.raw_data #>> '{SECTION_ID_PIN,existing_entity_id}'
    where p_kind = 'submissions'
  ) r;
$$;

revoke all on function public.odk_public_records(text) from public;
grant execute on function public.odk_public_records(text) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
