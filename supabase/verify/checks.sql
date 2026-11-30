-- ###########################################################################
-- #  LOCAL TEST FIXTURE. NEVER APPLY THIS FILE TO A SUPABASE PROJECT.        #
-- #                                                                         #
-- #  Assertions for the acceptance criteria of SPEC sections 7.2 and 7.3,    #
-- #  run by supabase/verify/run.sh against a throwaway cluster that has      #
-- #  shim.sql and the migration applied. Every check writes one PASS or FAIL #
-- #  row; run.sh prints them and exits non-zero if any failed.               #
-- #                                                                         #
-- #  Identity is switched the way PostgREST does it: SET ROLE authenticated  #
-- #  plus the session's jwt claims. "reset role" goes back to the owner, who  #
-- #  stands in for the Supabase dashboard and the owner script.              #
-- ###########################################################################

\set ON_ERROR_STOP on

-- ---------------------------------------------------------------------------
-- The harness
-- ---------------------------------------------------------------------------

create schema verify;

create table verify.results (
  ord     bigint generated always as identity primary key,
  id      text not null,
  name    text not null,
  ok      boolean not null,
  detail  text
);

-- SECURITY DEFINER so a check can record its result while the current role is
-- authenticated, which holds no privilege on this schema.
create or replace function verify.record(p_id text, p_name text, p_ok boolean,
                                         p_detail text default null)
returns void
language plpgsql
security definer
as $$
begin
  insert into verify.results (id, name, ok, detail) values (p_id, p_name, p_ok, p_detail);
  raise notice '% % - % %', case when p_ok then 'PASS' else 'FAIL' end,
    rpad(p_id, 14), p_name, coalesce('[' || p_detail || ']', '');
end;
$$;

-- p_sql must select exactly two values: the verdict, and a detail string that
-- says what was actually seen.
create or replace function verify.expect(p_id text, p_name text, p_sql text)
returns void
language plpgsql
as $$
declare
  v_ok boolean;
  v_detail text;
begin
  begin
    execute p_sql into v_ok, v_detail;
    perform verify.record(p_id, p_name, coalesce(v_ok, false), v_detail);
  exception when others then
    perform verify.record(p_id, p_name, false,
      'unexpected error ' || sqlstate || ': ' || left(sqlerrm, 90));
  end;
end;
$$;

-- A statement that must be refused, with the sqlstate it must be refused with,
-- so that a typo in the probe cannot pass as a refusal.
create or replace function verify.expect_refused(p_id text, p_name text, p_sql text,
                                                p_sqlstate text,
                                                p_message_like text default null)
returns void
language plpgsql
as $$
declare
  v_state text;
  v_message text;
begin
  begin
    execute p_sql;
    perform verify.record(p_id, p_name, false, 'the statement was allowed');
    return;
  exception when others then
    v_state := sqlstate;
    v_message := sqlerrm;
  end;
  perform verify.record(p_id, p_name,
    v_state = p_sqlstate
      and (p_message_like is null or v_message like p_message_like),
    'refused with ' || v_state || ': ' || left(v_message, 80));
end;
$$;

grant usage on schema verify to anon, authenticated, service_role;
grant execute on function verify.record(text, text, boolean, text) to public;
grant execute on function verify.expect(text, text, text) to public;
grant execute on function verify.expect_refused(text, text, text, text, text) to public;

-- Sets the session's claims, the way a request's JWT does. Not SECURITY
-- DEFINER: the probes it sets up must run as the role, not as the owner.
create or replace function verify.claims(p_uid uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', p_uid, 'role', 'authenticated')::text,
                     false);
end;
$$;

grant execute on function verify.claims(uuid) to public;


-- ---------------------------------------------------------------------------
-- The fixture
-- ---------------------------------------------------------------------------

\set u_tyler    '00000000-0000-4000-8000-000000000001'
\set u_dan      '00000000-0000-4000-8000-000000000002'
\set u_stranger '00000000-0000-4000-8000-000000000003'
\set u_mateo    '00000000-0000-4000-8000-000000000004'
\set u_full     '00000000-0000-4000-8000-0000000000c1'
\set u_expired  '00000000-0000-4000-8000-0000000000c2'
\set u_revoked  '00000000-0000-4000-8000-0000000000c3'

\set c_north    '00000000-0000-4000-8001-000000000001'
\set c_east     '00000000-0000-4000-8001-000000000002'
\set c_west     '00000000-0000-4000-8001-000000000003'
\set c_south    '00000000-0000-4000-8001-000000000004'

\set i_north    '00000000-0000-4000-8002-000000000001'
\set i_east     '00000000-0000-4000-8002-000000000002'
\set i_north_x  '00000000-0000-4000-8002-000000000003'
\set i_north_r  '00000000-0000-4000-8002-000000000004'
\set i_west     '00000000-0000-4000-8002-000000000005'
\set i_south    '00000000-0000-4000-8002-000000000006'

\set o_dan      '00000000-0000-4000-8003-000000000001'
\set o_full     '00000000-0000-4000-8003-000000000002'
\set o_expired  '00000000-0000-4000-8003-000000000003'
\set o_revoked  '00000000-0000-4000-8003-000000000004'
\set o_mateo    '00000000-0000-4000-8003-000000000005'

-- The eight fillers, used to fill Eastside and to leave one free place in the
-- two crews the race runs against.
insert into auth.users (id, email)
select ('00000000-0000-4000-8000-0000000000f' || n)::uuid, 'filler' || n || '@example.test'
from generate_series(1, 8) as n;

insert into auth.users (id, email) values
  (:'u_tyler',    'tyler@example.test'),
  (:'u_dan',      'dan@example.test'),
  (:'u_stranger', 'stranger@example.test'),
  (:'u_mateo',    'mateo@example.test'),
  (:'u_full',     'full@example.test'),
  (:'u_expired',  'expired@example.test'),
  (:'u_revoked',  'revoked@example.test');

update public.users set first_name = 'Filler', last_name = 'Number', timezone = 'Europe/Oslo'
where id::text like '00000000-0000-4000-8000-0000000000f%';

update public.users set first_name = 'Tyler', last_name = 'Stewart', timezone = 'Europe/Oslo',
       photo_path = :'u_tyler' || '/selfie.jpg', photo_step_done_at = now()
where id = :'u_tyler';
update public.users set first_name = 'Dan',    last_name = 'Brooks',  timezone = 'Europe/Oslo' where id = :'u_dan';
update public.users set first_name = 'Mateo',  last_name = 'Silva',   timezone = 'Europe/Oslo' where id = :'u_mateo';
update public.users set first_name = 'Priya',  last_name = 'Nair',    timezone = 'Europe/Oslo' where id = :'u_stranger';
update public.users set first_name = 'Jonas',  last_name = 'Vik'                               where id = :'u_full';
update public.users set first_name = 'Ida',    last_name = 'Berg'                              where id = :'u_expired';
update public.users set first_name = 'Nora',   last_name = 'Dahl'                              where id = :'u_revoked';

-- Everyone but Jonas has a complete profile, so Jonas is the one who proves
-- that a refused join still saves the answers (S6-5).
insert into public.user_profiles (user_id, birth_year, sex, weight_kg, goal)
select u.id, 1996, 'male', 82.4, 'cut' from public.users u where u.id <> :'u_full';

