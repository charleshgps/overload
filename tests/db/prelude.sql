-- PGlite only: the pieces of a Supabase database that the migrations rely on.
-- Never applied to a real Supabase project, which already has all of this.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;

create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb default '{}'
);

-- Same claim lookup as Supabase's auth.uid().
create function auth.uid() returns uuid
language sql stable
as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid
$$;

-- Supabase defaults: API roles may use both schemas, and new tables in public
-- start with every privilege granted to them (migrations narrow this down).
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
