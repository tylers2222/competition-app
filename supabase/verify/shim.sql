-- ###########################################################################
-- #  LOCAL TEST FIXTURE. NEVER APPLY THIS FILE TO A SUPABASE PROJECT.        #
-- #                                                                         #
-- #  It fakes the parts of Supabase that a bare PostgreSQL server does not   #
-- #  have, so that the migration and its rules can be run and attacked in a  #
-- #  throwaway cluster (supabase/verify/run.sh). On a real project these     #
-- #  objects already exist, owned by Supabase's own roles, and creating      #
-- #  them again would break Auth and Storage.                               #
-- ###########################################################################

-- The three roles PostgREST switches to. service_role carries the service key
-- and bypasses row rules, exactly as on a real project: that is why the write
-- log needs a trigger and not only a rule (AU-5).
create role anon          nologin noinherit;
create role authenticated nologin noinherit;
create role service_role  nologin noinherit bypassrls;

grant usage on schema public to anon, authenticated, service_role;

-- Supabase's default privileges on schema public. Without these the migration's
-- revokes would look like they work while in fact nothing had been granted.
alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema auth;
create schema storage;
grant usage on schema auth    to anon, authenticated, service_role;
grant usage on schema storage to anon, authenticated, service_role;

-- Supabase Auth owns identities and sessions. Only the columns this build
-- touches are here.
create table auth.users (
  id                  uuid primary key default gen_random_uuid(),
  email               text,
  raw_user_meta_data  jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now()
);

-- The session's claims, as PostgREST sets them for each request.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid;
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), ''),
    '{}'
  )::jsonb;
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text;
$$;

create table storage.buckets (
  id                  text primary key,
  name                text not null,
  public              boolean not null default false,
  file_size_limit     bigint,
  allowed_mime_types  text[],
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table storage.objects (
  id          uuid primary key default gen_random_uuid(),
  bucket_id   text not null references storage.buckets (id),
  name        text not null,
  owner       uuid,
  metadata    jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (bucket_id, name)
);

-- On a real project storage.objects already has row level security on and the
-- three roles already hold table privileges, so the rules the migration creates
-- are the only thing deciding who reads a selfie.
alter table storage.objects enable row level security;
grant all on table storage.buckets to anon, authenticated, service_role;
grant all on table storage.objects to anon, authenticated, service_role;
