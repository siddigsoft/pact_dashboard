create temp table if not exists bd_speed(step text, seconds numeric, result text);
truncate bd_speed;
do $$
declare
  uid uuid; item text[]; t timestamptz; n bigint; note text; secs numeric;
begin
  select id into uid from public.profiles where lower(email) = lower('YOUR-EMAIL') limit 1;
  if uid is null then raise exception 'Email not found'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', uid::text, true);
  foreach item slice 1 in array array[
    ['access', 'select public.bd_my_access()'],
    ['people', 'select id, full_name, email from public.profiles'],
    ['bids', 'select * from public.bd_bids'],
    ['my approvals', 'select * from public.bd_my_pending()'],
    ['settings', 'select * from public.bd_settings'],
    ['experts', 'select * from public.bd_experts'],
    ['donors', 'select * from public.bd_donors()']
  ] loop
    t := clock_timestamp();
    begin
      perform set_config('role', 'authenticated', true);
      execute 'select count(*) from (' || item[2] || ') q' into n;
      note := n || ' rows';
    exception when others then note := sqlerrm;
    end;
    secs := round(extract(epoch from clock_timestamp() - t)::numeric, 3);
    perform set_config('role', 'none', true);
    insert into bd_speed values (item[1], secs, note);
  end loop;
end $$;
select * from bd_speed order by seconds desc;