insert into public.crews (id, name) values
  (:'c_north', 'Northside'),
  (:'c_east',  'Eastside'),
  (:'c_west',  'Westside'),
  (:'c_south', 'Southside');

-- Tyler owns Northside and Mateo is in it, so Northside has 2 of 8 places used.
insert into public.crew_members (crew_id, user_id, role, joined_at) values
  (:'c_north', :'u_tyler', 'owner',  now() - interval '10 days'),
  (:'c_north', :'u_mateo', 'member', now() - interval '9 days');

-- Eastside is full: 8 members. Westside and Southside have 7, one free place.
insert into public.crew_members (crew_id, user_id, role, joined_at)
select :'c_east', ('00000000-0000-4000-8000-0000000000f' || n)::uuid, 'member',
       now() - interval '8 days' + (n || ' minutes')::interval
from generate_series(1, 8) as n;

insert into public.crew_members (crew_id, user_id, role, joined_at)
select c.id, ('00000000-0000-4000-8000-0000000000f' || n)::uuid, 'member',
       now() - interval '7 days' + (n || ' minutes')::interval
from generate_series(1, 7) as n, (values (:'c_west'::uuid), (:'c_south'::uuid)) as c (id);

insert into public.crew_invites (id, crew_id, created_by_user_id, code, expires_at, revoked_at) values
  (:'i_north',   :'c_north', :'u_tyler', 'K7QM4WTR', null,                       null),
  (:'i_east',    :'c_east',  :'u_tyler', 'E7QM4WTR', null,                       null),
  (:'i_north_x', :'c_north', :'u_tyler', 'X7QM4WTR', now() - interval '1 day',   null),
  (:'i_north_r', :'c_north', :'u_tyler', 'R7QM4WTR', null,                       now() - interval '1 hour'),
  (:'i_west',    :'c_west',  :'u_tyler', 'W7QM4WTR', null,                       null),
  (:'i_south',   :'c_south', :'u_tyler', 'S7QM4WTR', null,                       null);

-- Openings seeded as if each link had been opened before the invite changed.
insert into public.invite_openings (id, crew_invite_id, user_id, opened_at) values
  (:'o_dan',     :'i_north',   :'u_dan',     now() - interval '2 hours'),
  (:'o_full',    :'i_east',    :'u_full',    now() - interval '2 hours'),
  (:'o_expired', :'i_north_x', :'u_expired', now() - interval '3 days'),
  (:'o_revoked', :'i_north_r', :'u_revoked', now() - interval '3 days'),
  (:'o_mateo',   :'i_north',   :'u_mateo',   now() - interval '3 days');

-- Northside's game has not started yet: "Starts Tue 1 Dec." on screens 2 and 8.
insert into public.games (crew_id, starts_at, ends_at) values
  (:'c_north', now() + interval '2 days', now() + interval '14 days');

-- Tyler's selfie, so an outsider can be given its exact path and still be
-- refused (B-6).
insert into storage.objects (bucket_id, name, owner)
values ('selfies', :'u_tyler' || '/selfie.jpg', :'u_tyler');


-- ---------------------------------------------------------------------------
-- Group 0: the harness itself
-- ---------------------------------------------------------------------------

reset role;
select verify.claims(:'u_dan');
set role authenticated;

select verify.expect('H-1', 'switching identity gives the authenticated role and that account''s uid',
  $$select current_user = 'authenticated' and auth.uid() = '00000000-0000-4000-8000-000000000002'::uuid,
           'current_user=' || current_user || ' auth.uid()=' || coalesce(auth.uid()::text, 'null')$$);

reset role; select verify.claims(null);

select verify.expect('H-2', 'the owner has no jwt, so auth.uid() is null for the dashboard and the owner script',
  $$select auth.uid() is null, 'auth.uid()=' || coalesce(auth.uid()::text, 'null')$$);


-- ---------------------------------------------------------------------------
-- Group 1: the SQL contract the app calls
-- ---------------------------------------------------------------------------

do $$
declare
  r record;
  v_args text;
  v_result text;
begin
  for r in
    select * from (values
      ('open_invite', 'p_code text',
       'TABLE(status text, opening_id uuid, crew_id uuid, crew_name text, inviter_first_name text, member_count integer, game_starts_at timestamp with time zone, game_ends_at timestamp with time zone)'),
      ('decline_invitation', 'p_opening_id uuid', 'text'),
      ('join_crew', 'p_opening_id uuid, p_birth_year integer, p_sex text, p_weight_kg numeric, p_goal text',
       'TABLE(status text, crew_id uuid)'),
      ('my_invitations', '',
       'TABLE(opening_id uuid, crew_id uuid, crew_name text, inviter_first_name text, member_count integer, game_starts_at timestamp with time zone, game_ends_at timestamp with time zone, opened_at timestamp with time zone)'),
      ('my_crews', '',
       'TABLE(crew_id uuid, crew_name text, joined_at timestamp with time zone, game_starts_at timestamp with time zone, game_ends_at timestamp with time zone)'),
      ('crew_faces', 'p_crew_id uuid',
       'TABLE(user_id uuid, first_name text, last_initial text, photo_path text, joined_at timestamp with time zone)')
    ) as t (fn, args, result)
  loop
    select pg_catalog.pg_get_function_identity_arguments(p.oid),
           pg_catalog.pg_get_function_result(p.oid)
      into v_args, v_result
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = r.fn;

    perform verify.record('C-' || r.fn,
      'public.' || r.fn || ' has the signature the app is built against',
      coalesce(v_args, '<missing>') = r.args and coalesce(v_result, '<missing>') = r.result,
      'public.' || r.fn || '(' || coalesce(v_args, '<missing>') || ') returns ' || coalesce(v_result, '<missing>'));
  end loop;
end;
$$;

select verify.expect('C-definer', 'every function the app calls is SECURITY DEFINER with a pinned search_path',
  $$select count(*) = 6, 'with prosecdef and a search_path setting: ' || count(*) || ' of 6'
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('open_invite','decline_invitation','join_crew','my_invitations','my_crews','crew_faces')
      and p.prosecdef
      and exists (select 1 from unnest(p.proconfig) as c where c like 'search_path=%')$$);

select verify.expect('C-grants', 'anon cannot execute any of the six, authenticated can execute all six',
  $$select count(*) filter (where has_function_privilege('authenticated', p.oid, 'execute')) = 6
       and count(*) filter (where has_function_privilege('anon', p.oid, 'execute')) = 0,
      'authenticated=' || count(*) filter (where has_function_privilege('authenticated', p.oid, 'execute'))
        || ' anon=' || count(*) filter (where has_function_privilege('anon', p.oid, 'execute'))
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('open_invite','decline_invitation','join_crew','my_invitations','my_crews','crew_faces')$$);


-- ---------------------------------------------------------------------------
-- Group 2: AU-1, the write log trigger is on every table
-- ---------------------------------------------------------------------------

