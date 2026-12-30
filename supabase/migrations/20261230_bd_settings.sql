-- BD Pipeline stage 2: settings, people and change history.
-- Safe to run more than once.

create table if not exists public.bd_settings (
  id int primary key default 1 check (id = 1),
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.bd_role_members (
  role text not null check (role in (
    'bd_lead','bd_member','approver_single','approver_single_backup',
    'approver_business','approver_business_backup','approver_executive','approver_executive_backup',
    'final_signer','owner_technical','owner_operations','owner_hr','owner_ict','owner_finance','owner_compliance')),
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (role, user_id)
);

create table if not exists public.bd_settings_log (
  id bigint generated always as identity primary key,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users(id) on delete set null,
  old_value jsonb,
  new_value jsonb not null
);

create or replace function public.bd_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from super_admins s where s.user_id = auth.uid() and s.is_active)
      or exists (select 1 from profiles p where p.id = auth.uid()
                 and regexp_replace(lower(coalesce(p.role::text, '')), '[^a-z]', '', 'g') in ('superadmin','admin'))
      or exists (select 1 from user_roles r where r.user_id = auth.uid()
                 and regexp_replace(lower(coalesce(r.role::text, '')), '[^a-z]', '', 'g') in ('superadmin','admin'));
$$;

create or replace function public.bd_can_view()
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_is_admin() or exists (select 1 from bd_role_members m where m.user_id = auth.uid());
$$;

alter table public.bd_settings enable row level security;
alter table public.bd_role_members enable row level security;
alter table public.bd_settings_log enable row level security;

revoke all on public.bd_settings, public.bd_role_members, public.bd_settings_log from anon, authenticated;
grant select on public.bd_settings, public.bd_role_members, public.bd_settings_log to authenticated;

drop policy if exists bd_settings_read on public.bd_settings;
create policy bd_settings_read on public.bd_settings for select to authenticated using (public.bd_can_view());
drop policy if exists bd_role_members_read on public.bd_role_members;
create policy bd_role_members_read on public.bd_role_members for select to authenticated using (public.bd_can_view());
drop policy if exists bd_settings_log_read on public.bd_settings_log;
create policy bd_settings_log_read on public.bd_settings_log for select to authenticated using (public.bd_is_admin());

-- The only way to change settings: admin only, saved and logged together.
create or replace function public.bd_save_settings(p_config jsonb, p_members jsonb, p_expected timestamptz default null)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb;
  v_current timestamptz;
  v_now timestamptz := clock_timestamp();
begin
  if not public.bd_is_admin() then
    raise exception 'Only administrators can change BD settings';
  end if;
  if jsonb_typeof(p_config) is distinct from 'object' or jsonb_typeof(p_members) is distinct from 'array' then
    raise exception 'Invalid settings';
  end if;
  if (select coalesce(sum((c->>'weight')::numeric), 0) from jsonb_array_elements(p_config->'scoring'->'criteria') c) <> 100 then
    raise exception 'Score weights must add up to 100';
  end if;

  perform pg_advisory_xact_lock(hashtext('bd_save_settings'));
  select updated_at into v_current from bd_settings where id = 1;
  if v_current is distinct from p_expected then
    raise exception 'Settings were changed by someone else. Reload the page and try again';
  end if;

  select jsonb_build_object('config', s.config, 'members',
           coalesce((select jsonb_agg(to_jsonb(m) order by m.role, m.user_id) from bd_role_members m), '[]'::jsonb))
    into v_old from bd_settings s where s.id = 1;

  insert into bd_settings (id, config, updated_at, updated_by) values (1, p_config, v_now, auth.uid())
  on conflict (id) do update set config = excluded.config, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  delete from bd_role_members where true;
  insert into bd_role_members (role, user_id)
    select distinct m->>'role', (m->>'user_id')::uuid from jsonb_array_elements(p_members) m;

  insert into bd_settings_log (changed_by, old_value, new_value)
    values (auth.uid(), v_old, jsonb_build_object('config', p_config, 'members', p_members));
  return v_now;
end;
$$;

revoke all on function public.bd_is_admin(), public.bd_can_view(), public.bd_save_settings(jsonb, jsonb, timestamptz) from public, anon;
grant execute on function public.bd_is_admin(), public.bd_can_view(), public.bd_save_settings(jsonb, jsonb, timestamptz) to authenticated;

notify pgrst, 'reload schema';

-- Result to send back: who the existing CRM access rules apply to.
select tablename, policyname, roles::text, cmd from pg_policies
 where schemaname = 'public' and tablename like 'crm\_%' order by 1, 2;
