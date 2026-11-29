-- ===========================================================================
-- first-run: Sign in with Apple and onboarding.
--
-- The iPhone app talks to this database directly: there is no API server in
-- this build, the app ships only the project's public key, and the repo is
-- public. So every rule the app relies on lives here (SPEC section 7.2).
--
-- Apply to an empty Supabase project with psql. See supabase/README.md.
-- supabase/verify/ is a local test harness. Never apply it to a project.
--
-- Order: helpers a table depends on, tables, the write log and its triggers,
-- the caller predicates, row rules, privileges, the functions the app calls,
-- then storage.
--
-- It is one transaction on purpose. Three statements near the end reach into
-- schemas Supabase owns (the trigger on auth.users, the bucket, the rules on
-- storage.objects) and can be refused on a project whose roles are set up
-- differently. Without the transaction, such a refusal would stop the file
-- after the tables exist and before the rules and the privileges are set, and
-- leave every table readable and writable by anyone holding the public key.
-- ===========================================================================

begin;


-- ---------------------------------------------------------------------------
-- 1. Helpers the tables below depend on
-- ---------------------------------------------------------------------------

-- 8 characters from 31 symbols: capitals and digits with the look-alikes
-- 0, O, 1, I and L removed, so a code read off a phone screen cannot be
-- mistyped into another crew's code.
create or replace function public.invite_code_alphabet()
returns text
language sql
immutable
set search_path = ''
as $$ select 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'::text $$;

create or replace function public.generate_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet text := public.invite_code_alphabet();
  v_bytes bytea;
  v_code text;
  v_try int;
begin
  for v_try in 1..10 loop
    -- gen_random_uuid() is filled from PostgreSQL's strong RNG, so a code
    -- cannot be derived from codes already handed out. The 256 % 31 bias is
    -- about 3% per character, which does not matter against 31^8 codes.
    v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, 1 + (get_byte(v_bytes, i) % 31), 1);
    end loop;
    if not exists (select 1 from public.crew_invites i where i.code = v_code) then
      return v_code;
    end if;
  end loop;
  raise exception 'could not find a free invite code in 10 tries';
end;
$$;