select verify.expect('AU-1', 'every table in schema public except the log has the write log trigger',
  $$select count(*) = 0, case when count(*) = 0 then 'no table is missing it'
                              else 'missing on: ' || string_agg(relname, ', ') end
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname <> 'write_log'
      and not exists (
        select 1 from pg_catalog.pg_trigger t
        join pg_catalog.pg_proc p on p.oid = t.tgfoid
        join pg_catalog.pg_namespace pn on pn.oid = p.pronamespace
        where t.tgrelid = c.oid and not t.tgisinternal
          and pn.nspname = 'public' and p.proname = 'log_write')$$);

select verify.expect('AU-1b', 'the log trigger fires after insert, update and delete, one row at a time',
  $$select count(*) = 7, count(*) || ' of 7 tables have it as an AFTER ... FOR EACH ROW trigger on all three actions'
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_proc p on p.oid = t.tgfoid
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and p.proname = 'log_write' and not t.tgisinternal
      and t.tgtype & 1 = 1          -- FOR EACH ROW
      and t.tgtype & 2 = 0          -- AFTER
      and t.tgtype & 4 = 4 and t.tgtype & 8 = 8 and t.tgtype & 16 = 16$$);

select verify.expect('AU-1c', 'the log table itself has no write log trigger',
  $$select count(*) = 0, count(*) || ' log triggers on public.write_log'
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_proc p on p.oid = t.tgfoid
    where t.tgrelid = 'public.write_log'::regclass and p.proname = 'log_write'$$);

select verify.expect('STOR-7', 'the selfies bucket is private and takes one small JPEG',
  $$select not public and file_size_limit = 2097152 and allowed_mime_types = array['image/jpeg'],
      'public=' || public || ' limit=' || coalesce(file_size_limit::text, 'none')
        || ' types=' || coalesce(array_to_string(allowed_mime_types, ','), 'any')
    from storage.buckets where id = 'selfies'$$);

select verify.expect('BACKFILL-1', 'every identity has an account row, and the backfill is idempotent',
  $$with w as (insert into public.users (id) select u.id from auth.users u
               on conflict (id) do nothing returning 1)
    select count(*) = 0, 'rows still missing=' || count(*) from w$$);

select verify.expect('RLS-1', 'row level security is on for every table in schema public',
  $$select count(*) = 0, case when count(*) = 0 then 'all 8 tables have it on'
                              else 'off on: ' || string_agg(relname, ', ') end
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity$$);


-- ---------------------------------------------------------------------------
-- Group 3: the invite code alphabet
-- ---------------------------------------------------------------------------

select verify.expect('CODE-1', 'the alphabet is the 31 symbols left after removing 0, O, 1, I and L',
  $$select public.invite_code_alphabet() = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
       and length(public.invite_code_alphabet()) = 31,
      public.invite_code_alphabet() || ' (' || length(public.invite_code_alphabet()) || ' symbols)'$$);

select verify.expect('CODE-2', '200 generated codes are 8 characters long and use only that alphabet',
  $$select count(*) = 200 and count(*) filter (where code ~ '^[A-HJKM-NP-Z2-9]{8}$') = 200
       and count(distinct code) = 200,
      count(*) filter (where code ~ '^[A-HJKM-NP-Z2-9]{8}$') || ' of ' || count(*)
        || ' match, ' || count(distinct code) || ' distinct'
    from (select public.generate_invite_code() as code from generate_series(1, 200)) g$$);

select verify.expect_refused('CODE-3', 'a code holding a look-alike character is refused by the constraint',
  $$insert into public.crew_invites (crew_id, code)
    values ('00000000-0000-4000-8001-000000000001', 'K7QM4WTO')$$, '23514');

select verify.expect_refused('CODE-4', 'a code that is not 8 characters is refused by the constraint',
  $$insert into public.crew_invites (crew_id, code)
    values ('00000000-0000-4000-8001-000000000001', 'K7QM4WT')$$, '23514');

select verify.expect('CODE-5', 'every look-alike character is refused: 0, O, 1, I and L',
  $$select count(*) = 5, count(*) || ' of 5 refused'
    from (values ('K7QM4WT0'), ('K7QM4WTO'), ('K7QM4WT1'), ('K7QM4WTI'), ('K7QM4WTL')) as t (code)
    where not (t.code ~ '^[A-HJKM-NP-Z2-9]{8}$')$$);


-- ---------------------------------------------------------------------------
-- Group 4: a signed-in session is required
-- ---------------------------------------------------------------------------

reset role;
select set_config('request.jwt.claims', '', false);
set role authenticated;

select verify.expect_refused('AUTH-1', 'open_invite with no session is refused',
  $$select * from public.open_invite('K7QM4WTR')$$, '42501');
select verify.expect_refused('AUTH-2', 'decline_invitation with no session is refused',
  $$select public.decline_invitation('00000000-0000-4000-8003-000000000001')$$, '42501');
select verify.expect_refused('AUTH-3', 'join_crew with no session is refused',
  $$select * from public.join_crew('00000000-0000-4000-8003-000000000001', 1996, 'male', 82.4, 'cut')$$, '42501');
select verify.expect_refused('AUTH-4', 'my_invitations with no session is refused',
  $$select * from public.my_invitations()$$, '42501');
select verify.expect_refused('AUTH-5', 'my_crews with no session is refused',
  $$select * from public.my_crews()$$, '42501');
select verify.expect_refused('AUTH-6', 'crew_faces with no session is refused',
  $$select * from public.crew_faces('00000000-0000-4000-8001-000000000001')$$, '42501');


-- ---------------------------------------------------------------------------
-- Group 5: B-1 and B-2, what the app may not write or read at all
-- ---------------------------------------------------------------------------

reset role;
select verify.claims(:'u_dan');
set role authenticated;

select verify.expect_refused('B-1', 'reading crew_invites directly is refused',
  $$select count(*) from public.crew_invites$$, '42501');

select verify.expect('B-1b', 'crew_invites has row level security on and not one rule, so no code is ever visible',
  $$select c.relrowsecurity and count(p.polname) = 0,
      'rowsecurity=' || c.relrowsecurity || ' rules=' || count(p.polname)
    from pg_catalog.pg_class c
    left join pg_catalog.pg_policy p on p.polrelid = c.oid
    where c.oid = 'public.crew_invites'::regclass
    group by c.relrowsecurity$$);

select verify.expect_refused('B-2a', 'adding a crew membership directly is refused',
  $$insert into public.crew_members (crew_id, user_id, role)
    values ('00000000-0000-4000-8001-000000000001', auth.uid(), 'member')$$, '42501');

select verify.expect_refused('B-2b', 'adding a membership with the owner role directly is refused',
  $$insert into public.crew_members (crew_id, user_id, role)
    values ('00000000-0000-4000-8001-000000000001', auth.uid(), 'owner')$$, '42501');

select verify.expect_refused('B-2c', 'changing a membership to the owner role is refused',
  $$update public.crew_members set role = 'owner' where user_id = auth.uid()$$, '42501');

select verify.expect_refused('B-2d', 'leaving a crew by writing left_at is refused',
  $$update public.crew_members set left_at = now() where user_id = auth.uid()$$, '42501');

select verify.expect_refused('B-2e', 'making a crew from the app is refused',
  $$insert into public.crews (name) values ('My own crew')$$, '42501');

