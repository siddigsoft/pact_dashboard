-- Only managers may read ODK personal records and change history.
-- Run after 20261228_odk_lock_personal_data.sql.
-- Other signed-in staff get the same anonymous coverage feed as the public.

create or replace function public.can_view_odk_field_team()
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_odk_field_team() or exists (
    select 1 from public.super_admins s
    where s.user_id = auth.uid() and s.is_active
  );
$$;
