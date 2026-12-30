-- BD Pipeline stage 5: Key Experts database and CVs.
-- Run after 20261231_bd_delivery.sql. Safe to run more than once.
-- An expert's tender history is read from the Key experts table on each bid.

create table if not exists public.bd_experts (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text, phone text, nationality text, residence text,
  profession text, specialisations text, years_experience int check (years_experience between 0 and 80),
  qualifications text, countries text, memberships text,
  languages jsonb not null default '[]'::jsonb,
  education jsonb not null default '[]'::jsonb,
  employment jsonb not null default '[]'::jsonb,
  assignments jsonb not null default '[]'::jsonb,
  relationship text not null default 'external' check (relationship in ('staff','consortium','external')),
  partner_firm text,
  consent_on date,
  consent_note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Date of birth is optional and only visible to people who can edit experts.
create table if not exists public.bd_expert_private (
  expert_id uuid primary key references public.bd_experts(id) on delete cascade,
  date_of_birth date
);

create table if not exists public.bd_expert_files (
  id uuid primary key default gen_random_uuid(),
  expert_id uuid not null references public.bd_experts(id) on delete cascade,
  kind text not null default 'cv' check (kind in ('cv','certificate','letter')),
  path text not null unique,
  name text not null,
  uploaded_by uuid default auth.uid() references auth.users(id) on delete set null,
  uploaded_at timestamptz not null default now()
);
create index if not exists bd_expert_files_expert_idx on public.bd_expert_files (expert_id);

create or replace function public.bd_can_see_experts()
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_is_admin() or public.bd_has_role(array['bd_lead','bd_member','approver_single','approver_single_backup',
    'approver_business','approver_business_backup','approver_executive','approver_executive_backup','final_signer']);
$$;
create or replace function public.bd_can_edit_experts()
returns boolean language sql stable security definer set search_path = public as $$
  select public.bd_is_admin() or public.bd_can_edit();
$$;

alter table public.bd_experts enable row level security;
alter table public.bd_expert_private enable row level security;
alter table public.bd_expert_files enable row level security;
revoke all on public.bd_experts, public.bd_expert_private, public.bd_expert_files from anon, authenticated;
grant select on public.bd_experts, public.bd_expert_private, public.bd_expert_files to authenticated;
grant insert (expert_id, kind, path, name), delete on public.bd_expert_files to authenticated;

drop policy if exists bd_experts_read on public.bd_experts;
create policy bd_experts_read on public.bd_experts for select to authenticated using (public.bd_can_see_experts());
drop policy if exists bd_expert_private_read on public.bd_expert_private;
create policy bd_expert_private_read on public.bd_expert_private for select to authenticated using (public.bd_can_edit_experts());
drop policy if exists bd_expert_files_read on public.bd_expert_files;
create policy bd_expert_files_read on public.bd_expert_files for select to authenticated using (public.bd_can_see_experts());
drop policy if exists bd_expert_files_add on public.bd_expert_files;
create policy bd_expert_files_add on public.bd_expert_files for insert to authenticated
  with check (public.bd_can_edit_experts() and split_part(path, '/', 1) = expert_id::text);
drop policy if exists bd_expert_files_remove on public.bd_expert_files;
create policy bd_expert_files_remove on public.bd_expert_files for delete to authenticated using (public.bd_can_edit_experts());

create or replace function public.bd_save_expert(p_expert jsonb, p_id uuid default null, p_expected timestamptz default null, p_dob date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare r bd_experts; old bd_experts;
begin
  if public.bd_can_edit_experts() is not true then raise exception 'Only the BD lead, BD members and administrators can edit experts'; end if;
  if coalesce(trim(p_expert->>'full_name'), '') = '' then raise exception 'A name is required'; end if;
  if p_id is not null then
    select * into old from bd_experts where id = p_id for update;
    if not found then raise exception 'Expert not found'; end if;
    if old.updated_at is distinct from p_expected then raise exception 'This expert was changed by someone else. Reload and try again'; end if;
  end if;
  r := jsonb_populate_record(null::bd_experts, p_expert);
  if p_id is null then
    insert into bd_experts (full_name, created_by) values (trim(r.full_name), auth.uid()) returning id into p_id;
  end if;
  update bd_experts set full_name = trim(r.full_name), email = r.email, phone = r.phone, nationality = r.nationality,
    residence = r.residence, profession = r.profession, specialisations = r.specialisations,
    years_experience = r.years_experience, qualifications = r.qualifications, countries = r.countries, memberships = r.memberships,
    languages = coalesce(r.languages, '[]'), education = coalesce(r.education, '[]'), employment = coalesce(r.employment, '[]'),
    assignments = coalesce(r.assignments, '[]'), relationship = coalesce(r.relationship, 'external'), partner_firm = r.partner_firm,
    consent_on = r.consent_on, consent_note = r.consent_note, updated_at = clock_timestamp()
  where id = p_id;
  insert into bd_expert_private (expert_id, date_of_birth) values (p_id, p_dob)
    on conflict (expert_id) do update set date_of_birth = excluded.date_of_birth;
  return p_id;
end;
$$;

-- Only experts who are on no bid can be removed.
create or replace function public.bd_delete_expert(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.bd_can_edit_experts() is not true then raise exception 'Only the BD lead, BD members and administrators can remove experts'; end if;
  if exists (select 1 from bd_bids b where b.form->'experts' @> jsonb_build_array(jsonb_build_object('expert_id', p_id::text))) then
    raise exception 'This expert is on a bid and cannot be removed';
  end if;
  delete from bd_experts where id = p_id;
end;
$$;

-- Gives every named key expert on a bid a record: reuse the one with the same name, or create it.
-- If two records share the name, the row is left for a person to choose.
create or replace function public.bd_link_experts(p_form jsonb, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_out jsonb := '[]'; r jsonb; v_name text; v_ids uuid[]; v_id uuid;
begin
  if jsonb_typeof(p_form->'experts') is distinct from 'array' then return p_form; end if;
  for r in select value from jsonb_array_elements(p_form->'experts') loop
    v_name := trim(regexp_replace(coalesce(r->>'name', ''), '\s+', ' ', 'g'));
    if v_name <> '' and not exists (select 1 from bd_experts where id::text = r->>'expert_id') then
      select array_agg(id) into v_ids from bd_experts where lower(regexp_replace(trim(full_name), '\s+', ' ', 'g')) = lower(v_name);
      v_id := null;
      if v_ids is null then
        insert into bd_experts (full_name, profession, created_by) values (v_name, nullif(r->>'profession', ''), p_actor) returning id into v_id;
      elsif array_length(v_ids, 1) = 1 then
        v_id := v_ids[1];
      end if;
      r := (r - 'expert_id') || case when v_id is null then '{}'::jsonb else jsonb_build_object('expert_id', v_id) end;
    end if;
    v_out := v_out || jsonb_build_array(r);
  end loop;
  return jsonb_set(p_form, '{experts}', v_out);
end;
$$;
revoke all on function public.bd_link_experts(jsonb, uuid) from public, anon, authenticated;

create or replace function public.bd_on_submit_experts()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'smt_review' and old.status in ('draft','returned') then
    new.form := public.bd_link_experts(new.form, auth.uid());
  end if;
  return new;
end;
$$;
drop trigger if exists bd_bids_link_experts on public.bd_bids;
create trigger bd_bids_link_experts before update of status on public.bd_bids for each row execute function public.bd_on_submit_experts();

-- Experts typed on bid forms before this file was run.
do $$ declare b record; begin
  for b in select id, form, created_by from public.bd_bids order by bd_no loop
    update public.bd_bids set form = public.bd_link_experts(b.form, b.created_by) where id = b.id;
  end loop;
end $$;

-- Private storage for CVs, certificates and letters: <expert id>/<file>
insert into storage.buckets (id, name, public) values ('bd-experts', 'bd-experts', false) on conflict (id) do nothing;
drop policy if exists bd_expert_objects_read on storage.objects;
create policy bd_expert_objects_read on storage.objects for select to authenticated
  using (bucket_id = 'bd-experts' and public.bd_can_see_experts());
drop policy if exists bd_expert_objects_add on storage.objects;
create policy bd_expert_objects_add on storage.objects for insert to authenticated
  with check (bucket_id = 'bd-experts' and public.bd_can_edit_experts());
drop policy if exists bd_expert_objects_remove on storage.objects;
create policy bd_expert_objects_remove on storage.objects for delete to authenticated
  using (bucket_id = 'bd-experts' and public.bd_can_edit_experts());

do $$
declare f text;
begin
  foreach f in array array['bd_can_see_experts()','bd_can_edit_experts()','bd_save_expert(jsonb,uuid,timestamptz,date)','bd_delete_expert(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';

select 'BD Pipeline stage 5 is ready' as result;
