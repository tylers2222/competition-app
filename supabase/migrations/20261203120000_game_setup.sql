-- Game setup: the contract only.
--
-- Four slices build this feature in parallel (database, game screens,
-- crew/invite screens, Maestro flows), so this migration fixes the names,
-- the arguments, the return shapes and the privileges first. Every body
-- below raises 'not implemented': the database slice fills them in with
-- `create or replace function` and the same signature, and no caller has to
-- change when it does.
--
-- Rules: ~/scratch/game-setup/SPEC.md (sections 4 and 6) and
-- docs/data-model.md, "Game setup (2026-12-03)".
--
-- Nothing here replaces or changes an existing function. `start_game` stays
-- service_role only and keeps its signature; `set_up_game` calls it
-- internally (SPEC 9.5), which is why the app never needs execute on it.

begin;

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------

-- SPEC 9.2. Who set the game up. Null for a game made by a script or by the
-- repeat at the end of the previous one, which have no person behind them.
-- `cancel_game` needs it: the creator or the crew owner may cancel (3a).
alter table public.games
  add column if not exists created_by_user_id uuid
    references public.users (id) on delete set null;

create index if not exists games_created_by_idx
  on public.games (created_by_user_id);

-- C-3 and SPEC 9.9: one working invite link per crew. A live invite is
-- `revoked_at is null`, as everywhere else in this schema. The index is what
-- makes a second live invite impossible, so `replace_crew_invite` cannot
-- leave two codes working even if two owners tap at once.
--
-- It is additive, but it is a constraint: it fails to apply if a crew already
-- has two live invites. Nothing in src/ or supabase/scripts/ writes a second
-- one today (checked on 09db0fc), so on the live database this is expected to
-- hold. Whoever applies it checks first.
create unique index if not exists crew_invites_one_live_per_crew
  on public.crew_invites (crew_id) where revoked_at is null;

-- G-1 ("a crew has one game at a time") is not a constraint. It is a check
-- across rows, which this schema keeps as an app rule (docs/data-model.md,
-- Conventions), and `set_up_game` enforces it under a `for update` lock on
-- the crew row, the way `join_crew` enforces "at most 8 members". SPEC 9.3: a
-- `games` row with no `first_day` has never been set up and does not count.

-- ---------------------------------------------------------------------------
-- 2. The functions the app calls
-- ---------------------------------------------------------------------------

-- C-1 and C-2. One call: the crew, its owner, its first invite code and the
-- four profile answers, saved together so a person who answers them never has
-- to answer twice. All four answers, or all four null for somebody whose
-- profile is already complete, exactly as `join_crew` takes them.
--
-- status: 'ok' | 'already_in_crew' | 'invalid_name'
--   already_in_crew  C-5 and SPEC section 6: a second tap, or a person who is
--                    already in a crew. crew_id is the crew they are in, so
--                    Home opens on it. Nothing is created.
--   invalid_name     a name outside 1 to 40 characters.
-- A profile with some answers but not all, or none with no saved profile,
-- raises, as `join_crew` does: the app never sends that.
-- May call: authenticated.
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
begin
  raise exception 'not implemented: public.create_crew';
end;
$$;

-- Section 5, "No game": the one call Home's setup rows make. Writes the game
-- and runs `start_game` on it (SPEC 9.5), so the days, the players and the
-- targets exist from this moment and the start date is what starts the game.
--
-- p_first_day, p_last_day  local dates, not times (G-2). The server works out
--                          starts_at and ends_at in p_time_zone.
-- p_buy_in_cents           a whole amount, 0 to 100000 cents (G-5). Written
--                          once here and never again (SPEC 9.1). There is no
--                          default: the starting amount shown on screen is
--                          still open with Tyler, so the app always sends one.
-- p_currency               ISO 4217 from the phone's region, 'USD' with none.
-- p_repeats                G-6. On when setup opens.
-- p_time_zone              the creator's phone zone (3d). No picker.
--
-- status: 'ok' | 'not_member' | 'game_exists' | 'start_passed'
--       | 'invalid_dates' | 'invalid_buy_in' | 'unknown_time_zone'
--   game_exists        G-1. The crew already has an upcoming or running game.
--                      game_id is that game, so Home can show it (section 6).
--   start_passed       G-3. p_first_day is today or earlier in p_time_zone.
--                      Midnight passed while the screen was open.
--   invalid_dates      last day before first day, or more than 90 days (G-4).
--   invalid_buy_in     outside 0 to 100000 cents, or not a whole cent.
--   unknown_time_zone  p_time_zone is not a zone this server knows
--                      (`known_time_zone`).
-- May call: authenticated.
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
begin
  raise exception 'not implemented: public.set_up_game';
end;
$$;

