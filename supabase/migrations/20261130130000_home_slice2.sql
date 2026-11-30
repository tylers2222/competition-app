-- ===========================================================================
-- home, slice 2: the three-step challenge, data requests, the end of a game,
-- the pot and the settings screen.
--
-- Same shape as slice 1 and for the same reason: the iPhone app talks to this
-- database directly, there is no API server, the app ships only the project's
-- public key and this repo is public, so every rule the app relies on lives
-- here (home SPEC 8 and 13, first-run SPEC 7.2). The phone writes a vote, a
-- proof, a request, an answer, a pot choice and a paid or confirmed time, each
-- its own row and only its own. Points, results, debts and outcomes are
-- written by the functions in this file and by nothing else (B-13).
--
-- Every length and window that is a sample lives in a row, pinned per game by
-- games.scoring_version: the three challenge stage lengths, the data request
-- answer window and the rule that says when the pot choice closes. Change a
-- row in a test project and the screens' words change with no new code
-- (SC-11, SC-12, C-1).
--
-- What it changes on a live database that has 20261130120000 applied:
--
--   * public.scoring_settings gains five columns: challenge_asking_hours,
--     challenge_proof_hours, challenge_voting_hours, data_request_hours and
--     pot_window. Version 1's row is seeded with the samples of SPEC 5.1
--     (24 h, 24 h, 24 h, 24 h, 'first_day_end') and the defaults are then
--     dropped, so a second scoring version has to state its own.
--   * public.games gains buy_in_cents, currency, repeats, previous_game_id
--     and results_frozen_at. The app already holds SELECT on public.games, so
--     the buy-in and the dates of the next game are readable by the crew,
--     which is what J4.2 and J4.3 show. No existing column is touched.
--   * nine new tables: challenges, challenge_votes, challenge_proofs,
--     challenge_views, data_requests, game_results, pot_choices,
--     pot_choice_views, debts. Each one gets the write log trigger from the
--     same loop slice 1 uses, row rules on with no policy, and no privilege
--     for the app.
--   * one new private storage bucket, challenge-proofs, with an insert rule
--     and two select rules, and one more select rule on the existing
--     task-proofs bucket (the challenge window of C-13 and B-11). No existing
--     rule is dropped or changed.
--   * public.close_due_days(uuid) is replaced, same signature and same
--     answer for slice 1's callers: it still closes the days that are due
--     first, and then settles the challenge stages, the data request
--     deadlines and the results, debts and next game of a game that has
--     ended. Every read closes the game it reads, as before, so a project
--     without pg_cron still settles for anyone who opens the app.
--   * public.member_game(uuid, uuid) is replaced, same signature: each row
--     gains its scored item's id, whether it can be challenged and the
--     challenge on it, and the screen gains the decline cards of J3.4 and
--     whether the request button may be shown.
--   * twenty-five new functions callable by the app and eighteen more that
--     stay the owner's, plus the two replaced in place above. The migration
--     ends with the revoke of every function in the schema and the grants of
--     exactly the app-callable list -- all forty-four of them, the earlier
--     migrations' included, because the revoke takes their grants too -- as
--     supabase/README.md asks.
--   * the pg_cron job is left exactly as it is: the same name, the same
--     command (select public.close_due_days();) and the same 15 minutes. The
--     new work hangs off that one function.
--
-- Apply after 20261130120000_home_scoring.sql. One transaction, for the
-- reason the first two give: the bucket and the rules on storage.objects can
-- be refused on a project whose roles are set up differently, and a
-- half-applied file would leave tables with no rules on them.
--
-- Order: the settings, the game's columns, the tables, the write log, row
-- rules and privileges, the helpers, the closes, what the phone writes, what
-- the app reads, storage, then the function revoke and grants.
-- ===========================================================================

begin;


-- ---------------------------------------------------------------------------
-- 1. The settings these screens read (SPEC 5.1, C-1, N-1)
-- ---------------------------------------------------------------------------

-- The three stage lengths, the answer window and the pot rule. They are
-- columns of the version's own row, so J2.2's "He gets 24 h to add a photo"
-- and J3.2's "Answer in 20 h" are read from data and never written into a
-- screen (SC-12, X-14).
--
-- `add column if not exists`, so applying the file twice changes nothing: the
-- live database already has slice 1 on it and a migration that cannot be run
-- again is a migration you cannot retry after a connection drop.
--
-- Each one is added with the sample as its default, which is what fills in the
-- row version 1 already has, and the default is then dropped. After that the
-- sample lives only in the row: a second scoring version has to say what its
-- stages are, and nothing in this file has a number of its own.
alter table public.scoring_settings
  add column if not exists challenge_asking_hours int not null default 24
    check (challenge_asking_hours between 0 and 168);
alter table public.scoring_settings
  add column if not exists challenge_proof_hours int not null default 24
    check (challenge_proof_hours between 0 and 168);
alter table public.scoring_settings
  add column if not exists challenge_voting_hours int not null default 24
    check (challenge_voting_hours between 0 and 168);
alter table public.scoring_settings
  add column if not exists data_request_hours int not null default 24
    check (data_request_hours between 0 and 168);

-- When the pot choice closes, as a rule and not as an instant: 'first_day_end'
-- is the end of the game's first day in the crew's own zone (SPEC 5.1's
-- assumption), 'game_start' closes it the moment the game starts and
-- 'game_end' leaves it open for the whole game. Whatever it says, the window
-- never outlives the game.
alter table public.scoring_settings
  add column if not exists pot_window text not null default 'first_day_end'
    check (pot_window in ('first_day_end', 'game_start', 'game_end'));

alter table public.scoring_settings alter column challenge_asking_hours drop default;
alter table public.scoring_settings alter column challenge_proof_hours  drop default;
alter table public.scoring_settings alter column challenge_voting_hours drop default;
alter table public.scoring_settings alter column data_request_hours     drop default;
alter table public.scoring_settings alter column pot_window             drop default;


-- ---------------------------------------------------------------------------
-- 2. The game: the buy-in, and the next game (DM step 2 and step 6, E-3)
-- ---------------------------------------------------------------------------

-- One buy-in per game, set at setup and frozen for the game (DM step 6). It
-- can be zero, which is a game with no pot: J4.3 is not shown and no debt is
-- written. Money is held in whole cents, because the pot is split to the cent
-- (P-1) and a split of a float does not add back up.
--
-- The sample is $10, and it is written by the setup script and not by this
-- file: a buy-in seeded here would put money on every crew's game, and the
-- app may never write one (P-4, B-13).
alter table public.games
  add column if not exists buy_in_cents int not null default 0
    check (buy_in_cents >= 0 and buy_in_cents <= 100000000);
alter table public.games
  add column if not exists currency text not null default 'USD'
    check (currency ~ '^[A-Z]{3}$');

-- Games run back to back (DM step 2): when this one repeats, the next one
-- starts the moment it ends, with the same length, the same buy-in and the
-- same crew, and points back at it (E-3). Nothing starts a repeat on its own:
-- `repeats` is false until setup says otherwise.
alter table public.games
  add column if not exists repeats boolean not null default false;
alter table public.games
  add column if not exists previous_game_id uuid references public.games (id) on delete set null;

-- One next game per game, so the close can be run as often as it likes and
-- never makes a second one (E-3).
create unique index if not exists games_one_next_per_game
  on public.games (previous_game_id) where previous_game_id is not null;

-- When this game's results, places, outcomes and debts were frozen (E-1).
-- Only ever set, never cleared: once it is set, nothing writes a result of
-- this game again, which is the same promise scored_items.closed_at makes
-- about a day (SC-14).
alter table public.games
  add column if not exists results_frozen_at timestamptz;


-- ---------------------------------------------------------------------------
-- 3. The challenge, its votes and its proof (DM step 5, SPEC 6 journey 2)
-- ---------------------------------------------------------------------------

-- A player challenges one scored item of another player: a task or a whole
-- non-negotiable day. It moves through three stages, each with its own end
-- time, and closes with an outcome (DM 10.2).
--
--   asking   the crew votes on whether to challenge at all. The asker's yes
--            is written with the challenge, so a challenge is never a stage
--            with no votes in it (C-4).
--   proof    the challenged person may send a photo, a text, or both. Sending
--            ends this stage at once (C-12).
--   voting   the crew votes keep or strike on the evidence (C-14).
--   closed   with not_challenged, kept or struck.
--
-- stage_ends_at is the earlier of the stage's start plus its length and the
-- game end, so no stage ever outlives the game (C-5, C-15, C-16).
create table public.challenges (
  id                  uuid primary key default gen_random_uuid(),
  game_id             uuid not null references public.games (id) on delete cascade,
  -- The score under challenge. One challenge per scored item, and a scored
  -- item belongs to one game, so this is also "one per scored item per game"
  -- (C-2).
  scored_item_id      uuid not null unique references public.scored_items (id) on delete cascade,
  challenged_user_id  uuid not null references public.users (id) on delete cascade,
  asked_by_user_id    uuid not null references public.users (id) on delete cascade,
  stage               text not null check (stage in ('asking', 'proof', 'voting', 'closed')),
  stage_ends_at       timestamptz not null,
  outcome             text check (outcome in ('not_challenged', 'kept', 'struck')),
  opened_at           timestamptz not null default now(),
  proof_opened_at     timestamptz,
  voting_opened_at    timestamptz,
  closed_at           timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- An outcome is what "closed" means, so neither can be there without the
  -- other: a closed challenge with no outcome would read as a live stage to
  -- every screen.
  constraint challenges_outcome_is_closed
    check ((stage = 'closed') = (outcome is not null)
           and (stage = 'closed') = (closed_at is not null)),
  constraint challenges_not_own_score
    check (challenged_user_id <> asked_by_user_id)
);

create index challenges_game_idx on public.challenges (game_id, stage);
create index challenges_challenged_idx on public.challenges (challenged_user_id);

-- One vote per eligible player per stage: yes or no in asking, keep or strike
-- in voting. The challenged person cannot vote and a non-player cannot vote
-- (C-8, B-12), which cast_challenge_vote() checks; the unique index is what
-- makes a second vote in a stage impossible even if two presses race (C-7).
create table public.challenge_votes (
  id             uuid primary key default gen_random_uuid(),
  challenge_id   uuid not null references public.challenges (id) on delete cascade,
  stage          text not null check (stage in ('asking', 'voting')),
  voter_user_id  uuid not null references public.users (id) on delete cascade,
  vote           text not null check (vote in ('yes', 'no', 'keep', 'strike')),
  cast_at        timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (challenge_id, stage, voter_user_id),
  -- Each stage has its own two answers, so a row cannot hold the other
  -- stage's word and a tally never has to guess which stage it is counting.
  constraint challenge_votes_vote_matches_stage check (
    (stage = 'asking' and vote in ('yes', 'no'))
    or (stage = 'voting' and vote in ('keep', 'strike'))
  )
);

-- What the challenged person sends in the proof stage: a photo, a text, or
-- both, and never neither (C-11). It hangs off the challenge and not off the
-- task, so a Health day (a run) can carry proof too (DM 10.2).
--
-- The photo lives in the private challenge-proofs bucket, in the owner's own
-- folder. The folder is checked here as well as in the storage rule, because
-- the app can call the function with any path it likes.
create table public.challenge_proofs (
  id            uuid primary key default gen_random_uuid(),
  challenge_id  uuid not null unique references public.challenges (id) on delete cascade,
  user_id       uuid not null references public.users (id) on delete cascade,
  photo_path    text check (char_length(photo_path) between 1 and 256),
  body          text check (char_length(body) between 1 and 500),
  sent_at       timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint challenge_proofs_something_sent
    check (photo_path is not null or body is not null),
  constraint challenge_proofs_photo_is_own
    check (photo_path is null or public.storage_owner_id(photo_path) = user_id)
);