-- The first path segment of a storage object name, when it is a uuid.
create or replace function public.storage_owner_id(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~
         '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;


-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------

-- The account. Keyed to auth.users, which keeps the Apple identity, the email
-- and the sessions. The email stays in auth (not exposed through the API), so
-- no query path can reach another person's email at all (B-5).
create table public.users (
  id                      uuid primary key references auth.users (id) on delete cascade,
  first_name              text check (char_length(first_name) between 1 and 30),
  last_name               text check (char_length(last_name) between 1 and 60),
  photo_path              text check (char_length(photo_path) between 1 and 256),
  photo_step_done_at      timestamptz,
  healthkit_connected_at  timestamptz,   -- "Health was asked": Apple hides what was allowed
  timezone                text check (char_length(timezone) between 1 and 64),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  -- photo_path is the object name in the selfies bucket, which starts with the
  -- account's own id. The app may write this column, so without the check a
  -- member could point their face at another member's selfie and show up
  -- under the wrong name in the crew (X-8).
  constraint users_photo_path_is_own
    check (photo_path is null or public.storage_owner_id(photo_path) = id)
);

-- The four onboarding answers. Private to the person, crew-mates included (X-7).
create table public.user_profiles (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null unique references public.users (id) on delete cascade,
  birth_year  int check (birth_year between 1900 and 2099),
  sex         text check (sex in ('female', 'male')),
  weight_kg   numeric(4,1) check (weight_kg between 30.0 and 250.0),
  goal        text check (goal in ('cut', 'bulk', 'maintain')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.crews (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 40),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.crew_members (
  id          uuid primary key default gen_random_uuid(),
  crew_id     uuid not null references public.crews (id) on delete cascade,
  user_id     uuid not null references public.users (id) on delete cascade,
  role        text not null default 'member' check (role in ('owner', 'member')),
  joined_at   timestamptz not null default now(),
  left_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- "Current member" is left_at is null everywhere in this file.
create unique index crew_members_current_unique
  on public.crew_members (crew_id, user_id) where left_at is null;
create index crew_members_user_idx on public.crew_members (user_id) where left_at is null;

create table public.crew_invites (
  id                  uuid primary key default gen_random_uuid(),
  crew_id             uuid not null references public.crews (id) on delete cascade,
  created_by_user_id  uuid references public.users (id) on delete set null,
  code                text not null unique default public.generate_invite_code()
                        check (code ~ '^[A-HJKM-NP-Z2-9]{8}$'),
  expires_at          timestamptz,
  revoked_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- The invitations on an account (SPEC section 11: the gap in data-model.md).
-- Its three states are open (both timestamps null), declined and joined.
create table public.invite_openings (
  id              uuid primary key default gen_random_uuid(),
  crew_invite_id  uuid not null references public.crew_invites (id) on delete cascade,
  user_id         uuid not null references public.users (id) on delete cascade,
  opened_at       timestamptz not null default now(),
  declined_at     timestamptz,
  joined_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (crew_invite_id, user_id)
);

create index invite_openings_user_idx on public.invite_openings (user_id, opened_at desc);

-- This build reads games for one line of text ("Starts Tue 1 Dec."). The games
-- feature adds the rest of data-model.md step 2.
create table public.games (
  id          uuid primary key default gen_random_uuid(),
  crew_id     uuid not null references public.crews (id) on delete cascade,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  voided_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index games_crew_idx on public.games (crew_id, starts_at);


-- ---------------------------------------------------------------------------
-- 3. The write log (SPEC 7.3)
-- ---------------------------------------------------------------------------

-- There is no API layer to log writes, so the database logs them. Nobody reads
-- this from the app: it holds copies of private rows, so only the project's
-- owners read it in the Supabase dashboard.
-- id is a bigint and not a uuid, against the naming conventions, because this
-- is an append-only log and not a domain entity: the sequence is also the order
-- the writes happened in.
create table public.write_log (
  id            bigint generated always as identity primary key,
  written_at    timestamptz not null default now(),
  table_schema  text not null,
  table_name    text not null,
  row_id        uuid,
  action        text not null check (action in ('insert', 'update', 'delete')),
  actor         text not null,
  row_before    jsonb,
  row_after     jsonb
);

create index write_log_row_idx on public.write_log (table_name, row_id, id);
create index write_log_actor_idx on public.write_log (actor, id);

create or replace function public.log_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after jsonb;
begin
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;

  insert into public.write_log (
    table_schema, table_name, row_id, action, actor, row_before, row_after
  ) values (
    tg_table_schema,
    tg_table_name,
    coalesce(v_after ->> 'id', v_before ->> 'id')::uuid,
    lower(tg_op),
    -- The owner script and later server jobs run with the service key, which
    -- carries no account.
    coalesce(auth.uid()::text, 'server'),
    v_before,
    v_after
  );
  return null;
end;
$$;

create or replace function public.write_log_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A client with the service key ignores row rules, so the refusal has to be
  -- a trigger (AU-5). Account deletion will need the one exception SPEC 7.3
  -- names, and that migration adds it here.
  raise exception 'public.write_log is append-only' using errcode = '42501';
end;
$$;

create trigger write_log_no_change
  before update or delete on public.write_log
  for each row execute function public.write_log_append_only();

-- Row triggers do not fire on truncate, so a service key could empty the log
-- without this one.
create trigger write_log_no_truncate
  before truncate on public.write_log
  for each statement execute function public.write_log_append_only();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Every table in this schema is logged, so the rule is a loop over the schema
-- and not a list that a later migration can forget to extend (AU-1).
do $$
declare
  v_table text;
begin
  for v_table in
    select c.relname
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and c.relname <> 'write_log'
    order by c.relname
  loop
    execute format(
      'create trigger log_write after insert or update or delete on public.%I
         for each row execute function public.log_write()', v_table);
    if exists (
      select 1 from pg_catalog.pg_attribute a
      where a.attrelid = ('public.' || quote_ident(v_table))::regclass
        and a.attname = 'updated_at' and a.attnum > 0 and not a.attisdropped
    ) then
      execute format(
        'create trigger set_updated_at before update on public.%I
           for each row execute function public.set_updated_at()', v_table);
    end if;
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------
-- 4. The account row appears with the Apple identity
-- ---------------------------------------------------------------------------

-- Apple sends the name only on the first sign-in and sends it to the app, not
-- always in the token, so the row starts empty and the app writes the name
-- (S1-5) through its column grant below.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Anyone who signed in before this ran, which is Tyler in the plan of SPEC
-- Q6. Without a row here their account cannot be named and join_crew would
-- fail on the foreign key instead of answering a status.
insert into public.users (id) select u.id from auth.users u on conflict (id) do nothing;


-- ---------------------------------------------------------------------------
-- 5. Predicates about the caller
-- ---------------------------------------------------------------------------

-- Each one answers about the caller only, never about a third account, because
-- the row rules below need them and a row rule is evaluated with the caller's
-- rights: is_crew_member(viewer, crew) would have told any signed-in account
-- who is in which crew (B-6).
-- They are SECURITY DEFINER so that a rule on crew_members may ask about
-- crew_members without the rule recursing into itself.

create or replace function public.require_auth_uid()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    -- Every function the app calls runs SECURITY DEFINER. Without this guard a
    -- caller with no session would act with the owner's rights.
    raise exception 'sign in required' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function public.is_crew_member(p_crew_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.crew_members m
    where m.crew_id = p_crew_id
      and m.user_id = auth.uid()
      and m.left_at is null
  );
$$;

create or replace function public.has_open_invitation(p_crew_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.invite_openings o
    join public.crew_invites i on i.id = o.crew_invite_id
    where i.crew_id = p_crew_id
      and o.user_id = auth.uid()
      and o.declined_at is null
      -- An invitation that was joined is a membership, not an open invitation.
      -- Without this, ending a membership would leave the read access behind.
      and o.joined_at is null
      and i.revoked_at is null
      and (i.expires_at is null or i.expires_at > now())
  );
$$;

-- One definition of "whose face may I see": a crew-mate, or someone in a crew
-- I hold an open invitation to (SPEC 7.2). The storage rules use it too.
create or replace function public.can_see_face(p_subject_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_subject_user_id is not null
    and auth.uid() is not null
    and exists (
      select 1
      from public.crew_members subject
      where subject.user_id = p_subject_user_id
        and subject.left_at is null
        and (public.is_crew_member(subject.crew_id)
             or public.has_open_invitation(subject.crew_id))
    );
$$;

create or replace function public.crew_member_count(p_crew_id uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
  from public.crew_members m
  where m.crew_id = p_crew_id and m.left_at is null;
$$;

-- The game line on screens 2 and 8: the running game, else the next one, else
-- nothing. One definition, three callers.
create or replace function public.crew_game_window(p_crew_id uuid)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select g.starts_at, g.ends_at
  from public.games g
  where g.crew_id = p_crew_id
    and g.voided_at is null
    and g.ends_at >= now()
  order by g.starts_at
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- 6. Row rules (SPEC 7.2)
-- ---------------------------------------------------------------------------

alter table public.users           enable row level security;
alter table public.user_profiles   enable row level security;
alter table public.crews           enable row level security;
alter table public.crew_members    enable row level security;
alter table public.crew_invites    enable row level security;
alter table public.invite_openings enable row level security;
alter table public.games           enable row level security;
alter table public.write_log       enable row level security;

-- public.users holds the time zone and the time Health was asked, and a row
-- rule cannot hide a column, so nobody reads anybody else's row. Other
-- people's faces come only from public.crew_faces() (B-5).
create policy users_select_own on public.users
  for select to authenticated using (id = auth.uid());

create policy users_update_own on public.users
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy user_profiles_select_own on public.user_profiles
  for select to authenticated using (user_id = auth.uid());

create policy crews_select_member on public.crews
  for select to authenticated using (public.is_crew_member(id));

create policy crew_members_select_member on public.crew_members
  for select to authenticated using (public.is_crew_member(crew_id));

create policy games_select_member on public.games
  for select to authenticated using (public.is_crew_member(crew_id));

create policy invite_openings_select_own on public.invite_openings
  for select to authenticated using (user_id = auth.uid());

-- No rule on public.crew_invites: reading it would list codes (B-1).
-- No rule on public.write_log: nobody reads it from the app (AU-5).
-- No insert, update or delete rule on any table but public.users: the app's
-- only writes are its own account row and the functions in section 8. That is
-- what refuses a membership written straight into the table (B-2).


-- ---------------------------------------------------------------------------
-- 7. Privileges
-- ---------------------------------------------------------------------------

-- Supabase's default privileges on schema public grant ALL on a new table to
-- anon, authenticated and service_role, so each grant the app needs is spelled
-- out after a revoke. Row rules alone would not have been enough: without the
-- revoke, a signed-in account could insert into public.crews.
revoke all on all tables in schema public from anon, authenticated;

grant select on public.users to authenticated;
-- The only columns the app writes directly (SPEC 7.2: a table rule on your own
-- account row). Everything else on the row is set by the database.
grant update (first_name, last_name, timezone, photo_path,
              photo_step_done_at, healthkit_connected_at)
  on public.users to authenticated;

grant select on public.user_profiles   to authenticated;
grant select on public.crews           to authenticated;
grant select on public.crew_members    to authenticated;
grant select on public.games           to authenticated;
grant select on public.invite_openings to authenticated;

-- The log is append-only for every client, the service key included (AU-5).
-- Its rows are written by the trigger, which runs as the owner.
revoke all on public.write_log from anon, authenticated, service_role;

-- The privileges on functions are at the end of this file, after the last one
-- has been created.


-- ---------------------------------------------------------------------------
-- 8. The functions the app calls
-- ---------------------------------------------------------------------------

-- Screen 2b and every invite link. Puts the invitation on the caller's account
-- and returns only what the card shows.
create or replace function public.open_invite(p_code text)
returns table (status text, opening_id uuid, crew_id uuid, crew_name text,
               inviter_first_name text, member_count int,
               game_starts_at timestamptz, game_ends_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_code text;
  v_invite public.crew_invites;
  v_crew public.crews;
begin
  -- The app strips spaces and hyphens and upper-cases. Do it again here so a
  -- code pasted out of the group chat still resolves.
  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));

  select i.* into v_invite from public.crew_invites i where i.code = v_code;
  if not found then
    status := 'not_found';
    return next;
    return;
  end if;

  select c.* into v_crew from public.crews c where c.id = v_invite.crew_id;

  if public.is_crew_member(v_invite.crew_id) then
    -- S2-8: the app opens screen 8 for this crew, so it gets crew_id back.
    -- Checked before the invite's own state, because a link to a crew you are
    -- in should not fail just because that link was later revoked (L-3).
    status := 'already_member';
  elsif v_invite.revoked_at is not null then
    status := 'revoked';
  elsif v_invite.expires_at is not null and v_invite.expires_at <= now() then
    status := 'expired';
  else
    status := 'ok';
    -- Opening the same link twice is one invitation, and opening a declined
    -- one brings the card back (S2-6).
    insert into public.invite_openings (crew_invite_id, user_id)
    values (v_invite.id, v_uid)
    on conflict (crew_invite_id, user_id) do update
      set opened_at = now(), declined_at = null
    returning invite_openings.id into opening_id;
  end if;

  -- The crew is reported to an account that may see it: one that just put the
  -- invitation on its account, or one already in the crew. A revoked or an
  -- expired code must not keep answering with the crew's member count and
  -- game dates to whoever still holds the link (B-6). The message for those
  -- two is "Ask {first name} for a new link", so the inviter's name is the
  -- one field they carry.
  if status in ('ok', 'already_member') then
    crew_id := v_crew.id;
    crew_name := v_crew.name;
    member_count := public.crew_member_count(v_crew.id);
    select g.starts_at, g.ends_at into game_starts_at, game_ends_at
      from public.crew_game_window(v_crew.id) g;
  end if;

  select u.first_name into inviter_first_name
    from public.users u where u.id = v_invite.created_by_user_id;

  return next;
end;
$$;

create or replace function public.decline_invitation(p_opening_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_declined_at timestamptz;
  v_joined_at timestamptz;
begin
  select o.declined_at, o.joined_at into v_declined_at, v_joined_at
  from public.invite_openings o
  where o.id = p_opening_id and o.user_id = v_uid;

  -- An invitation already joined is not a card on screen 2, so there is nothing
  -- to decline and the app treats it like a card that is gone.
  if not found or v_joined_at is not null then
    return 'not_found';
  end if;

  if v_declined_at is null then
    update public.invite_openings set declined_at = now() where id = p_opening_id;
  end if;
  -- A retry after a dropped reply is 'ok', not an error.
  return 'ok';
end;
$$;

-- Screen 6 Continue, and Join when the profile is already complete. One step:
-- the answers and the membership.
create or replace function public.join_crew(p_opening_id uuid, p_birth_year int,
                                            p_sex text, p_weight_kg numeric,
                                            p_goal text)
returns table (status text, crew_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_crew_id uuid;
  v_revoked_at timestamptz;
  v_expires_at timestamptz;
  v_answers_given boolean := p_birth_year is not null and p_sex is not null
                             and p_weight_kg is not null and p_goal is not null;
  v_answers_absent boolean := p_birth_year is null and p_sex is null
                              and p_weight_kg is null and p_goal is null;
begin
  -- S6-5. Screen 6 is the only place the four answers are collected, so they
  -- are saved before anything can fail, and every failed check below returns a
  -- status instead of raising. A raise would roll the answers back with it and
  -- the person would have to answer all four again.
  if v_answers_given then
    insert into public.user_profiles (user_id, birth_year, sex, weight_kg, goal)
    values (v_uid, p_birth_year, p_sex, p_weight_kg, p_goal)
    on conflict (user_id) do update
      set birth_year = excluded.birth_year,
          sex        = excluded.sex,
          weight_kg  = excluded.weight_kg,
          goal       = excluded.goal;
  elsif v_answers_absent then
    -- All four null means "my profile is already complete". Nobody becomes a
    -- member without the inputs their targets need, so that is checked here
    -- and not trusted. The app never sends this; reaching it is a client bug,
    -- so it raises and shows "Something went wrong. Try again."
    if not exists (
      select 1 from public.user_profiles p
      where p.user_id = v_uid
        and p.birth_year is not null and p.sex is not null
        and p.weight_kg is not null and p.goal is not null
    ) then
      raise exception 'profile is incomplete: send all four answers'
        using errcode = '23502';
    end if;
  else
    raise exception 'send all four profile answers or none of them'
      using errcode = '22023';
  end if;

  select i.crew_id, i.revoked_at, i.expires_at
    into v_crew_id, v_revoked_at, v_expires_at
  from public.invite_openings o
  join public.crew_invites i on i.id = o.crew_invite_id
  where o.id = p_opening_id and o.user_id = v_uid;

  if not found then
    status := 'not_found';
    return next;
    return;
  end if;

  -- B-4. "At most 8 members" is a count across rows, which no constraint can
  -- express, so two accounts joining the last free place must not count at the
  -- same time: both would see 7 and both would insert. Locking the crew row
  -- makes them queue. The second one counts only after the first has
  -- committed, and then sees the crew full.
  -- The lock and the count have to be separate statements of this VOLATILE
  -- function: in one statement the count would run on the snapshot taken
  -- before the lock was granted, which is the bug this guards against.
  -- Everything that reads crew state is below the lock for the same reason.
  perform 1 from public.crews c where c.id = v_crew_id for update;
  if not found then
    status := 'not_found';
    return next;
    return;
  end if;

  crew_id := v_crew_id;

  if public.is_crew_member(v_crew_id) then
    status := 'already_member';
  elsif v_revoked_at is not null then
    status := 'revoked';
  elsif v_expires_at is not null and v_expires_at <= now() then
    status := 'expired';
  elsif public.crew_member_count(v_crew_id) >= 8 then
    status := 'crew_full';   -- a crew has at most 8 people (SPEC section 6)
  else
    insert into public.crew_members (crew_id, user_id, role)
    values (v_crew_id, v_uid, 'member');
    update public.invite_openings
      set joined_at = now(), declined_at = null
      where id = p_opening_id;
    status := 'ok';
  end if;

  return next;
end;
$$;

-- Screen 2. Newest first.
create or replace function public.my_invitations()
returns table (opening_id uuid, crew_id uuid, crew_name text,
               inviter_first_name text, member_count int,
               game_starts_at timestamptz, game_ends_at timestamptz,
               opened_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := public.require_auth_uid();
begin
  return query
    select o.id, c.id, c.name, u.first_name,
           public.crew_member_count(c.id), g.starts_at, g.ends_at, o.opened_at
    from public.invite_openings o
    join public.crew_invites i on i.id = o.crew_invite_id
    join public.crews c on c.id = i.crew_id
    left join public.users u on u.id = i.created_by_user_id
    left join lateral public.crew_game_window(c.id) g on true
    where o.user_id = v_uid
      and o.declined_at is null
      and o.joined_at is null
      and i.revoked_at is null
      and (i.expires_at is null or i.expires_at > now())
      and not public.is_crew_member(c.id)   -- S2-8: no card for a crew you are in
    order by o.opened_at desc;
end;
$$;

-- Screen 8 opens on the crew joined last (L-2).
create or replace function public.my_crews()
returns table (crew_id uuid, crew_name text, joined_at timestamptz,
               game_starts_at timestamptz, game_ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := public.require_auth_uid();
begin
  return query
    select c.id, c.name, m.joined_at, g.starts_at, g.ends_at
    from public.crew_members m
    join public.crews c on c.id = m.crew_id
    left join lateral public.crew_game_window(c.id) g on true
    where m.user_id = v_uid and m.left_at is null
    order by m.joined_at desc;
end;
$$;

-- The faces reader SPEC 7.2 requires: first name, last initial and photo. Never
-- a full last name, never an email, never a profile answer.
create or replace function public.crew_faces(p_crew_id uuid)
returns table (user_id uuid, first_name text, last_initial text,
               photo_path text, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := public.require_auth_uid();
begin
  if not (public.is_crew_member(p_crew_id) or public.has_open_invitation(p_crew_id)) then
    -- An outsider learns nothing, not even that the crew exists (B-6).
    return;
  end if;

  return query
    select m.user_id,
           u.first_name,
           nullif(upper(left(coalesce(u.last_name, ''), 1)), ''),
           u.photo_path,
           m.joined_at
    from public.crew_members m
    join public.users u on u.id = m.user_id
    where m.crew_id = p_crew_id and m.left_at is null
    order by m.joined_at;
end;
$$;



-- ---------------------------------------------------------------------------
-- 9. Storage: the selfies (screen P)
-- ---------------------------------------------------------------------------

-- The size and type limits are here and not only in the app: anyone can sign
-- in with Apple and the public key is in this repo, so without them the bucket
-- is a file host. A 512 by 512 JPEG (SP-6) fits in 2 MB many times over.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('selfies', 'selfies', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

-- A selfie's name is "<account uuid>/<file>", so the folder is the account.
create policy selfies_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'selfies'
              and public.storage_owner_id(name) = auth.uid());

create policy selfies_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'selfies' and public.storage_owner_id(name) = auth.uid())
  with check (bucket_id = 'selfies' and public.storage_owner_id(name) = auth.uid());

-- Holding a selfie's path is not enough: the reader has to be in a crew with
-- its owner, or hold an open invitation to one of their crews (B-6).
create policy selfies_select_visible on storage.objects
  for select to authenticated
  using (bucket_id = 'selfies'
         and (public.storage_owner_id(name) = auth.uid()
              or public.can_see_face(public.storage_owner_id(name))));

-- No delete rule: changing or removing a selfie is out of this build, and
-- account deletion runs with the service key.

-- The bucket row decides whether those rules are consulted at all: setting
-- public = true would serve every selfie to anyone with the path. The app has
-- no business reading or writing this table, and the Storage API does not use
-- these roles.
revoke all on table storage.buckets from anon, authenticated;


-- ---------------------------------------------------------------------------
-- 10. Privileges on functions
-- ---------------------------------------------------------------------------

-- Last in the file on purpose. A function gets Supabase's default privileges
-- for schema public the moment it is created, which hands EXECUTE to anon as
-- well, so the revoke has to come after the last CREATE FUNCTION above.
revoke all on all functions in schema public from public, anon, authenticated, service_role;

-- write_log.id is an identity column, so it has a sequence. Without this, a
-- signed-in account could set the sequence back and every later write would
-- fail on the log's primary key, which fails the write with it.
revoke all on all sequences in schema public from anon, authenticated;

-- Supabase's default privileges hand a new table and a new sequence in this
-- schema to anon and authenticated. The revokes above only reach what exists
-- now, so the default itself is turned off and the next migration starts
-- closed, instead of starting open and hoping somebody remembers to revoke.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- Functions cannot be closed this way. PostgreSQL gives EXECUTE on every new
-- function to PUBLIC, which anon and authenticated are part of, and
-- "alter default privileges ... revoke execute on functions from public" is
-- accepted and then does nothing (measured on PostgreSQL 16.15). So every
-- migration after this one has to end with the revoke above for the functions
-- it adds. The harness check DEF-2 reads the catalog and fails when a function
-- in this schema is executable by anon or authenticated and is not one of the
-- ten the app needs.

-- The six calls the app makes.
grant execute on function public.open_invite(text)                         to authenticated;
grant execute on function public.decline_invitation(uuid)                  to authenticated;
grant execute on function public.join_crew(uuid, int, text, numeric, text) to authenticated;
grant execute on function public.my_invitations()                          to authenticated;
grant execute on function public.my_crews()                                to authenticated;
grant execute on function public.crew_faces(uuid)                          to authenticated;

-- The predicates the row rules and the storage rules are written in. A row
-- rule is evaluated with the caller's rights, so the caller needs these.
grant execute on function public.is_crew_member(uuid)      to authenticated;
grant execute on function public.has_open_invitation(uuid) to authenticated;
grant execute on function public.can_see_face(uuid)        to authenticated;
grant execute on function public.storage_owner_id(text)    to authenticated;

-- The owner script, with the service key, makes the invite codes.
grant execute on function public.generate_invite_code() to service_role;
grant execute on function public.invite_code_alphabet() to service_role;

-- Everything else stays the owner's: require_auth_uid, crew_member_count,
-- crew_game_window and the trigger functions are reached only from inside the
-- functions above, which run as the owner. crew_member_count granted to the
-- app would have told any account how many people are in any crew (B-6).


commit;
