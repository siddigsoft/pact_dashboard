-- Keeps a copy of the ODK form definition so the dashboard can show question and
-- answer wording instead of codes. Managers only. Run after 20261228.

create table if not exists public.odk_form_definitions (
  config_id uuid primary key references public.odk_sync_configs(id) on delete cascade,
  form_xml text not null,
  fetched_at timestamptz not null default now()
);

alter table public.odk_form_definitions enable row level security;

drop policy if exists odk_form_definitions_read on public.odk_form_definitions;
create policy odk_form_definitions_read on public.odk_form_definitions
  for select to authenticated using (public.can_view_odk_field_team());

revoke all on public.odk_form_definitions from anon;
grant select on public.odk_form_definitions to authenticated;
grant all on public.odk_form_definitions to service_role;

notify pgrst, 'reload schema';
