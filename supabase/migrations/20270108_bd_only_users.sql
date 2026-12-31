-- BD Pipeline: staff who should see only the BD Pipeline page (chosen in Settings).
-- This limits the screens shown; it does not change what the database lets an account read.
-- Run after 20261230_bd_settings.sql. Safe to run more than once.

create or replace function public.bd_only_me()
returns boolean language sql stable security definer set search_path = public as $$
  -- Administrators are never limited, so nobody can lock themselves out of Settings.
  select not public.bd_is_admin()
     and coalesce((select s.config->'only_users' ? auth.uid()::text from bd_settings s where s.id = 1), false);
$$;

revoke all on function public.bd_only_me() from public, anon;
grant execute on function public.bd_only_me() to authenticated;

notify pgrst, 'reload schema';

select 'BD Pipeline only access is ready' as result;
