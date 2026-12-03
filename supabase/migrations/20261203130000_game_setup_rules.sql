-- ===========================================================================
-- Game setup: the rules behind the contract.
--
-- 20261203120000_game_setup.sql fixed the six names, their arguments, their
-- return shapes and their privileges, and left every body raising 'not
-- implemented'. This file fills them in and changes the three behaviours
-- SPEC section 9 asks for. The rules are ~/scratch/game-setup/SPEC.md
-- (sections 3, 4, 6, 8 and 9); where the spec and the contract disagree, the
-- spec wins.
--
-- What it does, in the order the file is written:
--
--   1. start_game()'s body becomes two internal helpers, add_players() and
--      freeze_targets(), each of which can run for one person. start_game
--      keeps its signature, its answer, its service_role-only grant and its
--      behaviour.
--   2. A trigger on user_profiles recomputes that person's targets for the
--      games of theirs that have not started yet (W-3, SPEC 9.7). A running
--      game is never touched, so "a change before the start counts, a change
--      after it waits for the next game" is exact, with no clock job.
--   3. join_crew() adds the joiner to the crew's one live game, players and
--      targets, as one person (W-1, SPEC 9.6).
--   4. finish_due_games() counts the repeat's length in local days when the
--      game it repeats ends on a day boundary, so a clock change cannot add
--      or drop a day (SPEC 9.8), and makes no successor when the crew already
--      set its next game up by hand (G-1).
--   5. The six functions the app calls.
--
-- Every function here is `security definer` with `set search_path = ''`, is
-- revoked from public, anon, authenticated and service_role, and is then
-- granted only what the contract says. `create or replace` keeps the
-- privileges of a function that already exists; the grants are restated
-- anyway, as 20261130150000_approved_targets.sql does for start_game.
--
-- One transaction: the trigger in section 2 and the replaced functions in
-- sections 3 and 4 change rules that are already live, and a file that
-- stopped half way through would leave start_game split with nothing calling
-- the halves.
-- ===========================================================================

begin;


-- ---------------------------------------------------------------------------
-- 1. start_game, in two halves
-- ---------------------------------------------------------------------------

-- Who plays this game. The crew's current members, or one of them when
-- p_user_id is given, which is how a late joiner is added without touching
-- anybody else's row (W-1).
--
-- A player's zone is pinned here, from the one their phone saved at sign-in,
-- and falls back to the game's when the account has none or names a zone this
-- server does not know. After this it is this game's answer for them whatever
-- they later write to users.timezone (SC-16, L-7).
--
-- joined_at is the later of the game's start and their crew join, so a member
-- who joined the crew after the game started plays from their own join day
-- (J1.1) and everybody else plays from the first day.
--
-- The zone comes off the game row, read now rather than passed in, so this is
-- correct after start_game's own update has written it.
create or replace function public.add_players(p_game_id uuid,
                                              p_user_id uuid default null)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_added int := 0;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;

  -- A game with no zone has no dates, so it has no days and nobody can play
  -- it yet. start_game answers 'no_time_zone' for that game before it gets
  -- here; join_crew only ever passes a game that is set up.
  if not found or v_game.time_zone is null then
    return 0;
  end if;

  with added as (
    insert into public.game_participants (game_id, user_id, time_zone, joined_at)
    select v_game.id, m.user_id,
           coalesce(public.known_time_zone(u.timezone), v_game.time_zone),
           greatest(v_game.starts_at, m.joined_at)
    from public.crew_members m
    join public.users u on u.id = m.user_id
    where m.crew_id = v_game.crew_id
      and m.left_at is null
      and (p_user_id is null or m.user_id = p_user_id)
    on conflict (game_id, user_id) do nothing
    returning 1
  )
  select count(*)::int into v_added from added;

  return v_added;
end;
$$;

