# Supabase

The database layer of the first-run flow. The app talks to Supabase directly, so
there is no API server, and every rule the app relies on lives in here
(`SPEC.md` section 7).

```
supabase/
  migrations/20261129120000_first_run.sql     sign-in and onboarding
  migrations/20261130120000_home_scoring.sql  scoring, multipliers, the ledger
  migrations/20261130130000_home_slice2.sql   challenges, data requests, the pot
  migrations/20261130140000_target_evidence.sql  the evidence behind a target
  migrations/20261130150000_approved_targets.sql the approved targets, scoring version 2
  verify/                                     a local test harness, never applied
```

The migrations apply in file order and each one is one transaction. `supabase
start` applies them all to the local stack, which is what the integration
tests under `tests/integration/` run against.

## Apply the migration

The migration is plain SQL. It runs top to bottom with `psql` on an empty
project and needs no Supabase CLI. It is one transaction, so it either applies
whole or changes nothing.

Run each migration in file order, oldest first.

1. In the Supabase dashboard, open Project Settings, then Database, and copy a
   connection string. Take the session pooler one, not `db.<project-ref>`
   directly: the direct host is IPv6 only on projects made since early 2024
   unless the IPv4 add-on is bought.
2. Run it:

```sh
psql "postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres" \
  -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261129120000_first_run.sql
```

The connection string and the database password are secrets. They never go into
this repo, into an app build or into a message. This repo is public. Keep them in
your password manager, and keep the service key in GitHub Actions secrets.
Nothing in `supabase/` holds a key, a password or a real connection string, and
nothing should.

What the migration expects of the project:

- It is empty. The migration creates its tables with plain `create table`.
- Supabase Auth, Storage and the `anon`, `authenticated` and `service_role`
  roles exist, which they do on every project.
- You are connected as `postgres`. Section 4 adds a trigger to `auth.users` and
  section 9 adds a bucket and three rules to `storage.objects`, which is the
  documented way to do both. Those are the statements most likely to be refused
  on a project whose roles are set up differently. A refusal rolls the whole
  migration back and leaves the project as it was, which is the point of the
  transaction: the alternative is a schema with tables and no rules on them.
  If section 9 is refused, comment out its bucket insert and its three
  `create policy` statements, apply the file again, and then make the bucket and
  those three rules in the dashboard under Storage with the same expressions.

After it runs, the app needs only the project URL and the public anon key.

### What a later migration has to do

- Attach the write log trigger to each table it adds. The first migration does it
  in a loop over the schema, which cannot reach a table that does not exist yet.
  `20261130120000_home_scoring.sql` runs the same loop over the tables that are
  still missing it, and `20261130130000_home_slice2.sql` copies that block, so
  the next migration can copy it too instead of keeping a list in step with the
  schema. The harness check `AU-1` and
  `tests/integration/write-log.test.ts` read the triggers out of the catalog and
  fail when one is missing. A logged table needs a uuid column named `id`,
  because the log records which row changed.
- End with `revoke all on all functions in schema public from public, anon,
  authenticated, service_role;` and then grant back only what the app calls.
  PostgreSQL gives EXECUTE on every new function to PUBLIC, and default
  privileges cannot take that back, so there is no way to make this automatic.
  The revoke also takes the earlier migrations' grants with it, so the grant
  list at the end of a migration is the whole app-callable surface and not only
  its own additions: `20261130130000_home_slice2.sql` re-grants all forty-four
  functions and both service-role lists. The harness check `DEF-2` fails when a
  function in the schema is callable by the app and is not one of the
  forty-four it needs, and so does
  `tests/integration/scoring-access.test.ts`.
- Never `revoke all on all tables in schema public`. Revoking a privilege on a
  table also revokes the column privileges on it, so that form would take away
  the column grant on `public.users` that lets the app write its own name and
  time zone. Name the tables the migration adds (`docs/stack-notes.md`,
  PostgreSQL 17).
- Tables and sequences are already closed by default, because the first
  migration turns Supabase's default privileges for them off.

## What the app may write

The app writes its own account row straight to the table, and only these
columns of it, through a column grant plus a rule for its own row:
`first_name`, `last_name`, `timezone`, `photo_path`, `photo_step_done_at`,
`healthkit_connected_at`.

Everything else goes through one of six functions, which check the caller and
run with raised rights: `open_invite`, `decline_invitation`, `join_crew`,
`my_invitations`, `my_crews`, `crew_faces`. The app has no other way to add a
membership, read an invite code or see another person's row.

