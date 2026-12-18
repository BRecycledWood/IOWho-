-- Minimal stand-in for Supabase's auth schema so the migration can be tested
-- on plain Postgres. Not used in a real Supabase project.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
-- Supabase grants table and function access broadly by default; RLS and the
-- migration's own revokes are what protect the data. Mirror that here.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;

create function public.assert_ok(ok boolean, what text) returns text language plpgsql as $$
begin
  if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if;
  return 'ok  ' || what;
end $$;

create function public.expect_error(stmt text, pattern text) returns text language plpgsql as $$
begin
  execute stmt;
  raise exception 'FAILED: expected error matching "%" from: %', pattern, stmt;
exception when others then
  if sqlerrm like 'FAILED:%' then raise; end if;
  if sqlerrm !~* pattern then
    raise exception 'FAILED: wrong error "%" (wanted "%") from: %', sqlerrm, pattern, stmt;
  end if;
  return 'ok  refused: ' || sqlerrm;
end $$;
