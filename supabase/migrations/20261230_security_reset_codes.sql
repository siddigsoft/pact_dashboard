-- URGENT: password reset codes could be read with the app's public key, which allows taking over any account.
-- Only the server functions (service role) use this table, so nothing in the app needs direct access.
-- Safe to run more than once.

alter table public.password_reset_tokens enable row level security;
revoke all on public.password_reset_tokens from public, anon, authenticated;

do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'password_reset_tokens' loop
    execute format('drop policy %I on public.password_reset_tokens', p.policyname);
  end loop;
end $$;

-- Cancel outstanding codes: they may have been seen. Anyone resetting a password just asks for a new code.
update public.password_reset_tokens set used = true where used is distinct from true;

select case when has_table_privilege('anon', 'public.password_reset_tokens', 'select')
              or has_any_column_privilege('anon', 'public.password_reset_tokens', 'select')
            then 'STILL EXPOSED - send a screenshot' else 'Reset codes are now protected' end as result;