-- Who has opened the result of a challenge (J2.7, "shown once to every
-- player ... until they open it or the game ends"). One row per player per
-- challenge; the row's existence is the whole fact.
create table public.challenge_views (
  id            uuid primary key default gen_random_uuid(),
  challenge_id  uuid not null references public.challenges (id) on delete cascade,
  user_id       uuid not null references public.users (id) on delete cascade,
  seen_at       timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (challenge_id, user_id)
);

-- A vote and a proof cannot be changed after they are sent (C-7, C-11, and
-- J2.5's "Proof cannot be changed after sending"). No function in this file
-- updates either one and the app holds no privilege on the tables, so this
-- trigger is the belt on top of that: it refuses an update even from the
-- service key, which ignores row rules.
--
-- Only an update. A delete is left alone on purpose, because these rows hang
-- off accounts and challenges by `on delete cascade`, and the migration that
-- adds account deletion (SPEC 11.2, item 6) has to be able to take an
-- account's rows with it. Nothing in the app can reach a delete: no
-- privilege is granted on the tables and no function deletes.
create or replace function public.refuse_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'public.% rows cannot be changed', tg_table_name using errcode = '42501';
end;
$$;

create trigger challenge_votes_no_update before update on public.challenge_votes
  for each row execute function public.refuse_update();

create trigger challenge_proofs_no_update before update on public.challenge_proofs
  for each row execute function public.refuse_update();


-- ---------------------------------------------------------------------------
-- 4. Data requests (DM step 5, SPEC 6 journey 3)
-- ---------------------------------------------------------------------------

-- "Dan asks to see Jonas's sleep for this game so far" (J3.1): one requester,
-- one owner, one item, one period. The period is fixed when the request is
-- asked, as two dates, so that "this game so far" cannot grow later and a
-- shown period stays exactly what the owner agreed to (R-5).
--
-- An answer is 'shown', 'declined' or 'not_answered'. Showing is permanent and
-- there is no path that takes it back (R-3). No answer by the deadline is
-- 'not_answered', shown to the crew like a decline (R-4).
--
-- seen_at is when the requester opened the answer, which is what makes the
-- "Jonas showed you his sleep" row on Home go away (6.6, W-1). The screens the
-- row opens mark it: shown_data() for a show, and the owner's game for a
-- decline.
create table public.data_requests (
  id                 uuid primary key default gen_random_uuid(),
  game_id            uuid not null references public.games (id) on delete cascade,
  requester_user_id  uuid not null references public.users (id) on delete cascade,
  owner_user_id      uuid not null references public.users (id) on delete cascade,
  scoring_item_id    uuid not null references public.scoring_items (id),
  period             text not null check (period in ('today', 'game_so_far')),
  first_day          date not null,
  last_day           date not null,
  asked_at           timestamptz not null default now(),
  answer_deadline    timestamptz not null,
  answer             text check (answer in ('shown', 'declined', 'not_answered')),
  answered_at        timestamptz,
  seen_at            timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint data_requests_days_in_order check (last_day >= first_day),
  constraint data_requests_not_own check (requester_user_id <> owner_user_id),
  constraint data_requests_answer_has_a_time
    check ((answer is null) = (answered_at is null))
);

-- One open request per requester, owner and item (R-1). Partial, because the
-- same three may ask again once the first one has been answered — for another
-- period.
create unique index data_requests_one_open
  on public.data_requests (requester_user_id, owner_user_id, scoring_item_id)
  where answer is null;

create index data_requests_owner_idx on public.data_requests (owner_user_id, game_id);
create index data_requests_requester_idx on public.data_requests (requester_user_id, game_id);


-- ---------------------------------------------------------------------------
-- 5. The end of a game: results, the pot and the debts (DM step 6, SPEC 6 J4)
-- ---------------------------------------------------------------------------

-- Each player's frozen result (E-1, E-2). Written once, by the server, at the
-- first close after the game ended, from the ledger sums as they stood. Ties
-- share a place and joint winners and joint losers each get the outcome.
--
-- DM step 2 put these three facts on game_participants. They are a table of
-- their own because they are a different kind of fact from "who plays": a
-- participant row is written when the game starts and read on every scoring
-- path, and this row is written once at the end and carries the per-player
-- "seen" time J4.1 needs. game_participants is left exactly as slice 1 wrote
-- it, so nothing that reads it changes.
create table public.game_results (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references public.games (id) on delete cascade,
  user_id       uuid not null references public.users (id) on delete cascade,
  final_points  int not null,
  place         int not null check (place >= 1),
  outcome       text not null check (outcome in ('winner', 'loser', 'neither')),
  frozen_at     timestamptz not null default now(),
  -- J4.1 is shown on the first open after the game ends, once per player.
  seen_at       timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (game_id, user_id)
);

-- Each player's own choice: in the pot, or playing for the title only (DM
-- step 6, N-1). It can be changed until the window closes; a player with no
-- row when it closes is out, which is why there is no row for "no choice" and
-- no default (N-1: nobody joins the pot once they can see they are winning).
create table public.pot_choices (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references public.games (id) on delete cascade,
  user_id     uuid not null references public.users (id) on delete cascade,
  in_pot      boolean not null,
  chosen_at   timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (game_id, user_id)
);

-- Who has been shown the pot choice for a game (J4.3, "shown on the first
-- open of a game that has a buy-in while the choice is open").
--
-- It is its own table and not a time on pot_choices, because the screen is
-- shown before there is a choice to hang it off, and a pot_choices row
-- written to record that a screen opened would be a choice the person never
-- made: no row there is "has not chosen", which is what makes N-1 work.
--
-- The "what waits" row is a different fact and stays until they choose
-- (W-1); this is only what stops the screen opening itself twice.
create table public.pot_choice_views (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references public.games (id) on delete cascade,
  user_id     uuid not null references public.users (id) on delete cascade,
  seen_at     timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (game_id, user_id)
);

-- Who owes whom when a game ends (DM step 6, P-1 to P-4). The amount is in
-- cents and comes from the game's buy-in, never from a screen (N-2). The app
-- never holds or moves money: there is no payment detail on this row and no
-- function that takes one (P-4). The payer marks it paid and the payee
-- confirms, and only in that order (P-3).
create table public.debts (
  id              uuid primary key default gen_random_uuid(),
  game_id         uuid not null references public.games (id) on delete cascade,
  payer_user_id   uuid not null references public.users (id) on delete cascade,
  payee_user_id   uuid not null references public.users (id) on delete cascade,
  amount_cents    int not null check (amount_cents > 0),
  currency        text not null check (currency ~ '^[A-Z]{3}$'),
  marked_paid_at  timestamptz,
  confirmed_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (game_id, payer_user_id, payee_user_id),
  constraint debts_not_to_self check (payer_user_id <> payee_user_id),
  -- P-3: a payee can only confirm what the payer has marked.
  constraint debts_confirmed_after_marked
    check (confirmed_at is null or marked_paid_at is not null)
);

create index debts_payer_idx on public.debts (payer_user_id);
create index debts_payee_idx on public.debts (payee_user_id);


-- ---------------------------------------------------------------------------
-- 6. The write log (first-run SPEC 7.3, B-10)
-- ---------------------------------------------------------------------------

-- The same loop over the tables that are still missing the triggers, copied
-- from 20261130120000_home_scoring.sql as supabase/README.md asks, so no list
-- has to be kept in step with the schema (AU-1).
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
      and not exists (
        select 1
        from pg_catalog.pg_trigger t
        join pg_catalog.pg_proc p on p.oid = t.tgfoid
        join pg_catalog.pg_namespace pn on pn.oid = p.pronamespace
        where t.tgrelid = c.oid and not t.tgisinternal
          and pn.nspname = 'public' and p.proname = 'log_write')
    order by c.relname
  loop
    execute format(
      'create trigger log_write after insert or update or delete on public.%I
         for each row execute function public.log_write()', v_table);
  end loop;

  for v_table in
    select c.relname
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and exists (
        select 1 from pg_catalog.pg_attribute a
        where a.attrelid = c.oid and a.attname = 'updated_at'
          and a.attnum > 0 and not a.attisdropped)
      and not exists (
        select 1
        from pg_catalog.pg_trigger t
        join pg_catalog.pg_proc p on p.oid = t.tgfoid
        join pg_catalog.pg_namespace pn on pn.oid = p.pronamespace
        where t.tgrelid = c.oid and not t.tgisinternal
          and pn.nspname = 'public' and p.proname = 'set_updated_at')
    order by c.relname
  loop
    execute format(
      'create trigger set_updated_at before update on public.%I
         for each row execute function public.set_updated_at()', v_table);
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------
-- 7. Row rules and privileges (B-8, B-11, B-12, B-13)
-- ---------------------------------------------------------------------------

-- Not one of these tables is readable or writable from the app, not even on
-- your own row, for the reason slice 1 gives: the surest way to hold B-8 and
-- B-13 is to leave no table path at all. Every read goes through one of the
-- functions in section 13, which hand out a vote count and never a voter's
-- name, a challenged number only while the stage allows it, and a result or a
-- debt that only the server has ever written.
--
-- Row rules are on with no policy on purpose: a table with RLS on and no
-- policy answers nothing to anon or authenticated even if a later migration
-- grants select by accident.
alter table public.challenges       enable row level security;
alter table public.challenge_votes  enable row level security;
alter table public.challenge_proofs enable row level security;
alter table public.challenge_views  enable row level security;
alter table public.data_requests    enable row level security;
alter table public.game_results     enable row level security;
alter table public.pot_choices      enable row level security;
alter table public.pot_choice_views enable row level security;
alter table public.debts            enable row level security;

-- Named one by one, and never `all tables in schema public`: revoking a
-- privilege on a table also revokes the column privileges on it, so that form
-- would take away the first migration's column grant on public.users and with
-- it the app's own name, photo and time zone writes (docs/stack-notes.md,
-- PostgreSQL 17).
revoke all on
  public.challenges, public.challenge_votes, public.challenge_proofs,
  public.challenge_views, public.data_requests, public.game_results,
  public.pot_choices, public.pot_choice_views, public.debts
  from anon, authenticated;

-- service_role keeps Supabase's default access, as in slice 1: it is the
-- setup script and the timed job, and it never reaches the app (B-7).


-- ---------------------------------------------------------------------------
-- 8. Helpers: stage lengths, the tally, what a stage shows, the pot window
-- ---------------------------------------------------------------------------

-- Every one of these is reached from the functions below, which run as the
-- owner, so none is granted to the app except the two storage predicates at
-- the end of this section, which a storage rule evaluates with the caller's
-- own rights (DEF-2).

-- When a stage that starts at p_from ends: its length from the settings, and
-- never past the game end (C-5, C-15, C-16). The length is a row, so the
-- words on J2.2 and the clock on J2.3 are the same number (C-1).
create or replace function public.challenge_stage_ends_at(
  p_game_id uuid, p_stage text, p_from timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select least(
    p_from + make_interval(hours => case p_stage
      when 'asking' then st.challenge_asking_hours
      when 'proof'  then st.challenge_proof_hours
      else               st.challenge_voting_hours
    end),
    g.ends_at)
  from public.games g
  join public.scoring_settings st on st.scoring_version = g.scoring_version
  where g.id = p_game_id;
$$;

-- How many players may vote, how many have, and the split, for both stages at
-- once. One definition, read by the close and by every screen: J2.3's "1 of 3
-- have voted" and J2.7's "Keep the points 3 / Strike them 1" are this
-- function (C-4, C-14).
--
-- Eligible is every player in the game but the challenged person (C-8).
create or replace function public.challenge_tally(p_challenge_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'eligible', greatest(
      (select count(*) from public.game_participants p where p.game_id = c.game_id) - 1, 0)::int,
    'asking_voted', (select count(*) from public.challenge_votes v
                      where v.challenge_id = c.id and v.stage = 'asking')::int,
    'yes', (select count(*) from public.challenge_votes v
             where v.challenge_id = c.id and v.stage = 'asking' and v.vote = 'yes')::int,
    'no', (select count(*) from public.challenge_votes v
            where v.challenge_id = c.id and v.stage = 'asking' and v.vote = 'no')::int,
    'voting_voted', (select count(*) from public.challenge_votes v
                      where v.challenge_id = c.id and v.stage = 'voting')::int,
    'keep', (select count(*) from public.challenge_votes v
              where v.challenge_id = c.id and v.stage = 'voting' and v.vote = 'keep')::int,
    'strike', (select count(*) from public.challenge_votes v
                where v.challenge_id = c.id and v.stage = 'voting' and v.vote = 'strike')::int)
  from public.challenges c
  where c.id = p_challenge_id;
$$;

-- Whether the crew may see the evidence right now: the challenged day's total
-- (or the task's words and its proof) and the challenge proof. From the proof
-- stage until the challenge closes, and not before or after (C-13, C-18,
-- B-11).
--
-- It does not simply read the stage, because a stage's end time is a fact and
-- the close that acts on it is a job: between a proof stage's end and the
-- close that opens the vote, the stored stage is still 'proof' with an end
-- time in the past. So the window is bounded by the latest instant this
-- challenge could still be open — the voting stage's own length after the
-- proof stage ended, capped at the game end — and a project where nothing
-- ever ran the close does not leave a number readable for ever.
--
-- The read functions call close_due_days() first, so in practice the stored
-- stage is the live one and this bound never shows.
create or replace function public.challenge_shows_evidence(p_challenge_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select c.stage in ('proof', 'voting')
     and now() < case c.stage
           when 'proof' then least(
             c.stage_ends_at + make_interval(hours => st.challenge_voting_hours), g.ends_at)
           else c.stage_ends_at
         end
  from public.challenges c
  join public.games g on g.id = c.game_id
  join public.scoring_settings st on st.scoring_version = g.scoring_version
  where c.id = p_challenge_id;
$$;

-- Can this person challenge this score (G-5, C-3)? Not their own, not in a
-- game that has not started or has ended, not a struck score, not a row with
-- no points behind it (a day with no data, a day that scored nothing, a task
-- still waiting for a score), and not one that has been challenged already in
-- this game (C-2).
--
-- base_points and not total_points is the test, because a day that earned
-- seven and took a two-point penalty is a claim worth challenging, and a day
-- whose only row is the penalty is not.
create or replace function public.challengeable(p_scored_item_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.struck_at is null
     and not s.no_data
     and coalesce(s.base_points, 0) > 0
     and s.user_id <> p_user_id
     and public.game_state(s.game_id) = 'running'
     and public.plays_game(s.game_id, p_user_id)
     and not exists (select 1 from public.challenges c where c.scored_item_id = s.id)
  from public.scored_items s
  where s.id = p_scored_item_id;
$$;

-- Why a row cannot be challenged, for the screen that has to say so. The same
-- conditions as above, in the order the person would meet them.
create or replace function public.challenge_refusal(p_scored_item_id uuid, p_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_item public.scored_items;
begin
  select s.* into v_item from public.scored_items s where s.id = p_scored_item_id;

  if not found then return 'not_found'; end if;
  if not public.plays_game(v_item.game_id, p_user_id) then return 'not_allowed'; end if;
  if v_item.user_id = p_user_id then return 'own_score'; end if;
  if public.game_state(v_item.game_id) <> 'running' then return 'game_not_running'; end if;
  if v_item.struck_at is not null then return 'struck'; end if;
  if v_item.no_data or coalesce(v_item.base_points, 0) <= 0 then return 'no_points'; end if;
  if exists (select 1 from public.challenges c where c.scored_item_id = p_scored_item_id) then
    return 'already_challenged';
  end if;

  return null;
end;
$$;

-- What a scored item is worth, from the ledger itself: the live rows under it.
-- For a struck row that is what it was worth before the strike, which is the
-- crossed-out "+14" of J2.7; for every other row it is total_points.
create or replace function public.scored_item_points(p_scored_item_id uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(e.points), 0)::int
  from public.score_entries e
  where e.scored_item_id = p_scored_item_id and e.superseded_at is null;
$$;

-- When the pot choice closes for a game: the rule from the settings, read in
-- the crew's own zone, and never past the game end (N-1).
--
-- The crew's zone and not each player's, because this is one window for one
-- game: read per player, the same game would close for a player in Sydney
-- while it was still open in Berlin, and the pot would depend on where you
-- stood rather than on when you chose.
create or replace function public.pot_window_ends_at(p_game_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select least(
    case st.pot_window
      when 'first_day_end' then public.day_start_at(g.first_day + 1, g.time_zone)
      when 'game_start'    then g.starts_at
      else                      g.ends_at
    end,
    g.ends_at)
  from public.games g
  join public.scoring_settings st on st.scoring_version = g.scoring_version
  where g.id = p_game_id
    and g.first_day is not null
    and g.time_zone is not null;
$$;

create or replace function public.pot_window_open(p_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select g.buy_in_cents > 0
     and public.game_state(p_game_id) in ('upcoming', 'running')
     and now() < public.pot_window_ends_at(p_game_id)
  from public.games g
  where g.id = p_game_id;
$$;

-- Is this player in the pot? No row is out, which is what N-1 says about a
-- player who never chose.
create or replace function public.in_pot(p_game_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pot_choices c
    where c.game_id = p_game_id and c.user_id = p_user_id and c.in_pot);
$$;

-- The two predicates a storage rule is written in. A row rule and a storage
-- rule are evaluated with the caller's own rights, so these two are granted
-- to the app at the end of the file; they are SECURITY DEFINER because the
-- caller holds no privilege on the tables they read.

-- A challenge proof object, for a player in the game who is not its owner:
-- readable while the challenge shows its evidence (C-13, B-11). The owner's
-- own access is a rule of its own, next to this one.
create or replace function public.challenge_proof_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.challenge_proofs p
    join public.challenges c on c.id = p.challenge_id
    where p.photo_path = p_name
      and public.plays_game(c.game_id)
      and public.challenge_shows_evidence(c.id));
$$;

-- A task proof object, the same way: the crew sees a task's own proof while a
-- challenge of that task shows its evidence, and not before or after (C-13,
-- DM 10.2's task_proofs row). The owner's own access is the rule slice 1
-- already wrote.
create or replace function public.task_proof_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.task_proofs tp
    join public.scored_items s on s.task_id = tp.task_id
    join public.challenges c on c.scored_item_id = s.id
    where tp.path = p_name
      and public.plays_game(c.game_id)
      and public.challenge_shows_evidence(c.id));
$$;


-- ---------------------------------------------------------------------------
-- 9. The closes: a stage, a deadline, and the end of a game
-- ---------------------------------------------------------------------------

-- Closing one challenge with an outcome. A strike is the one outcome that
-- touches points, and it goes through strike_scored_item(), which is the only
-- writer of a strike: it removes every ledger row under the scored item from
-- the board and scores the item's later days again, so the streak built on a
-- struck day breaks (C-17, SC-8). After the game has ended it takes its own
-- points and rescores nothing (SC-14).
create or replace function public.close_challenge(
  p_challenge_id uuid, p_outcome text, p_at timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_challenge public.challenges;
begin
  select c.* into v_challenge from public.challenges c where c.id = p_challenge_id;
  if not found or v_challenge.stage = 'closed' then return; end if;

  update public.challenges
     set stage = 'closed', outcome = p_outcome, closed_at = p_at
   where id = p_challenge_id;

  if p_outcome = 'struck' then
    perform public.strike_scored_item(v_challenge.scored_item_id, 'struck by the crew');
  end if;
end;
$$;

-- Move one challenge on by one step, if it is due. Answers whether it moved,
-- so the caller can run it again: a challenge nobody looked at for three days
-- has three steps to take, and each one's end time is read from the step
-- before it rather than from the moment the job happened to run.
--
-- The rules, in the order they are checked:
--
--   * At the game's end an open challenge closes at once. In the first two
--     stages the points stay; in the voting stage the votes cast decide
--     (C-16, DM step 2).
--   * The asking stage closes when every eligible player has voted or at its
--     end time, whichever is first (C-5), and passes when yes outnumbers no
--     among the votes cast, the asker's yes included. A tie fails, and a
--     failure closes the challenge as not_challenged with the points
--     untouched (C-4, C-6).
--   * The proof stage ends at its end time, and the vote on the proof opens
--     whether or not proof was sent (C-12). Sending proof ends it at once,
--     which send_challenge_proof() does.
--   * The voting stage closes when every eligible player has voted or at its
--     end time (C-15), and strikes only with more strike votes than keep
--     votes among the votes cast; a tie or no votes keeps them (C-14).
create or replace function public.advance_challenge(p_challenge_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_challenge public.challenges;
  v_game public.games;
  v_tally jsonb;
  v_from timestamptz;
  v_ended boolean;
begin
  select c.* into v_challenge from public.challenges c where c.id = p_challenge_id;
  if not found or v_challenge.stage = 'closed' then return false; end if;

  select g.* into v_game from public.games g
   where g.id = v_challenge.game_id and g.voided_at is null;
  if not found then return false; end if;

  v_tally := public.challenge_tally(p_challenge_id);
  v_ended := public.game_state(v_challenge.game_id) = 'ended';

  -- The instant the stage actually ended: its own end time when the clock ran
  -- it out, and now when the last eligible vote did. Pinned like a day's
  -- closed_at, so the next stage's window does not drift with the job.
  v_from := least(now(), v_challenge.stage_ends_at);

  if v_challenge.stage = 'asking' then
    if v_ended then
      perform public.close_challenge(p_challenge_id, 'not_challenged',
                                     least(now(), v_game.ends_at));
      return true;
    end if;

    if now() < v_challenge.stage_ends_at
       and (v_tally ->> 'asking_voted')::int < (v_tally ->> 'eligible')::int then
      return false;
    end if;

    if (v_tally ->> 'yes')::int > (v_tally ->> 'no')::int then
      update public.challenges
         set stage = 'proof',
             proof_opened_at = v_from,
             stage_ends_at = public.challenge_stage_ends_at(v_challenge.game_id, 'proof', v_from)
       where id = p_challenge_id;
    else
      perform public.close_challenge(p_challenge_id, 'not_challenged', v_from);
    end if;

    return true;
  end if;

  if v_challenge.stage = 'proof' then
    if v_ended then
      perform public.close_challenge(p_challenge_id, 'not_challenged',
                                     least(now(), v_game.ends_at));
      return true;
    end if;

    if now() < v_challenge.stage_ends_at then return false; end if;

    update public.challenges
       set stage = 'voting',
           voting_opened_at = v_from,
           stage_ends_at = public.challenge_stage_ends_at(v_challenge.game_id, 'voting', v_from)
     where id = p_challenge_id;

    return true;
  end if;

  -- voting
  if not v_ended
     and now() < v_challenge.stage_ends_at
     and (v_tally ->> 'voting_voted')::int < (v_tally ->> 'eligible')::int then
    return false;
  end if;

  perform public.close_challenge(
    p_challenge_id,
    case when (v_tally ->> 'strike')::int > (v_tally ->> 'keep')::int then 'struck' else 'kept' end,
    case when v_ended then least(now(), v_game.ends_at) else v_from end);

  return true;
end;
$$;

-- Every challenge that is due, moved as far as it can go. Returns how many
-- steps it took, so a second run on the same state returns 0: idempotent, for
-- the same reason close_due_days() is (SPEC 13).
--
-- Three steps is all a challenge has, so the inner loop is bounded by four.
create or replace function public.close_due_challenges(p_game_id uuid default null)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_steps int := 0;
  v_pass int;
begin
  for v_id in
    select c.id
    from public.challenges c
    join public.games g on g.id = c.game_id
    where c.stage <> 'closed'
      and g.voided_at is null
      and (p_game_id is null or c.game_id = p_game_id)
    order by c.opened_at, c.id
  loop
    v_pass := 0;
    loop
      -- Bounded, and the bound is first: SQL's AND does not promise to stop
      -- at the left side, so a step must never hang off one.
      exit when v_pass >= 4;
      exit when not public.advance_challenge(v_id);
      v_steps := v_steps + 1;
      v_pass := v_pass + 1;
    end loop;
  end loop;

  return v_steps;
end;
$$;

-- A data request nobody answered by its deadline closes as not_answered,
-- which the crew sees exactly as a decline (R-4). The answered time is the
-- deadline and not the moment the job ran, so two projects reading the same
-- data agree on when it closed.
create or replace function public.close_due_requests(p_game_id uuid default null)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_closed int;
begin
  update public.data_requests r
     set answer = 'not_answered',
         answered_at = r.answer_deadline
   where r.answer is null
     and now() >= r.answer_deadline
     and (p_game_id is null or r.game_id = p_game_id);

  get diagnostics v_closed = row_count;

  return v_closed;
end;
$$;

-- The winners who take the pot: the winners who are in it, or, when no
-- winner is in it, the best-placed players who are (P-1, P-2).
--
-- name_order is the order the leftover cent goes in (P-1), by name and then
-- by id so two people with the same name still have one order.
create or replace function public.pot_takers(p_game_id uuid)
returns table (user_id uuid, name_order int)
language sql
stable
security definer
set search_path = ''
as $$
  with pot as (
    select r.user_id, r.place, r.outcome,
           coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '') as name
    from public.game_results r
    join public.users u on u.id = r.user_id
    where r.game_id = p_game_id
      and public.in_pot(p_game_id, r.user_id)
  ),
  takers as (
    select p.user_id, p.name from pot p where p.outcome = 'winner'
    union all
    select p.user_id, p.name from pot p
     where not exists (select 1 from pot w where w.outcome = 'winner')
       and p.place = (select min(q.place) from pot q)
  )
  select t.user_id, (row_number() over (order by t.name, t.user_id))::int
  from takers t;
$$;

-- The end of a game, once: each player's final points, place and outcome, the
-- debts, and the next game when this one repeats (E-1, E-2, E-3, P-1, P-2).
--
-- It runs after the day close and the challenge close, so the sums it freezes
-- are the ones the last penalty and the last strike left behind. games
-- .results_frozen_at is set at the end and never cleared, so this answers
-- once and a second run writes nothing (SC-14).
create or replace function public.finish_due_games(p_game_id uuid default null)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_finished int := 0;
  v_takers int;
  v_share int;
  v_leftover int;
  v_amount int;
  v_payer record;
  v_winner record;
  v_next uuid;
begin
  for v_game in
    select g.*
    from public.games g
    where g.voided_at is null
      and g.results_frozen_at is null
      and g.first_day is not null
      and g.last_day is not null
      and g.time_zone is not null
      and now() >= g.ends_at
      and (p_game_id is null or g.id = p_game_id)
      and exists (select 1 from public.game_participants p where p.game_id = g.id)
    order by g.ends_at, g.id
  loop
    -- E-1: the final points are the ledger sums, and E-2: equal totals share
    -- a place, so joint winners and joint losers each get the outcome. The
    -- last place is only a "Last place" when somebody else did better: a game
    -- everybody tied is a game of joint winners and no loser.
    insert into public.game_results (game_id, user_id, final_points, place, outcome)
    with totals as (
      select p.user_id,
             coalesce((select sum(e.points)
                         from public.scored_items s
                         join public.score_entries e on e.scored_item_id = s.id
                        where s.game_id = v_game.id and s.user_id = p.user_id
                          and s.struck_at is null and e.superseded_at is null), 0)::int as total
      from public.game_participants p
      where p.game_id = v_game.id
    ),
    placed as (
      select t.user_id, t.total,
             dense_rank() over (order by t.total desc)::int as place
      from totals t
    ),
    ranked as (
      select pl.*, max(pl.place) over () as last_place
      from placed pl
    )
    select v_game.id, r.user_id, r.total, r.place,
           case when r.place = 1 then 'winner'
                when r.place = r.last_place and r.last_place > 1 then 'loser'
                else 'neither' end
    from ranked r
    on conflict (game_id, user_id) do nothing;

    -- The pot, for a game that has one. Everyone in it pays the buy-in and the
    -- winners take it, so each player in the pot who is not a taker owes each
    -- taker an equal share of their own buy-in, to the cent, and the leftover
    -- cents go to the takers in name order (P-1).
    select count(*)::int into v_takers from public.pot_takers(v_game.id);

    if v_game.buy_in_cents > 0 and v_takers > 0 then
      v_share := v_game.buy_in_cents / v_takers;
      v_leftover := v_game.buy_in_cents - v_share * v_takers;

      for v_payer in
        select r.user_id
        from public.game_results r
        where r.game_id = v_game.id
          and public.in_pot(v_game.id, r.user_id)
          and not exists (select 1 from public.pot_takers(v_game.id) t
                           where t.user_id = r.user_id)
        order by r.user_id
      loop
        for v_winner in
          select t.user_id, t.name_order from public.pot_takers(v_game.id) t order by t.name_order
        loop
          v_amount := v_share + case when v_winner.name_order <= v_leftover then 1 else 0 end;

          -- A buy-in smaller than the number of takers leaves somebody a
          -- share of nothing, and a debt of nothing is not a debt.
          if v_amount > 0 then
            insert into public.debts (game_id, payer_user_id, payee_user_id,
                                      amount_cents, currency)
            values (v_game.id, v_payer.user_id, v_winner.user_id, v_amount, v_game.currency)
            on conflict (game_id, payer_user_id, payee_user_id) do nothing;
          end if;
        end loop;
      end loop;
    end if;

    update public.games set results_frozen_at = now()
     where id = v_game.id and results_frozen_at is null;

    -- E-3: when games repeat, the next one exists at the end time, with the
    -- same length and the same buy-in. start_game() gives it its dates in the
    -- crew's zone and freezes each player's targets from their profile as it
    -- stands now, which is how a change to a goal or a weight counts from the
    -- next game and not this one (Y-1).
    if v_game.repeats
       and not exists (select 1 from public.games n where n.previous_game_id = v_game.id) then
      insert into public.games (crew_id, starts_at, ends_at, time_zone, scoring_version,
                                buy_in_cents, currency, repeats, previous_game_id)
      values (v_game.crew_id, v_game.ends_at,
              v_game.ends_at + (v_game.ends_at - v_game.starts_at),
              v_game.time_zone, v_game.scoring_version,
              v_game.buy_in_cents, v_game.currency, true, v_game.id)
      returning id into v_next;

      perform public.start_game(v_next, v_game.time_zone);
    end if;

    v_finished := v_finished + 1;
  end loop;

  return v_finished;
end;
$$;

-- The timed job, with the rest of slice 2's closing hung off it.
--
-- Same name, same signature and same answer as slice 1's: how many days it
-- closed, so every slice-1 caller and test reads the same number. The body is
-- slice 1's, with three lines added at the end. The pg_cron job the scoring
-- migration scheduled calls this function, so it needs no change either, and
-- every read function already calls it: a read must never show a stage, a
-- deadline or a final board that the clock has already moved past.
--
-- The order is the one the rules need. The days close first, because a
-- penalty and a missed streak belong to the board before anything is frozen.
-- Then the challenge stages, because a strike takes points off and rescores
-- the days after it. Then the data request deadlines. Then the end of a game,
-- which freezes what is left and starts the next one.
create or replace function public.close_due_days(p_game_id uuid default null)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_closed int := 0;
begin
  -- A task the scorer could not score is waiting, not zero. This is the
  -- retry (A9, SC-15): it runs while the game is still running, because when
  -- a game ends nothing changes again.
  for v_row in
    select t.game_id, t.user_id, t.scoring_item_id, min(t.local_date) as from_date
    from public.tasks t
    join public.games g on g.id = t.game_id
    where t.status = 'waiting'
      and g.voided_at is null
      and now() >= g.starts_at and now() < g.ends_at
      and (p_game_id is null or g.id = p_game_id)
    group by t.game_id, t.user_id, t.scoring_item_id
  loop
    perform public.rescore_from(v_row.game_id, v_row.user_id, v_row.scoring_item_id,
                                v_row.from_date);
  end loop;

  for v_row in
    with players as (
      select g.id as game_id, g.ends_at, g.scoring_version,
             st.data_deadline_hours as hours,
             p.user_id,
             p.time_zone as tz,
             public.player_first_day(g.id, p.user_id) as first_day,
             public.player_last_day(g.id, p.user_id) as last_day
      from public.games g
      join public.scoring_settings st on st.scoring_version = g.scoring_version
      join public.game_participants p on p.game_id = g.id
      where g.voided_at is null
        and now() >= g.starts_at
        and (p_game_id is null or g.id = p_game_id)
    ),
    due as (
      -- A non-negotiable day always has something to close: either its
      -- points become final, or it has no total and takes the penalty.
      select pl.game_id, pl.user_id, i.id as scoring_item_id, d::date as local_date
      from players pl
      join public.scoring_items i
        on i.scoring_version = pl.scoring_version and i.bucket = 'non_negotiable'
      cross join lateral generate_series(
        pl.first_day,
        least(pl.last_day, public.local_today(pl.tz)),
        interval '1 day') d
      where now() >= public.item_deadline_at(i.id, d::date, pl.tz, pl.ends_at, pl.hours)
        -- Without a frozen target there is nothing to measure the day
        -- against, so it is not due: otherwise it would be reported as due
        -- for ever and this function would never settle.
        and exists (
          select 1 from public.game_targets gt
          where gt.game_id = pl.game_id and gt.user_id = pl.user_id
            and gt.scoring_item_id = i.id)
        and not exists (
          select 1 from public.scored_items s
          where s.game_id = pl.game_id and s.user_id = pl.user_id
            and s.scoring_item_id = i.id and s.local_date = d::date
            and s.task_id is null and s.closed_at is not null)

      union all

      -- A nice-to-have day only has something to close when a task was
      -- logged on it: a day with none takes no penalty (SPEC 5.4).
      select pl.game_id, pl.user_id, s.scoring_item_id, s.local_date
      from players pl
      join public.scored_items s on s.game_id = pl.game_id and s.user_id = pl.user_id
      where s.task_id is not null
        and s.closed_at is null
        and s.struck_at is null
        and now() >= public.item_deadline_at(s.scoring_item_id, s.local_date, pl.tz,
                                             pl.ends_at, pl.hours)
    )
    select game_id, user_id, scoring_item_id,
           min(local_date) as from_date,
           count(distinct local_date)::int as days
    from due
    group by game_id, user_id, scoring_item_id
  loop
    -- From the earliest day that is due, forward: closing a day as a miss
    -- ends the streak, so the days after it have to be scored again.
    perform public.rescore_from(v_row.game_id, v_row.user_id, v_row.scoring_item_id,
                                v_row.from_date);
    v_closed := v_closed + v_row.days;
  end loop;

  -- Slice 2. Each one is idempotent and each one answers how much it moved,
  -- which is not added to v_closed: "how many days it closed" is what slice
  -- 1's callers read from this function.
  perform public.close_due_challenges(p_game_id);
  perform public.close_due_requests(p_game_id);
  perform public.finish_due_games(p_game_id);

  return v_closed;
end;
$$;


-- ---------------------------------------------------------------------------
-- 10. What the phone writes: the challenge (C-2 to C-12, B-12)
-- ---------------------------------------------------------------------------

-- Ask the crew to challenge one score (J2.2). It opens the challenge in its
-- asking stage and writes the asker's yes, because the asker counts as a yes
-- (C-4), and then settles the stage at once: in a crew of two the asker is the
-- only eligible voter, so every eligible player has voted and the stage is
-- over the moment it opened (SPEC 12, "a lone asker passes the first vote").
create or replace function public.ask_challenge(p_scored_item_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_item public.scored_items;
  v_refusal text;
  v_challenge_id uuid;
  v_stage text;
begin
  select s.* into v_item from public.scored_items s where s.id = p_scored_item_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- An account that does not play this game learns nothing about it, not even
  -- that the score exists (B-6, B-8).
  if not public.plays_game(v_item.game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(v_item.game_id);

  v_refusal := public.challenge_refusal(p_scored_item_id, v_uid);
  if v_refusal is not null then
    return jsonb_build_object('status', v_refusal);
  end if;

  insert into public.challenges (
    game_id, scored_item_id, challenged_user_id, asked_by_user_id, stage, stage_ends_at
  ) values (
    v_item.game_id, p_scored_item_id, v_item.user_id, v_uid, 'asking',
    public.challenge_stage_ends_at(v_item.game_id, 'asking', now())
  )
  -- Two presses that race: the unique index on scored_item_id makes the
  -- second one a no-op rather than a second challenge (C-2).
  on conflict (scored_item_id) do nothing
  returning id into v_challenge_id;

  if v_challenge_id is null then
    return jsonb_build_object('status', 'already_challenged');
  end if;

  insert into public.challenge_votes (challenge_id, stage, voter_user_id, vote)
  values (v_challenge_id, 'asking', v_uid, 'yes');

  perform public.close_due_challenges(v_item.game_id);

  select c.stage into v_stage from public.challenges c where c.id = v_challenge_id;

  return jsonb_build_object('status', 'ok', 'challenge_id', v_challenge_id, 'stage', v_stage);
end;
$$;

-- One vote, once, in the stage that is open (J2.3, J2.6).
--
-- The challenged person cannot vote and a second vote is refused (C-7, C-8,
-- B-12). An account that does not play the game is refused before it learns
-- the challenge exists.
create or replace function public.cast_challenge_vote(p_challenge_id uuid, p_vote text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_challenge public.challenges;
  v_vote_id uuid;
  v_stage text;
begin
  select c.* into v_challenge from public.challenges c where c.id = p_challenge_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if not public.plays_game(v_challenge.game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- B-12: the challenged person has no vote, in either stage.
  if v_challenge.challenged_user_id = v_uid then
    return jsonb_build_object('status', 'not_allowed');
  end if;

  -- The stage the clock says it is, not the one the row was left in.
  perform public.close_due_days(v_challenge.game_id);

  select c.* into v_challenge from public.challenges c where c.id = p_challenge_id;

  if v_challenge.stage = 'asking' then
    if p_vote not in ('yes', 'no') then
      return jsonb_build_object('status', 'invalid_input');
    end if;
  elsif v_challenge.stage = 'voting' then
    if p_vote not in ('keep', 'strike') then
      return jsonb_build_object('status', 'invalid_input');
    end if;
  else
    -- The proof stage takes no votes, and a closed challenge takes none ever.
    return jsonb_build_object('status', 'stage_closed');
  end if;

  v_stage := v_challenge.stage;

  insert into public.challenge_votes (challenge_id, stage, voter_user_id, vote)
  values (p_challenge_id, v_stage, v_uid, p_vote)
  on conflict (challenge_id, stage, voter_user_id) do nothing
  returning id into v_vote_id;

  if v_vote_id is null then
    -- A vote cannot be changed after "Cast vote" (C-7).
    return jsonb_build_object('status', 'already_voted');
  end if;

  -- A stage closes when every eligible player has voted (C-5, C-15), so the
  -- last vote is what closes it.
  perform public.close_due_challenges(v_challenge.game_id);

  select c.stage into v_stage from public.challenges c where c.id = p_challenge_id;

  return jsonb_build_object('status', 'ok', 'stage', v_stage);
end;
$$;

-- The challenged person's proof (J2.4, J2.5): a photo, a text, or both, and
-- never neither (C-11). Sending it ends the proof stage at once and opens the
-- vote on the proof (C-12). It cannot be changed after sending.
create or replace function public.send_challenge_proof(
  p_challenge_id uuid, p_photo_path text default null, p_body text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_challenge public.challenges;
  v_proof_id uuid;
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_path text := nullif(btrim(coalesce(p_photo_path, '')), '');
begin
  select c.* into v_challenge from public.challenges c where c.id = p_challenge_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Only the person who was challenged (SPEC 8: "You, during your proof
  -- stage").
  if v_challenge.challenged_user_id <> v_uid then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(v_challenge.game_id);

  select c.* into v_challenge from public.challenges c where c.id = p_challenge_id;

  -- Before the stage, because sending proof is what ends the proof stage
  -- (C-12): a second send is always a stage that is no longer open, and
  -- "you already sent it" is the true reason for refusing it, where
  -- "that stage is closed" would read as "you were too slow" (J2.5: proof
  -- cannot be changed after sending).
  if exists (select 1 from public.challenge_proofs p
              where p.challenge_id = p_challenge_id) then
    return jsonb_build_object('status', 'already_sent');
  end if;

  if v_challenge.stage <> 'proof' then
    return jsonb_build_object('status', 'stage_closed');
  end if;

  if v_body is null and v_path is null then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  if v_body is not null and char_length(v_body) > 500 then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  -- The photo is in the caller's own folder of the private bucket. Checked
  -- here as well as in the storage rule, because the app can send any path.
  if v_path is not null
     and public.storage_owner_id(v_path) is distinct from v_uid then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  insert into public.challenge_proofs (challenge_id, user_id, photo_path, body)
  values (p_challenge_id, v_uid, v_path, v_body)
  on conflict (challenge_id) do nothing
  returning id into v_proof_id;

  if v_proof_id is null then
    return jsonb_build_object('status', 'already_sent');
  end if;

  -- Sending ends the proof stage at once (C-12), so the voting stage's own
  -- length starts now.
  update public.challenges
     set stage = 'voting',
         voting_opened_at = now(),
         stage_ends_at = public.challenge_stage_ends_at(v_challenge.game_id, 'voting', now())
   where id = p_challenge_id;

  return jsonb_build_object('status', 'ok', 'stage', 'voting');
end;
$$;

-- J2.7 is shown once to every player, until they open it or the game ends.
create or replace function public.mark_challenge_result_seen(p_challenge_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_challenge public.challenges;
begin
  select c.* into v_challenge from public.challenges c where c.id = p_challenge_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if not public.plays_game(v_challenge.game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  insert into public.challenge_views (challenge_id, user_id)
  values (p_challenge_id, v_uid)
  on conflict (challenge_id, user_id) do nothing;

  return jsonb_build_object('status', 'ok');
end;
$$;


-- ---------------------------------------------------------------------------
-- 11. What the phone writes: a data request and its answer (R-1 to R-4)
-- ---------------------------------------------------------------------------

-- "See Jonas's numbers" (J3.1): one owner, one item, one period. The period is
-- turned into two dates here and never again, so "this game so far" is fixed
-- at the moment of asking (SPEC 6 J3.1) and the owner can see exactly what
-- they are agreeing to.
--
-- The days are read in the owner's own pinned zone, because they are the
-- owner's days: a requester nine hours east would otherwise ask for a day the
-- owner has not had yet.
create or replace function public.ask_data_request(
  p_game_id uuid, p_owner_user_id uuid, p_item text, p_period text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_game public.games;
  v_item public.scoring_items;
  v_tz text;
  v_first date;
  v_last date;
  v_request_id uuid;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_owner_user_id = v_uid or not public.plays_game(p_game_id, p_owner_user_id) then
    return jsonb_build_object('status', 'not_allowed');
  end if;

  perform public.close_due_days(p_game_id);

  -- A request is an answer that is owed inside this game, so there is nothing
  -- to ask once it has ended (DM step 2).
  if public.game_state(p_game_id) <> 'running' then
    return jsonb_build_object('status', 'game_not_running');
  end if;

  select i.* into v_item from public.scoring_items i
   where i.key = p_item and i.scoring_version = v_game.scoring_version
     and i.bucket = 'non_negotiable';
  if not found or p_period not in ('today', 'game_so_far') then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  v_tz := public.player_time_zone(p_game_id, p_owner_user_id);
  v_last := least(public.local_today(v_tz), public.player_last_day(p_game_id, p_owner_user_id));
  v_first := case p_period
               when 'today' then v_last
               else public.player_first_day(p_game_id, p_owner_user_id)
             end;

  if v_first is null or v_last is null or v_last < v_first then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  -- R-1: one open request per requester, owner and item.
  if exists (select 1 from public.data_requests r
              where r.requester_user_id = v_uid
                and r.owner_user_id = p_owner_user_id
                and r.scoring_item_id = v_item.id
                and r.answer is null) then
    return jsonb_build_object('status', 'already_open');
  end if;

  -- R-1: and asking again for the same item and period, once it has been
  -- answered, is refused. Another period is a different question, so it is
  -- not.
  if exists (select 1 from public.data_requests r
              where r.requester_user_id = v_uid
                and r.owner_user_id = p_owner_user_id
                and r.scoring_item_id = v_item.id
                and r.answer is not null
                and r.first_day = v_first and r.last_day = v_last) then
    return jsonb_build_object('status', 'already_answered');
  end if;

  insert into public.data_requests (
    game_id, requester_user_id, owner_user_id, scoring_item_id, period,
    first_day, last_day, answer_deadline
  ) values (
    p_game_id, v_uid, p_owner_user_id, v_item.id, p_period, v_first, v_last,
    -- The answer window from the settings, and never past the game end.
    least(now() + make_interval(hours => (select st.data_request_hours
                                            from public.scoring_settings st
                                           where st.scoring_version = v_game.scoring_version)),
          v_game.ends_at)
  )
  on conflict do nothing
  returning id into v_request_id;

  if v_request_id is null then
    return jsonb_build_object('status', 'already_open');
  end if;

  return jsonb_build_object('status', 'ok', 'request_id', v_request_id);
end;
$$;

-- "Show Dan" or "Decline" (J3.2). Showing cannot be undone: there is no path
-- that writes an answer twice, and none at all that writes 'shown' back to
-- anything else (R-3).
create or replace function public.answer_data_request(p_request_id uuid, p_answer text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_request public.data_requests;
begin
  select r.* into v_request from public.data_requests r where r.id = p_request_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Only the owner answers.
  if v_request.owner_user_id <> v_uid then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_answer not in ('shown', 'declined') then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  -- The deadline may have passed, which is a decline the clock made (R-4).
  perform public.close_due_days(v_request.game_id);

  update public.data_requests
     set answer = p_answer, answered_at = now()
   where id = p_request_id and answer is null;

  if not found then
    return jsonb_build_object('status', 'already_answered');
  end if;

  return jsonb_build_object('status', 'ok', 'answer', p_answer);
end;
$$;


-- ---------------------------------------------------------------------------
-- 12. What the phone writes: the pot, the debts and the profile (N-1 to P-4)
-- ---------------------------------------------------------------------------

-- J4.1 is shown once per player, on the first open after the game ends.
create or replace function public.mark_game_result_seen(p_game_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
begin
  if not public.plays_game(p_game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  update public.game_results
     set seen_at = now()
   where game_id = p_game_id and user_id = v_uid and seen_at is null;

  return jsonb_build_object('status', 'ok');
end;
$$;

-- "I'm in for $10" or "Play without the pot" (J4.3). It can be made or
-- changed until the window closes, and after that a player who never chose is
-- out: nobody joins the pot once they can see they are winning (N-1).
--
-- The amount is never an argument: it is the game's (N-2).
create or replace function public.set_pot_choice(p_game_id uuid, p_in_pot boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_game public.games;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_in_pot is null then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  if v_game.buy_in_cents = 0 then
    -- A game with no buy-in has no pot, so J4.3 is not shown for it.
    return jsonb_build_object('status', 'no_pot');
  end if;

  -- Coalesced, because a game whose setup has not run has no dates and so no
  -- window either, and an unknown window is a closed one.
  if not coalesce(public.pot_window_open(p_game_id), false) then
    return jsonb_build_object('status', 'window_closed');
  end if;

  insert into public.pot_choices as c (game_id, user_id, in_pot)
  values (p_game_id, v_uid, p_in_pot)
  on conflict (game_id, user_id) do update
    set in_pot = excluded.in_pot, chosen_at = now()
    -- The same choice again writes nothing at all, so reopening the screen
    -- does not fill the write log.
    where c.in_pot is distinct from excluded.in_pot;

  return jsonb_build_object('status', 'ok', 'in_pot', p_in_pot);
end;
$$;

-- J4.3 is shown on the first open of a game whose pot choice is open, and
-- then not again: the screen opening itself a second time is a screen the
-- person cannot get away from, because its "what waits" row rightly stays
-- until they choose (W-1).
--
-- The record is per player and per game, so it survives a relaunch, which a
-- set held in the app's own memory does not.
create or replace function public.mark_pot_choice_seen(p_game_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
begin
  if not public.plays_game(p_game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  insert into public.pot_choice_views (game_id, user_id)
  values (p_game_id, v_uid)
  on conflict (game_id, user_id) do nothing;

  return jsonb_build_object('status', 'ok');
end;
$$;

-- "Mark as paid" (J4.2). Only the payer, and only their own debt (P-3). It is
-- idempotent: a second press changes nothing and still answers ok.
create or replace function public.mark_debt_paid(p_debt_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_debt public.debts;
begin
  select d.* into v_debt from public.debts d where d.id = p_debt_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_debt.payer_user_id <> v_uid then
    return jsonb_build_object('status', 'not_allowed');
  end if;

  update public.debts set marked_paid_at = now()
   where id = p_debt_id and marked_paid_at is null;

  return jsonb_build_object('status', 'ok');
end;
$$;

-- "I got it" (J4.2, the payee's side). Only the payee, and only after the
-- payer has marked it (P-3).
create or replace function public.confirm_debt(p_debt_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_debt public.debts;
begin
  select d.* into v_debt from public.debts d where d.id = p_debt_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_debt.payee_user_id <> v_uid then
    return jsonb_build_object('status', 'not_allowed');
  end if;

  if v_debt.marked_paid_at is null then
    return jsonb_build_object('status', 'not_marked');
  end if;

  update public.debts set confirmed_at = now()
   where id = p_debt_id and confirmed_at is null;

  return jsonb_build_object('status', 'ok');
end;
$$;

-- The goal and the weight behind your targets (J4.4). A change counts from
-- the next game and never from this one: the targets of a running game were
-- frozen when it started and nothing here touches game_targets, so Y-1 holds
-- by the shape of the data rather than by a rule somebody has to remember.
--
-- It is a function and not a column grant because public.user_profiles is
-- granted SELECT on your own row only, and the four answers of first-run are
-- written by join_crew(): widening the table to UPDATE would also open
-- birth_year and sex, which no screen changes.
--
-- A null leaves that answer alone, so the goal screen and the weight ruler
-- can each save on their own.
create or replace function public.set_my_profile(
  p_goal text default null, p_weight_kg numeric default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
begin
  if p_goal is not null and p_goal not in ('cut', 'bulk', 'maintain') then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  -- The column's own bounds, so a bad number is a status and not an
  -- exception the screen has to read out of a Postgres error.
  if p_weight_kg is not null and (p_weight_kg < 30 or p_weight_kg > 250) then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  if p_goal is null and p_weight_kg is null then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  insert into public.user_profiles as p (user_id, goal, weight_kg)
  values (v_uid, p_goal, round(p_weight_kg, 1))
  on conflict (user_id) do update
    set goal = coalesce(excluded.goal, p.goal),
        weight_kg = coalesce(excluded.weight_kg, p.weight_kg);

  return jsonb_build_object('status', 'ok');
end;
$$;


-- ---------------------------------------------------------------------------
-- 13. What waits for you (SPEC 6.6, W-1)
-- ---------------------------------------------------------------------------

-- One row for each thing that waits for this player, with the ids the row
-- opens and the inputs its words need: the names, the item, the day, the
-- points and the deadline the screen counts down to. The words themselves are
-- the app's, because they are copy (SPEC 6.6).
--
-- Each row is here exactly while its condition holds and gone when it ends
-- (W-1), so there is no "dismissed" column anywhere: a vote row ends when the
-- vote is cast or the stage closes, a result row when it is opened, a debt row
-- when it is marked or confirmed.
--
-- Soonest deadline first, then newest. A row with no deadline — a result to
-- read, an answer to read, a debt to settle — sorts after the ones with one.
--
-- The debts are the crew's and not this game's: when games repeat, the debt
-- of the game that just ended waits for you on the Home of the game that just
-- started (J4.1, J4.2).
create or replace function public.waiting_rows(p_game_id uuid, p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with waiting as (
    -- A vote to challenge you have not cast (J2.3).
    select jsonb_build_object(
             'kind', 'challenge_vote',
             'challenge_id', c.id,
             'item', i.key, 'item_name', i.name,
             'local_date', s.local_date,
             'points', public.scored_item_points(s.id),
             'challenged_user_id', c.challenged_user_id,
             'challenged_first_name', cu.first_name,
             'asker_first_name', au.first_name,
             'deadline_at', c.stage_ends_at) as card,
           c.stage_ends_at as deadline_at,
           c.opened_at as newest_at
    from public.challenges c
    join public.scored_items s on s.id = c.scored_item_id
    join public.scoring_items i on i.id = s.scoring_item_id
    join public.users cu on cu.id = c.challenged_user_id
    join public.users au on au.id = c.asked_by_user_id
    where c.game_id = p_game_id
      and c.stage = 'asking'
      and c.challenged_user_id <> p_user_id
      and not exists (select 1 from public.challenge_votes v
                       where v.challenge_id = c.id and v.stage = 'asking'
                         and v.voter_user_id = p_user_id)

    union all

    -- You were challenged and the proof stage is open (J2.4).
    select jsonb_build_object(
             'kind', 'challenge_proof',
             'challenge_id', c.id,
             'item', i.key, 'item_name', i.name,
             'local_date', s.local_date,
             'points', public.scored_item_points(s.id),
             'asker_first_name', au.first_name,
             'deadline_at', c.stage_ends_at),
           c.stage_ends_at,
           coalesce(c.proof_opened_at, c.opened_at)
    from public.challenges c
    join public.scored_items s on s.id = c.scored_item_id
    join public.scoring_items i on i.id = s.scoring_item_id
    join public.users au on au.id = c.asked_by_user_id
    where c.game_id = p_game_id
      and c.stage = 'proof'
      and c.challenged_user_id = p_user_id

    union all

    -- A vote on the proof you have not cast (J2.6).
    select jsonb_build_object(
             'kind', 'challenge_proof_vote',
             'challenge_id', c.id,
             'item', i.key, 'item_name', i.name,
             'local_date', s.local_date,
             'points', public.scored_item_points(s.id),
             'challenged_user_id', c.challenged_user_id,
             'challenged_first_name', cu.first_name,
             'has_proof', exists (select 1 from public.challenge_proofs p
                                   where p.challenge_id = c.id),
             'deadline_at', c.stage_ends_at),
           c.stage_ends_at,
           coalesce(c.voting_opened_at, c.opened_at)
    from public.challenges c
    join public.scored_items s on s.id = c.scored_item_id
    join public.scoring_items i on i.id = s.scoring_item_id
    join public.users cu on cu.id = c.challenged_user_id
    where c.game_id = p_game_id
      and c.stage = 'voting'
      and c.challenged_user_id <> p_user_id
      and not exists (select 1 from public.challenge_votes v
                       where v.challenge_id = c.id and v.stage = 'voting'
                         and v.voter_user_id = p_user_id)

    union all

    -- A challenge result you have not opened (J2.7). It waits until you open
    -- it or the game ends.
    select jsonb_build_object(
             'kind', 'challenge_result',
             'challenge_id', c.id,
             'item', i.key, 'item_name', i.name,
             'local_date', s.local_date,
             'outcome', c.outcome,
             'challenged_user_id', c.challenged_user_id,
             'challenged_first_name', cu.first_name,
             'deadline_at', null),
           null::timestamptz,
           c.closed_at
    from public.challenges c
    join public.scored_items s on s.id = c.scored_item_id
    join public.scoring_items i on i.id = s.scoring_item_id
    join public.users cu on cu.id = c.challenged_user_id
    where c.game_id = p_game_id
      and c.stage = 'closed'
      and public.game_state(c.game_id) <> 'ended'
      and not exists (select 1 from public.challenge_views w
                       where w.challenge_id = c.id and w.user_id = p_user_id)

    union all

    -- A data request for you to answer (J3.2).
    select jsonb_build_object(
             'kind', 'data_request',
             'request_id', r.id,
             'item', i.key, 'item_name', i.name,
             'period', r.period,
             'first_day', r.first_day, 'last_day', r.last_day,
             'requester_user_id', r.requester_user_id,
             'requester_first_name', ru.first_name,
             'deadline_at', r.answer_deadline),
           r.answer_deadline,
           r.asked_at
    from public.data_requests r
    join public.scoring_items i on i.id = r.scoring_item_id
    join public.users ru on ru.id = r.requester_user_id
    where r.game_id = p_game_id
      and r.owner_user_id = p_user_id
      and r.answer is null

    union all

    -- Your request was answered (J3.3, or the owner's game for a decline).
    select jsonb_build_object(
             'kind', 'data_request_answered',
             'request_id', r.id,
             'item', i.key, 'item_name', i.name,
             'period', r.period,
             'answer', r.answer,
             'owner_user_id', r.owner_user_id,
             'owner_first_name', ou.first_name,
             'deadline_at', null),
           null::timestamptz,
           r.answered_at
    from public.data_requests r
    join public.scoring_items i on i.id = r.scoring_item_id
    join public.users ou on ou.id = r.owner_user_id
    where r.game_id = p_game_id
      and r.requester_user_id = p_user_id
      and r.answer is not null
      and r.seen_at is null

    union all

    -- A debt you owe, not marked paid (J4.2).
    select jsonb_build_object(
             'kind', 'debt_owed',
             'debt_id', d.id,
             'game_id', d.game_id,
             'payee_user_id', d.payee_user_id,
             'payee_first_name', pu.first_name,
             'amount_cents', d.amount_cents,
             'currency', d.currency,
             'deadline_at', null),
           null::timestamptz,
           d.created_at
    from public.debts d
    join public.games dg on dg.id = d.game_id
    join public.games g on g.id = p_game_id and g.crew_id = dg.crew_id
    join public.users pu on pu.id = d.payee_user_id
    where d.payer_user_id = p_user_id
      and d.marked_paid_at is null

    union all

    -- A debt marked paid to you, not confirmed (J4.2, the payee's side).
    select jsonb_build_object(
             'kind', 'debt_confirm',
             'debt_id', d.id,
             'game_id', d.game_id,
             'payer_user_id', d.payer_user_id,
             'payer_first_name', pu.first_name,
             'amount_cents', d.amount_cents,
             'currency', d.currency,
             'deadline_at', null),
           null::timestamptz,
           d.marked_paid_at
    from public.debts d
    join public.games dg on dg.id = d.game_id
    join public.games g on g.id = p_game_id and g.crew_id = dg.crew_id
    join public.users pu on pu.id = d.payer_user_id
    where d.payee_user_id = p_user_id
      and d.marked_paid_at is not null
      and d.confirmed_at is null

    union all

    -- The pot choice is open and you have not chosen (J4.3).
    select jsonb_build_object(
             'kind', 'pot_choice',
             'game_id', g.id,
             'amount_cents', g.buy_in_cents,
             'currency', g.currency,
             'deadline_at', public.pot_window_ends_at(g.id)),
           public.pot_window_ends_at(g.id),
           g.created_at
    from public.games g
    where g.id = p_game_id
      and public.pot_window_open(g.id)
      and not exists (select 1 from public.pot_choices c
                       where c.game_id = g.id and c.user_id = p_user_id)
  )
  -- `card` and not `row`: ROW is a reserved word, and an alias that needs the
  -- AS to parse is an alias waiting to be moved.
  select coalesce(jsonb_agg(w.card
                            order by w.deadline_at nulls last, w.newest_at desc nulls last),
                  '[]'::jsonb)
  from waiting w;
$$;

-- Home's "what waits" rows, and whether the game's result is still to be
-- shown (J4.1 opens on the first open after a game ends, once per player).
--
-- It is its own call and not part of game_board() so that slice 1's board
-- keeps the shape its screens already read; Home asks for both.
create or replace function public.what_waits(p_game_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_game public.games;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.is_crew_member(v_game.crew_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- A crew member who does not play this game has nothing waiting in it.
  if not public.plays_game(p_game_id) then
    return jsonb_build_object('rows', '[]'::jsonb, 'result_unseen', false);
  end if;

  perform public.close_due_days(p_game_id);

  return jsonb_build_object(
    'rows', public.waiting_rows(p_game_id, v_uid),
    'result_unseen', exists (
      select 1 from public.game_results r
      where r.game_id = p_game_id and r.user_id = v_uid and r.seen_at is null),
    -- J4.3 opens itself on the first open of a game whose pot choice is still
    -- open and still unmade. Its own "what waits" row stays until the choice
    -- is made (W-1); this is only the once.
    'pot_choice_unseen',
      coalesce(public.pot_window_open(p_game_id), false)
      and not exists (select 1 from public.pot_choices c
                       where c.game_id = p_game_id and c.user_id = v_uid)
      and not exists (select 1 from public.pot_choice_views w
                       where w.game_id = p_game_id and w.user_id = v_uid));
end;
$$;


-- ---------------------------------------------------------------------------
-- 14. What the app reads: the challenge screens (J2.2 to J2.7)
-- ---------------------------------------------------------------------------

-- Ask to challenge (J2.2): the row that would be challenged, whether it can
-- be, and the three stage lengths the words are written from (C-1, C-3, G-5).
--
-- It is also the answer J3.3's "Challenge a night" needs: the shown days
-- carry their scored item's id, and this says whether that night can be
-- challenged (R-6).
create or replace function public.challenge_preview(p_scored_item_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_item public.scored_items;
  v_scoring public.scoring_items;
  v_settings public.scoring_settings;
begin
  select s.* into v_item from public.scored_items s where s.id = p_scored_item_id;
  if not found or not public.plays_game(v_item.game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(v_item.game_id);

  select s.* into v_item from public.scored_items s where s.id = p_scored_item_id;
  select i.* into v_scoring from public.scoring_items i where i.id = v_item.scoring_item_id;
  select st.* into v_settings
  from public.scoring_settings st
  join public.games g on g.scoring_version = st.scoring_version
  where g.id = v_item.game_id;

  return jsonb_build_object(
    'scored_item_id', v_item.id,
    'game_id', v_item.game_id,
    'challengeable', coalesce(public.challengeable(p_scored_item_id, v_uid), false),
    -- Null when it can be challenged; otherwise why not, so the screen can
    -- say "This score was already challenged." (C-2) rather than doing
    -- nothing (G-5).
    'refusal', public.challenge_refusal(p_scored_item_id, v_uid),
    'item', v_scoring.key,
    'item_name', v_scoring.name,
    'local_date', v_item.local_date,
    'is_task', v_item.task_id is not null,
    'points', public.scored_item_points(p_scored_item_id),
    'multiplier', nullif(v_item.multiplier, 1),
    'struck', v_item.struck_at is not null,
    'at', coalesce(v_item.recorded_at, v_item.closed_at),
    'status', public.day_status(v_item.game_id, v_item.user_id, v_item.scoring_item_id,
                                v_item.local_date),
    'challenged', jsonb_build_object(
      'user_id', v_item.user_id,
      'first_name', (select u.first_name from public.users u where u.id = v_item.user_id),
      'photo_path', (select u.photo_path from public.users u where u.id = v_item.user_id)),
    -- The lengths of the three steps, from the settings (C-1, SC-12).
    'steps', jsonb_build_object(
      'asking_hours', v_settings.challenge_asking_hours,
      'proof_hours', v_settings.challenge_proof_hours,
      'voting_hours', v_settings.challenge_voting_hours));
end;
$$;

-- One challenge, as every screen of journey 2 after J2.2 reads it: the vote to
-- challenge (J2.3), the proof stage for the challenged person (J2.4, J2.5),
-- the vote on the proof (J2.6) and the result (J2.7). One object, because they
-- are one thing at four moments, and the stage says which moment it is.
--
-- `evidence` is the whole of C-13 and B-11 in one place. It carries the
-- challenged day's total, or a task's words and the proof it was logged with,
-- and the challenge proof — and it is null unless the challenge is showing its
-- evidence or the caller is the person being challenged, whose own numbers
-- these are. Before the proof stage and after the close, every other player
-- gets null (C-18), and the storage rules say the same thing about the photos
-- themselves.
--
-- The split is not shown until the challenge closes (J2.3, J2.6): while a
-- stage is open the screen is given only how many have voted out of how many
-- may.
create or replace function public.challenge_view(p_challenge_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_challenge public.challenges;
  v_item public.scored_items;
  v_scoring public.scoring_items;
  v_task public.tasks;
  v_settings public.scoring_settings;
  v_tally jsonb;
  v_mine boolean;
  v_shows boolean;
  v_evidence jsonb := null;
begin
  select c.* into v_challenge from public.challenges c where c.id = p_challenge_id;
  if not found or not public.plays_game(v_challenge.game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(v_challenge.game_id);

  select c.* into v_challenge from public.challenges c where c.id = p_challenge_id;
  select s.* into v_item from public.scored_items s where s.id = v_challenge.scored_item_id;
  select i.* into v_scoring from public.scoring_items i where i.id = v_item.scoring_item_id;
  select st.* into v_settings
  from public.scoring_settings st
  join public.games g on g.scoring_version = st.scoring_version
  where g.id = v_challenge.game_id;

  v_tally := public.challenge_tally(p_challenge_id);
  v_mine := v_challenge.challenged_user_id = v_uid;
  v_shows := coalesce(public.challenge_shows_evidence(p_challenge_id), false);

  if v_shows or v_mine then
    if v_item.task_id is not null then
      select t.* into v_task from public.tasks t where t.id = v_item.task_id;
    end if;

    v_evidence := jsonb_build_object(
      -- The challenged day's own total, in the unit the item is measured in.
      -- Null for a task, which has words instead.
      'value', (select m.value from public.daily_metrics m
                 where m.user_id = v_item.user_id
                   and m.scoring_item_id = v_item.scoring_item_id
                   and m.local_date = v_item.local_date),
      'at', coalesce(v_item.recorded_at, v_item.closed_at),
      'kind', v_task.kind,
      'description', v_task.description,
      'target_value', v_task.target_value,
      'actual_value', v_task.actual_value,
      'unit', v_task.unit,
      -- The proof the task was logged with (DM 10.2's task_proofs row).
      'task_proofs', coalesce((
        select jsonb_agg(jsonb_build_object('kind', tp.kind, 'path', tp.path, 'url', tp.url)
                         order by tp.created_at)
        from public.task_proofs tp where tp.task_id = v_item.task_id), '[]'::jsonb),
      -- What the challenged person sent in the proof stage.
      'proof', (select jsonb_build_object('photo_path', p.photo_path, 'body', p.body,
                                          'sent_at', p.sent_at)
                  from public.challenge_proofs p where p.challenge_id = p_challenge_id));
  end if;

  return jsonb_build_object(
    'challenge_id', v_challenge.id,
    'game_id', v_challenge.game_id,
    'scored_item_id', v_challenge.scored_item_id,
    'stage', v_challenge.stage,
    'outcome', v_challenge.outcome,
    'stage_ends_at', case when v_challenge.stage = 'closed' then null
                          else v_challenge.stage_ends_at end,
    'closed_at', v_challenge.closed_at,
    'item', v_scoring.key,
    'item_name', v_scoring.name,
    'local_date', v_item.local_date,
    'is_task', v_item.task_id is not null,
    'points', public.scored_item_points(v_challenge.scored_item_id),
    'multiplier', nullif(v_item.multiplier, 1),
    'struck', v_item.struck_at is not null,
    'challenged', jsonb_build_object(
      'user_id', v_challenge.challenged_user_id,
      'first_name', (select u.first_name from public.users u
                      where u.id = v_challenge.challenged_user_id),
      'photo_path', (select u.photo_path from public.users u
                      where u.id = v_challenge.challenged_user_id)),
    'asker', jsonb_build_object(
      'user_id', v_challenge.asked_by_user_id,
      'first_name', (select u.first_name from public.users u
                      where u.id = v_challenge.asked_by_user_id)),
    'i_am_challenged', v_mine,
    'has_proof', exists (select 1 from public.challenge_proofs p
                          where p.challenge_id = p_challenge_id),
    -- Whether this screen may take a vote from this caller right now.
    'can_vote', not v_mine
                and v_challenge.stage in ('asking', 'voting')
                and not exists (select 1 from public.challenge_votes v
                                 where v.challenge_id = p_challenge_id
                                   and v.stage = v_challenge.stage
                                   and v.voter_user_id = v_uid),
    'my_asking_vote', (select v.vote from public.challenge_votes v
                        where v.challenge_id = p_challenge_id and v.stage = 'asking'
                          and v.voter_user_id = v_uid),
    'my_voting_vote', (select v.vote from public.challenge_votes v
                        where v.challenge_id = p_challenge_id and v.stage = 'voting'
                          and v.voter_user_id = v_uid),
    'eligible', (v_tally ->> 'eligible')::int,
    -- How many have voted in the stage that is open, which is J2.3's
    -- "1 of 3 have voted" and J2.6's "2 of 4 have voted".
    'voted', case v_challenge.stage
               when 'asking' then (v_tally ->> 'asking_voted')::int
               when 'voting' then (v_tally ->> 'voting_voted')::int
               else 0 end,
    -- The counts, once it has closed and not before (J2.3, J2.7). Votes are
    -- never named (SPEC 6 J2.7).
    'result', case when v_challenge.stage = 'closed' then jsonb_build_object(
                     'yes', (v_tally ->> 'yes')::int,
                     'no', (v_tally ->> 'no')::int,
                     'keep', (v_tally ->> 'keep')::int,
                     'strike', (v_tally ->> 'strike')::int) end,
    'seen', exists (select 1 from public.challenge_views w
                     where w.challenge_id = p_challenge_id and w.user_id = v_uid),
    -- The three stage lengths, so every stage of J2.3 to J2.7 can say how
    -- long the next one is without a second call and without a number of its
    -- own (C-1, SC-12).
    'steps', jsonb_build_object(
      'asking_hours', v_settings.challenge_asking_hours,
      'proof_hours', v_settings.challenge_proof_hours,
      'voting_hours', v_settings.challenge_voting_hours),
    'evidence', v_evidence);
end;
$$;


-- ---------------------------------------------------------------------------
-- 15. What the app reads: the data request screens (J3.1 to J3.3)
-- ---------------------------------------------------------------------------

-- The rows of one request: the owner's daily value for each day of the period
-- and the points that day earned.
--
-- One definition, read by the owner's preview (J3.2) and by the requester
-- (J3.3), so what the owner was shown before agreeing is exactly what the
-- requester gets (R-2). Nothing in here depends on who is asking, which is
-- what makes that a thing a test can compare.
--
-- The owner's target is not in it, and never is (R-5).
create or replace function public.request_rows(p_request_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'local_date', d::date,
           'value', (select m.value from public.daily_metrics m
                      where m.user_id = r.owner_user_id
                        and m.scoring_item_id = r.scoring_item_id
                        and m.local_date = d::date),
           'points', (select s.total_points from public.scored_items s
                       where s.game_id = r.game_id and s.user_id = r.owner_user_id
                         and s.scoring_item_id = r.scoring_item_id
                         and s.local_date = d::date and s.task_id is null
                         and s.struck_at is null),
           'scored_item_id', (select s.id from public.scored_items s
                               where s.game_id = r.game_id and s.user_id = r.owner_user_id
                                 and s.scoring_item_id = r.scoring_item_id
                                 and s.local_date = d::date and s.task_id is null
                                 and s.struck_at is null),
           'status', public.day_status(r.game_id, r.owner_user_id, r.scoring_item_id, d::date))
         order by d), '[]'::jsonb)
  from public.data_requests r
  cross join lateral generate_series(r.first_day, r.last_day, interval '1 day') d
  where r.id = p_request_id;
$$;

-- Ask to see someone's numbers (J3.1): the six non-negotiables, the two
-- periods with the days they stand for right now, the answer window from the
-- settings, and what has already been asked of this person (R-1).
create or replace function public.request_options(p_game_id uuid, p_owner_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_game public.games;
  v_tz text;
  v_today date;
  v_first date;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id)
     or not public.plays_game(p_game_id, p_owner_user_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(p_game_id);

  v_tz := public.player_time_zone(p_game_id, p_owner_user_id);
  v_today := least(public.local_today(v_tz), public.player_last_day(p_game_id, p_owner_user_id));
  v_first := public.player_first_day(p_game_id, p_owner_user_id);

  return jsonb_build_object(
    'game_id', p_game_id,
    'can_ask', p_owner_user_id <> v_uid and public.game_state(p_game_id) = 'running',
    'owner', jsonb_build_object(
      'user_id', p_owner_user_id,
      'first_name', (select u.first_name from public.users u where u.id = p_owner_user_id),
      'photo_path', (select u.photo_path from public.users u where u.id = p_owner_user_id)),
    'answer_window_hours', (select st.data_request_hours from public.scoring_settings st
                             where st.scoring_version = v_game.scoring_version),
    -- "This game so far" is from the game's first day to today, and it is
    -- fixed at the moment of asking (J3.1).
    'periods', jsonb_build_array(
      jsonb_build_object('period', 'today', 'first_day', v_today, 'last_day', v_today),
      jsonb_build_object('period', 'game_so_far', 'first_day', v_first, 'last_day', v_today)),
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'item', i.key,
               'name', i.name,
               'sort_order', i.sort_order,
               -- R-1: one open request per requester, owner and item.
               'open_request_id', (select r.id from public.data_requests r
                                    where r.requester_user_id = v_uid
                                      and r.owner_user_id = p_owner_user_id
                                      and r.scoring_item_id = i.id
                                      and r.answer is null),
               -- And the periods this person has already answered for, which
               -- cannot be asked again.
               'answered_periods', coalesce((
                 select jsonb_agg(distinct r.period)
                 from public.data_requests r
                 where r.requester_user_id = v_uid
                   and r.owner_user_id = p_owner_user_id
                   and r.scoring_item_id = i.id
                   and r.answer is not null
                   and r.first_day = case r.period when 'today' then v_today else v_first end
                   and r.last_day = v_today), '[]'::jsonb))
             order by i.sort_order), '[]'::jsonb)
        from public.scoring_items i
       where i.scoring_version = v_game.scoring_version
         and i.bucket = 'non_negotiable'));
end;
$$;

-- Show or decline (J3.2), for the owner: what the requester would see, before
-- deciding (R-2).
create or replace function public.request_preview(p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_request public.data_requests;
  v_item public.scoring_items;
begin
  select r.* into v_request from public.data_requests r where r.id = p_request_id;
  -- The preview holds the owner's own numbers, so only the owner reads it.
  if not found or v_request.owner_user_id <> v_uid then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(v_request.game_id);

  select r.* into v_request from public.data_requests r where r.id = p_request_id;
  select i.* into v_item from public.scoring_items i where i.id = v_request.scoring_item_id;

  return jsonb_build_object(
    'request_id', v_request.id,
    'game_id', v_request.game_id,
    'item', v_item.key,
    'item_name', v_item.name,
    'unit', v_item.unit,
    'period', v_request.period,
    'first_day', v_request.first_day,
    'last_day', v_request.last_day,
    'asked_at', v_request.asked_at,
    'answer_deadline', v_request.answer_deadline,
    'answer', v_request.answer,
    'answered_at', v_request.answered_at,
    'requester', jsonb_build_object(
      'user_id', v_request.requester_user_id,
      'first_name', (select u.first_name from public.users u
                      where u.id = v_request.requester_user_id),
      'photo_path', (select u.photo_path from public.users u
                      where u.id = v_request.requester_user_id)),
    'rows', public.request_rows(p_request_id));
end;
$$;

-- What Jonas showed you (J3.3), for the requester only and for good (R-5).
-- It keeps working after the game has ended, because a show is permanent
-- (R-3), and it marks the answer as seen, which is what takes the "Jonas
-- showed you his sleep" row off Home (W-1).
create or replace function public.shown_data(p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_request public.data_requests;
  v_item public.scoring_items;
begin
  select r.* into v_request from public.data_requests r where r.id = p_request_id;
  if not found or v_request.requester_user_id <> v_uid then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- Only a request the owner agreed to. A decline or an unanswered request
  -- carries no numbers at all (R-4, R-7).
  if v_request.answer is distinct from 'shown' then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(v_request.game_id);

  update public.data_requests set seen_at = now()
   where id = p_request_id and seen_at is null;

  select i.* into v_item from public.scoring_items i where i.id = v_request.scoring_item_id;

  return jsonb_build_object(
    'request_id', v_request.id,
    'game_id', v_request.game_id,
    'item', v_item.key,
    'item_name', v_item.name,
    'unit', v_item.unit,
    'period', v_request.period,
    'first_day', v_request.first_day,
    'last_day', v_request.last_day,
    'answered_at', v_request.answered_at,
    'owner', jsonb_build_object(
      'user_id', v_request.owner_user_id,
      'first_name', (select u.first_name from public.users u
                      where u.id = v_request.owner_user_id),
      'photo_path', (select u.photo_path from public.users u
                      where u.id = v_request.owner_user_id)),
    'rows', public.request_rows(p_request_id));
end;
$$;


-- ---------------------------------------------------------------------------
-- 16. What the app reads: the end of a game, the pot and You (J4.1 to J4.4)
-- ---------------------------------------------------------------------------

-- The game ends (J4.1): the winner, the final places, and what you owe or are
-- owed. Also the screen Past games opens, which is why it does not care
-- whether the game ended a minute or a month ago (E-1, E-2, P-1).
create or replace function public.game_result(p_game_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_game public.games;
  v_crew public.crews;
  v_next public.games;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(p_game_id);

  select g.* into v_game from public.games g where g.id = p_game_id;
  select c.* into v_crew from public.crews c where c.id = v_game.crew_id;
  select n.* into v_next from public.games n
   where n.previous_game_id = p_game_id and n.voided_at is null;

  return jsonb_build_object(
    'crew', jsonb_build_object('id', v_crew.id, 'name', v_crew.name),
    'game', jsonb_build_object(
      'id', v_game.id, 'starts_at', v_game.starts_at, 'ends_at', v_game.ends_at,
      'first_day', v_game.first_day, 'last_day', v_game.last_day,
      'state', public.game_state(p_game_id),
      'results_frozen_at', v_game.results_frozen_at,
      'buy_in_cents', v_game.buy_in_cents, 'currency', v_game.currency),
    'me', v_uid,
    'seen_at', (select r.seen_at from public.game_results r
                 where r.game_id = p_game_id and r.user_id = v_uid),
    -- Empty until the results are frozen, which is the first close after the
    -- end time (E-1). A screen that opens before that has no places to show.
    'players', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'user_id', r.user_id,
               'first_name', u.first_name,
               'photo_path', u.photo_path,
               'place', r.place,
               'outcome', r.outcome,
               'final_points', r.final_points,
               'in_pot', public.in_pot(p_game_id, r.user_id))
             order by r.place, u.first_name), '[]'::jsonb)
        from public.game_results r
        join public.users u on u.id = r.user_id
       where r.game_id = p_game_id),
    'pot', jsonb_build_object(
      'buy_in_cents', v_game.buy_in_cents,
      'currency', v_game.currency,
      'players', (select count(*)::int from public.game_participants p
                   where p.game_id = p_game_id),
      'players_in_pot', (select count(*)::int from public.pot_choices c
                          where c.game_id = p_game_id and c.in_pot),
      'total_cents', v_game.buy_in_cents
                     * (select count(*)::int from public.pot_choices c
                         where c.game_id = p_game_id and c.in_pot)),
    'my_debts', jsonb_build_object(
      'owing', (select coalesce(jsonb_agg(jsonb_build_object(
                         'debt_id', d.id, 'payee_user_id', d.payee_user_id,
                         'payee_first_name', u.first_name,
                         'amount_cents', d.amount_cents, 'currency', d.currency,
                         'marked_paid_at', d.marked_paid_at,
                         'confirmed_at', d.confirmed_at)
                       order by u.first_name), '[]'::jsonb)
                  from public.debts d
                  join public.users u on u.id = d.payee_user_id
                 where d.game_id = p_game_id and d.payer_user_id = v_uid),
      'owed', (select coalesce(jsonb_agg(jsonb_build_object(
                        'debt_id', d.id, 'payer_user_id', d.payer_user_id,
                        'payer_first_name', u.first_name,
                        'amount_cents', d.amount_cents, 'currency', d.currency,
                        'marked_paid_at', d.marked_paid_at,
                        'confirmed_at', d.confirmed_at)
                      order by u.first_name), '[]'::jsonb)
                 from public.debts d
                 join public.users u on u.id = d.payer_user_id
                where d.game_id = p_game_id and d.payee_user_id = v_uid)),
    -- "Go to the new game" opens the pot choice while it is open (J4.1).
    'next_game', case when v_next.id is null then null else jsonb_build_object(
      'id', v_next.id, 'first_day', v_next.first_day, 'last_day', v_next.last_day,
      'buy_in_cents', v_next.buy_in_cents, 'currency', v_next.currency,
      'pot_window_open', coalesce(public.pot_window_open(v_next.id), false)) end);
end;
$$;

-- Settle the pot (J4.2), from either side. Every player in the game may read a
-- debt of it (SPEC 8), and `i_am` says whether this caller is the one who
-- pays, the one who is owed, or neither.
create or replace function public.debt_view(p_debt_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_debt public.debts;
  v_game public.games;
  v_crew public.crews;
begin
  select d.* into v_debt from public.debts d where d.id = p_debt_id;
  if not found or not public.plays_game(v_debt.game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select g.* into v_game from public.games g where g.id = v_debt.game_id;
  select c.* into v_crew from public.crews c where c.id = v_game.crew_id;

  return jsonb_build_object(
    'debt_id', v_debt.id,
    'crew', jsonb_build_object('id', v_crew.id, 'name', v_crew.name),
    'game', jsonb_build_object(
      'id', v_game.id, 'first_day', v_game.first_day, 'last_day', v_game.last_day),
    'i_am', case when v_debt.payer_user_id = v_uid then 'payer'
                 when v_debt.payee_user_id = v_uid then 'payee'
                 else 'player' end,
    'payer', jsonb_build_object(
      'user_id', v_debt.payer_user_id,
      'first_name', (select u.first_name from public.users u where u.id = v_debt.payer_user_id),
      'photo_path', (select u.photo_path from public.users u where u.id = v_debt.payer_user_id)),
    'payee', jsonb_build_object(
      'user_id', v_debt.payee_user_id,
      'first_name', (select u.first_name from public.users u where u.id = v_debt.payee_user_id),
      'photo_path', (select u.photo_path from public.users u where u.id = v_debt.payee_user_id)),
    'amount_cents', v_debt.amount_cents,
    'currency', v_debt.currency,
    'marked_paid_at', v_debt.marked_paid_at,
    'confirmed_at', v_debt.confirmed_at,
    -- "The pot" card: the buy-in, how many played for it, and what the person
    -- being paid takes — their own stake plus everything owed to them (J4.2).
    'pot', jsonb_build_object(
      'buy_in_cents', v_game.buy_in_cents,
      'currency', v_game.currency,
      'players', (select count(*)::int from public.game_participants p
                   where p.game_id = v_game.id),
      'players_in_pot', (select count(*)::int from public.pot_choices c
                          where c.game_id = v_game.id and c.in_pot),
      'payee_takes_cents',
        case when public.in_pot(v_game.id, v_debt.payee_user_id)
             then v_game.buy_in_cents else 0 end
        + coalesce((select sum(d.amount_cents)::int from public.debts d
                     where d.game_id = v_game.id
                       and d.payee_user_id = v_debt.payee_user_id), 0)));
end;
$$;

-- The next game (J4.3): the dates, the buy-in from the game and the choice
-- while its window is open (N-1, N-2).
create or replace function public.pot_choice_view(p_game_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_game public.games;
  v_crew public.crews;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select c.* into v_crew from public.crews c where c.id = v_game.crew_id;

  return jsonb_build_object(
    'crew', jsonb_build_object('id', v_crew.id, 'name', v_crew.name),
    'game', jsonb_build_object(
      'id', v_game.id, 'starts_at', v_game.starts_at, 'ends_at', v_game.ends_at,
      'first_day', v_game.first_day, 'last_day', v_game.last_day,
      'state', public.game_state(p_game_id),
      -- The amount comes from the game and never from the screen (N-2).
      'buy_in_cents', v_game.buy_in_cents, 'currency', v_game.currency),
    -- "The next game is on", or "The game is on" for a crew's first game.
    'is_first_game', not exists (
      select 1 from public.games o
      where o.crew_id = v_game.crew_id and o.id <> v_game.id
        and o.voided_at is null and o.starts_at < v_game.starts_at),
    'window_open', coalesce(public.pot_window_open(p_game_id), false),
    'window_ends_at', public.pot_window_ends_at(p_game_id),
    -- Null is "has not chosen", which is out of the pot once the window has
    -- closed (N-1).
    'my_choice', (select c.in_pot from public.pot_choices c
                   where c.game_id = p_game_id and c.user_id = v_uid),
    -- When this screen last opened itself for this player (J4.3, once).
    'seen_at', (select w.seen_at from public.pot_choice_views w
                 where w.game_id = p_game_id and w.user_id = v_uid),
    'players', (select count(*)::int from public.game_participants p
                 where p.game_id = p_game_id),
    'players_in_pot', (select count(*)::int from public.pot_choices c
                        where c.game_id = p_game_id and c.in_pot));
end;
$$;

-- You (J4.4): your face, what your targets come from, where your numbers come
-- from, your pot choice for the crew's current game and how many games are
-- past.
--
-- Your own row only: the goal and the weight are private to the person,
-- crew-mates included (X-7).
create or replace function public.my_profile_view(p_crew_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_crew public.crews;
  v_game public.games;
  v_profile public.user_profiles;
begin
  if not public.is_crew_member(p_crew_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select c.* into v_crew from public.crews c where c.id = p_crew_id;
  select p.* into v_profile from public.user_profiles p where p.user_id = v_uid;

  -- The crew's game this screen is about: the one running, else the one
  -- starting next, else the one that ended last. The same order game_board
  -- reads it in, so Home and You agree about which game "the pot" is.
  select g.* into v_game
  from public.games g
  where g.crew_id = p_crew_id and g.voided_at is null
    and g.first_day is not null and g.last_day is not null and g.time_zone is not null
  order by (case when now() >= g.starts_at and now() < g.ends_at then 0
                 when now() < g.starts_at then 1
                 else 2 end),
           abs(extract(epoch from (now() - g.starts_at)))
  limit 1;

  return jsonb_build_object(
    'me', jsonb_build_object(
      'user_id', v_uid,
      'first_name', (select u.first_name from public.users u where u.id = v_uid),
      'last_name', (select u.last_name from public.users u where u.id = v_uid),
      'photo_path', (select u.photo_path from public.users u where u.id = v_uid)),
    -- "Your targets come from": the goal and the weight. A change counts from
    -- the next game, because this game's targets were frozen when it started
    -- (Y-1).
    'profile', jsonb_build_object(
      'goal', v_profile.goal,
      'weight_kg', v_profile.weight_kg,
      'birth_year', v_profile.birth_year,
      'sex', v_profile.sex),
    'crew', jsonb_build_object('id', v_crew.id, 'name', v_crew.name),
    -- "Where your numbers come from": the items Health measures, as data, so
    -- the list is the seeded items and not five rows typed into a screen.
    'sources', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'item', i.key, 'name', i.name, 'source', 'apple_health')
             order by i.sort_order), '[]'::jsonb)
        from public.scoring_items i
       where i.scoring_version = coalesce(v_game.scoring_version,
                                          (select max(s.scoring_version)
                                             from public.scoring_settings s))
         and i.measured_by = 'health'),
    'game', case when v_game.id is null then null else jsonb_build_object(
      'id', v_game.id, 'first_day', v_game.first_day, 'last_day', v_game.last_day,
      'state', public.game_state(v_game.id),
      'buy_in_cents', v_game.buy_in_cents, 'currency', v_game.currency) end,
    'pot', case when v_game.id is null or v_game.buy_in_cents = 0 then null
                else jsonb_build_object(
      'amount_cents', v_game.buy_in_cents,
      'currency', v_game.currency,
      'in_pot', (select c.in_pot from public.pot_choices c
                  where c.game_id = v_game.id and c.user_id = v_uid),
      'window_open', coalesce(public.pot_window_open(v_game.id), false)) end,
    -- Y-3: the ended games of this crew that you played.
    'past_games', (
      select count(*)::int
      from public.games g
      join public.game_participants p on p.game_id = g.id and p.user_id = v_uid
      where g.crew_id = p_crew_id and g.voided_at is null
        and public.game_state(g.id) = 'ended'));
end;
$$;

-- Past games (J4.4 > Past games, Y-3): the crew's ended games you played,
-- newest first, each one opening its result (J4.1).
create or replace function public.past_games(p_crew_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
begin
  if not public.is_crew_member(p_crew_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'games', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'game_id', g.id,
               'first_day', g.first_day,
               'last_day', g.last_day,
               'ends_at', g.ends_at,
               'results_frozen_at', g.results_frozen_at,
               'my_place', (select r.place from public.game_results r
                             where r.game_id = g.id and r.user_id = v_uid),
               'my_outcome', (select r.outcome from public.game_results r
                               where r.game_id = g.id and r.user_id = v_uid),
               'my_points', (select r.final_points from public.game_results r
                              where r.game_id = g.id and r.user_id = v_uid),
               'players', (select count(*)::int from public.game_participants p
                            where p.game_id = g.id),
               'winners', (select coalesce(jsonb_agg(jsonb_build_object(
                                    'user_id', r.user_id, 'first_name', u.first_name)
                                  order by u.first_name), '[]'::jsonb)
                             from public.game_results r
                             join public.users u on u.id = r.user_id
                            where r.game_id = g.id and r.outcome = 'winner'))
             order by g.ends_at desc), '[]'::jsonb)
        from public.games g
        join public.game_participants p on p.game_id = g.id and p.user_id = v_uid
       where g.crew_id = p_crew_id and g.voided_at is null
         and g.first_day is not null
         and public.game_state(g.id) = 'ended'));
end;
$$;


-- ---------------------------------------------------------------------------
-- 17. A member's game, with the challenge tap and the request button (J2.1)
-- ---------------------------------------------------------------------------

-- Slice 1's member_game(), same signature and same keys, with slice 2's
-- additions:
--
--   * every row carries its scored item's id, whether this caller may
--     challenge it (G-5) and the challenge that is already on it, so a tap
--     opens J2.2 or does nothing for the right reason;
--   * a non-negotiable day says whether it was struck, which is a day whose
--     points are gone and not a day with nothing in it (X-16);
--   * the decline cards of J3.4, which every player sees on the owner's game
--     until the game ends (R-7);
--   * whether the "Ask to see Jonas's data" button may be shown (G-6), and
--     the caller's own requests of this person, so the button can say that one
--     is already open (R-1).
--
-- Still not one number behind the points: no value, no target, no reason, no
-- task words and no proof (B-8, G-1). A declined request says that it was
-- declined, which is the whole point of it being public (R-7), and carries no
-- number either.
create or replace function public.member_game(p_game_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_game public.games;
  v_subject_tz text;
  v_first date;
  v_through date;
  v_total int;
  v_place int;
  v_joint boolean;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id)
     or not public.plays_game(p_game_id, p_user_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(p_game_id);

  -- Opening this person's game is how a decline is read, so the "Jonas
  -- declined" row on Home has been answered once this screen has been seen
  -- (W-1). A show is not marked here: its own screen is shown_data().
  update public.data_requests
     set seen_at = now()
   where game_id = p_game_id
     and owner_user_id = p_user_id
     and requester_user_id = v_uid
     and answer is not null
     and answer <> 'shown'
     and seen_at is null;

  v_subject_tz := public.player_time_zone(p_game_id, p_user_id);
  v_first := public.player_first_day(p_game_id, p_user_id);
  v_through := least(public.local_today(v_subject_tz),
                     public.player_last_day(p_game_id, p_user_id));

  with totals as (
    select p.user_id,
           coalesce((select sum(e.points)
                       from public.scored_items s
                       join public.score_entries e on e.scored_item_id = s.id
                      where s.game_id = p_game_id and s.user_id = p.user_id
                        and s.struck_at is null and e.superseded_at is null), 0)::int as total
    from public.game_participants p
    where p.game_id = p_game_id
  ),
  placed as (
    select t.user_id, t.total,
           dense_rank() over (order by t.total desc)::int as place,
           count(*) over (partition by t.total) > 1 as joint
    from totals t
  )
  select pl.total, pl.place, pl.joint into v_total, v_place, v_joint
  from placed pl where pl.user_id = p_user_id;

  return jsonb_build_object(
    'user_id', p_user_id,
    'first_name', (select u.first_name from public.users u where u.id = p_user_id),
    'photo_path', (select u.photo_path from public.users u where u.id = p_user_id),
    'place', v_place,
    'joint', v_joint,
    'total', v_total,
    'today', coalesce((select sum(e.points)
                         from public.scored_items s
                         join public.score_entries e on e.scored_item_id = s.id
                        where s.game_id = p_game_id and s.user_id = p_user_id
                          and s.struck_at is null and e.superseded_at is null
                          and s.local_date = public.local_today(v_subject_tz)), 0)::int,
    -- G-6: the button is shown on somebody else's game while it is running.
    'can_ask_data', p_user_id <> v_uid and public.game_state(p_game_id) = 'running',
    -- What this caller has already asked this person for (R-1).
    'my_requests', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'request_id', r.id,
               'item', i.key,
               'period', r.period,
               'answer', r.answer,
               'answer_deadline', r.answer_deadline,
               'seen_at', r.seen_at)
             order by r.asked_at desc), '[]'::jsonb)
        from public.data_requests r
        join public.scoring_items i on i.id = r.scoring_item_id
       where r.game_id = p_game_id and r.owner_user_id = p_user_id
         and r.requester_user_id = v_uid),
    -- J3.4: the card on the owner's game, for every player, for the rest of
    -- the game. An unanswered request is shown like a decline (R-4, R-7).
    'declines', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'request_id', r.id,
               'item', i.key,
               'item_name', i.name,
               'answer', r.answer,
               'period', r.period,
               'asked_at', r.asked_at,
               'answered_at', r.answered_at,
               'requester_user_id', r.requester_user_id,
               'requester_first_name', u.first_name)
             order by r.answered_at desc), '[]'::jsonb)
        from public.data_requests r
        join public.scoring_items i on i.id = r.scoring_item_id
        join public.users u on u.id = r.requester_user_id
       where r.game_id = p_game_id
         and r.owner_user_id = p_user_id
         and r.answer in ('declined', 'not_answered')
         and public.game_state(p_game_id) <> 'ended'),
    'days', (
      -- Their days of this game, newest first, so a score from yesterday can
      -- be challenged (J5.5 G-3, G-5).
      select coalesce(jsonb_agg(jsonb_build_object(
               'local_date', d::date,
               'items', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'item', i.key,
                                  'scored_item_id', s.id,
                                  'points', s.total_points,
                                  'multiplier', nullif(s.multiplier, 1),
                                  'streak', coalesce(s.streak_days, 0),
                                  'status', public.day_status(p_game_id, p_user_id,
                                                              i.id, d::date),
                                  'at', coalesce(s.recorded_at, s.closed_at),
                                  'challengeable',
                                    coalesce(public.challengeable(s.id, v_uid), false),
                                  'challenge', (select jsonb_build_object(
                                                  'id', c.id, 'stage', c.stage,
                                                  'outcome', c.outcome)
                                                  from public.challenges c
                                                 where c.scored_item_id = s.id),
                                  -- A struck day: its points are gone and the
                                  -- streak built on it ended (C-17).
                                  'struck', exists (
                                    select 1 from public.scored_items x
                                    where x.game_id = p_game_id and x.user_id = p_user_id
                                      and x.scoring_item_id = i.id and x.local_date = d::date
                                      and x.task_id is null and x.struck_at is not null))
                                order by i.sort_order), '[]'::jsonb)
                           from public.scoring_items i
                           left join public.scored_items s
                             on s.game_id = p_game_id and s.user_id = p_user_id
                            and s.scoring_item_id = i.id and s.local_date = d::date
                            and s.task_id is null and s.struck_at is null
                          where i.scoring_version = v_game.scoring_version
                            and i.bucket = 'non_negotiable'),
               'tasks', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'item', i.key,
                                  'scored_item_id', s.id,
                                  'points', s.total_points,
                                  'multiplier', nullif(s.multiplier, 1),
                                  'at', coalesce(s.recorded_at, s.closed_at),
                                  'challengeable',
                                    coalesce(public.challengeable(s.id, v_uid), false),
                                  'challenge', (select jsonb_build_object(
                                                  'id', c.id, 'stage', c.stage,
                                                  'outcome', c.outcome)
                                                  from public.challenges c
                                                 where c.scored_item_id = s.id))
                                order by s.recorded_at), '[]'::jsonb)
                           from public.scored_items s
                           join public.scoring_items i on i.id = s.scoring_item_id
                          where s.game_id = p_game_id and s.user_id = p_user_id
                            and s.local_date = d::date and s.task_id is not null
                            and s.struck_at is null))
             order by d desc), '[]'::jsonb)
        from generate_series(v_first, v_through, interval '1 day') d));
end;
$$;


-- ---------------------------------------------------------------------------
-- 18. Storage: the challenge proof, and the window the crew reads in (C-13)
-- ---------------------------------------------------------------------------

-- Private, like the selfies and task-proofs buckets, with the same size and
-- type limits: anyone can sign in with Apple and the public key is in this
-- repo, so without them the bucket is a file host.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('challenge-proofs', 'challenge-proofs', false, 5242880,
        array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- A proof's name is "<account uuid>/<file>", so the folder is the account.
create policy challenge_proofs_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'challenge-proofs'
              and public.storage_owner_id(name) = auth.uid());

-- Your own proof is always yours to read.
create policy challenge_proofs_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'challenge-proofs'
         and public.storage_owner_id(name) = auth.uid());

-- The one exception SPEC 8 names: every player in the game reads the
-- challenge proof while the challenge is showing its evidence, and not before
-- the proof stage or after the close (C-13, C-18, B-11). Policies are OR'd, so
-- this widens the rule above and changes nothing else.
create policy challenge_proofs_select_crew on storage.objects
  for select to authenticated
  using (bucket_id = 'challenge-proofs'
         and public.challenge_proof_readable(name));

-- The same window over the proof a task was logged with. Slice 1 left
-- task-proofs readable by its owner only and said this rule would come with
-- the challenge screens; this is it, as another policy, so the owner's rule is
-- untouched (DM 10.2's task_proofs row: "in its proof or voting stage").
create policy task_proofs_select_challenge on storage.objects
  for select to authenticated
  using (bucket_id = 'task-proofs'
         and public.task_proof_readable(name));

-- No update and no delete rule on either bucket: proof cannot be changed
-- after it is sent (C-11), and a task cannot be edited or deleted (L-7).


-- ---------------------------------------------------------------------------
-- 19. The timed job
-- ---------------------------------------------------------------------------

-- Nothing to schedule. close_due_days() is what the pg_cron job of
-- 20261130120000_home_scoring.sql already calls every 15 minutes, and slice
-- 2's closing hangs off it, so the job keeps its name, its command and its
-- schedule. A project where pg_cron could not be created still settles for
-- anyone who opens the app, because every read function calls the same
-- function first.


-- ---------------------------------------------------------------------------
-- 20. Privileges on functions
-- ---------------------------------------------------------------------------

-- Last in the file, for the reason the first migration gives: a function gets
-- Supabase's default privileges for schema public the moment it is created,
-- which hands EXECUTE to anon as well, and default privileges cannot take
-- that back. So every migration ends with this revoke and then grants back
-- only what the app calls — the whole list, not just this file's, because the
-- revoke takes the earlier migrations' grants with it. The harness check DEF-2
-- and tests/integration/scoring-access.test.ts both read the catalog and fail
-- when anything else is callable.
revoke all on all functions in schema public
  from public, anon, authenticated, service_role;

-- The six calls of the first-run flow.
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
-- Slice 2's two: the challenge window on both proof buckets (C-13, B-11).
grant execute on function public.challenge_proof_readable(text) to authenticated;
grant execute on function public.task_proof_readable(text)      to authenticated;

-- What the phone writes. Its own daily totals, its own tasks, and now its own
-- vote, proof, request, answer, pot choice, paid and confirmed time, and its
-- own goal and weight. Nothing else in this schema (B-9, B-13).
grant execute on function public.submit_daily_totals(jsonb)                   to authenticated;
grant execute on function public.log_task(text, text, text, numeric, numeric,
                                          text, int, jsonb, uuid, text)       to authenticated;
grant execute on function public.ask_challenge(uuid)                          to authenticated;
grant execute on function public.cast_challenge_vote(uuid, text)              to authenticated;
grant execute on function public.send_challenge_proof(uuid, text, text)       to authenticated;
grant execute on function public.mark_challenge_result_seen(uuid)             to authenticated;
grant execute on function public.ask_data_request(uuid, uuid, text, text)     to authenticated;
grant execute on function public.answer_data_request(uuid, text)              to authenticated;
grant execute on function public.mark_game_result_seen(uuid)                  to authenticated;
grant execute on function public.set_pot_choice(uuid, boolean)                to authenticated;
grant execute on function public.mark_pot_choice_seen(uuid)                   to authenticated;
grant execute on function public.mark_debt_paid(uuid)                         to authenticated;
grant execute on function public.confirm_debt(uuid)                           to authenticated;
grant execute on function public.set_my_profile(text, numeric)                to authenticated;

-- What the app reads. Every screen of both slices is one of these (B-8).
grant execute on function public.scoring_config(uuid)             to authenticated;
grant execute on function public.game_board(uuid)                 to authenticated;
grant execute on function public.my_day(uuid, date)               to authenticated;
grant execute on function public.my_item_detail(uuid, text, date) to authenticated;
grant execute on function public.my_multipliers(uuid)             to authenticated;
grant execute on function public.task_result(uuid)                to authenticated;
grant execute on function public.member_game(uuid, uuid)          to authenticated;
grant execute on function public.what_waits(uuid)                 to authenticated;
grant execute on function public.challenge_preview(uuid)          to authenticated;
grant execute on function public.challenge_view(uuid)             to authenticated;
grant execute on function public.request_options(uuid, uuid)      to authenticated;
grant execute on function public.request_preview(uuid)            to authenticated;
grant execute on function public.shown_data(uuid)                 to authenticated;
grant execute on function public.game_result(uuid)                to authenticated;
grant execute on function public.debt_view(uuid)                  to authenticated;
grant execute on function public.pot_choice_view(uuid)            to authenticated;
grant execute on function public.my_profile_view(uuid)            to authenticated;
grant execute on function public.past_games(uuid)                 to authenticated;

-- The owner script and the timed job, with the service key. The app is never
-- granted these: a game's players and their frozen targets, a strike, the day
-- close, the challenge close and the end of a game are the server's writes
-- (B-9, B-13).
grant execute on function public.start_game(uuid, text)         to service_role;
grant execute on function public.set_baseline(uuid, uuid, text, numeric, int)
  to service_role;
grant execute on function public.close_due_days(uuid)           to service_role;
grant execute on function public.close_due_challenges(uuid)     to service_role;
grant execute on function public.close_due_requests(uuid)       to service_role;
grant execute on function public.finish_due_games(uuid)         to service_role;
grant execute on function public.strike_scored_item(uuid, text) to service_role;
grant execute on function public.generate_invite_code()         to service_role;
grant execute on function public.invite_code_alphabet()         to service_role;
-- The owner script writes a task's proof row directly in a test project, and
-- the check constraint on that row calls this, which needs EXECUTE for the
-- role doing the insert.
grant execute on function public.storage_owner_id(text)         to service_role;

-- Everything else in this schema stays the owner's: the scorer, the engine,
-- the tally, the stage clock, the pot arithmetic and the helpers are reached
-- only from inside the functions above, which run as the owner.
-- challenge_tally granted to the app would have answered about any challenge
-- in any crew, and challengeable() about any score in any game.


commit;