-- G-8 and SPEC 9.4. Cancel before the start, by setting `voided_at`. A
-- cancelled game is not in past games, and the crew can set up another one.
--
-- status: 'ok' | 'not_found' | 'not_allowed' | 'already_started'
--   not_allowed      the caller is neither the game's creator nor the crew's
--                    owner (3a). A member who did not create it cannot.
--   already_started  section 6: "The game has started, so it can't be
--                    cancelled."
-- A second tap on an already cancelled game is 'ok', not an error, the way
-- `decline_invitation` treats a retry.
-- May call: authenticated.
create or replace function public.cancel_game(p_game_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  raise exception 'not implemented: public.cancel_game';
end;
$$;

-- G-6. Any member turns the repeat off or on until the game ends. Turning it
-- off never ends the current game. Setting it to what it already is is 'ok'.
--
-- status: 'ok' | 'not_found' | 'not_allowed' | 'game_over'
--   not_allowed  the caller is not a current member of the game's crew.
--   game_over    the game has ended or been cancelled, so there is no next
--                game left to stop.
-- May call: authenticated.
create or replace function public.set_game_repeats(p_game_id uuid,
                                                   p_repeats boolean)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  raise exception 'not implemented: public.set_game_repeats';
end;
$$;

-- C-4. Only the owner replaces the link. The old code stops working at once:
-- the live invite is revoked and a new one is created in the same statement,
-- which `crew_invites_one_live_per_crew` above makes atomic.
--
-- status: 'ok' | 'not_found' | 'not_allowed'
--   not_allowed  the caller is a member but not the owner. A member who taps
--                it is a client bug or a stale screen, so it refuses rather
--                than silently sharing the old code.
--   not_found    no such crew, or the caller is not in it. Same answer for
--                both, so no code path tells one from the other (B-1).
-- May call: authenticated.
create or replace function public.replace_crew_invite(p_crew_id uuid)
returns table (status text, code text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  raise exception 'not implemented: public.replace_crew_invite';
end;
$$;

-- Everything the setup rows on Home and the facts on the crew screen read
-- that `game_board` does not already give them: the invite code, what this
-- caller is allowed to do, and the game's buy-in, currency and repeat flag.
-- One reader for two screens, so neither screen makes a second round trip and
-- there is one definition of "may I cancel this".
--
-- Returns one jsonb object, the way every read function of the home build
-- does. Its shape is `SetupView` in src/lib/game-setup.ts:
--
--   {
--     "crew": { "id": uuid, "name": text, "member_count": int,
--               "i_am_owner": bool },
--     "game": null | {
--       "id": uuid, "state": 'upcoming' | 'running',
--       "first_day": date, "last_day": date, "time_zone": text,
--       "buy_in_cents": int, "currency": text, "repeats": bool,
--       "created_by_first_name": text | null,
--       "i_may_cancel": bool, "i_may_set_repeats": bool
--     },
--     "invite": null | { "code": text, "created_at": timestamptz },
--     "i_may_set_up": bool
--   }
--
-- `game` is null when the crew has no upcoming or running game, which
-- includes a `games` row a script left with no `first_day` (SPEC 9.3), so
-- `i_may_set_up` is true for that crew. A non-member gets `crew` null and
-- every flag false; it never raises, so a stale crewId does not break Home.
-- May call: authenticated.
create or replace function public.setup_view(p_crew_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  raise exception 'not implemented: public.setup_view';
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Privileges
-- ---------------------------------------------------------------------------

-- Supabase grants execute on a new function to public, which anon belongs to,
-- so each one is revoked and then granted to the role that may call it. These
-- six are all called by a signed-in person; none of them is a service_role
-- job, and none is a helper another function needs a grant for.

revoke all on function public.create_crew(text, int, text, numeric, text)
  from public, anon;
revoke all on function public.set_up_game(uuid, date, date, int, text, boolean, text)
  from public, anon;
revoke all on function public.cancel_game(uuid)                  from public, anon;
revoke all on function public.set_game_repeats(uuid, boolean)     from public, anon;
revoke all on function public.replace_crew_invite(uuid)           from public, anon;
revoke all on function public.setup_view(uuid)                    from public, anon;

grant execute on function public.create_crew(text, int, text, numeric, text)
  to authenticated;
grant execute on function public.set_up_game(uuid, date, date, int, text, boolean, text)
  to authenticated;
grant execute on function public.cancel_game(uuid)                to authenticated;
grant execute on function public.set_game_repeats(uuid, boolean)   to authenticated;
grant execute on function public.replace_crew_invite(uuid)         to authenticated;
grant execute on function public.setup_view(uuid)                  to authenticated;

-- No new table privilege. The app still has no insert or update on `games`,
-- `crews`, `crew_members` or `crew_invites` (SPEC 8.7): every write above
-- happens inside a security definer function.

commit;
