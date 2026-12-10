-- Test-only stand-in for the parts of Supabase that the migration depends on: the API roles,
-- auth.users, and auth.uid(); plus the pg_net, Vault, and pg_cron pieces that supabase/ops/ job commands use.
-- Never run this against a real Supabase project.
do $$
begin
  -- Roles are cluster-wide; different test databases initialize concurrently.
  begin
    create role anon nologin;
  exception when duplicate_object or unique_violation then null;
  end;
  begin
    create role authenticated nologin;
  exception when duplicate_object or unique_violation then null;
  end;
end
$$;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
-- net.http_post records its request instead of sending it.
create schema if not exists net;
create table if not exists net.requests (id bigserial primary key, url text, body jsonb);
create or replace function net.http_post(
  url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}',
  timeout_milliseconds integer default 5000
) returns bigint language sql as
  $$ insert into net.requests (url, body) values (url, body) returning id $$;
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text primary key, decrypted_secret text);
create schema if not exists cron;
create table if not exists cron.job_run_details (runid bigserial primary key, end_time timestamptz);