Scoring adds two more writes and no table access at all: `submit_daily_totals`
and `log_task`. See "Scoring" below. Slice 2 adds eleven more, in the same
shape — a vote, a proof, a request, an answer, a pot choice, a paid and a
confirmed time, and the goal and weight behind your targets — and no table
access either. See "Challenges, requests and the pot" below.

`photo_path` is the object's name inside the `selfies` bucket, which starts with
the account's own id, as in `<account uuid>/selfie.jpg`. A check constraint
holds it to that account's own folder, so a face cannot be shown under somebody
else's name.

Crews, invites and games are made by the owner script with the service key. No
rule lets the app make them.

One thing the database cannot hold on its own: a signed URL for a selfie keeps
working for its whole lifetime, because the storage rules are checked when the
URL is signed and not when it is used. The app has to ask for short lifetimes
and never store the URL it gets back.

## The write log

`public.write_log` holds one row for every insert, update and delete on every
other table in the schema: when, which table, which row, the action, who made it
and the row before and after. Without an API layer in front of the database,
this is the only record of each write (`SPEC.md` section 7.3).

- Who made it is the account's id, or the literal `server` when there is no
  session, which is the owner script, Supabase Auth creating an account, and
  later server jobs.
- The log row is written in the same transaction as the write. A write that
  fails leaves no log row, and a log row that cannot be written fails the write.
- Nobody reads it from the app. It holds copies of private rows, the profile
  answers among them, so only the project's owners read it, in the dashboard.
  No client role holds any privilege on it.
- It is append-only. A trigger refuses update, delete and truncate, the service
  key and the dashboard included, because a client with the service key ignores
  row rules. Account deletion will need the one exception the spec names, and
  the migration that adds in-app account deletion adds it to that trigger.

Every table in the schema gets the log trigger from a loop over the schema, so a
later migration that adds a table has to attach the trigger itself. The harness
check `AU-1` reads the triggers out of the catalog and fails when one is
missing.

## Scoring (`20261130120000_home_scoring.sql`)

Points are the server's. The phone sends its own daily Health totals and its
own tasks; everything else — a scored day, a multiplier, a streak, a target, a
baseline, a strike — is written by a `security definer` function in this
schema (home SPEC 8, B-9).

Every number that is a sample lives in a row and is pinned per game by
`games.scoring_version`, so a new sample never moves a score that has already
been given: the multiplier steps, the data deadline, each item's max points,
miss penalty, baseline bonus and rounding grid, the targets and the rubric.
Change a row in a test project and the results change with no code change
(SC-11). The migration seeds version 1 with the samples of SPEC 5.1.

### The tables

| Table | What it holds |
|---|---|
| `scoring_settings` | One row per scoring version for what is not per item, starting with `data_deadline_hours` (sample 12). |
| `multiplier_steps` | The streak steps as data (sample 2 days ×1.25, 4 ×1.5, 7 ×2). |
| `scoring_items` | The eight items and every per-item setting: `max_points`, `miss_penalty`, `baseline_bonus`, `absent_means`, `final_when`, `rounding_step`, `unit`, `day_word`, `loggable`, `sort_order`. |
| `rubrics`, `rubric_levels` | The fixed options a described task is scored against, each with its points, its fixed description and the `min_chars` the sample picker uses. |
| `target_rules` | The target, the band, the safe floor and ceiling as versioned rules: a base plus an amount per kilogram, chosen by sex and goal, with the evidence and Tyler's approval. |
| `game_participants` | Who plays a game, and from when. A member who joins late starts on their join day; a member who leaves keeps their points. |
| `game_targets` | Each person's target and safe limits per item, frozen when the game starts. |
| `baselines` | "Your usual" per game, person and item. |
| `daily_metrics` | One daily total per person, item and local day. A missing row means no data, never zero. |
| `tasks`, `task_proofs` | What a person logged, and up to three photos or links. Photos live in the private `task-proofs` bucket, in the owner's own folder. |
| `scored_items` | The parent of every set of points: one per logged task, or one per non-negotiable day. `struck_at` here strikes every point under it. |
| `score_entries` | The ledger: one row per factor (`base`, `consistency`, `baseline`, `miss_penalty`) with its own reason. Nothing is deleted; a rescored day supersedes its rows. |