-- Each player's targets and safe limits, copied from the rules and their
-- profile. One person when p_user_id is given, everybody when it is null.
--
-- It never writes over a target that is already frozen: `on conflict do
-- nothing` is what makes start_game safe to run again, and what keeps a
-- running game's targets as they were when it started (Y-1). The one path
-- that recomputes a target deletes the old row first, in section 2.
--
-- The body is 20261130150000_approved_targets.sql's, with the one filter
-- added. D13 still holds: a rule with any per-kg part gives nothing to a
-- profile with no weight.
create or replace function public.freeze_targets(p_game_id uuid,
                                                 p_user_id uuid default null)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_frozen int := 0;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found then
    return 0;
  end if;

  with frozen as (
    insert into public.game_targets (game_id, user_id, scoring_item_id, target,
                                     target_max, safe_min, safe_max, target_rule_id)
    select v_game.id, p.user_id, i.id, t.target, t.target_max, t.safe_min,
           t.safe_max, t.rule_id
    from public.game_participants p
    join public.scoring_items i
      on i.scoring_version = v_game.scoring_version and i.bucket = 'non_negotiable'
    -- Left, not inner: a person with no profile answers still gets every
    -- target that does not need their weight. The ones that do are skipped
    -- by the filters below rather than taking the whole person out of the
    -- game.
    left join public.user_profiles up on up.user_id = p.user_id
    cross join lateral (
      -- The most specific rule whose sex and goal match the person. A rule is
      -- a base plus an amount per kilogram, so eat lands on a band per person
      -- and sleep is the same for everyone, with no formula to evaluate.
      select r.id as rule_id,
             round((r.target_base + r.target_per_kg * coalesce(up.weight_kg, 0))
                   / r.round_to) * r.round_to as target,
             case when r.target_max_base is null and r.target_max_per_kg = 0 then null
                  else round((coalesce(r.target_max_base, 0)
                              + r.target_max_per_kg * coalesce(up.weight_kg, 0))
                             / r.round_to) * r.round_to end as target_max,
             case when r.safe_min_base is null and r.safe_min_per_kg = 0 then null
                  else round((coalesce(r.safe_min_base, 0)
                              + r.safe_min_per_kg * coalesce(up.weight_kg, 0))
                             / r.round_to) * r.round_to end as safe_min,
             case when r.safe_max_base is null and r.safe_max_per_kg = 0 then null
                  else round((coalesce(r.safe_max_base, 0)
                              + r.safe_max_per_kg * coalesce(up.weight_kg, 0))
                             / r.round_to) * r.round_to end as safe_max,
             -- Any per-kg part makes the number about this person's body.
             (r.target_per_kg <> 0 or r.target_max_per_kg <> 0
              or r.safe_min_per_kg <> 0 or r.safe_max_per_kg <> 0) as needs_weight
      from public.target_rules r
      where r.scoring_version = v_game.scoring_version
        and r.scoring_item_id = i.id
        and r.sex in ('any', up.sex)
        and r.goal in ('any', up.goal)
      order by (r.sex <> 'any')::int + (r.goal <> 'any')::int desc, r.id
      limit 1
    ) t
    where p.game_id = v_game.id
      and (p_user_id is null or p.user_id = p_user_id)
      and t.target > 0
      -- A rule that needs a weight gives nothing to a profile without one
      -- (approved-targets write-up D13), instead of the base alone.
      and not (t.needs_weight and up.weight_kg is null)
    on conflict (game_id, user_id, scoring_item_id) do nothing
    returning 1
  )
  select count(*)::int into v_frozen from frozen;

  return v_frozen;
end;
$$;