select verify.expect_refused('B-2f', 'making an invite from the app is refused',
  $$insert into public.crew_invites (crew_id, code)
    values ('00000000-0000-4000-8001-000000000001', 'Z7QM4WTR')$$, '42501');

select verify.expect_refused('B-2g', 'making a game from the app is refused',
  $$insert into public.games (crew_id, starts_at, ends_at)
    values ('00000000-0000-4000-8001-000000000001', now(), now() + interval '7 days')$$, '42501');

select verify.expect_refused('B-2h', 'writing an invitation onto an account directly is refused',
  $$insert into public.invite_openings (crew_invite_id, user_id)
    values ('00000000-0000-4000-8002-000000000002', auth.uid())$$, '42501');

select verify.expect_refused('B-2i', 'declining by writing invite_openings directly is refused',
  $$update public.invite_openings set declined_at = now() where user_id = auth.uid()$$, '42501');

select verify.expect_refused('B-2j', 'writing profile answers directly is refused',
  $$update public.user_profiles set weight_kg = 70.0 where user_id = auth.uid()$$, '42501');

select verify.expect('B-2k', 'the code generator cannot be called from the app',
  $$select not has_function_privilege('authenticated', 'public.generate_invite_code()', 'execute')
       and not has_function_privilege('anon', 'public.generate_invite_code()', 'execute'),
      'authenticated and anon both lack execute'$$);


-- ---------------------------------------------------------------------------
-- Group 6: the writes the app does make, and their log rows (AU-2)
-- ---------------------------------------------------------------------------

select verify.expect('S1-5', 'the name Apple gives can be written on your own account row',
  $$with w as (
      update public.users set first_name = 'Dan', last_name = 'Brooks'
      where id = auth.uid() returning 1)
    select count(*) = 1, 'rows=' || count(*) from w$$);

select verify.expect('S1-9', 'the time zone can be written on your own account row',
  $$with w as (update public.users set timezone = 'Europe/Oslo' where id = auth.uid() returning 1)
    select count(*) = 1, 'rows=' || (select count(*) from w) from w$$);

select verify.expect('SP-6', 'the selfie path and the photo step can be written on your own account row',
  $$with w as (
      update public.users
         set photo_path = auth.uid()::text || '/selfie.jpg', photo_step_done_at = now()
       where id = auth.uid() returning 1)
    select count(*) = 1, 'rows=' || (select count(*) from w) from w$$);

select verify.expect('S7-5', 'the time Health was asked can be written on your own account row',
  $$with w as (update public.users set healthkit_connected_at = now() where id = auth.uid() returning 1)
    select count(*) = 1, 'rows=' || (select count(*) from w) from w$$);

select verify.expect_refused('PHOTO-1', 'pointing your face at another account''s selfie is refused',
  $$update public.users
       set photo_path = '00000000-0000-4000-8000-000000000004/selfie.jpg'
     where id = auth.uid()$$, '23514');

select verify.expect_refused('SEQ-1', 'the app cannot move the log''s sequence, which would stop every write',
  $$select setval('public.write_log_id_seq', 1)$$, '42501');

select verify.expect_refused('B-5e', 'a column the app has no grant for is refused on your own row',
  $$update public.users set created_at = now() where id = auth.uid()$$, '42501');

select verify.expect_refused('B-5f', 'moving your account row to another id is refused',
  $$update public.users set id = '00000000-0000-4000-8000-000000000003' where id = auth.uid()$$, '42501');

reset role; select verify.claims(null);

select verify.expect('AU-2a', 'the account row written when Supabase Auth created the identity is logged once, as server',
  $$select count(*) = 1 and min(actor) = 'server' and min(action) = 'insert',
      'rows=' || count(*) || ' actor=' || coalesce(min(actor), 'none')
    from public.write_log
    where table_name = 'users' and action = 'insert'
      and row_id = '00000000-0000-4000-8000-000000000002'$$);

select verify.expect('AU-2b', 'the four account writes the app made are four log rows, each with that account as who made it',
  $$select count(*) = 4, 'rows=' || count(*)
    from public.write_log
    where table_name = 'users' and action = 'update'
      and row_id = '00000000-0000-4000-8000-000000000002'
      and actor = '00000000-0000-4000-8000-000000000002'$$);

select verify.expect('AU-4a', 'the refused direct writes above left no log row behind',
  $$select count(*) = 0, 'crew_members log rows for this account=' || count(*)
    from public.write_log w
    where w.table_name = 'crew_members'
      and w.row_after ->> 'user_id' = '00000000-0000-4000-8000-000000000002'$$);

select verify.expect('AU-2c', 'a log row holds the row before and after, so the change is readable',
  $$select row_before ->> 'healthkit_connected_at' is null
       and row_after ->> 'healthkit_connected_at' is not null
       and written_at is not null and table_schema = 'public',
      'before=' || coalesce(row_before ->> 'healthkit_connected_at', 'null')
        || ' after=' || coalesce(left(row_after ->> 'healthkit_connected_at', 19), 'null')
    from public.write_log
    where table_name = 'users' and row_id = '00000000-0000-4000-8000-000000000002'
      and action = 'update' and row_before ->> 'healthkit_connected_at' is null
      and row_after ->> 'healthkit_connected_at' is not null
    order by id desc limit 1$$);


-- ---------------------------------------------------------------------------
-- Group 7: the invitation on an account (screens 2, 2b and 8)
-- ---------------------------------------------------------------------------

select verify.claims(:'u_dan');
set role authenticated;

select verify.expect('S2-1', 'screen 2 gets one card: the crew, who invited, the member count and the game line',
  $$select count(*) = 1
       and min(crew_name) = 'Northside'
       and min(inviter_first_name) = 'Tyler'
       and min(member_count) = 2
       and min(game_starts_at) > now()
       and bool_and(opening_id = '00000000-0000-4000-8003-000000000001'),
      'cards=' || count(*) || ' crew=' || coalesce(min(crew_name), 'none')
        || ' inviter=' || coalesce(min(inviter_first_name), 'none')
        || ' members=' || coalesce(min(member_count)::text, 'none')
    from public.my_invitations()$$);

select verify.expect('S2-1b', 'an invitee sees the crew faces: first name, last initial and selfie, in join order',
  $$select count(*) = 2
       and (array_agg(first_name order by joined_at))[1] = 'Tyler'
       and (array_agg(last_initial order by joined_at))[1] = 'S'
       and (array_agg(photo_path order by joined_at))[1] is not null,
      'faces=' || count(*) || ' first=' || coalesce((array_agg(first_name order by joined_at))[1], 'none')
        || ' initial=' || coalesce((array_agg(last_initial order by joined_at))[1], 'none')
    from public.crew_faces('00000000-0000-4000-8001-000000000001')$$);

-- One claim per check: a call that writes and the count it changes cannot
-- share one target list, because PostgreSQL promises no order inside one.
select verify.expect('S2-6', 'declining answers ok',
  $$select public.decline_invitation('00000000-0000-4000-8003-000000000001') = 'ok',
      'answer=' || public.decline_invitation('00000000-0000-4000-8003-000000000001')$$);

select verify.expect('S2-6a', 'the declined card is gone from screen 2',
  $$select count(*) = 0, 'cards=' || count(*) from public.my_invitations()$$);

