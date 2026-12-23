-- ODK Field Team Change Tracking Log (Field-level Old -> New diffs & document upload/replacement history)
-- Run in Supabase Studio SQL Editor alongside 20261220_odk_field_team_sync.sql

create table if not exists public.odk_field_team_change_log (
  id uuid primary key default gen_random_uuid(),
  config_id uuid not null references public.odk_sync_configs(id) on delete cascade,
  record_source text not null check (record_source in ('entity', 'submission')),
  record_key text not null,
  person_name text,
  field_key text not null,
  field_label text not null,
  change_type text not null check (change_type in ('info_updated', 'document_uploaded', 'document_replaced')),
  old_value text,
  new_value text,
  detected_at timestamptz not null default now()
);

create index if not exists idx_odk_change_log_config_detected
  on public.odk_field_team_change_log (config_id, detected_at desc);

create index if not exists idx_odk_change_log_config_record
  on public.odk_field_team_change_log (config_id, record_key, detected_at desc);

alter table public.odk_field_team_change_log enable row level security;

drop policy if exists "odk_change_log_select_auth" on public.odk_field_team_change_log;
create policy "odk_change_log_select_auth"
  on public.odk_field_team_change_log
  for select
  to authenticated
  using (true);

drop policy if exists "odk_change_log_select_anon" on public.odk_field_team_change_log;
create policy "odk_change_log_select_anon"
  on public.odk_field_team_change_log
  for select
  to anon
  using (change_type = 'info_updated');

-- Enable Realtime so open ODK dashboards immediately display newly detected changes after sync
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'odk_field_team_change_log'
    ) then
      alter publication supabase_realtime add table public.odk_field_team_change_log;
    end if;
  end if;
end $$;