`games` gains `scoring_version`, `first_day` and `last_day`. The two dates are
the game's own dates, the same for every player: the game ends when its last
date has ended in the latest zone among its players, so reading `ends_at` in
each person's own zone would give a player far enough east a day nobody else
has.

### The one scorer, and the engine

`score_input(scoring_item_id, input)` is the only place a base score is
decided. The sample scorer is its body today and Jev takes the same seat
later. Its input is rounded to the item's grid first, so the same input always
gives the same points, and it answers `null` when it cannot score — which is
"Waiting for a score" and never a zero.

`rescore_from(game, user, item, from_date)` is the only way a day is scored.
It walks that item's days forward from `from_date` to the player's last
scoreable day, scoring each from scratch and closing each one whose own
deadline has passed. Walking forward is what a late daily total needs (the
later days of the item are scored again), what a strike needs, and what the
day close is. It never leaves the game: not before the player's first day, not
past the game's last day.

A day is final on what was in by its deadline. That is one condition in one
place: the engine reads the daily total only when its `reported_at` is at or
before the deadline, and `submit_daily_totals` never lets a late total
overwrite one that was in on time. So late data changes no points, and the
penalty and the ended streak stay (SPEC 5.4, SC-7, SC-16).

`reported_at` is when a value arrived, and it moves only when the value
does, so a phone pushing the same total on every screen open does not
restamp it. When the thing happened is a different fact, kept in
`measured_at`: the phone sends it for a workout, where Health has a sample
end, and that is what a screen says out loud ("5.2 km this morning"). A day
of steps accumulates and has no such moment, so it falls back to its
arrival.

Once a game has ended, a day of it that already closed is never written
again, whatever path asks: the one writer refuses (SC-14, E-1). The close
itself still runs once after the end, because a day whose deadline was the
game end is due the moment the game ends and its penalty belongs to the
final board.

`close_due_days(game_id)` closes every day whose deadline has passed and
retries the tasks a scorer left waiting. It is idempotent and returns how many
days it closed, which is why the timed job, every read function and the tests
can all call it. `pg_cron` runs it every 15 minutes when the extension can be
created; the migration guards that and says so in a notice if it cannot, and
the reads keep closing the days they read either way.

### What the app may call

Two writes, its own rows only: `submit_daily_totals(rows)` and `log_task(...)`.
Seven reads, each the whole read path for one screen: `scoring_config`,
`game_board`, `my_day`, `my_item_detail`, `my_multipliers`, `task_result`,
`member_game`.

Not one of the fifteen new tables is readable or writable from the app. Row
rules are on with no policy and no privilege is granted, so there is no table
path to another member's daily totals, targets, baselines, ledger reasons,
task words or proof, and no path at all to writing points (B-8, B-9). The
reads return points, multipliers, streak lengths and times, and nothing
behind them.

Call them with POST, which `supabase.rpc()` does by default: each read closes
the game's due days first, so none of them is read-only.

### What the owner script does, with the service key

- `start_game(game_id, time_zone)` sets the crew's zone for the game, fills
  in the game's dates by reading `starts_at` and `ends_at` in it, adds every
  current crew member as a player with their own zone pinned, and freezes
  each player's targets from the rules and their profile. A game has no
  players, no dates and no targets until it has run, and with no zone on the
  game and none passed it answers `no_time_zone` and writes nothing: there is
  no UTC fallback, because reading those instants in UTC moves a crew's whole
  game by a day. It is idempotent: running it again adds whoever joined
  since, and leaves every frozen target and every pinned zone alone.
- `set_baseline(game_id, user_id, item, value, period_days)` writes "your
  usual" and rescores the game's days for that item. It refuses with
  `game_ended` once the game is over, because a baseline written then would
  move a final board (SC-14). The Health history read that produces the
  number is still to be built (SPEC 11.2).
- `strike_scored_item(scored_item_id, reason)` is what a struck challenge will
  call in slice 2. It stops the row counting and scores the item's later days
  again, so a streak built on a struck day breaks.
- `close_due_days()` is the timed job.

### Which zone a day belongs to

Every local day, deadline and "today" is read in the zone pinned on the
player's `game_participants` row, written once when they join the game. It is
never read from `users.timezone`, which the app itself writes: a deadline
measured against a column the phone can set is a deadline a member can move,
and the phone would also be counting its days in a different zone from the
server. `scoring_config` and `game_board` send the pinned zone back to the
app, which reads its own "today" from it. A change to `users.timezone` counts
from the next game.