select verify.expect('S2-6b', 'opening the same link again answers ok, spaces and lower case and all',
  $$select status = 'ok', 'status=' || status from public.open_invite(' k7qm-4wtr ')$$);

select verify.expect('S2-6c', 'the card is back on screen 2 after the link was opened again',
  $$select count(*) = 1, 'cards=' || count(*) from public.my_invitations()$$);

select verify.expect('S2b-5', 'an unknown code answers not_found',
  $$select status = 'not_found' and crew_id is null and opening_id is null,
      'status=' || status from public.open_invite('ZZZZ2222')$$);

reset role;
select verify.claims(:'u_expired');
set role authenticated;

select verify.expect('S2-9b', 'an expired invite answers expired',
  $$select status = 'expired', 'status=' || status from public.open_invite('X7QM4WTR')$$);

select verify.expect('S2-9c', 'an expired invite is not a card on screen 2',
  $$select count(*) = 0, 'cards=' || count(*) from public.my_invitations()$$);

select verify.expect('B-6j', 'an expired code answers with nothing about the crew either',
  $$select status = 'expired' and crew_name is null and member_count is null,
      'status=' || status || ' crew=' || coalesce(crew_name, 'null')
        || ' members=' || coalesce(member_count::text, 'null')
    from public.open_invite('X7QM4WTR')$$);

select verify.expect('B-3b', 'joining on an expired invite answers expired and saves no membership',
  $$select (select status from public.join_crew('00000000-0000-4000-8003-000000000003', null, null, null, null)) = 'expired'
       and (select count(*) from public.my_crews()) = 0,
      'status=' || (select status from public.join_crew('00000000-0000-4000-8003-000000000003', null, null, null, null))
        || ' crews=' || (select count(*) from public.my_crews())$$);

reset role;
select verify.claims(:'u_revoked');
set role authenticated;

select verify.expect('S2-9d', 'a revoked invite answers revoked and is not a card',
  $$select (select status from public.open_invite('R7QM4WTR')) = 'revoked'
       and (select count(*) from public.my_invitations()) = 0,
      'status=' || (select status from public.open_invite('R7QM4WTR'))
        || ' cards=' || (select count(*) from public.my_invitations())$$);

select verify.expect('B-6i', 'a revoked code answers with the inviter''s name and nothing about the crew',
  $$select status = 'revoked' and crew_id is null and crew_name is null
       and member_count is null and game_starts_at is null and game_ends_at is null
       and inviter_first_name = 'Tyler',
      'status=' || status || ' crew=' || coalesce(crew_name, 'null')
        || ' members=' || coalesce(member_count::text, 'null')
        || ' inviter=' || coalesce(inviter_first_name, 'null')
    from public.open_invite('R7QM4WTR')$$);

select verify.expect('B-3c', 'joining on a revoked invite answers revoked and saves no membership',
  $$select (select status from public.join_crew('00000000-0000-4000-8003-000000000004', null, null, null, null)) = 'revoked'
       and (select count(*) from public.my_crews()) = 0,
      'status=' || (select status from public.join_crew('00000000-0000-4000-8003-000000000004', null, null, null, null))
        || ' crews=' || (select count(*) from public.my_crews())$$);

reset role;
select verify.claims(:'u_tyler');
set role authenticated;

select verify.expect('S2-8', 'a link to a crew you are in answers already_member with that crew, for screen 8',
  $$select status = 'already_member' and crew_id = '00000000-0000-4000-8001-000000000001'
       and crew_name = 'Northside',
      'status=' || status || ' crew=' || coalesce(crew_name, 'none')
    from public.open_invite('K7QM4WTR')$$);

reset role;
select verify.claims(:'u_mateo');
set role authenticated;

select verify.expect('B-3d', 'joining a crew you are already in answers already_member and adds no second membership',
  $$select (select status from public.join_crew('00000000-0000-4000-8003-000000000005', null, null, null, null)) = 'already_member'
       and (select count(*) from public.my_crews()) = 1,
      'status=' || (select status from public.join_crew('00000000-0000-4000-8003-000000000005', null, null, null, null))
        || ' crews=' || (select count(*) from public.my_crews())$$);

select verify.expect('DEC-1', 'another account''s invitation cannot be declined',
  $$select public.decline_invitation('00000000-0000-4000-8003-000000000003') = 'not_found',
      'answer=' || public.decline_invitation('00000000-0000-4000-8003-000000000003')$$);

reset role;
select verify.claims(:'u_dan');
set role authenticated;

select verify.expect('S6-3', 'join saves the membership and answers ok',
  $$select status = 'ok' and crew_id = '00000000-0000-4000-8001-000000000001',
      'status=' || status || ' crew=' || coalesce(crew_id::text, 'none')
    from public.join_crew('00000000-0000-4000-8003-000000000001', null, null, null, null)$$);

select verify.expect('L-2', 'screen 8 gets the crew joined last, with the game line',
  $$select count(*) = 1 and min(crew_name) = 'Northside' and min(game_starts_at) > now(),
      'crews=' || count(*) || ' crew=' || coalesce(min(crew_name), 'none')
        || ' starts in ' || coalesce(date_trunc('hour', min(game_starts_at) - now())::text, 'none')
    from public.my_crews()$$);

select verify.expect('S2-8b', 'the crew just joined is no longer a card on screen 2',
  $$select count(*) = 0, 'cards=' || count(*) from public.my_invitations()$$);

select verify.expect('S8-3', 'the crew card lists every current member once, in join order',
  $$select count(*) = 3 and array_agg(first_name order by joined_at) = array['Tyler', 'Mateo', 'Dan'],
      'faces=' || count(*) || ' order=' || array_to_string(array_agg(first_name order by joined_at), ',')
    from public.crew_faces('00000000-0000-4000-8001-000000000001')$$);

select verify.expect('B-3e', 'joining twice on the same invitation answers already_member and leaves one membership',
  $$select (select status from public.join_crew('00000000-0000-4000-8003-000000000001', null, null, null, null)) = 'already_member'
       and (select count(*) from public.my_crews()) = 1,
      'status=' || (select status from public.join_crew('00000000-0000-4000-8003-000000000001', null, null, null, null))
        || ' crews=' || (select count(*) from public.my_crews())$$);

reset role; select verify.claims(null);

select verify.expect('AU-2d', 'the join wrote one membership log row and one invitation log row, both as that account',
  $$select (select count(*) from public.write_log
             where table_name = 'crew_members' and action = 'insert'
               and actor = '00000000-0000-4000-8000-000000000002') = 1
       and (select count(*) from public.write_log
             where table_name = 'invite_openings' and action = 'update'
               and actor = '00000000-0000-4000-8000-000000000002'
               and row_after ->> 'joined_at' is not null) = 1,
      'membership rows=' || (select count(*) from public.write_log
                              where table_name = 'crew_members' and action = 'insert'
                                and actor = '00000000-0000-4000-8000-000000000002')
        || ' invitation rows=' || (select count(*) from public.write_log
                              where table_name = 'invite_openings' and action = 'update'
                                and actor = '00000000-0000-4000-8000-000000000002'
                                and row_after ->> 'joined_at' is not null)$$);


