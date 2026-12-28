-- All seven dashboard tabs on the public report, still without private details.
-- Run after 20261228_odk_lock_personal_data.sql. Safe to run more than once.
-- People appear as "Staff N". Documents, banking and contact fields are only
-- reported as present / yes-no; never their values.

begin;

create or replace function public.odk_public_fields(j jsonb)
returns jsonb language sql immutable as $$
  select jsonb_strip_nulls(
    coalesce((select jsonb_object_agg(k, public.odk_leaf(j, k)) from unnest(array[
      'B05_label','B06_label','submission_type','L00_account_active',
      'N03_decl_psea','N04_decl_data_protection','N05_decl_integrity',
      'N06_decl_security_conduct','N07a_decl_accuracy','N07b_decl_verify',
      'N07c_decl_references','N07d_decl_client_share',
      'A00_contract_type','M01_has_contract','B10_road','B10_barriers',
      'B11_other_localities','all_other_state_localities','B11_nearest_locality','other_states_count',
      'C00_report_langs','training_certs','D00_wa_same','D02_has_email',
      'start','end']) k), '{}'::jsonb)
    || (select jsonb_object_agg(k, case when public.odk_leaf(j, k) is not null then 'provided' end)
        from unnest(array['K00','K01','N09_hand_signature','L01','A00_wfp_id','D00_wa_full','D04']) k)
  );
$$;

create or replace function public.odk_public_records(p_kind text)
returns jsonb language sql stable security definer set search_path = public as $$
  with people as (
    select e.*, row_number() over (order by e.odk_created_at nulls last, e.entity_uuid) as staff_no
    from public.odk_field_team_entities e
    join public.odk_sync_configs c on c.id = e.config_id and c.slug = 'field_team_2027'
  )
  select coalesce(jsonb_agg(r), '[]'::jsonb) from (
    select md5(e.id::text) as id, md5(e.entity_uuid) as external_id, e.staff_no,
      e.hub_raw, e.state_raw, e.locality_raw, e.hub_id, e.state_id, e.locality_id,
      e.role, e.gender, e.employment_status,
      coalesce(e.odk_updated_at, e.odk_created_at, e.synced_at) as "timestamp",
      public.odk_public_fields(e.raw_data) as raw_data,
      '[]'::jsonb as sections
    from people e
    where p_kind = 'entities'
    union all
    select md5(s.id::text), md5(s.instance_id), p.staff_no,
      coalesce(s.hub_raw, p.hub_raw), coalesce(s.state_raw, p.state_raw),
      coalesce(s.locality_raw, p.locality_raw), coalesce(s.hub_id, p.hub_id),
      coalesce(s.state_id, p.state_id), coalesce(s.locality_id, p.locality_id),
      coalesce(s.role, p.role), coalesce(s.gender, p.gender), s.employment_status,
      coalesce(s.submitted_at, s.synced_at),
      public.odk_public_fields(s.raw_data),
      -- which form sections an update touched (names only, no values)
      case when s.raw_data #>> '{SECTION_ID_PIN,existing_entity_id}' is null then '[]'::jsonb
        else coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(s.raw_data) k
          where k ~ '^SECTION_[A-Z]$'), '[]'::jsonb) end
    from public.odk_field_team_submissions s
    join public.odk_sync_configs c on c.id = s.config_id and c.slug = 'field_team_2027'
    left join lateral (
      select * from people x
      where x.config_id = s.config_id and (
        x.entity_uuid = s.raw_data #>> '{SECTION_ID_PIN,existing_entity_id}'
        or public.odk_leaf(x.raw_data, 'B04') = public.odk_leaf(s.raw_data, 'B04'))
      order by (x.entity_uuid = s.raw_data #>> '{SECTION_ID_PIN,existing_entity_id}') desc nulls last
      limit 1
    ) p on true
    where p_kind = 'submissions'
  ) r;
$$;

revoke all on function public.odk_public_records(text) from public;
grant execute on function public.odk_public_records(text) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