### Two things to know

`daily_metrics.scoring_item_id` points at an item row of one scoring version.
With the one version this build has, that is one row per person, item and day.
A second scoring version would mean one row per version, and how a daily total
written under version 1 should be read by a version 2 game is a decision for
the migration that adds version 2, not a guess made here.

The `verify/` harness applies the first migration only, so its `AU-1` and
`DEF-2` checks do not see these tables. `tests/integration/write-log.test.ts`
and `tests/integration/scoring-access.test.ts` run the same two catalog
queries against a stack with every migration applied, which is where a new
table with no write log trigger or a function left callable by the app fails.

## Challenges, requests and the pot (`20261130130000_home_slice2.sql`)

The second half of Home: a score can be challenged in three steps, a player
can ask to see one of another player's numbers, and a game ends with places,
a pot and debts. Same rules as slice 1 — the phone writes only its own row,
through a function, and everything that decides points is the server's.

### The tables

| Table | What it holds |
|---|---|
| `challenges` | One per challenged `scored_item`, through the stages `asking`, `proof`, `voting` and `closed`, with an outcome of `not_challenged`, `kept` or `struck`. `stage_ends_at` is the earlier of the stage's start plus its length and the game end, so no stage outlives the game. |
| `challenge_votes` | One vote per eligible player per stage: yes or no in `asking`, keep or strike in `voting`. A trigger refuses an update, so a cast vote cannot be changed, by the service key either. |
| `challenge_proofs` | A photo, a text, or both, from the challenged person, in the private `challenge-proofs` bucket. One per challenge, and immutable in the same way. |
| `challenge_views` | Who has opened a challenge's result, which is what takes its row off Home. |
| `data_requests` | One requester, one owner, one item, one period as two fixed dates, with the answer (`shown`, `declined`, `not_answered`), when it was answered, and when the requester read it. |
| `game_results` | Each player's frozen `final_points`, `place` and `outcome`, written once by the server at the first close after the game ended. |
| `pot_choices` | Each player's own in-or-out for one game. No row means they never chose, which is out. |
| `pot_choice_views` | Who has been shown the pot choice for a game, so J4.3 opens itself once. It is not a time on `pot_choices`, because the screen is shown before there is a choice to hang it off, and a row there would be a choice nobody made. |
| `debts` | Who owes whom, in cents, with the payer's marked time and the payee's confirmed time. No payment detail, ever. |

`scoring_settings` gains the three challenge stage lengths, the data request
answer window and the `pot_window` rule. `games` gains `buy_in_cents`,
`currency`, `repeats`, `previous_game_id` and `results_frozen_at`.

### One close, four jobs

`close_due_days(game_id)` is still the one timed job and still answers how
many days it closed, and the pg_cron job of the scoring migration still calls
it every 15 minutes. It now does four things in this order, each idempotent:

1. closes the days whose deadline has passed, as before;
2. `close_due_challenges()`: moves every challenge stage that is due, as far as
   it can go — a challenge nobody looked at for three days takes its three
   steps in one run, each stage's clock starting where the one before it
   ended, not when the job happened to run;
3. `close_due_requests()`: a request nobody answered becomes `not_answered` at
   its own deadline;
4. `finish_due_games()`: freezes each player's final points, place and outcome,
   writes the debts, and starts the next game when this one repeats.

The order is the one the rules need: a penalty and a strike belong to the board
before anything is frozen. Every read function calls the same function first,
so a project without pg_cron still settles for anyone who opens the app.

### What the crew may read, and when

A challenged number is the one thing in this schema whose visibility changes
with time. From the proof stage until the challenge closes, every player in
the game may read the challenged day's total (or the task's words and the
proof it was logged with) and the challenge proof; before and after, nobody
but the owner can (SPEC C-13, C-18, B-11).

That window is one function, `challenge_shows_evidence()`, and three readers
use it: `challenge_view()`, which leaves `evidence` null outside it, and the
two storage rules, over `challenge-proofs` and `task-proofs`. It does not
simply read the stored stage, because a stage's end is a fact and the close
that acts on it is a job: between a proof stage's end and the close that opens
the vote, the stored stage is still `proof` with an end time in the past. So
the window is bounded by the latest instant the challenge could still be open,
and a project where nothing ever ran the close does not leave a number
readable for ever.

### What the app may call