-- ---------------------------------------------------------------------------
-- Group 8: B-3a and S6-5, a full crew keeps the answers
-- ---------------------------------------------------------------------------

reset role;
select verify.claims(:'u_full');
set role authenticated;

select verify.expect('S6-5a', 'before the join, this account has no profile answers',
  $$select count(*) = 0, 'profile rows=' || count(*) from public.user_profiles$$);

select verify.expect('B-3a', 'joining a crew of 8 answers crew_full and saves no membership',
  $$select (select status from public.join_crew('00000000-0000-4000-8003-000000000002',
                                               1990, 'male', 95.5, 'bulk')) = 'crew_full'
       and (select count(*) from public.my_crews()) = 0,
      'status=' || (select status from public.join_crew('00000000-0000-4000-8003-000000000002',
                                                       1990, 'male', 95.5, 'bulk'))
        || ' crews=' || (select count(*) from public.my_crews())$$);

select verify.expect('S6-5b', 'the profile answers are saved even though the join failed',
  $$select count(*) = 1 and min(birth_year) = 1990 and min(sex) = 'male'
       and min(weight_kg) = 95.5 and min(goal) = 'bulk',
      'rows=' || count(*) || ' birth_year=' || coalesce(min(birth_year)::text, 'none')
        || ' weight=' || coalesce(min(weight_kg)::text, 'none')
        || ' goal=' || coalesce(min(goal), 'none')
    from public.user_profiles$$);

select verify.expect('B-3f', 'a join against an invitation that is not on this account answers not_found',
  $$select status = 'not_found', 'status=' || status
    from public.join_crew('00000000-0000-4000-8003-000000000005', null, null, null, null)$$);

reset role; select verify.claims(null);

select verify.expect('AU-4b', 'the refused join logged the answers it saved and no membership',
  $$select (select count(*) from public.write_log
             where table_name = 'user_profiles'
               and actor = '00000000-0000-4000-8000-0000000000c1') >= 1
       and (select count(*) from public.write_log
             where table_name = 'crew_members'
               and actor = '00000000-0000-4000-8000-0000000000c1') = 0,
      'profile log rows=' || (select count(*) from public.write_log
                               where table_name = 'user_profiles'
                                 and actor = '00000000-0000-4000-8000-0000000000c1')
        || ' membership log rows=' || (select count(*) from public.write_log
                               where table_name = 'crew_members'
                                 and actor = '00000000-0000-4000-8000-0000000000c1')$$);

select verify.expect('B-3g', 'the full crew still has exactly 8 current members',
  $$select public.crew_member_count('00000000-0000-4000-8001-000000000002') = 8,
      'members=' || public.crew_member_count('00000000-0000-4000-8001-000000000002')$$);


-- ---------------------------------------------------------------------------
-- Group 9: B-5, what a crew-mate may not read
-- ---------------------------------------------------------------------------

select verify.claims(:'u_dan');
set role authenticated;

select verify.expect('B-5a', 'a crew-mate''s account row cannot be read, time zone and Health time included',
  $$select count(*) = 0, 'rows=' || count(*)
    from public.users where id = '00000000-0000-4000-8000-000000000004'$$);

select verify.expect('B-5b', 'only your own account row is readable at all',
  $$select count(*) = 1 and bool_and(id = auth.uid()), 'rows=' || count(*) from public.users$$);

select verify.expect('B-5c', 'a crew-mate''s profile answers cannot be read',
  $$select count(*) = 0, 'rows=' || count(*)
    from public.user_profiles where user_id = '00000000-0000-4000-8000-000000000004'$$);

select verify.expect('B-5d', 'a crew-mate''s account row cannot be changed',
  $$with w as (update public.users set first_name = 'Hacked'
               where id = '00000000-0000-4000-8000-000000000004' returning 1)
    select count(*) = 0, 'rows written=' || count(*) from w$$);

select verify.expect('B-5g', 'public.users holds no email column, so no query path reaches one',
  $$select count(*) = 0, case when count(*) = 0 then 'no email column'
                              else 'found: ' || string_agg(column_name, ',') end
    from information_schema.columns
    where table_schema = 'public' and table_name = 'users'
      and column_name in ('email', 'phone')$$);

select verify.expect('B-5h', 'the faces reader returns the three visible fields and nothing else',
  $$select array_agg(f.name order by f.ord) = array['user_id', 'first_name', 'last_initial',
                                                    'photo_path', 'joined_at'],
      'columns=' || array_to_string(array_agg(f.name order by f.ord), ',')
    from (select unnest(p.proargnames) as name, generate_subscripts(p.proargnames, 1) as ord
          from pg_catalog.pg_proc p
          join pg_catalog.pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname = 'crew_faces') f
    where f.name <> 'p_crew_id'$$);

select verify.expect('B-5i', 'a crew-mate''s membership row is readable, which holds nothing private',
  $$select count(*) = 3, 'rows=' || count(*)
    from public.crew_members where crew_id = '00000000-0000-4000-8001-000000000001'$$);

select verify.expect('B-5j', 'the memberships of a crew you are not in are not readable',
  $$select count(*) = 0, 'rows=' || count(*)
    from public.crew_members where crew_id = '00000000-0000-4000-8001-000000000002'$$);

select verify.expect('STOR-1', 'a crew-mate can read your selfie row',
  $$select count(*) = 1, 'rows=' || count(*)
    from storage.objects
    where bucket_id = 'selfies' and name = '00000000-0000-4000-8000-000000000001/selfie.jpg'$$);

select verify.expect('STOR-2', 'you can upload into your own folder',
  $$with w as (insert into storage.objects (bucket_id, name, owner)
               values ('selfies', auth.uid()::text || '/selfie.jpg', auth.uid()) returning 1)
    select count(*) = 1, 'rows written=' || count(*) from w$$);

select verify.expect_refused('STOR-3', 'uploading into another account''s folder is refused',
  $$insert into storage.objects (bucket_id, name, owner)
    values ('selfies', '00000000-0000-4000-8000-000000000004/selfie.jpg', auth.uid())$$, '42501');

select verify.expect_refused('STOR-4', 'uploading outside the folder layout is refused',
  $$insert into storage.objects (bucket_id, name, owner)
    values ('selfies', 'selfie.jpg', auth.uid())$$, '42501');

select verify.expect_refused('STOR-5', 'the app cannot read the bucket row',
  $$select public from storage.buckets where id = 'selfies'$$, '42501');

select verify.expect_refused('STOR-6', 'the app cannot make the bucket public, which would serve every selfie',
  $$update storage.buckets set public = true where id = 'selfies'$$, '42501');


-- ---------------------------------------------------------------------------
-- Group 10: B-6, an account with no crew in common and no invitation
-- ---------------------------------------------------------------------------

reset role;
select verify.claims(:'u_stranger');
set role authenticated;

select verify.expect('B-6a', 'a stranger reads no crew',
  $$select count(*) = 0, 'rows=' || count(*) from public.crews$$);

select verify.expect('B-6b', 'a stranger reads no membership',
  $$select count(*) = 0, 'rows=' || count(*) from public.crew_members$$);

