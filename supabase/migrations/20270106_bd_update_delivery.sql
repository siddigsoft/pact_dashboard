-- BD Pipeline: team and delivery can be added or updated after Go, and deliverables after Won.
-- Run after 20270105_bd_section_work.sql. Safe to run more than once.
-- Only these lists can change. What the approvers decided on (client, value, deadline, checks) stays locked.

create or replace function public.bd_update_delivery(p_id uuid, p_form jsonb, p_expected timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  b bd_bids; v_form jsonb; k text; v_changed text[] := '{}';
  v_keys text[]; v_names jsonb := '{"experts":"Key experts","support":"Supporting roles","deliverables":"Deliverables","partners":"Consortium partners"}';
begin
  b := bd_lock(p_id, array['preparation','won'], public.bd_can_edit(), 'the BD lead or a BD member');
  if b.updated_at is distinct from p_expected then raise exception 'This bid was changed by someone else. Reload and try again'; end if;
  v_keys := case when b.status = 'won' then array['deliverables'] else array['experts','support','deliverables','partners'] end;
  v_form := coalesce(b.form, '{}'::jsonb);
  foreach k in array v_keys loop
    if jsonb_typeof(p_form->k) = 'array' and p_form->k is distinct from coalesce(v_form->k, '[]'::jsonb) then
      v_form := jsonb_set(v_form, array[k], p_form->k);
      v_changed := v_changed || (v_names->>k);
    end if;
  end loop;
  if cardinality(v_changed) = 0 then return; end if;
  -- New experts get a record in the experts database, as they do when a bid is first sent
  if 'Key experts' = any(v_changed) then v_form := public.bd_link_experts(v_form, auth.uid()); end if;
  update bd_bids set form = v_form where id = p_id;
  perform bd_log(p_id, case when b.status = 'won' then 'Updated after winning' else 'Updated during preparation' end, array_to_string(v_changed, ', '));
end;
$$;
revoke all on function public.bd_update_delivery(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.bd_update_delivery(uuid, jsonb, timestamptz) to authenticated;

notify pgrst, 'reload schema';

select 'Team and delivery can now be updated after Go' as result;