-- The same function the owner script and the repeat have always called: the
-- game's dates in the crew's zone, then its players, then their targets. The
-- two halves are now callable for one person, which is all that changed.
create or replace function public.start_game(p_game_id uuid, p_time_zone text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_zone text;
  v_players int;
  v_targets int;
begin
  select g.* into v_game from public.games g
   where g.id = p_game_id and g.voided_at is null;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- The crew's zone for this game: the one setup chose, or the one already
  -- on the game. Without one there are no dates, and a game with no dates
  -- scores nothing, which is the answer the caller is owed instead of a quiet
  -- UTC reading that moves a Sydney crew's whole game by a day.
  v_zone := coalesce(public.known_time_zone(v_game.time_zone),
                     public.known_time_zone(p_time_zone));

  if v_zone is null then
    return jsonb_build_object('status', 'no_time_zone');
  end if;

  -- The game's dates, once, in that zone, so every player reads the same
  -- first and last day whatever zone they are in. ends_at is the instant the
  -- game closes, so a game that ends at midnight ends on the day before.
  -- set_up_game writes both dates itself, which leaves this a no-op.
  update public.games
     set time_zone = v_zone,
         first_day = coalesce(first_day, (starts_at at time zone v_zone)::date),
         last_day = coalesce(last_day,
                             ((ends_at - interval '1 microsecond')
                                at time zone v_zone)::date)
   where id = v_game.id
     and (time_zone is distinct from v_zone or first_day is null or last_day is null);

  -- Two statements, in this order: a target hangs off a participant row, so
  -- the players exist before the targets are frozen.
  v_players := public.add_players(v_game.id);
  v_targets := public.freeze_targets(v_game.id);

  return jsonb_build_object('status', 'ok', 'participants', v_players,
                            'targets', v_targets);
end;
$$;


-- ---------------------------------------------------------------------------
-- 2. Targets freeze at the start, not at setup (W-3, SPEC 9.7)
-- ---------------------------------------------------------------------------

-- Setup now runs days before the game starts, so the targets start_game
-- freezes are no longer the person's numbers on the first day. W-3 says a
-- change before the start counts and a change after it waits for the next
-- game, so this trigger recomputes that person's targets for their games that
-- have not started yet and leaves every running game alone.
--
-- It is a trigger and not a job because the start is the moment that matters:
-- the last write before starts_at is the one that stands, whoever makes it and
-- whenever it lands. Nothing has to run at midnight, and nothing can be
-- missed.
--
-- The old rows are deleted and frozen again rather than updated, because a
-- change can take a target away: a profile that loses its weight loses every
-- target that needs one (D13), and an update in place would leave the old
-- number behind.
create or replace function public.refreeze_upcoming_targets()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_game_id uuid;
begin
  for v_game_id in
    select g.id
    from public.games g
    join public.game_participants p on p.game_id = g.id and p.user_id = new.user_id
    where g.voided_at is null
      and g.first_day is not null
      and now() < g.starts_at
  loop
    delete from public.game_targets t
     where t.game_id = v_game_id and t.user_id = new.user_id;

    perform public.freeze_targets(v_game_id, new.user_id);
  end loop;

  return null;
end;
$$;

drop trigger if exists user_profiles_refreeze_targets on public.user_profiles;

create trigger user_profiles_refreeze_targets
  after insert or update on public.user_profiles
  for each row execute function public.refreeze_upcoming_targets();


-- ---------------------------------------------------------------------------
-- 3. Joining a crew joins its game (W-1, SPEC 9.6)
-- ---------------------------------------------------------------------------

-- The four onboarding answers, saved the way screen 6 needs them: before
-- anything can fail, so a refusal further down never costs the person their
-- answers (S6-5).
--
-- All four, or all four null for somebody whose profile is already complete.
-- Anything else is a client bug and raises. create_crew and join_crew share
-- this, because C-2 is the same promise on both paths.
create or replace function public.save_profile_answers(p_user_id uuid,
                                                       p_birth_year int,
                                                       p_sex text,
                                                       p_weight_kg numeric,
                                                       p_goal text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_birth_year is not null and p_sex is not null
     and p_weight_kg is not null and p_goal is not null then
    insert into public.user_profiles (user_id, birth_year, sex, weight_kg, goal)
    values (p_user_id, p_birth_year, p_sex, p_weight_kg, p_goal)
    on conflict (user_id) do update
      set birth_year = excluded.birth_year,
          sex        = excluded.sex,
          weight_kg  = excluded.weight_kg,
          goal       = excluded.goal;
  elsif p_birth_year is null and p_sex is null
        and p_weight_kg is null and p_goal is null then
    -- All four null means "my profile is already complete". Nobody becomes a
    -- member without the inputs their targets need, so that is checked here
    -- and not trusted. The app never sends this; reaching it is a client bug,
    -- so it raises and shows "Something went wrong. Try again."
    if not exists (
      select 1 from public.user_profiles p
      where p.user_id = p_user_id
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
end;
$$;

-- The crew's one live game: the game that is upcoming or running, is not
-- cancelled, and has been set up. A `games` row with no first_day has never
-- been set up and is not a game (SPEC 9.3), so it never answers here.
--
-- One definition, four callers: join_crew below, set_up_game's G-1 check,
-- setup_view, and the repeat's own G-1 check.
create or replace function public.crew_live_game(p_crew_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select g.id
  from public.games g
  where g.crew_id = p_crew_id
    and g.voided_at is null
    and g.first_day is not null
    and now() < g.ends_at
  order by g.starts_at
  limit 1;
$$;

-- Screen 6 Continue, and Join when the profile is already complete. One step:
-- the answers, the membership, and the crew's game.
--
-- Everything but the last block is 20261129120000_first_run.sql's. What is
-- new: the answers come from the helper above, and a person who joins is a
-- player in the crew's live game at once (W-1).
--
-- It adds that one person and does not run start_game on the whole game: that
-- would also fill in a target that is missing for somebody else, in the middle
-- of a game whose targets were settled when it started.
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
  v_game_id uuid;
  v_revoked_at timestamptz;
  v_expires_at timestamptz;
begin
  perform public.save_profile_answers(v_uid, p_birth_year, p_sex, p_weight_kg, p_goal);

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

    -- W-1: everyone in the crew plays the upcoming or running game. A friend
    -- who joins before the start plays from the first day; one who joins a
    -- running game scores from the day they join, which is what add_players
    -- writes as their joined_at.
    v_game_id := public.crew_live_game(v_crew_id);

    if v_game_id is not null then
      perform public.add_players(v_game_id, v_uid);
      perform public.freeze_targets(v_game_id, v_uid);
    end if;

    status := 'ok';
  end if;

  return next;
end;
$$;


-- ---------------------------------------------------------------------------
-- 4. The repeat: the same number of local days (SPEC 9.8)
-- ---------------------------------------------------------------------------

-- The same function as 20261130130000_home_slice2.sql with two changes, both
-- in the last block:
--
--   * The next game's length is counted in days, not hours, when this game
--     ends on a day boundary in its own zone, which is every game setup
--     writes. Measured in hours, a clock change inside the next game's window
--     moved its end off midnight and handed one local day to two games.
--   * No successor when the crew already has a live game. G-1 from the other
--     side: a member can set the next game up by hand while this one is still
--     running, and the repeat must not make a second one.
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
  v_first_day date;
  v_last_day date;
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
    -- same length and the same buy-in. start_game() freezes each player's
    -- targets from their profile as it stands now, which is how a change to a
    -- goal or a weight counts from the next game and not this one (Y-1).
    if v_game.repeats
       and not exists (select 1 from public.games n where n.previous_game_id = v_game.id)
       -- G-1 from the other side. The crew's live game is its next game
       -- already, set up by a member while this one was running, so the
       -- repeat has nothing to add.
       and public.crew_live_game(v_game.crew_id) is null then

      if v_game.ends_at = public.day_start_at(v_game.last_day + 1, v_game.time_zone) then
        -- A day-aligned game, which is every game set_up_game writes: the
        -- next one runs the same number of local days, from the day after
        -- this one's last. Its start is still the instant this one ended, and
        -- its end is midnight after its own last day, so a clock change moves
        -- the instant and leaves the days alone (SPEC 9.8).
        v_first_day := v_game.last_day + 1;
        v_last_day := v_first_day + (v_game.last_day - v_game.first_day);

        insert into public.games (crew_id, starts_at, ends_at, time_zone,
                                  first_day, last_day, scoring_version,
                                  buy_in_cents, currency, repeats, previous_game_id)
        values (v_game.crew_id,
                public.day_start_at(v_first_day, v_game.time_zone),
                public.day_start_at(v_last_day + 1, v_game.time_zone),
                v_game.time_zone, v_first_day, v_last_day, v_game.scoring_version,
                v_game.buy_in_cents, v_game.currency, true, v_game.id)
        returning id into v_next;
      else
        -- A game whose end was moved off a day boundary: the owner's reset,
        -- or a game ended by hand. There are no whole days to count, so the
        -- next one keeps the length in time and start_game reads its dates
        -- off the instants.
        insert into public.games (crew_id, starts_at, ends_at, time_zone, scoring_version,
                                  buy_in_cents, currency, repeats, previous_game_id)
        values (v_game.crew_id, v_game.ends_at,
                v_game.ends_at + (v_game.ends_at - v_game.starts_at),
                v_game.time_zone, v_game.scoring_version,
                v_game.buy_in_cents, v_game.currency, true, v_game.id)
        returning id into v_next;
      end if;

      perform public.start_game(v_next, v_game.time_zone);
    end if;

    v_finished := v_finished + 1;
  end loop;

  return v_finished;
end;
$$;


-- ---------------------------------------------------------------------------
-- 5. The functions the app calls
-- ---------------------------------------------------------------------------

-- C-1 and C-2. The crew, its owner, its first invite code and the four
-- answers, saved together.
create or replace function public.create_crew(p_name text,
                                              p_birth_year int,
                                              p_sex text,
                                              p_weight_kg numeric,
                                              p_goal text)
returns table (status text, crew_id uuid, invite_code text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_name text := trim(coalesce(p_name, ''));
  v_crew_id uuid;
begin
  -- The answers first, as join_crew does it: a refusal below is a status and
  -- the answers stay saved, so nobody answers the four questions twice (C-2).
  perform public.save_profile_answers(v_uid, p_birth_year, p_sex, p_weight_kg, p_goal);

  -- A double tap makes one crew. There is no crew row to lock yet, so the
  -- row both calls share is the caller's own account: the second call waits
  -- here and then reads the membership the first one wrote. The lock and the
  -- read are separate statements for the reason join_crew gives.
  perform 1 from public.users u where u.id = v_uid for update;

  select m.crew_id into v_crew_id
  from public.crew_members m
  where m.user_id = v_uid and m.left_at is null
  order by m.joined_at desc, m.id
  limit 1;

  if v_crew_id is not null then
    -- C-5 and SPEC section 6: Home opens on the crew they are in. Nothing is
    -- created.
    status := 'already_in_crew';
    crew_id := v_crew_id;
    return next;
    return;
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    status := 'invalid_name';
    return next;
    return;
  end if;

  insert into public.crews (name) values (v_name) returning crews.id into v_crew_id;

  insert into public.crew_members (crew_id, user_id, role)
  values (v_crew_id, v_uid, 'owner');

  -- C-3: one working link per crew, made with the crew.
  insert into public.crew_invites (crew_id, created_by_user_id)
  values (v_crew_id, v_uid)
  returning crew_invites.code into invite_code;

  status := 'ok';
  crew_id := v_crew_id;
  return next;
end;
$$;

-- Section 5, "No game": the one call Home's setup rows make. It writes the
-- game and runs start_game on it, so the days, the players and the targets
-- exist from this moment and the start date is what starts the game (3e).
create or replace function public.set_up_game(p_crew_id uuid,
                                              p_first_day date,
                                              p_last_day date,
                                              p_buy_in_cents int,
                                              p_currency text,
                                              p_repeats boolean,
                                              p_time_zone text)
returns table (status text, game_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_zone text;
  v_currency text;
  v_ended uuid;
  v_live uuid;
  v_new_id uuid;
  v_started jsonb;
begin
  -- 3a: any member sets up a game. A non-member learns nothing else about the
  -- crew, so this is the first check and the only thing it says is no.
  if not public.is_crew_member(p_crew_id) then
    status := 'not_member';
    return next;
    return;
  end if;

  -- G-1 is a check across rows, so two members setting up at the same moment
  -- must not count at the same time: both would find no game and both would
  -- write one. Locking the crew row makes them queue, and the second one sees
  -- the game the first one committed.
  -- The lock and every read below it are separate statements of this VOLATILE
  -- function, for the reason join_crew gives: in one statement the read would
  -- run on the snapshot taken before the lock was granted.
  perform 1 from public.crews c where c.id = p_crew_id for update;
  if not found then
    status := 'not_member';
    return next;
    return;
  end if;

  -- Every game of this crew that has ended and was never settled. The close
  -- freezes its results and, when it repeats, starts its successor, so the
  -- G-1 check below sees that successor instead of writing a second game
  -- beside it. The loop reads the games that had ended when it started, so
  -- the successor the close creates is not settled here as well.
  for v_ended in
    select g.id
    from public.games g
    where g.crew_id = p_crew_id
      and g.voided_at is null
      and g.results_frozen_at is null
      and g.first_day is not null
      and g.last_day is not null
      and g.time_zone is not null
      and now() >= g.ends_at
    order by g.ends_at
  loop
    perform public.close_due_days(v_ended);
  end loop;

  -- G-1. game_id is the game that won, so Home can show it (section 6).
  v_live := public.crew_live_game(p_crew_id);

  if v_live is not null then
    status := 'game_exists';
    game_id := v_live;
    return next;
    return;
  end if;

  -- 3d: the creator's phone zone, which the dates are read in. A zone this
  -- server does not know would make every date below mean something else.
  v_zone := public.known_time_zone(p_time_zone);

  if v_zone is null then
    status := 'unknown_time_zone';
    return next;
    return;
  end if;

  -- G-2 and G-4: a first and a last day, in order, 1 to 90 days long. A null
  -- is not a pass: the screen always sends both dates.
  if p_first_day is null or p_last_day is null
     or p_last_day < p_first_day
     or (p_last_day - p_first_day) + 1 > 90 then
    status := 'invalid_dates';
    return next;
    return;
  end if;

  -- G-3: the earliest first day is tomorrow, in the game's own zone. This is
  -- also what answers the case of midnight passing while the screen was open.
  if p_first_day <= public.local_today(v_zone) then
    status := 'start_passed';
    return next;
    return;
  end if;

  -- G-5: a whole amount from 0 to 1,000, so cents in hundreds. The currency
  -- is part of the amount, so a currency that is not three letters is the
  -- same refusal rather than an exception off the column's own check.
  v_currency := upper(trim(coalesce(nullif(trim(p_currency), ''), 'USD')));

  if p_buy_in_cents is null
     or p_buy_in_cents < 0 or p_buy_in_cents > 100000
     or p_buy_in_cents % 100 <> 0
     or v_currency !~ '^[A-Z]{3}$' then
    status := 'invalid_buy_in';
    return next;
    return;
  end if;

  -- The dates are the facts; starts_at and ends_at are worked out from them
  -- in the game's zone (G-2). ends_at is midnight after the last day, which
  -- is the instant the game closes.
  insert into public.games (crew_id, starts_at, ends_at, time_zone,
                            first_day, last_day, buy_in_cents, currency,
                            repeats, created_by_user_id)
  values (p_crew_id,
          public.day_start_at(p_first_day, v_zone),
          public.day_start_at(p_last_day + 1, v_zone),
          v_zone, p_first_day, p_last_day, p_buy_in_cents, v_currency,
          -- G-6: the repeat is on when setup opens, so a missing flag is on.
          coalesce(p_repeats, true), v_uid)
  returning games.id into v_new_id;

  -- SPEC 9.5. The players and the targets exist from now; the start date is
  -- what starts the game. An answer other than 'ok' is a game this server
  -- cannot run, so the whole call is rolled back and nothing is saved.
  v_started := public.start_game(v_new_id, v_zone);

  if v_started ->> 'status' <> 'ok' then
    raise exception 'set_up_game: start_game answered %', v_started ->> 'status'
      using errcode = '22023';
  end if;

  status := 'ok';
  game_id := v_new_id;
  return next;
end;
$$;

-- G-8 and SPEC 9.4. Cancel before the start, by setting voided_at. A
-- cancelled game is not in past games, and the crew can set up another one.
create or replace function public.cancel_game(p_game_id uuid)
returns text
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

  -- A game in a crew the caller is not in answers exactly as a game that does
  -- not exist, so no call tells one from the other (B-1). A `games` row with
  -- no first_day has never been set up and is not a game either (SPEC 9.3).
  if not found or v_game.first_day is null
     or not public.is_crew_member(v_game.crew_id) then
    return 'not_found';
  end if;

  -- 3a: the creator or the crew's owner. A member who did not create it
  -- cannot, whether the game has started or not: that is a fact about them
  -- and not about the clock.
  -- coalesce, because created_by_user_id is null for a game a script or the
  -- repeat made: without it the test would be null for every member and the
  -- `if` would fall through to the cancel.
  if not (coalesce(v_game.created_by_user_id = v_uid, false)
          or exists (select 1 from public.crew_members m
                     where m.crew_id = v_game.crew_id and m.user_id = v_uid
                       and m.left_at is null and m.role = 'owner')) then
    return 'not_allowed';
  end if;

  -- A second tap on a game that is already cancelled is 'ok', not an error,
  -- the way decline_invitation treats a retry. It comes before the start
  -- check, so a retry after the start date arrives still answers 'ok'.
  if v_game.voided_at is not null then
    return 'ok';
  end if;

  if now() >= v_game.starts_at then
    return 'already_started';
  end if;

  update public.games set voided_at = now()
   where id = p_game_id and voided_at is null;

  return 'ok';
end;
$$;

-- G-6. Any member turns the repeat off or on until the game ends. Turning it
-- off never ends the current game.
create or replace function public.set_game_repeats(p_game_id uuid,
                                                   p_repeats boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.games;
begin
  perform public.require_auth_uid();

  if p_repeats is null then
    -- The switch has two positions. A null is a client bug, not a request to
    -- leave it where it is, so it raises instead of answering 'ok' about a
    -- change it did not make.
    raise exception 'send the position the switch is in'
      using errcode = '22023';
  end if;

  select g.* into v_game from public.games g where g.id = p_game_id;

  -- The contract's 'not_allowed' is for a caller who is not a member. It
  -- answers 'not_found' instead: a game in a crew the caller is not in must
  -- not be distinguishable from one that does not exist (B-1), so nothing
  -- here ever answers 'not_allowed'.
  if not found or v_game.first_day is null
     or not public.is_crew_member(v_game.crew_id) then
    return 'not_found';
  end if;

  if v_game.voided_at is not null or now() >= v_game.ends_at then
    return 'game_over';
  end if;

  -- Setting it to what it already is is 'ok'.
  update public.games set repeats = p_repeats
   where id = p_game_id and repeats is distinct from p_repeats;

  return 'ok';
end;
$$;

-- C-4. Only the owner replaces the link, and the old code stops working at
-- once: every live invite of the crew is revoked and one new one is created,
-- in one transaction.
create or replace function public.replace_crew_invite(p_crew_id uuid)
returns table (status text, code text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_role text;
begin
  -- No such crew, or the caller is not in it: the same answer for both, so no
  -- code path tells one from the other (B-1).
  if not public.is_crew_member(p_crew_id) then
    status := 'not_found';
    return next;
    return;
  end if;

  -- C-3 is "one working link per crew", a check across rows, so two taps must
  -- not make two links. The crew row is the lock, as it is for the member
  -- count and for G-1, and the read of the caller's role is a separate
  -- statement below it.
  perform 1 from public.crews c where c.id = p_crew_id for update;
  if not found then
    status := 'not_found';
    return next;
    return;
  end if;

  select m.role into v_role
  from public.crew_members m
  where m.crew_id = p_crew_id and m.user_id = v_uid and m.left_at is null;

  if v_role is distinct from 'owner' then
    -- A member who taps it is a client bug or a stale screen, so it refuses
    -- rather than silently sharing the old code.
    status := 'not_allowed';
    return next;
    return;
  end if;

  -- Every invite that has not been revoked, not only the newest: live data
  -- may hold several, and after this there is exactly one.
  update public.crew_invites
     set revoked_at = now()
   where crew_invites.crew_id = p_crew_id
     and crew_invites.revoked_at is null;

  insert into public.crew_invites (crew_id, created_by_user_id)
  values (p_crew_id, v_uid)
  returning crew_invites.code into code;

  status := 'ok';
  return next;
end;
$$;

-- Everything the setup rows on Home and the facts on the crew screen read
-- that game_board does not already give them: the invite code, what this
-- caller is allowed to do, and the game's buy-in, currency and repeat flag.
--
-- It is STABLE, as the contract fixed it, so it closes nothing itself. Home
-- calls game_board beside it, and that is the read that runs the close.
create or replace function public.setup_view(p_crew_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_crew public.crews;
  v_game public.games;
  v_is_owner boolean;
  v_game_json jsonb;
  v_invite jsonb;
begin
  -- A non-member gets crew null and every flag false, and it never raises, so
  -- a stale crew id does not break Home (B-6).
  if not public.is_crew_member(p_crew_id) then
    return jsonb_build_object('crew', null, 'game', null, 'invite', null,
                              'i_may_set_up', false);
  end if;

  select c.* into v_crew from public.crews c where c.id = p_crew_id;

  v_is_owner := exists (
    select 1 from public.crew_members m
    where m.crew_id = p_crew_id and m.user_id = v_uid
      and m.left_at is null and m.role = 'owner');

  select g.* into v_game
  from public.games g
  where g.id = public.crew_live_game(p_crew_id);

  if found then
    v_game_json := jsonb_build_object(
      'id', v_game.id,
      'state', public.game_state(v_game.id),
      'first_day', v_game.first_day,
      'last_day', v_game.last_day,
      'time_zone', v_game.time_zone,
      'buy_in_cents', v_game.buy_in_cents,
      'currency', v_game.currency,
      'repeats', v_game.repeats,
      -- Null for a game a script or the repeat made (SPEC 9.2). A first name
      -- is one of the three things a crew-mate may read (B-5).
      'created_by_first_name', (select u.first_name from public.users u
                                 where u.id = v_game.created_by_user_id),
      -- 3a: the creator or the crew's owner, and only before the start.
      'i_may_cancel', now() < v_game.starts_at
                      and (coalesce(v_game.created_by_user_id = v_uid, false)
                           or v_is_owner),
      -- G-6: any member, until the game ends, which this game has not.
      'i_may_set_repeats', true);
  end if;

  -- C-3 and C-4: the crew's one working link. Any member may share it.
  select jsonb_build_object('code', i.code, 'created_at', i.created_at)
    into v_invite
  from public.crew_invites i
  where i.crew_id = p_crew_id
    and i.revoked_at is null
    and (i.expires_at is null or i.expires_at > now())
  order by i.created_at desc, i.id
  limit 1;

  return jsonb_build_object(
    'crew', jsonb_build_object('id', v_crew.id,
                               'name', v_crew.name,
                               'member_count', public.crew_member_count(p_crew_id),
                               'i_am_owner', v_is_owner),
    'game', v_game_json,
    'invite', v_invite,
    -- 3a: any member, when there is no game (G-1).
    'i_may_set_up', v_game_json is null);
end;
$$;


-- ---------------------------------------------------------------------------
-- 6. Privileges
-- ---------------------------------------------------------------------------

-- PostgreSQL gives EXECUTE on every new function to PUBLIC, and
-- `alter default privileges` cannot turn that off (first-run migration,
-- section 10), so each function above is closed here and then opened to the
-- one role that calls it. `create or replace` kept the privileges of the
-- functions that already existed; they are restated anyway, so this file says
-- what every function it touches may be called by.

revoke all on function public.add_players(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.freeze_targets(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.refreeze_upcoming_targets()
  from public, anon, authenticated, service_role;
revoke all on function public.save_profile_answers(uuid, int, text, numeric, text)
  from public, anon, authenticated, service_role;
revoke all on function public.crew_live_game(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.start_game(uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function public.join_crew(uuid, int, text, numeric, text)
  from public, anon, authenticated, service_role;
revoke all on function public.finish_due_games(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.create_crew(text, int, text, numeric, text)
  from public, anon, authenticated, service_role;
revoke all on function public.set_up_game(uuid, date, date, int, text, boolean, text)
  from public, anon, authenticated, service_role;
revoke all on function public.cancel_game(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.set_game_repeats(uuid, boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.replace_crew_invite(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.setup_view(uuid)
  from public, anon, authenticated, service_role;

-- The seven calls a signed-in person makes: join_crew from the first-run
-- build, and the six of this feature.
grant execute on function public.join_crew(uuid, int, text, numeric, text) to authenticated;
grant execute on function public.create_crew(text, int, text, numeric, text) to authenticated;
grant execute on function public.set_up_game(uuid, date, date, int, text, boolean, text)
  to authenticated;
grant execute on function public.cancel_game(uuid)              to authenticated;
grant execute on function public.set_game_repeats(uuid, boolean) to authenticated;
grant execute on function public.replace_crew_invite(uuid)       to authenticated;
grant execute on function public.setup_view(uuid)                to authenticated;

-- The server's own two. start_game stays service_role only, which is why the
-- app never needs execute on it: set_up_game calls it as the owner.
grant execute on function public.start_game(uuid, text)   to service_role;
grant execute on function public.finish_due_games(uuid)   to service_role;

-- add_players, freeze_targets, save_profile_answers, crew_live_game and the
-- trigger function are granted to nobody. They are reached only from the
-- functions above, which run as the owner. crew_live_game granted to the app
-- would have told any account whether any crew has a game (B-6).

-- No new table privilege. The app still has no insert or update on games,
-- crews, crew_members or crew_invites (SPEC 8.7): every write above happens
-- inside a security definer function.

commit;