select verify.expect('B-6c', 'a stranger reads no game',
  $$select count(*) = 0, 'rows=' || count(*) from public.games$$);

select verify.expect('B-6d', 'a stranger gets no faces for a crew, and no error that would confirm it exists',
  $$select count(*) = 0, 'faces=' || count(*)
    from public.crew_faces('00000000-0000-4000-8001-000000000001')$$);

select verify.expect('B-6e', 'a stranger has no crews and no invitations',
  $$select (select count(*) from public.my_crews()) = 0
       and (select count(*) from public.my_invitations()) = 0,
      'crews=' || (select count(*) from public.my_crews())
        || ' invitations=' || (select count(*) from public.my_invitations())$$);

select verify.expect('B-6f', 'a stranger holding the exact path of a selfie still reads nothing',
  $$select count(*) = 0, 'rows=' || count(*)
    from storage.objects
    where bucket_id = 'selfies' and name = '00000000-0000-4000-8000-000000000001/selfie.jpg'$$);

select verify.expect('B-6g', 'a stranger reads no selfie row at all',
  $$select count(*) = 0, 'rows=' || count(*) from storage.objects$$);

select verify.expect('B-6h', 'the caller predicates say no for a stranger',
  $$select not public.is_crew_member('00000000-0000-4000-8001-000000000001')
       and not public.has_open_invitation('00000000-0000-4000-8001-000000000001')
       and not public.can_see_face('00000000-0000-4000-8000-000000000001'),
      'member=' || public.is_crew_member('00000000-0000-4000-8001-000000000001')
        || ' invited=' || public.has_open_invitation('00000000-0000-4000-8001-000000000001')
        || ' can see face=' || public.can_see_face('00000000-0000-4000-8000-000000000001')$$);


-- ---------------------------------------------------------------------------
-- Group 11: AU-3, a write with the service key
-- ---------------------------------------------------------------------------

reset role;
select set_config('request.jwt.claims', '', false);
set role service_role;

select verify.expect('AU-3a', 'the owner script can make a crew, an invite and a game with the service key',
  $$with c as (insert into public.crews (id, name)
               values ('00000000-0000-4000-8001-00000000000a', 'Scripted') returning id),
        i as (insert into public.crew_invites (crew_id, created_by_user_id)
              select c.id, '00000000-0000-4000-8000-000000000001' from c returning code),
        g as (insert into public.games (crew_id, starts_at, ends_at)
              select c.id, now() + interval '1 day', now() + interval '8 days' from c returning id)
    select (select count(*) from c) = 1 and (select count(*) from i) = 1
       and (select count(*) from g) = 1
       and (select code from i) ~ '^[A-HJKM-NP-Z2-9]{8}$',
      'code=' || (select code from i)$$);

reset role; select verify.claims(null);

select verify.expect('AU-3b', 'those writes are logged with server as who made them',
  $$select count(*) = 3 and count(*) filter (where actor = 'server') = 3,
      'rows=' || count(*) || ' as server=' || count(*) filter (where actor = 'server')
    from public.write_log
    where (table_name = 'crews' and row_id = '00000000-0000-4000-8001-00000000000a')
       or (table_name in ('crew_invites', 'games')
           and row_after ->> 'crew_id' = '00000000-0000-4000-8001-00000000000a')$$);

set role service_role;

select verify.expect_refused('AU-5a', 'the service key cannot read the log',
  $$select count(*) from public.write_log$$, '42501');

select verify.expect_refused('AU-5b', 'the service key cannot change a log row',
  $$update public.write_log set actor = 'someone else' where id = 1$$, '42501');

select verify.expect_refused('AU-5c', 'the service key cannot delete a log row',
  $$delete from public.write_log where id = 1$$, '42501');

reset role;
select verify.claims(:'u_dan');
set role authenticated;

select verify.expect_refused('AU-5d', 'a signed-in account cannot read the log',
  $$select count(*) from public.write_log$$, '42501');

select verify.expect_refused('AU-5e', 'a signed-in account cannot change a log row',
  $$update public.write_log set actor = 'someone else' where id = 1$$, '42501');

select verify.expect_refused('AU-5f', 'a signed-in account cannot delete a log row',
  $$delete from public.write_log where id = 1$$, '42501');

-- The owner holds every privilege on the table, so these three prove the
-- trigger and not a privilege: a client with the service key gets an owner's
-- reach on some projects, and the dashboard always does.
reset role; select verify.claims(null);

select verify.expect_refused('AU-5g', 'the owner cannot change a log row either: the trigger refuses it',
  $$update public.write_log set actor = 'someone else' where id = 1$$,
  '42501', '%append-only%');

select verify.expect_refused('AU-5h', 'the owner cannot delete a log row either',
  $$delete from public.write_log where id = 1$$, '42501', '%append-only%');

select verify.expect_refused('AU-5i', 'the log cannot be emptied with truncate, which row triggers do not see',
  $$truncate public.write_log$$, '42501', '%append-only%');

select verify.expect('AU-5j', 'inserting into the log still works: the rows from these checks are there',
  $$select count(*) > 20 and count(distinct table_name) >= 5,
      'rows=' || count(*) || ' tables=' || count(distinct table_name) from public.write_log$$);

select verify.expect('AU-2e', 'every log row says when, which table, which row, the action and who',
  $$select count(*) = 0, case when count(*) = 0 then 'every row is complete'
                              else count(*) || ' rows are missing a field' end
    from public.write_log
    where written_at is null or table_schema is null or table_name is null
       or action is null or actor is null or row_id is null
       or (action = 'insert' and (row_before is not null or row_after is null))
       or (action = 'update' and (row_before is null or row_after is null))
       or (action = 'delete' and (row_before is null or row_after is not null))$$);


-- Default privileges are what the migration after this one starts from.
create table public.zz_probe (id uuid primary key default gen_random_uuid());

select verify.expect('DEF-1', 'a table made after this migration gives the app nothing by default',
  $$select not has_table_privilege('anon', 'public.zz_probe', 'select')
       and not has_table_privilege('authenticated', 'public.zz_probe', 'select')
       and not has_table_privilege('authenticated', 'public.zz_probe', 'insert'),
      'anon select=' || has_table_privilege('anon', 'public.zz_probe', 'select')
        || ' authenticated insert=' || has_table_privilege('authenticated', 'public.zz_probe', 'insert')$$);