Twelve writes, each the caller's own row: `ask_challenge`,
`cast_challenge_vote`, `send_challenge_proof`, `mark_challenge_result_seen`,
`ask_data_request`, `answer_data_request`, `mark_game_result_seen`,
`set_pot_choice`, `mark_pot_choice_seen`, `mark_debt_paid`, `confirm_debt`,
`set_my_profile`.

Eleven reads, each the whole read path for one screen: `what_waits`,
`challenge_preview`, `challenge_view`, `request_options`, `request_preview`,
`shown_data`, `game_result`, `debt_view`, `pot_choice_view`,
`my_profile_view`, `past_games`. `member_game` is replaced with the same
signature and gains the challenge tap, the decline cards and the request
button's state.

Two more are granted because a storage rule is evaluated with the caller's own
rights: `challenge_proof_readable` and `task_proof_readable`.

None of the nine new tables is readable or writable from the app. Row rules
are on with no policy and no privilege is granted, so there is no table path to
a result, a debt, an outcome or another player's vote (B-11, B-12, B-13).

### What the setup script does, with the service key

- The buy-in: `games.buy_in_cents` and `games.currency` are set at setup, in
  cents. Nothing in the app may write them (P-4), and a game with a buy-in of
  zero has no pot, no pot choice screen and no debts.
- `repeats`: setup sets it, and `finish_due_games()` then makes the next game
  at the end time with the same length and buy-in and runs `start_game()` on
  it.
- `close_due_challenges()`, `close_due_requests()` and `finish_due_games()`
  are granted to `service_role` as well, so a job or a test can run one on its
  own.

## Sign in as the test user on the simulator

A simulator build cannot use Sign in with Apple. A build with
`EXPO_PUBLIC_TEST_SIGN_IN=1` shows a "Sign in as test user" button that signs
in a seeded user on a local Supabase (`docs/local-sign-in.md`). Store and
production builds never set the flag.

On a Mac with Apple silicon and macOS 14 or later (no Docker needed):

```sh
npm run backend:local
```

It starts the local Supabase with the native runtime, applies the migrations,
makes the test user as a brand-new person with one open invitation (to
"Local Test Crew", from Sam), and prints the three values for the
build. Run it again for a fresh test user (`npm run backend:seed-test-user`
does only that part). To use Docker instead, start it with
`SUPABASE_EXPERIMENTAL_STACK=0 npm run backend:local`.

Then build and open the app on the simulator, with the anon key it printed:

```sh
EXPO_PUBLIC_TEST_SIGN_IN=1 \
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
EXPO_PUBLIC_SUPABASE_ANON_KEY=<ANON_KEY from npm run backend:local> \
npx expo run:ios --configuration Release
```

The simulator shares the Mac's network, so `127.0.0.1` reaches the local
Supabase. Stop it with `SUPABASE_EXPERIMENTAL_STACK=1 npx supabase@3.5.0 stop`.
A stack that was already running keeps the settings it started with, so after
pulling a change to `start-local.sh`, stop it and run `npm run backend:local`
again.

## verify/ is a local harness

`supabase/verify/` is a test fixture. It must never be applied to a Supabase
project. `shim.sql` creates fake `auth` and `storage` schemas, a fake
`auth.users` and the three roles. On a real project those objects already exist
and belong to Supabase's own roles, so applying the shim would break Auth and
Storage.

It needs PostgreSQL 16 server binaries and nothing else. No Docker, no Supabase
CLI, no network.

```sh
supabase/verify/run.sh
```

It makes a throwaway cluster under `~/scratch/pgverify`, applies the shim and
then the migration, runs the checks, drives the two concurrent sessions that
race for the last place in a crew, prints one PASS or FAIL line per check, and
deletes the cluster again, also when a check fails. It exits non-zero if
anything failed, so CI can run it as it is. Set `PG_BIN` if the binaries are not
in `/usr/lib/postgresql/16/bin`.

One shape to know when reading the log: `row_id` for a `user_profiles` row is
that profile row's own id, not the account's. The migration that adds in-app
account deletion has to find a person's rows through `row_before` and
`row_after`.

The checks cover the acceptance criteria of `SPEC.md` sections 7.2 and 7.3
(B-1, B-2, B-3, B-4, B-5, B-6, AU-1 to AU-5), the invite code alphabet, and the
signature of each of the six functions, so a change that would break the app's
client module fails here first.

It applies `20261129120000_first_run.sql` only. The scoring migration is
covered by the integration tests instead, which run against a real local
Supabase with every migration applied.
