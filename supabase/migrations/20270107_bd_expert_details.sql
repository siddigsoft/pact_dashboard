-- BD Pipeline: more CV details, sectors, availability, restricted rate and rating, and a passport-size photo for experts.
-- Run after 20261231_bd_experts.sql. Safe to run more than once.

alter table public.bd_experts
  add column if not exists summary text,
  add column if not exists training text,
  add column if not exists computer_skills text,
  add column if not exists publications text,
  add column if not exists referees text,
  add column if not exists sectors jsonb not null default '[]'::jsonb,
  add column if not exists availability text check (availability in ('now','from','no')),
  add column if not exists available_from date,
  add column if not exists linkedin text;

-- Money and judgements sit with date of birth: only people who can edit experts can read this table.
alter table public.bd_expert_private
  add column if not exists daily_rate numeric check (daily_rate >= 0),
  add column if not exists rate_currency text,
  add column if not exists rating int check (rating between 1 and 5),
  add column if not exists notes text;

alter table public.bd_expert_files drop constraint if exists bd_expert_files_kind_check;
alter table public.bd_expert_files add constraint bd_expert_files_kind_check check (kind in ('cv','certificate','letter','photo'));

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
    summary = r.summary, training = r.training, computer_skills = r.computer_skills, publications = r.publications, referees = r.referees,
    availability = r.availability, available_from = r.available_from, linkedin = r.linkedin,
    sectors = coalesce(r.sectors, '[]'), languages = coalesce(r.languages, '[]'), education = coalesce(r.education, '[]'), employment = coalesce(r.employment, '[]'),
    assignments = coalesce(r.assignments, '[]'), relationship = coalesce(r.relationship, 'external'), partner_firm = r.partner_firm,
    consent_on = r.consent_on, consent_note = r.consent_note, updated_at = clock_timestamp()
  where id = p_id;
  insert into bd_expert_private (expert_id, date_of_birth) values (p_id, p_dob)
    on conflict (expert_id) do update set date_of_birth = excluded.date_of_birth;
  -- A page loaded before these fields existed does not send them, and must not clear them
  if p_expert ? 'daily_rate' or p_expert ? 'rating' or p_expert ? 'notes' then
    update bd_expert_private set daily_rate = (p_expert->>'daily_rate')::numeric, rate_currency = p_expert->>'rate_currency',
      rating = (p_expert->>'rating')::int, notes = p_expert->>'notes' where expert_id = p_id;
  end if;
  return p_id;
end;
$$;

notify pgrst, 'reload schema';

select 'Expert details, availability, rates and photos are ready' as result;