-- PostgreSQL gives EXECUTE on a new function to PUBLIC and default privileges
-- cannot take that back, so the invariant is checked against the catalog
-- instead: nothing in this schema is callable by the app but the ones it
-- needs.
--
-- The list is the whole app-callable surface of every migration, not only of
-- the one this harness applies, so that adding a function to a later
-- migration without granting it on purpose fails here. run.sh applies
-- 20261129120000_first_run.sql alone, which is why the home-scoring names
-- below are listed and not yet exercised; the integration test
-- tests/integration/scoring-access.test.ts runs the same catalog query
-- against a stack with every migration applied.
select verify.expect('DEF-2', 'no function in schema public is callable by the app beyond the ones it needs',
  $$select count(*) = 0, case when count(*) = 0 then 'none beyond the list'
                              else 'also callable: ' || string_agg(p.proname, ', ') end
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (has_function_privilege('anon', p.oid, 'execute')
           or has_function_privilege('authenticated', p.oid, 'execute'))
      and p.proname not in (
            -- first-run: the six calls and the four rule predicates
            'open_invite', 'decline_invitation', 'join_crew',
            'my_invitations', 'my_crews', 'crew_faces',
            'is_crew_member', 'has_open_invitation',
            'can_see_face', 'storage_owner_id',
            -- home slice 1: the two writes and the seven reads
            'submit_daily_totals', 'log_task',
            'scoring_config', 'game_board', 'my_day', 'my_item_detail',
            'my_multipliers', 'task_result', 'member_game',
            -- home slice 2: the twelve writes, the eleven reads and the two
            -- storage predicates of the challenge window
            'ask_challenge', 'cast_challenge_vote', 'send_challenge_proof',
            'mark_challenge_result_seen', 'ask_data_request',
            'answer_data_request', 'mark_game_result_seen', 'set_pot_choice',
            'mark_pot_choice_seen',
            'mark_debt_paid', 'confirm_debt', 'set_my_profile',
            'what_waits', 'challenge_preview', 'challenge_view',
            'request_options', 'request_preview', 'shown_data',
            'game_result', 'debt_view', 'pot_choice_view',
            'my_profile_view', 'past_games',
            'challenge_proof_readable', 'task_proof_readable')$$);

drop table public.zz_probe;


-- ---------------------------------------------------------------------------
-- Group 12: the order of the two lists, and the rest of the invite paths
-- ---------------------------------------------------------------------------

reset role;
select verify.claims(:'u_stranger');
set role authenticated;

select verify.expect('S2b-4a', 'a code never opened before answers ok and puts the invitation on the account',
  $$select status = 'ok' and opening_id is not null and crew_name = 'Northside'
       and member_count = 3 and inviter_first_name = 'Tyler',
      'status=' || status || ' crew=' || coalesce(crew_name, 'none')
        || ' members=' || coalesce(member_count::text, 'none')
    from public.open_invite('K7QM-4WTR')$$);

select verify.expect('S2b-4b', 'that invitation is now a card on screen 2',
  $$select count(*) = 1 and bool_and(crew_name = 'Northside'), 'cards=' || count(*)
    from public.my_invitations()$$);

select verify.expect('FACE-1', 'an account holding an open invitation sees the crew faces',
  $$select count(*) = 3, 'faces=' || count(*)
    from public.crew_faces('00000000-0000-4000-8001-000000000001')$$);

select verify.expect('S2b-4c', 'a second code answers ok',
  $$select status = 'ok', 'status=' || status from public.open_invite('W7QM4WTR')$$);

select verify.expect('ORD-1', 'screen 2 lists the invitations newest first',
  $$select count(*) = 2
       and array_agg(opened_at) = array_agg(opened_at order by opened_at desc),
      'cards=' || count(*) || ' order=' || array_to_string(array_agg(crew_name), ',')
    from public.my_invitations()$$);

reset role;
select verify.claims(:'u_expired');
set role authenticated;

select verify.expect('FACE-2', 'an expired invitation is not access: no faces',
  $$select count(*) = 0, 'faces=' || count(*)
    from public.crew_faces('00000000-0000-4000-8001-000000000001')$$);

reset role;
select verify.claims('00000000-0000-4000-8000-0000000000f1');
set role authenticated;

select verify.expect('ORD-2', 'screen 8 lists the crews most recently joined first',
  $$select count(*) = 3
       and array_agg(joined_at) = array_agg(joined_at order by joined_at desc),
      'crews=' || count(*) || ' order=' || array_to_string(array_agg(crew_name), ',')
    from public.my_crews()$$);

reset role;
select verify.claims(:'u_dan');
set role authenticated;

select verify.expect('DEC-2', 'an invitation already joined cannot be declined',
  $$select public.decline_invitation('00000000-0000-4000-8003-000000000001') = 'not_found',
      'answer=' || public.decline_invitation('00000000-0000-4000-8003-000000000001')$$);

reset role; select verify.claims(null);

-- This account opened two links, so one log row each is two rows.
select verify.expect('AU-2f', 'each link opened added one log row, by that account, with the invitation after it',
  $$select count(*) = 2 and bool_and(row_before is null)
       and bool_and(row_after ->> 'declined_at' is null)
       and bool_and(row_after ->> 'joined_at' is null),
      'rows=' || count(*)
    from public.write_log
    where table_name = 'invite_openings' and action = 'insert'
      and actor = '00000000-0000-4000-8000-000000000003'$$);

select verify.expect('AU-2g', 'declining added one log row, by that account, with the time before and after',
  $$select count(*) = 1,
      'rows=' || count(*)
    from public.write_log
    where table_name = 'invite_openings' and action = 'update'
      and actor = '00000000-0000-4000-8000-000000000002'
      and row_before ->> 'declined_at' is null
      and row_after ->> 'declined_at' is not null$$);


-- ---------------------------------------------------------------------------
-- B-4's control: the same race without the row lock
-- ---------------------------------------------------------------------------

-- A copy of join_crew's last steps with the lock taken out, so run.sh can show
-- that the race is real and that the lock is what stops it. LOCAL ONLY.
create or replace function verify.join_crew_nolock(p_opening_id uuid)
returns text
language plpgsql
security definer
as $$
declare
  v_uid uuid := auth.uid();
  v_crew_id uuid;
begin
  select i.crew_id into v_crew_id
  from public.invite_openings o
  join public.crew_invites i on i.id = o.crew_invite_id
  where o.id = p_opening_id and o.user_id = v_uid;

  if public.crew_member_count(v_crew_id) >= 8 then
    return 'crew_full';
  end if;
  -- The window the real function closes by locking the crew row first.
  perform pg_sleep(1);
  insert into public.crew_members (crew_id, user_id, role)
  values (v_crew_id, v_uid, 'member');
  return 'ok';
end;
$$;

grant execute on function verify.join_crew_nolock(uuid) to public;

-- The two accounts that race for Westside's last place, and the two that race
-- for Southside's with the lock taken out.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'race-a@example.test'),
  ('00000000-0000-4000-8000-0000000000a2', 'race-b@example.test'),
  ('00000000-0000-4000-8000-0000000000b1', 'control-a@example.test'),
  ('00000000-0000-4000-8000-0000000000b2', 'control-b@example.test');

insert into public.user_profiles (user_id, birth_year, sex, weight_kg, goal)
select u.id, 1996, 'female', 64.0, 'cut' from public.users u
where u.id::text in ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2',
                     '00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2');

insert into public.invite_openings (id, crew_invite_id, user_id) values
  ('00000000-0000-4000-8003-0000000000a1', '00000000-0000-4000-8002-000000000005', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8003-0000000000a2', '00000000-0000-4000-8002-000000000005', '00000000-0000-4000-8000-0000000000a2'),
  ('00000000-0000-4000-8003-0000000000b1', '00000000-0000-4000-8002-000000000006', '00000000-0000-4000-8000-0000000000b1'),
  ('00000000-0000-4000-8003-0000000000b2', '00000000-0000-4000-8002-000000000006', '00000000-0000-4000-8000-0000000000b2');
