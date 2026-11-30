-- ===========================================================================
-- home, slice 1: scoring, multipliers, the day close and the ledger.
--
-- The iPhone app talks to this database directly: there is no API server in
-- this build, the app ships only the project's public key, and the repo is
-- public. So every rule the app relies on lives here (home SPEC 13, first-run
-- SPEC 7.2). The phone writes two things, its own daily Health totals and its
-- own tasks. Points are written only by the functions in this file.
--
-- Every number that is a sample lives in a row, never in a function body:
-- the multiplier steps, the data deadline, each item's max points, miss
-- penalty, baseline bonus, rounding grid and targets, the rubric, the hour
-- one night is cut from the next and the workouts that count as a gym day.
-- They are pinned per game by games.scoring_version, so a new sample never
-- moves a score that has already been given (data-model.md step 4, "No
-- drift").
-- SC-11 is the check: change a row, and the results change with no new code.
--
-- Apply after 20261129120000_first_run.sql with psql, or with
-- `supabase db push`. See supabase/README.md.
--
-- Order: the settings a game is pinned to, the per-person tables, the write
-- log and its triggers, row rules and privileges, the helpers, the one scorer
-- interface, the scoring engine, the two write functions, the read functions,
-- storage, the timed job, then the function revoke and grants.
--
-- It is one transaction on purpose, for the reason the first migration gives:
-- the bucket and the rules on storage.objects can be refused on a project
-- whose roles are set up differently, and a half-applied file would leave
-- tables with no rules on them.
-- ===========================================================================

begin;


-- ---------------------------------------------------------------------------
-- 1. The settings a game is pinned to
-- ---------------------------------------------------------------------------

-- One row per scoring version for the rules that are not per item (DM step 4).
-- data_deadline_hours is how many hours after a local day ends its Health data
-- must be in. Sample: 12, so noon the next day.
-- night_starts_at_hour is where the phone cuts one night from the next when
-- it reads Health: a night belongs to the morning it ends on, and the window
-- runs from this hour the day before to this hour on the day itself. Sample:
-- 18, which is Apple's own cut in the Health app.
create table public.scoring_settings (
  id                   uuid primary key default gen_random_uuid(),
  scoring_version      int not null unique,
  data_deadline_hours  int not null check (data_deadline_hours between 0 and 168),
  night_starts_at_hour int not null check (night_starts_at_hour between 0 and 23),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- The streak steps as data: how many days in a row earn which multiplier.
create table public.multiplier_steps (
  id               uuid primary key default gen_random_uuid(),
  scoring_version  int not null references public.scoring_settings (scoring_version),
  days             int not null check (days >= 2),
  multiplier       numeric(4,2) not null check (multiplier > 1),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (scoring_version, days)
);

-- The fixed list of things that score (DM step 4), with every per-item setting
-- the rules read. A screen reads these through public.scoring_config().
--
--   absent_means   what a day with no daily total means: 'no_data' (sleep,
--                  walk, eat) or 'nothing_done' (gym, run, and what a person
--                  logs). It changes the words, not the penalty: both are a
--                  miss at the deadline (SPEC 5.4).
--   final_when     when a day's points stop being "so far": 'on_data' (sleep,
--                  gym, run) or 'day_end' (walk, eat, rest, and the
--                  nice-to-haves).
--   rounding_step  the no-drift grid (DM "No drift", step 1). The value is
--                  stored raw and rounded to this grid before it is scored,
--                  so 6 h 02 and 6 h 04 are the same input.
--   baseline_bonus the flat bonus on a day that beats "your usual", outside
--                  the multiplier (SPEC 5.5). 0 means the item has none.
--   day_word       "4 nights in a row" for sleep, "4 days in a row" for the
--                  rest. A reason is owner-only words, and the words differ
--                  per item, so they are data too.
--   shows_time     whether a row says when the thing happened ("5.2 km this
--                  morning", "From Health, this morning") instead of
--                  measuring itself against the target. True for the items
--                  that happen at a moment, which is the workouts; a day's
--                  steps or sleep accumulate and have no such moment
--                  (frame J1.2, J2.1 and J5.5).
create table public.scoring_items (
  id               uuid primary key default gen_random_uuid(),
  scoring_version  int not null references public.scoring_settings (scoring_version),
  key              text not null check (key ~ '^[a-z][a-z_]{1,30}$'),
  name             text not null check (char_length(name) between 1 and 40),
  bucket           text not null check (bucket in ('non_negotiable', 'nice_to_have')),
  measured_by      text not null check (measured_by in ('health', 'person')),
  unit             text not null check (unit in ('minutes', 'steps', 'metres', 'kcal')),
  rounding_step    numeric(10,2) not null check (rounding_step > 0),
  max_points       int not null check (max_points > 0),
  miss_penalty     int not null check (miss_penalty >= 0),
  baseline_bonus   int not null default 0 check (baseline_bonus >= 0),
  absent_means     text not null check (absent_means in ('no_data', 'nothing_done')),
  final_when       text not null check (final_when in ('on_data', 'day_end')),
  loggable         boolean not null,
  day_word         text not null check (day_word in ('days', 'nights')),
  shows_time       boolean not null default false,
  sort_order       int not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (scoring_version, key),
  unique (scoring_version, sort_order),
  -- A person can only log an item the person reports. Without this a seed
  -- could offer a chip on J1.4 for an item fed by Health.
  constraint scoring_items_loggable_is_person
    check (loggable = (measured_by = 'person'))
);

-- The fixed options the scorer picks from for a described task (open question
-- 2), versioned so a new rubric cannot move an old score. One rubric per item
-- that takes described tasks.
create table public.rubrics (
  id               uuid primary key default gen_random_uuid(),
  scoring_version  int not null references public.scoring_settings (scoring_version),
  scoring_item_id  uuid not null references public.scoring_items (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 60),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (scoring_version, scoring_item_id)
);

-- Each level's points and its fixed description. "What Jev said" on J5.4 is
-- this description, never generated text (scoring.md).
--
-- min_chars is how the sample picker chooses: the highest level whose
-- min_chars the description reaches. Until Jev is connected the picker has to
-- be a fixed rule (SPEC 5.3), and this one is data, so a test project can
-- change the levels and watch the scores change. A rubric whose lowest level
-- is out of reach returns nothing, which is "Waiting for a score" and never a
-- zero (SPEC 13, A9).
create table public.rubric_levels (
  id           uuid primary key default gen_random_uuid(),
  rubric_id    uuid not null references public.rubrics (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),
  description  text not null check (char_length(description) between 1 and 400),
  points       int not null check (points >= 0),
  min_chars    int not null check (min_chars >= 0),
  sort_order   int not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (rubric_id, sort_order)
);

-- The PubMed synthesis as versioned rules (DM step 3): a person's target, the
-- top of their band, and the safe floor and ceiling, with the evidence and
-- Tyler's approval. A rule is a base plus an amount per kilogram so that a
-- target can depend on the profile without a formula in a column that
-- something would have to evaluate. The most specific row whose sex and goal
-- match the person wins.
--
-- "Any sex" and "any goal" are the literal 'any' and not null, because a
-- unique index treats two nulls as different rows: with nulls, applying this
-- file twice would seed each rule a second time.
create table public.target_rules (
  id                  uuid primary key default gen_random_uuid(),
  scoring_version     int not null references public.scoring_settings (scoring_version),
  scoring_item_id     uuid not null references public.scoring_items (id) on delete cascade,
  sex                 text not null default 'any' check (sex in ('any', 'female', 'male')),
  goal                text not null default 'any'
                        check (goal in ('any', 'cut', 'bulk', 'maintain')),
  target_base         numeric(10,2) not null default 0,
  target_per_kg       numeric(10,4) not null default 0,
  target_max_base     numeric(10,2),
  target_max_per_kg   numeric(10,4) not null default 0,
  safe_min_base       numeric(10,2),
  safe_min_per_kg     numeric(10,4) not null default 0,
  safe_max_base       numeric(10,2),
  safe_max_per_kg     numeric(10,4) not null default 0,
  round_to            numeric(10,2) not null default 1 check (round_to > 0),
  evidence            text,
  citations           text,
  approved_at         timestamptz,
  approved_by_user_id uuid references public.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (scoring_version, scoring_item_id, sex, goal)
);

-- Which Apple Health workouts feed which item (SPEC 5.1 lists them as a
-- setting; DM open question 6 is still to confirm them). `activity_type` is
-- the HKWorkoutActivityType raw value the phone reads off a workout, so the
-- list of workouts that count is a row per workout and never a set in the
-- app: a test project can add one and the next Health read picks it up.
create table public.health_workout_types (
  id               uuid primary key default gen_random_uuid(),
  scoring_version  int not null references public.scoring_settings (scoring_version),
  scoring_item_id  uuid not null references public.scoring_items (id) on delete cascade,
  activity_type    int not null check (activity_type >= 0),
  name             text not null check (char_length(name) between 1 and 60),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (scoring_version, scoring_item_id, activity_type)
);


-- ---------------------------------------------------------------------------
-- 2. The sample settings (SPEC 5.1). Every value here is a sample.
-- ---------------------------------------------------------------------------

-- They are seeded by the migration and not by a script, because the scoring
-- functions cannot answer without them and a project with no rows would score
-- nothing at all. `on conflict do nothing` everywhere, so applying the file
-- twice changes none of them.

insert into public.scoring_settings (scoring_version, data_deadline_hours, night_starts_at_hour)
values (1, 12, 18)
on conflict (scoring_version) do nothing;

insert into public.multiplier_steps (scoring_version, days, multiplier)
values (1, 2, 1.25), (1, 4, 1.50), (1, 7, 2.00)
on conflict (scoring_version, days) do nothing;

-- max_points and miss_penalty are open question 1: Tyler approves them on one
-- real week (SPEC 11.2). The numbers here are the ones SPEC 5.6 works through:
-- sleep 8 makes 7 h 40 of 8 h a base of 7 (SC-4) and 8 h 10 a base of 8
-- (SC-1), and side project 8 makes two tasks of 5 and 6 add up to the cap
-- (SC-10).
insert into public.scoring_items (
  scoring_version, key, name, bucket, measured_by, unit, rounding_step,
  max_points, miss_penalty, baseline_bonus, absent_means, final_when,
  loggable, day_word, shows_time, sort_order
) values
  (1, 'sleep', 'Sleep', 'non_negotiable', 'health', 'minutes',  15, 8, 2, 1, 'no_data',      'on_data', false, 'nights', false, 1),
  (1, 'walk',  'Walk',  'non_negotiable', 'health', 'steps',   100, 6, 2, 1, 'no_data',      'day_end', false, 'days',   false, 2),
  (1, 'gym',   'Gym',   'non_negotiable', 'health', 'minutes',   5, 8, 2, 1, 'nothing_done', 'on_data', false, 'days',   true,  3),
  (1, 'run',   'Run',   'non_negotiable', 'health', 'metres',  100, 8, 2, 1, 'nothing_done', 'on_data', false, 'days',   true,  4),
  (1, 'eat',   'Eat',   'non_negotiable', 'health', 'kcal',     50, 8, 2, 0, 'no_data',      'day_end', false, 'days',   false, 5),
  (1, 'rest',  'Rest',  'non_negotiable', 'person', 'minutes',   5, 4, 1, 0, 'nothing_done', 'day_end', true,  'days',   false, 6),
  (1, 'side_project', 'Side project', 'nice_to_have', 'person', 'minutes', 5, 8, 0, 0, 'nothing_done', 'day_end', true, 'days', false, 7),
  (1, 'overtime',     'Overtime',     'nice_to_have', 'person', 'minutes', 5, 6, 0, 0, 'nothing_done', 'day_end', true, 'days', false, 8)
on conflict (scoring_version, key) do nothing;

-- The gym workouts of SPEC 5.1 ("strength training, functional strength
-- training, HIIT, cross training") and the run, as HKWorkoutActivityType raw
-- values. Samples until Tyler confirms them (DM open question 6).
insert into public.health_workout_types (scoring_version, scoring_item_id, activity_type, name)
select 1, i.id, w.activity_type, w.name
from public.scoring_items i
join (values
  ('gym', 50, 'Traditional strength training'),
  ('gym', 20, 'Functional strength training'),
  ('gym', 63, 'High intensity interval training'),
  ('gym', 11, 'Cross training'),
  ('run', 37, 'Running')
) as w(key, activity_type, name) on w.key = i.key
where i.scoring_version = 1
on conflict (scoring_version, scoring_item_id, activity_type) do nothing;

-- One rubric per nice-to-have, three levels each (SPEC 5.1).
insert into public.rubrics (scoring_version, scoring_item_id, name)
select 1, i.id, i.name || ' effort'
from public.scoring_items i
where i.scoring_version = 1 and i.bucket = 'nice_to_have'
on conflict (scoring_version, scoring_item_id) do nothing;

insert into public.rubric_levels (rubric_id, name, description, points, min_chars, sort_order)
select r.id, l.name, l.description, l.points, l.min_chars, l.sort_order
from public.rubrics r
join public.scoring_items i on i.id = r.scoring_item_id
cross join (values
  ('A quick push', 'A short piece of work that moved something forward.', 5, 1, 1),
  ('Good session', 'A real stretch of focused work with something to show for it.', 6, 60, 2),
  ('Solid session', 'A long, demanding session that moved the main thing forward.', 8, 160, 3)
) as l(name, description, points, min_chars, sort_order)
where r.scoring_version = 1
on conflict (rubric_id, sort_order) do nothing;

-- Targets, the safe floor and the safe ceiling (SPEC 5.1, T2: Tyler approves
-- the PubMed numbers before the group gets the app). Sleep 8 h, walk 9,000
-- steps, gym 45 min, run 5 km, rest 60 min; eat is a band per person from
-- goal and weight.
insert into public.target_rules (
  scoring_version, scoring_item_id, sex, goal,
  target_base, target_per_kg, target_max_base, target_max_per_kg,
  safe_min_base, safe_min_per_kg, safe_max_base, safe_max_per_kg,
  round_to, evidence
)
select 1, i.id, 'any', r.goal,
       r.target_base, r.target_per_kg, r.target_max_base, r.target_max_per_kg,
       r.safe_min_base, r.safe_min_per_kg, r.safe_max_base, r.safe_max_per_kg,
       r.round_to, r.evidence
from public.scoring_items i
join (values
  -- item          goal        target  /kg    band top /kg   floor  /kg    ceiling /kg   grid  evidence
  ('sleep',        'any',         480,    0,  null::numeric,    0,    300,    0,    840,    0,    15, 'Sample: 8 h a night. Awaiting the PubMed synthesis and Tyler (T2).'),
  ('walk',         'any',        9000,    0,  null,             0,   null,    0,   null,    0,   100, 'Sample: 9,000 steps a day.'),
  ('gym',          'any',          45,    0,  null,             0,   null,    0,    240,    0,     5, 'Sample: 45 min of the gym workout types.'),
  ('run',          'any',        5000,    0,  null,             0,   null,    0,  42000,    0,   100, 'Sample: 5 km.'),
  ('rest',         'any',          60,    0,  null,             0,   null,    0,    600,    0,     5, 'Sample: 60 min with no screens.'),
  ('eat',          'cut',           0,   28,  null,            33,   null,   20,   null,   50,    50, 'Sample band: 28 to 33 kcal per kg while cutting.'),
  ('eat',          'bulk',          0,   35,  null,            39,   null,   20,   null,   50,    50, 'Sample band: 35 to 39 kcal per kg while bulking.'),
  ('eat',          'maintain',      0,   31,  null,            35,   null,   20,   null,   50,    50, 'Sample band: 31 to 35 kcal per kg at maintenance.')
) as r(key, goal, target_base, target_per_kg, target_max_base, target_max_per_kg,
       safe_min_base, safe_min_per_kg, safe_max_base, safe_max_per_kg, round_to, evidence)
  on r.key = i.key
where i.scoring_version = 1
on conflict (scoring_version, scoring_item_id, sex, goal) do nothing;


-- ---------------------------------------------------------------------------
-- 3. The game, and what is frozen per game per person
-- ---------------------------------------------------------------------------

-- Which settings this game is scored by (DM step 4, point 4). The foreign key
-- is why the settings are created above this line: a game cannot point at a
-- version that has no rows.
alter table public.games
  add column scoring_version int not null default 1
    references public.scoring_settings (scoring_version);

-- "A game's days are the dates set at setup" (SPEC 5.5), one pair of dates
-- for everybody. They cannot be read off starts_at and ends_at in each
-- person's own zone: the game ends when its last date has ended in the latest
-- zone among its players, so a player nine hours east of that zone would read
-- the instant ends_at as the day after the game's last date, and would be
-- given a day nobody else has.
--
-- The crew's zone for this game. It is chosen at setup and start_game()
-- reads the dates off starts_at and ends_at in it. There is no fallback to
-- UTC: a crew in Sydney whose game is read in UTC starts a day early and a
-- mixed crew gains a last day, and a wrong pair of dates that nothing
-- complains about is worse than a game that has no dates yet. A game with no
-- dates has no days, so nothing of it scores until setup has run.
alter table public.games add column time_zone text
  check (time_zone is null or char_length(time_zone) between 1 and 64);
alter table public.games add column first_day date;
alter table public.games add column last_day date;
alter table public.games add constraint games_days_in_order
  check (first_day is null or last_day is null or last_day >= first_day);

-- Who plays a game, and from when (DM step 2). A player is not simply "a crew
-- member now": a member who joins on day three starts scoring on day three
-- (J1.1: "A player who joined late starts on their join day"), and a member
-- who leaves keeps the points they earned, so the board cannot be read off
-- crew_members. The frozen result per person (final_points, final_rank,
-- outcome) comes with slice 2.
--
-- time_zone is the one this player's days of this game are counted in,
-- pinned here when they join the game and never read from users.timezone
-- again (SC-16, L-7). A deadline that follows a column the phone may write
-- is a deadline a member can move: set the zone to Etc/GMT+12 after missing
-- Tuesday, and Tuesday's data is "in time" again, the penalty goes and the
-- streak is back; the same switch dates a task to yesterday. Pinned, a
-- traveller's days stay where they were scored, and the phone and the
-- server agree on which day "today" is, because the phone is sent this zone
-- rather than reading the device's.
create table public.game_participants (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references public.games (id) on delete cascade,
  user_id     uuid not null references public.users (id) on delete cascade,
  time_zone   text not null check (char_length(time_zone) between 1 and 64),
  joined_at   timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (game_id, user_id)
);

create index game_participants_user_idx on public.game_participants (user_id);

-- Each person's target and safe limits per item, copied from the rule and
-- frozen when the game starts (DM step 3). A change to weight or goal counts
-- from the next game, and a streak cannot be carried over because the targets
-- behind it were other targets (SPEC 5.4, "No carry-over").
create table public.game_targets (
  id               uuid primary key default gen_random_uuid(),
  game_id          uuid not null references public.games (id) on delete cascade,
  user_id          uuid not null references public.users (id) on delete cascade,
  scoring_item_id  uuid not null references public.scoring_items (id),
  target           numeric(10,2) not null check (target > 0),
  target_max       numeric(10,2) check (target_max is null or target_max >= target),
  safe_min         numeric(10,2),
  safe_max         numeric(10,2),
  target_rule_id   uuid references public.target_rules (id) on delete set null,
  frozen_at        timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (game_id, user_id, scoring_item_id)
);

-- "Your usual": the median daily value of the days before the game, from
-- Health (SPEC 5.1, open question 3). Frozen per game for the same reason the
-- targets are. It is written by the server, never by the phone: the owner
-- script calls public.set_baseline() with the service key, and the Health
-- history read that produces the number is listed in SPEC 11.2.
create table public.baselines (
  id               uuid primary key default gen_random_uuid(),
  game_id          uuid not null references public.games (id) on delete cascade,
  user_id          uuid not null references public.users (id) on delete cascade,
  scoring_item_id  uuid not null references public.scoring_items (id),
  value            numeric(12,2) not null check (value >= 0),
  period_days      int not null default 28 check (period_days > 0),
  computed_at      timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (game_id, user_id, scoring_item_id)
);

-- One daily total per person, item and local day (DM step 3). Private to the
-- owner. A missing row means "no data", never zero (principle 9), which is
-- why there is no default and no zero row anywhere in this file.
--
-- It is not per game: one day of sleep is one fact about the person, and it
-- counts in every game of theirs that holds that day.
--
-- reported_at is when the row arrived, which is what the deadline is measured
-- against: a value that lands after the deadline is kept and never scored
-- (SPEC 5.4, "Late data"). It moves only when the value does, so a phone that
-- pushes the same total on every screen open does not keep restamping it.
--
-- measured_at is when the thing happened, which is a different fact and the
-- one a screen says out loud ("5.2 km this morning", H-5, D-1, J5.5). The
-- phone sends it for a workout, where Health has a sample end; a day's steps
-- or sleep accumulate and have no such moment, so it is null for them and
-- the row falls back to reported_at.
create table public.daily_metrics (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.users (id) on delete cascade,
  scoring_item_id  uuid not null references public.scoring_items (id),
  local_date       date not null,
  value            numeric(12,2) not null check (value >= 0),
  reported_at      timestamptz not null default now(),
  measured_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (user_id, scoring_item_id, local_date)
);

create index daily_metrics_owner_idx on public.daily_metrics (user_id, local_date);

-- Anything the person logs (J1.4). `kind` is how it scores: 'described' and
-- 'number' for a nice-to-have, 'minutes' for rest. A rest task adds its
-- minutes to the rest day, because rest is a non-negotiable day fed by logs
-- (SPEC 13), so a rest task has no points of its own.
--
-- 'waiting' is a scorer that answered nothing, kept as waiting and never as a
-- zero (principle 9, A9). It is scored when a retry works.
--
-- There is no path that edits, deletes or backdates a task (L-7): the app is
-- granted nothing on this table and log_task sets local_date from the
-- caller's own clock, not from an argument.
create table public.tasks (
  id               uuid primary key default gen_random_uuid(),
  game_id          uuid not null references public.games (id) on delete cascade,
  user_id          uuid not null references public.users (id) on delete cascade,
  scoring_item_id  uuid not null references public.scoring_items (id),
  local_date       date not null,
  kind             text not null check (kind in ('described', 'number', 'minutes')),
  description      text check (char_length(description) between 1 and 500),
  target_value     numeric(12,2) check (target_value > 0),
  actual_value     numeric(12,2) check (actual_value > 0),
  unit             text check (char_length(unit) between 1 and 20),
  minutes          int check (minutes between 5 and 600),
  status           text not null default 'waiting' check (status in ('waiting', 'scored')),
  -- Which level the scorer picked for a described task. J5.4's "What Jev
  -- said" is that level's fixed description, and keeping the choice here is
  -- also what Tyler reviews a real week of tasks against (T1).
  rubric_level_id  uuid references public.rubric_levels (id) on delete set null,
  -- The phone's own name for one press of "Log it", so a press that saved
  -- but timed out on the way back logs one task and not two: the retry
  -- carries the same name and gets the first task's id back (L-3).
  request_id       text check (char_length(request_id) between 1 and 64),
  logged_at        timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Each kind carries its own fields and no others, so a row cannot describe
  -- two things at once and the scorer never has to guess which to read.
  constraint tasks_fields_match_kind check (
    case kind
      when 'described' then description is not null and target_value is null
                            and actual_value is null and unit is null and minutes is null
      when 'number'    then description is null and target_value is not null
                            and actual_value is not null and unit is not null and minutes is null
      when 'minutes'   then description is null and target_value is null
                            and actual_value is null and unit is null and minutes is not null
    end
  )
);

create unique index tasks_request_unique
  on public.tasks (user_id, request_id) where request_id is not null;

create index tasks_day_idx on public.tasks (game_id, user_id, scoring_item_id, local_date);
create index tasks_waiting_idx on public.tasks (game_id) where status = 'waiting';

-- A photo, a screenshot or a link attached to a task (DM step 5). Photos live
-- in the private task-proofs bucket, in the owner's own folder, and the path
-- is checked against that folder here as well as in the storage rule: the app
-- may call log_task with any JSON it likes.
create table public.task_proofs (
  id          uuid primary key default gen_random_uuid(),
  task_id     uuid not null references public.tasks (id) on delete cascade,
  user_id     uuid not null references public.users (id) on delete cascade,
  kind        text not null check (kind in ('photo', 'link')),
  path        text check (char_length(path) between 1 and 256),
  url         text check (char_length(url) between 1 and 2048),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint task_proofs_photo_is_own
    check (kind <> 'photo'
           or (path is not null and url is null
               and public.storage_owner_id(path) = user_id)),
  constraint task_proofs_link_is_url
    check (kind <> 'link' or (url is not null and path is null and url ~ '^https?://'))
);

create index task_proofs_task_idx on public.task_proofs (task_id);

-- The parent of every set of points (DM step 4): one row per logged task, or
-- one per non-negotiable day, never both. A challenge targets this row, and
-- struck_at here strikes every point under it.
--
-- The derived facts live here because every screen reads them and nothing but
-- the engine writes them: the streak and the multiplier a day earned, whether
-- it was on target, whether it had no data, when the day closed, and the sum.
-- closed_at is the day's deadline and not the time the job ran, so two
-- projects that close the same day agree on when it closed.
create table public.scored_items (
  id               uuid primary key default gen_random_uuid(),
  game_id          uuid not null references public.games (id) on delete cascade,
  user_id          uuid not null references public.users (id) on delete cascade,
  scoring_item_id  uuid not null references public.scoring_items (id),
  local_date       date not null,
  task_id          uuid unique references public.tasks (id) on delete cascade,
  base_points      int,
  on_target        boolean not null default false,
  streak_days      int not null default 0 check (streak_days >= 0),
  multiplier       numeric(4,2) not null default 1 check (multiplier >= 1),
  total_points     int not null default 0,
  no_data          boolean not null default false,
  recorded_at      timestamptz,
  closed_at        timestamptz,
  scored_at        timestamptz not null default now(),
  struck_at        timestamptz,
  struck_reason    text check (char_length(struck_reason) between 1 and 200),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- One non-negotiable day of one person in one game has one parent row. The
-- unique index is the ledger duplicate guard of DM open question 9.
create unique index scored_items_day_unique
  on public.scored_items (game_id, user_id, scoring_item_id, local_date)
  where task_id is null;

create index scored_items_board_idx
  on public.scored_items (game_id, user_id, scoring_item_id, local_date);

-- The points ledger (SPEC 5.5). One row per part, each with its own reason,
-- so that every line on J5.2 explains itself. Penalty rows are negative.
--
-- Nothing is deleted (DM step 4). A day that is rescored supersedes its rows
-- and writes new ones, and the board sums the rows that are not superseded
-- under a parent that is not struck.
create table public.score_entries (
  id              uuid primary key default gen_random_uuid(),
  scored_item_id  uuid not null references public.scored_items (id) on delete cascade,
  factor          text not null
                    check (factor in ('base', 'consistency', 'baseline', 'miss_penalty')),
  points          int not null,
  reason          text not null check (char_length(reason) between 1 and 200),
  superseded_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index score_entries_live_idx
  on public.score_entries (scored_item_id) where superseded_at is null;


-- ---------------------------------------------------------------------------
-- 4. The write log (first-run SPEC 7.3, B-10)
-- ---------------------------------------------------------------------------

-- The first migration attaches the trigger in a loop over the schema, which
-- could not reach a table that did not exist yet. This is the same loop over
-- the tables that are still missing it, so the next migration can be copied
-- from here and no list has to be kept in step with the schema (AU-1).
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
-- 5. Row rules and privileges (B-8, B-9)
-- ---------------------------------------------------------------------------

-- Not one of these tables is readable or writable from the app, not even on
-- your own row. B-8 says no member can reach another member's daily totals,
-- targets, baselines, ledger reasons, task words or proof "directly or
-- through any function", and the surest way to hold that is to leave no
-- table path at all: every read goes through one of the functions in section
-- 10, which return only what the screen shows. B-9 is the same thing from
-- the other side: the app cannot write points, scored items, multipliers,
-- targets, baselines or settings, because it holds no privilege to write
-- them and no function that would.
--
-- Row rules are on with no policy on purpose: a table with RLS on and no
-- policy answers nothing to anon or authenticated even if a later migration
-- grants select by accident.
alter table public.scoring_settings   enable row level security;
alter table public.multiplier_steps   enable row level security;
alter table public.scoring_items      enable row level security;
alter table public.rubrics            enable row level security;
alter table public.rubric_levels      enable row level security;
alter table public.target_rules       enable row level security;
alter table public.health_workout_types enable row level security;
alter table public.game_participants  enable row level security;
alter table public.game_targets       enable row level security;
alter table public.baselines          enable row level security;
alter table public.daily_metrics      enable row level security;
alter table public.tasks              enable row level security;
alter table public.task_proofs        enable row level security;
alter table public.scored_items       enable row level security;
alter table public.score_entries      enable row level security;

-- The first migration turned Supabase's default privileges for tables in this
-- schema off, so the tables above start with nothing granted to the app. The
-- revoke is here anyway, to make the paragraph above true whatever the
-- project's defaults are.
--
-- Named one by one, and never `all tables in schema public`: that form would
-- also revoke what the first migration granted on public.users and the five
-- tables the app reads directly, and revoking a table privilege takes the
-- column privileges with it, so the app would lose the column grant that lets
-- it write its own name and time zone.
revoke all on
  public.scoring_settings, public.multiplier_steps, public.scoring_items,
  public.rubrics, public.rubric_levels, public.target_rules,
  public.health_workout_types,
  public.game_participants, public.game_targets, public.baselines,
  public.daily_metrics, public.tasks, public.task_proofs,
  public.scored_items, public.score_entries
  from anon, authenticated;

-- service_role keeps Supabase's default access to these tables on purpose.
-- It is the owner script and the timed job, it never reaches the app (B-7),
-- and it is how a game's players, their frozen targets and their baselines
-- are written.


-- ---------------------------------------------------------------------------
-- 6. Helpers: local days, deadlines, streaks and the words in a reason
-- ---------------------------------------------------------------------------

-- Every one of these is reached only from the functions below, which run as
-- the owner, so none of them is granted to the app (DEF-2).

-- All times are timestamptz; a local day is a date in a pinned zone.
--
-- A name this server does not know is answered as null rather than raised
-- on: an unknown zone inside a date expression would throw from the middle
-- of the day-close job and stop it for everybody else as well.
create or replace function public.known_time_zone(p_name text)
returns text
language sql
stable
set search_path = ''
as $$
  select n.name
  from pg_catalog.pg_timezone_names n
  where n.name = p_name;
$$;

-- The zone one player's days of one game are counted in, pinned on their
-- game_participants row when they joined the game.
--
-- Every deadline, local day and "today" in this file reads this and never
-- public.users.timezone, which the phone may write: a zone the player can
-- change is a deadline the player can move (SC-16, L-7), and it is also how
-- the phone and the server came to disagree about which day "today" is. The
-- app is sent this zone by scoring_config() and game_board().
create or replace function public.player_time_zone(p_game_id uuid, p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.time_zone
  from public.game_participants p
  where p.game_id = p_game_id and p.user_id = p_user_id;
$$;

-- The crew's own zone for a game, which the game's dates were read in. A
-- crew member who is not a player in it has no pinned zone, so this is what
-- a screen of theirs reads days in.
create or replace function public.game_time_zone(p_game_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select g.time_zone from public.games g where g.id = p_game_id;
$$;

create or replace function public.local_today(p_time_zone text)
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone p_time_zone)::date $$;

-- Midnight at the start of a local day, as an instant.
create or replace function public.day_start_at(p_local_date date, p_time_zone text)
returns timestamptz
language sql
stable
set search_path = ''
as $$ select (p_local_date::timestamp) at time zone p_time_zone $$;

-- When a day stops counting. A Health day counts until data_deadline_hours
-- after the local day ends. What a person logs closes with the day itself,
-- because a task counts for the day it was logged (SPEC 5.4). Either way the
-- game end comes first on the last day, so the last day's deadline is the
-- game end (SPEC 5.5, DM step 2).
create or replace function public.item_deadline_at(
  p_scoring_item_id uuid, p_local_date date, p_time_zone text,
  p_game_ends_at timestamptz, p_deadline_hours int)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select least(
    public.day_start_at(p_local_date + 1, p_time_zone)
      + case when i.measured_by = 'health'
             then make_interval(hours => p_deadline_hours)
             else interval '0' end,
    p_game_ends_at)
  from public.scoring_items i
  where i.id = p_scoring_item_id;
$$;

-- The highest step the streak has reached, or 1 (SPEC 5.4).
create or replace function public.multiplier_for_streak(p_scoring_version int, p_streak int)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(max(s.multiplier), 1)
  from public.multiplier_steps s
  where s.scoring_version = p_scoring_version
    and s.days <= p_streak;
$$;

create or replace function public.game_state(p_game_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when g.voided_at is not null then 'voided'
    when now() < g.starts_at then 'upcoming'
    when now() < g.ends_at then 'running'
    else 'ended'
  end
  from public.games g
  where g.id = p_game_id;
$$;

create or replace function public.plays_game(p_game_id uuid, p_user_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.game_participants p
    where p.game_id = p_game_id
      and p.user_id = coalesce(p_user_id, auth.uid()));
$$;

-- The game's own dates, the same for every player, as setup wrote them.
--
-- There is no fallback: a game whose setup has not run has no dates, and
-- every day walk below is then empty, so nothing of it scores. Reading them
-- off starts_at and ends_at in UTC instead would hand an all-Sydney crew a
-- game that starts a day early and a mixed crew an extra last day, and
-- nothing would say so (SPEC 5.5). start_game() fills them in, in the
-- crew's own zone.
create or replace function public.game_first_day(p_game_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select g.first_day from public.games g where g.id = p_game_id;
$$;

create or replace function public.game_last_day(p_game_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select g.last_day from public.games g where g.id = p_game_id;
$$;

-- The first local day this player can score in this game: the game's first
-- day, or their join day when they joined later (J1.1).
create or replace function public.player_first_day(p_game_id uuid, p_user_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    public.game_first_day(p_game_id),
    (p.joined_at at time zone p.time_zone)::date)
  from public.game_participants p
  where p.game_id = p_game_id and p.user_id = p_user_id;
$$;

-- The last day this player can score. The game's last date, and never past
-- the instant the game closes in their own zone, so nobody is given a day the
-- game does not have.
create or replace function public.player_last_day(p_game_id uuid, p_user_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select least(
    public.game_last_day(p_game_id),
    ((g.ends_at - interval '1 microsecond') at time zone p.time_zone)::date)
  from public.games g
  join public.game_participants p on p.game_id = g.id and p.user_id = p_user_id
  where g.id = p_game_id;
$$;

-- Was this item on target on this day: one scored item that is on target and
-- not struck. A non-negotiable day has at most one; a nice-to-have day is on
-- target when any of its tasks scored more than nothing (SPEC 5.4).
create or replace function public.day_on_target(
  p_game_id uuid, p_user_id uuid, p_scoring_item_id uuid, p_local_date date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.scored_items s
    where s.game_id = p_game_id
      and s.user_id = p_user_id
      and s.scoring_item_id = p_scoring_item_id
      and s.local_date = p_local_date
      and s.on_target
      and s.struck_at is null);
$$;

-- The days in a row this item holds through the day before p_local_date. The
-- streak on a day is this plus one when that day is on target, and zero when
-- it is not: a day off ends it, for every item (Tyler, Q1).
create or replace function public.streak_before(
  p_game_id uuid, p_user_id uuid, p_scoring_item_id uuid, p_local_date date)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_first date := public.player_first_day(p_game_id, p_user_id);
  v_day date := p_local_date - 1;
  v_days int := 0;
begin
  -- It stops at the player's first day, because every streak starts at zero
  -- when a game starts: the targets behind an older streak were other
  -- targets (SPEC 5.4, "No carry-over").
  while v_first is not null and v_day >= v_first
        and public.day_on_target(p_game_id, p_user_id, p_scoring_item_id, v_day)
  loop
    v_days := v_days + 1;
    v_day := v_day - 1;
  end loop;

  return v_days;
end;
$$;

-- A value in the words the owner sees: "8 h 10", "6,400", "5.2 km",
-- "2,300 kcal". Only the owner ever reads a reason (B-8), and the unit comes
-- from the item row, so this is a rule and not a sample.
create or replace function public.format_amount(p_unit text, p_value numeric)
returns text
language sql
-- to_char() reads lc_numeric, so this is STABLE and not IMMUTABLE.
stable
set search_path = ''
as $$
  select case p_unit
    when 'minutes' then
      case when p_value >= 60
           then trunc(p_value / 60)::int || ' h'
                || case when (p_value::int % 60) <> 0
                        then ' ' || lpad((p_value::int % 60)::text, 2, '0')
                        else '' end
           else p_value::int || ' min' end
    when 'steps'  then to_char(p_value, 'FM999,999,999')
    when 'metres' then trim(to_char(p_value / 1000, 'FM999990.0')) || ' km'
    when 'kcal'   then to_char(p_value, 'FM999,999,999') || ' kcal'
    else trim(to_char(p_value, 'FM999999990.##'))
  end;
$$;

-- A deadline in the words J5.2 uses: "noon Thursday".
create or replace function public.format_deadline(p_deadline timestamptz, p_time_zone text)
returns text
language sql
stable
set search_path = ''
as $$
  select case to_char(p_deadline at time zone p_time_zone, 'HH24:MI')
           when '12:00' then 'noon'
           when '00:00' then 'midnight'
           else to_char(p_deadline at time zone p_time_zone, 'FMHH24:MI')
         end
      || ' ' || to_char(p_deadline at time zone p_time_zone, 'FMDay');
$$;

-- "4 nights in a row". The word for a day comes from the item, so sleep says
-- nights (SPEC 5.6, SC-1).
--
-- The multiplier is not in these words. It is the row's own value on the
-- right of the line the frame draws ("4 nights in a row | ×1.5", J5.2 and
-- J5.4), and a reason that carried it too printed it twice.
create or replace function public.in_a_row_words(p_streak int, p_day_word text)
returns text
language sql
immutable
set search_path = ''
as $$
  select p_streak || ' '
      || case when p_streak = 1 then rtrim(p_day_word, 's') else p_day_word end
      || ' in a row';
$$;

-- The words on the base row of a task that ran into the day's cap (SPEC 5.3).
-- One definition, because the engine writes it and J5.4 reads it back to know
-- that the cap line applies.
create or replace function public.day_cap_words()
returns text
language sql
immutable
set search_path = ''
as $$ select 'Day''s max reached'::text $$;

-- The live rows of one parent, in the order SPEC 5.5 lists the factors. The
-- ledger's own shape, so the engine compares against it and J5.2 and J5.4
-- read it.
create or replace function public.ledger_entries(p_scored_item_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(jsonb_build_object('factor', e.factor, 'points', e.points,
                                 'reason', e.reason)
              order by array_position(
                array['base', 'consistency', 'baseline', 'miss_penalty'], e.factor)),
    '[]'::jsonb)
  from public.score_entries e
  where e.scored_item_id = p_scored_item_id and e.superseded_at is null;
$$;

-- The word a screen shows for one non-negotiable day (the contract's
-- `status`). It is derived and never stored, because it is a reading of the
-- rows and not a fact about them: an item whose points stop being "so far"
-- when the data arrives is final the moment it has a value, one that closes
-- with the day is final once the day has ended, and a day with nothing in
-- says what the item's absent_means says it means.
create or replace function public.day_status(
  p_game_id uuid, p_user_id uuid, p_scoring_item_id uuid, p_local_date date)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_item public.scoring_items;
  v_scored public.scored_items;
begin
  select i.* into v_item from public.scoring_items i where i.id = p_scoring_item_id;

  -- A non-negotiable day has one parent row; a nice-to-have day has one per
  -- task, and they share the day's state, so either answers for the day.
  --
  -- A struck day reads as a day with nothing in: its points are gone. The
  -- word for a struck day comes with the challenge screens in slice 2.
  select s.* into v_scored
  from public.scored_items s
  where s.game_id = p_game_id and s.user_id = p_user_id
    and s.scoring_item_id = p_scoring_item_id
    and s.local_date = p_local_date
    and s.struck_at is null
    and (v_item.bucket = 'nice_to_have' or s.task_id is null)
  order by s.task_id nulls first, s.scored_at
  limit 1;

  if found then
    if v_scored.no_data then return 'no_data_penalised'; end if;
    if v_scored.closed_at is not null then return 'final'; end if;
    -- Final only while nothing about the day can still change (SPEC 5.5). A
    -- day that is not on target still has its penalty to come at the
    -- deadline, so it is "so far" until then even for an item whose points
    -- are final when the data arrives.
    if not v_scored.on_target then return 'so_far'; end if;
    if v_item.final_when = 'on_data' then return 'final'; end if;
    if p_local_date < public.local_today(public.player_time_zone(p_game_id, p_user_id)) then
      return 'final';
    end if;
    return 'so_far';
  end if;

  if v_item.measured_by = 'person' then return 'not_logged'; end if;
  if v_item.absent_means = 'no_data' then return 'no_data'; end if;
  return 'nothing_yet';
end;
$$;


-- ---------------------------------------------------------------------------
-- 7. The scorer: one interface, the sample behind it (SPEC 5.3, SPEC 13)
-- ---------------------------------------------------------------------------

-- The one place a score is decided. The sample scorer is its body today and
-- Jev takes the same seat later, which is why nothing above or below this
-- function knows how a base score is reached: the engine hands it an input
-- and reads back points, whether the day was on target, the words for the
-- ledger, and the rubric level when there was one.
--
-- Its answer is null when it cannot score the input. Null is "Waiting for a
-- score", never a zero (SPEC 5.3 and 13, principle 9, A9). A day's answer
-- also carries `safe`, which is false past the floor or the ceiling, so the
-- engine knows not to pay a bonus on a day that earned nothing.
--
-- Every number it uses comes from the item row or from the input, and the
-- input is rounded to the item's grid first, so the same input in the same
-- game always gives the same points (DM "No drift", SC-13).
--
--   {"kind":"day","value":490,"target":480,"target_max":null,
--    "safe_min":300,"safe_max":840}      a non-negotiable day
--   {"kind":"number","actual":2,"target":2,"unit":"hours"}   a number task
--   {"kind":"described","description":"..."}              a described task
create or replace function public.score_input(p_scoring_item_id uuid, p_input jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_item public.scoring_items;
  v_kind text := p_input ->> 'kind';
  v_value numeric;
  v_raw numeric;
  v_target numeric;
  v_target_max numeric;
  v_safe_min numeric;
  v_safe_max numeric;
  v_distance numeric;
  v_base int;
  v_on_target boolean;
  v_reason text;
  v_level public.rubric_levels;
begin
  select i.* into v_item from public.scoring_items i where i.id = p_scoring_item_id;
  if not found then
    raise exception 'unknown scoring item %', p_scoring_item_id using errcode = '22023';
  end if;

  if v_kind = 'day' then
    -- The no-drift grid (DM "No drift", step 1). 6 h 02 and 6 h 04 are the
    -- same input, so they cannot score differently. The points come from the
    -- rounded value; the words say what the owner actually did, which is why
    -- SPEC 5.5's base row reads "8 h 10 of 8 h" and not "8 h 15 of 8 h".
    v_raw := (p_input ->> 'value')::numeric;
    v_value := round(v_raw / v_item.rounding_step) * v_item.rounding_step;
    v_target := (p_input ->> 'target')::numeric;
    v_target_max := (p_input ->> 'target_max')::numeric;
    v_safe_min := (p_input ->> 'safe_min')::numeric;
    v_safe_max := (p_input ->> 'safe_max')::numeric;

    if (v_safe_min is not null and v_value < v_safe_min)
       or (v_safe_max is not null and v_value > v_safe_max) then
      -- Past the safe floor or ceiling: no points and not on target, so
      -- nobody wins by under-eating or under-sleeping (DM step 3).
      return jsonb_build_object(
        'points', 0, 'on_target', false, 'level_id', null, 'safe', false,
        'reason', public.format_amount(v_item.unit, v_raw) || ', outside your safe range');
    end if;

    if v_target_max is not null then
      -- A band, which is how eat is set per person. Inside it scores the max;
      -- outside it, the sample scores by the distance to the band (SPEC 5.3).
      if v_value >= v_target and v_value <= v_target_max then
        v_base := v_item.max_points;
        v_on_target := true;
      else
        v_distance := case when v_value < v_target
                           then v_target - v_value
                           else v_value - v_target_max end;
        v_base := floor(v_item.max_points * greatest(0, 1 - v_distance / v_target))::int;
        v_on_target := false;
      end if;
      v_reason := public.format_amount(v_item.unit, v_raw) || ' of '
               || public.format_amount(v_item.unit, v_target) || ' to '
               || public.format_amount(v_item.unit, v_target_max);
    else
      -- max points for the whole target, in proportion below it, rounded
      -- down and capped at the max (SPEC 5.3).
      v_base := floor(v_item.max_points * least(1, v_value / v_target))::int;
      v_on_target := v_value >= v_target;
      v_reason := public.format_amount(v_item.unit, v_raw) || ' of '
               || public.format_amount(v_item.unit, v_target);
    end if;

    return jsonb_build_object('points', v_base, 'on_target', v_on_target,
                              'reason', v_reason, 'level_id', null, 'safe', true);
  end if;

  if v_kind = 'number' then
    v_base := floor(v_item.max_points
                    * least(1, (p_input ->> 'actual')::numeric
                               / (p_input ->> 'target')::numeric))::int;
    return jsonb_build_object(
      'points', v_base, 'on_target', v_base > 0, 'level_id', null,
      'reason', trim(to_char((p_input ->> 'actual')::numeric, 'FM999999990.##')) || ' of '
             || trim(to_char((p_input ->> 'target')::numeric, 'FM999999990.##')) || ' '
             || (p_input ->> 'unit'));
  end if;

  if v_kind = 'described' then
    -- Until Jev is connected the level is picked by a fixed rule, and the
    -- rule is data: the highest level whose min_chars the description
    -- reaches. A rubric whose lowest level is out of reach answers nothing,
    -- which is the real path SC-15 drives.
    select l.* into v_level
    from public.rubric_levels l
    join public.rubrics r on r.id = l.rubric_id
    where r.scoring_item_id = v_item.id
      and r.scoring_version = v_item.scoring_version
      and l.min_chars <= char_length(btrim(p_input ->> 'description'))
    order by l.points desc, l.sort_order desc
    limit 1;

    if not found then
      return null;
    end if;

    return jsonb_build_object('points', v_level.points, 'on_target', v_level.points > 0,
                              'reason', v_level.name, 'level_id', v_level.id);
  end if;

  raise exception 'unknown scorer input kind %', coalesce(v_kind, 'null') using errcode = '22023';
end;
$$;


-- ---------------------------------------------------------------------------
-- 8. The engine: one parent row and its ledger, and rescoring forward
-- ---------------------------------------------------------------------------

-- The only writer of scored_items and score_entries.
--
-- Rescoring supersedes the old rows and writes new ones: nothing is deleted
-- (DM step 4). A recompute that reaches the same answer writes nothing at
-- all, so reading a screen does not fill the write log, and the same input
-- in the same game keeps the same row (SC-13).
create or replace function public.write_scored_item(
  p_game_id uuid, p_user_id uuid, p_scoring_item_id uuid, p_local_date date,
  p_task_id uuid, p_entries jsonb, p_base_points int, p_on_target boolean,
  p_streak int, p_multiplier numeric, p_no_data boolean,
  p_recorded_at timestamptz, p_closed_at timestamptz)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_existing public.scored_items;
  v_live jsonb;
  v_total int;
  v_id uuid;
begin
  select coalesce(sum((e ->> 'points')::int), 0)::int into v_total
  from jsonb_array_elements(p_entries) e;

  select s.* into v_existing
  from public.scored_items s
  where s.game_id = p_game_id
    and s.user_id = p_user_id
    and s.scoring_item_id = p_scoring_item_id
    and ((p_task_id is null and s.task_id is null and s.local_date = p_local_date)
         or (p_task_id is not null and s.task_id = p_task_id));

  if found then
    -- A struck parent keeps nothing and takes nothing: its points are gone
    -- and only a challenge can bring them back (DM step 4). Its day still
    -- closes at its deadline, or close_due_days() would read it as due for
    -- ever and walk the item again on every read.
    if v_existing.struck_at is not null then
      if p_closed_at is not null and v_existing.closed_at is null then
        update public.scored_items set closed_at = p_closed_at
         where id = v_existing.id;
      end if;

      return v_existing.id;
    end if;

    -- SC-14 and E-1: when a game has ended, a day that closed inside it is
    -- never written again. The close itself still happens, because a day
    -- whose deadline is the game end is due the moment the game ends and
    -- its penalty belongs to the final board; what cannot happen is a
    -- second answer for a day that already has one.
    if v_existing.closed_at is not null
       and public.game_state(p_game_id) = 'ended' then
      return v_existing.id;
    end if;

    v_live := public.ledger_entries(v_existing.id);

    if v_live = p_entries
       and v_existing.total_points = v_total
       and v_existing.base_points is not distinct from p_base_points
       and v_existing.on_target = p_on_target
       and v_existing.streak_days = p_streak
       and v_existing.multiplier = p_multiplier
       and v_existing.no_data = p_no_data
       and v_existing.recorded_at is not distinct from p_recorded_at
       and v_existing.closed_at is not distinct from coalesce(p_closed_at, v_existing.closed_at) then
      return v_existing.id;
    end if;

    update public.scored_items
       set base_points = p_base_points,
           on_target = p_on_target,
           streak_days = p_streak,
           multiplier = p_multiplier,
           total_points = v_total,
           no_data = p_no_data,
           recorded_at = p_recorded_at,
           -- A closed day never reopens. The deadline is pinned with the
           -- zone now, so a recompute can only reach the same instant, and
           -- coalesce says so rather than trusting that it does.
           closed_at = coalesce(p_closed_at, v_existing.closed_at),
           scored_at = now()
     where id = v_existing.id;

    update public.score_entries
       set superseded_at = now()
     where scored_item_id = v_existing.id and superseded_at is null;

    v_id := v_existing.id;
  else
    insert into public.scored_items (
      game_id, user_id, scoring_item_id, local_date, task_id, base_points,
      on_target, streak_days, multiplier, total_points, no_data, recorded_at, closed_at
    ) values (
      p_game_id, p_user_id, p_scoring_item_id, p_local_date, p_task_id, p_base_points,
      p_on_target, p_streak, p_multiplier, v_total, p_no_data, p_recorded_at, p_closed_at
    )
    returning id into v_id;
  end if;

  insert into public.score_entries (scored_item_id, factor, points, reason)
  select v_id, e ->> 'factor', (e ->> 'points')::int, e ->> 'reason'
  from jsonb_array_elements(p_entries) e;

  return v_id;
end;
$$;

-- One non-negotiable day of one person in one game, scored from scratch
-- (SPEC 5.5). It is always safe to run again: the value it reads is the
-- daily total that was in before the deadline, the target and the baseline
-- are frozen, and the streak comes from the days before it, so the same day
-- scores the same way every time.
--
-- p_close is "the deadline has passed". At the deadline the day is closed: a
-- miss takes the item's penalty, and a day with no total gets a penalty row
-- and nothing else (Tyler, Q2).
create or replace function public.score_metric_day(
  p_game_id uuid, p_user_id uuid, p_scoring_item_id uuid, p_local_date date,
  p_close boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_item public.scoring_items;
  v_game public.games;
  v_target public.game_targets;
  v_hours int;
  v_tz text;
  v_deadline timestamptz;
  v_value numeric;
  v_rounded numeric;
  v_reported_at timestamptz;
  v_baseline numeric;
  v_scored jsonb;
  v_base int;
  v_on_target boolean;
  v_streak int;
  v_multiplier numeric;
  v_consistency int;
  v_entries jsonb := '[]'::jsonb;
  v_penalty_reason text;
begin
  select g.* into v_game from public.games g where g.id = p_game_id and g.voided_at is null;
  if not found then return; end if;

  select i.* into v_item from public.scoring_items i
   where i.id = p_scoring_item_id and i.scoring_version = v_game.scoring_version;
  if not found then return; end if;

  select t.* into v_target from public.game_targets t
   where t.game_id = p_game_id and t.user_id = p_user_id
     and t.scoring_item_id = p_scoring_item_id;
  -- No frozen target means this person has nothing to be measured against in
  -- this game, so there is nothing to score and nothing to take off them.
  if not found then return; end if;

  select s.data_deadline_hours into v_hours from public.scoring_settings s
   where s.scoring_version = v_game.scoring_version;

  v_tz := public.player_time_zone(p_game_id, p_user_id);
  v_deadline := public.item_deadline_at(p_scoring_item_id, p_local_date, v_tz,
                                        v_game.ends_at, v_hours);

  -- Data that arrives after the deadline is kept and never scored (SPEC 5.4,
  -- "Late data"; SC-7, SC-16). This one condition is what makes a closed day
  -- final: everything else about the day is frozen already.
  -- recorded_at is when the thing happened where the phone knows it, and
  -- when it arrived otherwise: a screen says "5.2 km this morning" about the
  -- run, not about the sync (H-5).
  select m.value, coalesce(m.measured_at, m.reported_at) into v_value, v_reported_at
  from public.daily_metrics m
  where m.user_id = p_user_id
    and m.scoring_item_id = p_scoring_item_id
    and m.local_date = p_local_date
    and m.reported_at <= v_deadline;

  if v_value is null then
    if not p_close then
      -- Before the deadline a day with nothing in has no points and no
      -- penalty: J5.1 shows "No data" and "Fix", not a zero.
      return;
    end if;

    v_penalty_reason := case v_item.absent_means
      when 'no_data' then 'No ' || lower(v_item.name) || ' data by '
                          || public.format_deadline(v_deadline, v_tz)
      else 'No ' || lower(v_item.name) || ' by '
           || public.format_deadline(v_deadline, v_tz)
    end;

    -- No base row, ever: a day with no data is not a zero (SPEC 5.5).
    if v_item.miss_penalty > 0 then
      v_entries := jsonb_build_array(jsonb_build_object(
        'factor', 'miss_penalty', 'points', -v_item.miss_penalty,
        'reason', v_penalty_reason));
    end if;

    perform public.write_scored_item(
      p_game_id, p_user_id, p_scoring_item_id, p_local_date, null,
      v_entries, null, false, 0, 1,
      v_item.absent_means = 'no_data', null, v_deadline);
    return;
  end if;

  v_scored := public.score_input(p_scoring_item_id, jsonb_build_object(
    'kind', 'day', 'value', v_value, 'target', v_target.target,
    'target_max', v_target.target_max, 'safe_min', v_target.safe_min,
    'safe_max', v_target.safe_max));

  if v_scored is null then
    -- The sample scorer always answers for a day. Jev may not, and then the
    -- day waits for a retry rather than showing a zero (A9).
    return;
  end if;

  v_base := (v_scored ->> 'points')::int;
  v_on_target := (v_scored ->> 'on_target')::boolean;
  v_streak := case when v_on_target
                   then public.streak_before(p_game_id, p_user_id, p_scoring_item_id, p_local_date) + 1
                   else 0 end;
  v_multiplier := public.multiplier_for_streak(v_game.scoring_version, v_streak);

  v_entries := jsonb_build_array(jsonb_build_object(
    'factor', 'base', 'points', v_base, 'reason', v_scored ->> 'reason'));

  -- base × the multiplier, rounded to the nearest whole point with halves up
  -- (SPEC 5.5). The consistency row holds what the multiplier added, and
  -- there is no row at ×1.
  v_consistency := round(v_base * v_multiplier)::int - v_base;
  if v_multiplier > 1 and v_consistency <> 0 then
    v_entries := v_entries || jsonb_build_object(
      'factor', 'consistency', 'points', v_consistency,
      'reason', public.in_a_row_words(v_streak, v_item.day_word));
  end if;

  -- The baseline bonus is outside the multiplier, as drawn, so each line on
  -- J5.2 explains itself (SPEC 5.5, risk T1). It is earned on a miss too:
  -- a day can beat your usual and still be under your target (SC-4).
  -- Outside the safe floor or ceiling a day earns nothing, bonus included:
  -- fifteen hours in bed beats your usual and is still not a night that
  -- scores (SPEC 5.3, DM step 3).
  if v_item.baseline_bonus > 0 and coalesce((v_scored ->> 'safe')::boolean, true) then
    select b.value into v_baseline from public.baselines b
     where b.game_id = p_game_id and b.user_id = p_user_id
       and b.scoring_item_id = p_scoring_item_id;

    v_rounded := round(v_value / v_item.rounding_step) * v_item.rounding_step;
    if v_baseline is not null and v_rounded > v_baseline then
      v_entries := v_entries || jsonb_build_object(
        'factor', 'baseline', 'points', v_item.baseline_bonus,
        'reason', 'Above your usual ' || public.format_amount(v_item.unit, v_baseline));
    end if;
  end if;

  -- A miss is a closed day that is not on target. It keeps its partial
  -- points and takes the penalty (DM step 4, "score all, then subtract").
  if p_close and not v_on_target and v_item.miss_penalty > 0 then
    v_penalty_reason := case
      when v_target.safe_max is not null and v_value > v_target.safe_max
        then 'Over your safe limit of ' || public.format_amount(v_item.unit, v_target.safe_max)
      when v_target.safe_min is not null and v_value < v_target.safe_min
        then 'Under your safe floor of ' || public.format_amount(v_item.unit, v_target.safe_min)
      when v_target.target_max is not null
        then 'Outside your ' || public.format_amount(v_item.unit, v_target.target)
             || ' to ' || public.format_amount(v_item.unit, v_target.target_max) || ' band'
      else 'Under your ' || public.format_amount(v_item.unit, v_target.target) || ' target'
    end;
    v_entries := v_entries || jsonb_build_object(
      'factor', 'miss_penalty', 'points', -v_item.miss_penalty,
      'reason', v_penalty_reason);
  end if;

  perform public.write_scored_item(
    p_game_id, p_user_id, p_scoring_item_id, p_local_date, null,
    v_entries, v_base, v_on_target, v_streak, v_multiplier,
    false, v_reported_at, case when p_close then v_deadline end);
end;
$$;

-- One day's tasks of one nice-to-have, scored together, because the day's cap
-- and the day's multiplier are shared: the base points of one item's tasks on
-- one day add up to at most the item's max points, and every task of the item
-- that day carries the same multiplier (SPEC 5.3, 5.4).
create or replace function public.score_task_day(
  p_game_id uuid, p_user_id uuid, p_scoring_item_id uuid, p_local_date date,
  p_close boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_item public.scoring_items;
  v_game public.games;
  v_hours int;
  v_tz text;
  v_deadline timestamptz;
  v_task public.tasks;
  v_scored jsonb;
  v_base int;
  v_struck_base int;
  v_reason text;
  v_remaining int;
  v_bases jsonb := '[]'::jsonb;
  v_row jsonb;
  v_on_target boolean;
  v_streak int;
  v_multiplier numeric;
  v_consistency int;
  v_entries jsonb;
begin
  select g.* into v_game from public.games g where g.id = p_game_id and g.voided_at is null;
  if not found then return; end if;

  select i.* into v_item from public.scoring_items i
   where i.id = p_scoring_item_id and i.scoring_version = v_game.scoring_version;
  if not found then return; end if;

  select s.data_deadline_hours into v_hours from public.scoring_settings s
   where s.scoring_version = v_game.scoring_version;

  v_tz := public.player_time_zone(p_game_id, p_user_id);
  v_deadline := public.item_deadline_at(p_scoring_item_id, p_local_date, v_tz,
                                        v_game.ends_at, v_hours);
  v_remaining := v_item.max_points;

  -- Oldest first, so the cap takes from the task that was logged last and
  -- the same two tasks always split the cap the same way (SC-10, SC-13).
  for v_task in
    select t.* from public.tasks t
    where t.game_id = p_game_id
      and t.user_id = p_user_id
      and t.scoring_item_id = p_scoring_item_id
      and t.local_date = p_local_date
    order by t.logged_at, t.id
  loop
    -- A struck task keeps nothing and frees nothing: it stops counting
    -- towards the streak, and it still holds the share of the day's cap it
    -- took, so striking one task can never raise another task's points.
    select s.base_points into v_struck_base
    from public.scored_items s
    where s.task_id = v_task.id and s.struck_at is not null;

    if found then
      v_remaining := v_remaining - coalesce(v_struck_base, 0);
      continue;
    end if;

    v_scored := public.score_input(p_scoring_item_id, case v_task.kind
      when 'described' then jsonb_build_object('kind', 'described',
                                               'description', v_task.description)
      else jsonb_build_object('kind', 'number', 'actual', v_task.actual_value,
                              'target', v_task.target_value, 'unit', v_task.unit)
    end);

    if v_scored is null then
      -- Waiting for a score, never a zero (A9). close_due_days() retries it
      -- while the game runs.
      update public.tasks set status = 'waiting'
       where id = v_task.id and status <> 'waiting';
      continue;
    end if;

    v_base := (v_scored ->> 'points')::int;
    v_reason := v_scored ->> 'reason';

    if v_base > greatest(v_remaining, 0) then
      -- Past the day's cap the task gets what is left, and its reason says so
      -- (SPEC 5.3, SC-10).
      v_base := greatest(v_remaining, 0);
      v_reason := public.day_cap_words();
    end if;
    v_remaining := v_remaining - v_base;

    v_bases := v_bases || jsonb_build_object(
      'task_id', v_task.id, 'base', v_base, 'reason', v_reason,
      'level_id', v_scored -> 'level_id', 'logged_at', v_task.logged_at);
  end loop;

  -- A nice-to-have day is on target when at least one task of that item
  -- scored more than 0 and was not struck (SPEC 5.4).
  select coalesce(bool_or((e ->> 'base')::int > 0), false) into v_on_target
  from jsonb_array_elements(v_bases) e;

  v_streak := case when v_on_target
                   then public.streak_before(p_game_id, p_user_id, p_scoring_item_id, p_local_date) + 1
                   else 0 end;
  v_multiplier := public.multiplier_for_streak(v_game.scoring_version, v_streak);

  for v_row in select e from jsonb_array_elements(v_bases) e loop
    v_base := (v_row ->> 'base')::int;
    v_entries := jsonb_build_array(jsonb_build_object(
      'factor', 'base', 'points', v_base, 'reason', v_row ->> 'reason'));

    v_consistency := round(v_base * v_multiplier)::int - v_base;
    if v_multiplier > 1 and v_consistency <> 0 then
      v_entries := v_entries || jsonb_build_object(
        'factor', 'consistency', 'points', v_consistency,
        'reason', public.in_a_row_words(v_streak, v_item.day_word));
    end if;

    perform public.write_scored_item(
      p_game_id, p_user_id, p_scoring_item_id, p_local_date,
      (v_row ->> 'task_id')::uuid, v_entries, v_base, v_on_target,
      v_streak, v_multiplier, false, (v_row ->> 'logged_at')::timestamptz,
      case when p_close then v_deadline end);

    update public.tasks
       set status = 'scored',
           rubric_level_id = (v_row ->> 'level_id')::uuid
     where id = (v_row ->> 'task_id')::uuid
       and (status <> 'scored'
            or rubric_level_id is distinct from (v_row ->> 'level_id')::uuid);
  end loop;
end;
$$;

create or replace function public.score_item_day(
  p_game_id uuid, p_user_id uuid, p_scoring_item_id uuid, p_local_date date,
  p_close boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_bucket text;
begin
  select i.bucket into v_bucket from public.scoring_items i where i.id = p_scoring_item_id;

  if v_bucket = 'non_negotiable' then
    -- Rest is one of these: a non-negotiable day fed by logs, whose daily
    -- total is the sum of the day's rest tasks (SPEC 13).
    perform public.score_metric_day(p_game_id, p_user_id, p_scoring_item_id,
                                    p_local_date, p_close);
  elsif v_bucket = 'nice_to_have' then
    perform public.score_task_day(p_game_id, p_user_id, p_scoring_item_id,
                                  p_local_date, p_close);
  end if;
end;
$$;

-- Score one item's days from p_from_date forward, which is the only way any
-- day is scored. Rescoring an item's later days is what a late daily total
-- and a strike both need (SPEC 5.4), and walking forward is also what closes
-- a day: each day is closed exactly when its own deadline has passed.
--
-- It stays inside the game: never before the player's first day, never past
-- the game's last day, and never into another game (SPEC 13). After the game
-- has ended it can still close a day whose deadline was the game end, and
-- write_scored_item() refuses to answer twice for a day that already closed,
-- which is what makes SC-14 hold on every path that reaches here.
create or replace function public.rescore_from(
  p_game_id uuid, p_user_id uuid, p_scoring_item_id uuid, p_from_date date)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ends_at timestamptz;
  v_hours int;
  v_tz text;
  v_first date;
  v_through date;
  v_day date;
begin
  select g.ends_at, s.data_deadline_hours into v_ends_at, v_hours
  from public.games g
  join public.scoring_settings s on s.scoring_version = g.scoring_version
  where g.id = p_game_id and g.voided_at is null;
  if not found then return; end if;

  -- No pinned zone means this person does not play this game, and no first
  -- day means the game's setup has not written its dates: either way there
  -- is no day of theirs to score.
  v_tz := public.player_time_zone(p_game_id, p_user_id);
  if v_tz is null then return; end if;

  v_first := public.player_first_day(p_game_id, p_user_id);
  if v_first is null then return; end if;

  v_through := least(public.player_last_day(p_game_id, p_user_id),
                     public.local_today(v_tz));
  v_day := greatest(p_from_date, v_first);

  while v_day <= v_through loop
    perform public.score_item_day(
      p_game_id, p_user_id, p_scoring_item_id, v_day,
      now() >= public.item_deadline_at(p_scoring_item_id, v_day, v_tz, v_ends_at, v_hours));
    v_day := v_day + 1;
  end loop;
end;
$$;


-- ---------------------------------------------------------------------------
-- 9. The day close, the strike, and starting a game (the server's own calls)
-- ---------------------------------------------------------------------------

-- Closes every day whose deadline has passed and is not closed yet, and
-- retries the tasks a scorer left waiting. Returns how many days it closed,
-- so a second run on the same state returns 0: it is idempotent, which is
-- what lets a timed job, a read and a test all call it (SPEC 13).
--
-- p_game_id narrows it to one game, which is how every read below makes sure
-- it never shows a past-deadline day as still open.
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

  return v_closed;
end;
$$;

-- A challenge took the points (DM step 4). Slice 2 calls this when a vote
-- strikes a score; slice 1 has it because a strike is what SC-8 checks and
-- because nothing in the app may ever write it (B-9).
--
-- The struck row keeps its ledger rows and stops counting, so nothing is
-- deleted and a later migration can unstrike it. The later days of that item
-- are scored again, because a streak built on a struck day must break.
create or replace function public.strike_scored_item(p_scored_item_id uuid,
                                                     p_reason text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_item public.scored_items;
begin
  select s.* into v_item from public.scored_items s where s.id = p_scored_item_id;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  if v_item.struck_at is null then
    update public.scored_items
       set struck_at = now(),
           struck_reason = left(coalesce(p_reason, 'struck by the crew'), 200),
           total_points = 0
     where id = p_scored_item_id;
  end if;

  -- Never a final game (DM "No drift", point 5). A game that has ended keeps
  -- the multipliers it ended with, so a strike at the end takes that score's
  -- points off and leaves every other day as it was.
  if public.game_state(v_item.game_id) = 'running' then
    perform public.rescore_from(v_item.game_id, v_item.user_id, v_item.scoring_item_id,
                                v_item.local_date + 1);
  end if;

  return jsonb_build_object('status', 'ok', 'scored_item_id', p_scored_item_id);
end;
$$;

-- Game setup: who plays, and each person's targets frozen from the rules and
-- their profile (DM step 3). The owner script with the service key runs it,
-- and running it again adds whoever joined since and leaves every frozen
-- target alone.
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
  v_players int := 0;
  v_targets int := 0;
begin
  select g.* into v_game from public.games g
   where g.id = p_game_id and g.voided_at is null;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- The crew's zone for this game: the one setup chose, or the one already
  -- on the game. Without one there are no dates, and a game with no dates
  -- scores nothing, which is the answer the setup script is owed instead of
  -- a quiet UTC reading that moves a Sydney crew's whole game by a day.
  v_zone := coalesce(public.known_time_zone(v_game.time_zone),
                     public.known_time_zone(p_time_zone));

  if v_zone is null then
    return jsonb_build_object('status', 'no_time_zone');
  end if;

  -- The game's dates, once, in that zone, so every player reads the same
  -- first and last day whatever zone they are in. ends_at is the instant
  -- the game closes, so a game that ends at midnight ends on the day before.
  update public.games
     set time_zone = v_zone,
         first_day = coalesce(first_day, (starts_at at time zone v_zone)::date),
         last_day = coalesce(last_day,
                             ((ends_at - interval '1 microsecond')
                                at time zone v_zone)::date)
   where id = v_game.id
     and (time_zone is distinct from v_zone or first_day is null or last_day is null);

  -- A member who joined the crew after the game started plays from their own
  -- join day (J1.1), which is what joined_at here records.
  --
  -- Their zone is pinned here, from the one their phone saved at sign-in,
  -- and falls back to the crew's when the account has none or names a zone
  -- this server does not know. After this it is this game's answer for them
  -- whatever they later write to users.timezone (SC-16, L-7).
  with added as (
    insert into public.game_participants (game_id, user_id, time_zone, joined_at)
    select v_game.id, m.user_id,
           coalesce(public.known_time_zone(u.timezone), v_zone),
           greatest(v_game.starts_at, m.joined_at)
    from public.crew_members m
    join public.users u on u.id = m.user_id
    where m.crew_id = v_game.crew_id and m.left_at is null
    on conflict (game_id, user_id) do nothing
    returning 1
  )
  select count(*)::int into v_players from added;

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
    -- by the t.target > 0 filter below rather than taking the whole person
    -- out of the game.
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
                             / r.round_to) * r.round_to end as safe_max
      from public.target_rules r
      where r.scoring_version = v_game.scoring_version
        and r.scoring_item_id = i.id
        and r.sex in ('any', up.sex)
        and r.goal in ('any', up.goal)
      order by (r.sex <> 'any')::int + (r.goal <> 'any')::int desc, r.id
      limit 1
    ) t
    where p.game_id = v_game.id
      and t.target > 0
    on conflict (game_id, user_id, scoring_item_id) do nothing
    returning 1
  )
  select count(*)::int into v_targets from frozen;

  return jsonb_build_object('status', 'ok', 'participants', v_players,
                            'targets', v_targets);
end;
$$;


-- "Your usual": the median of the days before the game, from the owner's
-- Health history (SPEC 5.1, open question 3). The phone never writes points,
-- so it cannot write this either: the owner script sends it with the service
-- key when a game starts, and the Health history read that produces it is
-- still to be built (SPEC 11.2, item 4).
--
-- Writing one changes what the days of this game earned, so it rescores them.
create or replace function public.set_baseline(
  p_game_id uuid, p_user_id uuid, p_item text, p_value numeric,
  p_period_days int default 28)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_item public.scoring_items;
begin
  select g.* into v_game from public.games g
   where g.id = p_game_id and g.voided_at is null;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- SC-14: a baseline written after the end would move a final board, so
  -- "your usual" is set while the game runs and not after it (E-1). An
  -- upcoming game is fine: that is when setup writes it.
  if public.game_state(p_game_id) = 'ended' then
    return jsonb_build_object('status', 'game_ended');
  end if;

  select i.* into v_item from public.scoring_items i
   where i.scoring_version = v_game.scoring_version and i.key = p_item;
  if not found or p_value is null or p_value < 0 or p_value > 1000000000
     or p_period_days is null or p_period_days < 1
     or not public.plays_game(p_game_id, p_user_id) then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  insert into public.baselines (game_id, user_id, scoring_item_id, value, period_days)
  values (p_game_id, p_user_id, v_item.id, p_value, p_period_days)
  on conflict (game_id, user_id, scoring_item_id) do update
    set value = excluded.value, period_days = excluded.period_days,
        computed_at = now();

  perform public.rescore_from(p_game_id, p_user_id, v_item.id,
                              public.player_first_day(p_game_id, p_user_id));

  return jsonb_build_object('status', 'ok');
end;
$$;


-- ---------------------------------------------------------------------------
-- 10. What the phone writes (two functions, its own rows only)
-- ---------------------------------------------------------------------------

-- The day's Health totals for the caller, and nothing else: no account id in
-- the argument list, so there is no row to write for anybody else (B-9).
--
-- A row whose day sits in a running game the caller plays, and whose deadline
-- has not passed, is stored and scored, and the later days of that item are
-- scored again (SPEC 5.4, "Late data"). A row past its deadline is stored and
-- never scored, which is what keeps a penalty where it is.
create or replace function public.submit_daily_totals(p_rows jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  -- Per game, not per account: each game pins its own zone for this player.
  v_tz text;
  v_row jsonb;
  v_item public.scoring_items;
  v_date date;
  v_value numeric;
  v_game record;
  v_scored int := 0;
  v_ignored int := 0;
  v_measured_at timestamptz;
  v_at timestamptz;
  v_hit boolean;
  v_stored boolean;
  v_in_time boolean;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  -- Every row is checked before any row is written, so a batch with one bad
  -- element changes nothing at all and the answer the phone gets matches what
  -- landed.
  for v_row in select e from jsonb_array_elements(p_rows) e loop
    begin
      v_date := (v_row ->> 'local_date')::date;
      v_value := (v_row ->> 'value')::numeric;
      v_measured_at := (v_row ->> 'at')::timestamptz;
    exception when others then
      return jsonb_build_object('status', 'invalid_input');
    end;

    -- The upper bound is the column's: a value past it would raise on the
    -- insert, and the phone is owed a status instead of an exception.
    if v_date is null or v_value is null or v_value < 0 or v_value > 1000000000 then
      return jsonb_build_object('status', 'invalid_input');
    end if;

    -- Only an item Health measures. Rest is a day the person logs, so it
    -- arrives through log_task and not here.
    if not exists (select 1 from public.scoring_items i
                    where i.key = (v_row ->> 'item')
                      and i.bucket = 'non_negotiable'
                      and i.measured_by = 'health') then
      return jsonb_build_object('status', 'invalid_input');
    end if;
  end loop;

  for v_row in select e from jsonb_array_elements(p_rows) e loop
    v_date := (v_row ->> 'local_date')::date;
    v_value := (v_row ->> 'value')::numeric;
    -- When the thing happened, which the phone sends for a workout and
    -- leaves out for a day that accumulates.
    v_measured_at := (v_row ->> 'at')::timestamptz;
    v_hit := false;
    v_stored := false;

    -- A daily total is stored per scoring version, because an item's row is
    -- per version (DM step 4): a person playing two games scored by two
    -- versions holds the same value against each version's item. With the one
    -- version this build has, that is one row.
    for v_game in
      select g.id, g.ends_at, g.scoring_version, st.data_deadline_hours as hours,
             st.night_starts_at_hour as night_hour, p.time_zone as tz
      from public.games g
      join public.game_participants p on p.game_id = g.id and p.user_id = v_uid
      join public.scoring_settings st on st.scoring_version = g.scoring_version
      where g.voided_at is null
        and now() >= g.starts_at and now() < g.ends_at
        and v_date between public.player_first_day(g.id, v_uid)
                       and public.player_last_day(g.id, v_uid)
    loop
      v_tz := v_game.tz;

      select i.* into v_item
      from public.scoring_items i
      where i.key = (v_row ->> 'item')
        and i.scoring_version = v_game.scoring_version
        and i.bucket = 'non_negotiable'
        and i.measured_by = 'health';

      -- This game's settings do not have the item at all, so the row is not
      -- about this game.
      if not found then
        continue;
      end if;

      v_in_time := now() < public.item_deadline_at(v_item.id, v_date, v_tz,
                                                   v_game.ends_at, v_game.hours);

      -- The time the phone gives is kept only when it can be true: not after
      -- now, and inside the row's own local day, reaching back to where the
      -- night before it starts (a night belongs to the morning it ends on).
      -- A time outside that is dropped and the row reads as arriving when it
      -- arrived. It is not refused: a phone with a wrong clock still owes its
      -- totals, and the time moves no points, since the deadline reads
      -- reported_at. A row dated next week no longer sits first in Home's
      -- "Latest" until then (QA round 2, finding 22; H-5, J5.5).
      v_at := case
        when v_measured_at <= now()
         and v_measured_at >= public.day_start_at(v_date - 1, v_tz)
                              + make_interval(hours => v_game.night_hour)
         and v_measured_at < public.day_start_at(v_date + 1, v_tz)
        then v_measured_at
      end;

      -- A total that arrives after the deadline never replaces the one that
      -- was in on time: the day is closed on what was there then, and
      -- overwriting it would turn a scored day into a day with no data
      -- (SPEC 5.4, "Late data"; SC-7, SC-13, SC-16).
      --
      -- reported_at moves only when the value does. Home and Your day push
      -- Health on every open, and restamping an unchanged total made a 7 am
      -- run read "just now" all day and shuffled Home's "Latest" (H-5, D-1).
      insert into public.daily_metrics as m (user_id, scoring_item_id, local_date,
                                             value, reported_at, measured_at)
      values (v_uid, v_item.id, v_date, v_value, now(), v_at)
      on conflict (user_id, scoring_item_id, local_date) do update
        set value = excluded.value,
            reported_at = excluded.reported_at,
            measured_at = excluded.measured_at
        where v_in_time
          and (m.value is distinct from excluded.value
               or m.measured_at is distinct from excluded.measured_at);
      v_stored := true;

      if v_in_time then
        perform public.rescore_from(v_game.id, v_uid, v_item.id, v_date);
        v_hit := true;
      end if;
    end loop;

    if not v_stored then
      -- No running game of the caller's holds this day. The total is still
      -- kept, under the newest settings, and nothing is scored from it: data
      -- that misses its game changes no points (DM step 2).
      select i.* into v_item
      from public.scoring_items i
      where i.key = (v_row ->> 'item')
        and i.bucket = 'non_negotiable'
        and i.measured_by = 'health'
      order by i.scoring_version desc
      limit 1;

      if not found then
        return jsonb_build_object('status', 'invalid_input');
      end if;

      -- No game, so no pinned zone: the same bound, as wide as the date is
      -- anywhere on Earth (UTC+14 to UTC-12), with a day of slack for the
      -- night before.
      v_at := case
        when v_measured_at <= now()
         and v_measured_at >= ((v_date - 1)::timestamp at time zone 'Etc/GMT-14')
         and v_measured_at < ((v_date + 1)::timestamp at time zone 'Etc/GMT+12')
        then v_measured_at
      end;

      insert into public.daily_metrics (user_id, scoring_item_id, local_date,
                                        value, reported_at, measured_at)
      values (v_uid, v_item.id, v_date, v_value, now(), v_at)
      on conflict (user_id, scoring_item_id, local_date) do nothing;
    end if;

    if v_hit then v_scored := v_scored + 1; else v_ignored := v_ignored + 1; end if;
  end loop;

  return jsonb_build_object('status', 'ok', 'scored', v_scored, 'ignored', v_ignored);
end;
$$;

-- The one thing the phone cannot count (J1.4). The caller's own task, for the
-- caller's own local today, in the game the screen was opened from: there is
-- no day and no account in the argument list, so a task cannot be backdated
-- (L-7) or written for anybody else (B-9). p_game_id only narrows the games
-- the caller already plays, so it cannot reach one of somebody else's.
create or replace function public.log_task(
  p_item text, p_kind text, p_description text default null,
  p_target numeric default null, p_actual numeric default null,
  p_unit text default null, p_minutes int default null,
  p_proof jsonb default null, p_game_id uuid default null,
  p_request_id text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  -- Read once the game is known, because the zone is pinned per game.
  v_tz text;
  v_item public.scoring_items;
  v_game public.games;
  v_date date;
  v_task_id uuid;
  v_proof jsonb;
  v_kind text;
  v_minutes_today int;
begin
  -- One press of "Log it", once. A press that saved and then timed out on
  -- the way back is retried by the phone with the same request id, and the
  -- answer is the task it already wrote rather than a second one (L-3).
  if p_request_id is not null then
    select k.id into v_task_id
    from public.tasks k
    where k.user_id = v_uid and k.request_id = p_request_id;

    if found then
      return jsonb_build_object('status', 'ok', 'task_id', v_task_id);
    end if;
  end if;

  -- The game the screen was opened from, and the caller's running game in
  -- the crew they joined last when the screen did not say (J1.1 H-9). The
  -- game comes first because the item's settings are the ones it is pinned
  -- to; a task logged from an older crew's Home belongs to that crew's game
  -- and not to whichever one the caller joined last (H-2).
  select g.* into v_game
  from public.games g
  join public.game_participants p on p.game_id = g.id and p.user_id = v_uid
  join public.crew_members m on m.crew_id = g.crew_id and m.user_id = v_uid and m.left_at is null
  where g.voided_at is null
    and now() >= g.starts_at and now() < g.ends_at
    and (p_game_id is null or g.id = p_game_id)
  order by m.joined_at desc
  limit 1;

  if not found then
    -- Apart on purpose: "you are in no game of this crew" and "your game is
    -- not running" are different answers for the screen.
    if exists (select 1 from public.game_participants p
                where p.user_id = v_uid
                  and (p_game_id is null or p.game_id = p_game_id)) then
      return jsonb_build_object('status', 'game_not_running');
    end if;
    return jsonb_build_object('status', 'not_in_game');
  end if;

  v_tz := public.player_time_zone(v_game.id, v_uid);

  select i.* into v_item
  from public.scoring_items i
  where i.key = p_item
    and i.scoring_version = v_game.scoring_version
    and i.loggable;

  if not found then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  -- Rest is logged in minutes and adds up into the rest day; a nice-to-have
  -- is described or hits a number (J1.4).
  if v_item.bucket = 'non_negotiable' then
    if p_kind <> 'minutes' or p_minutes is null or p_minutes < 5 or p_minutes > 600 then
      return jsonb_build_object('status', 'invalid_input');
    end if;
  elsif p_kind = 'described' then
    if p_description is null or char_length(btrim(p_description)) < 1
       or char_length(p_description) > 500 then
      return jsonb_build_object('status', 'invalid_input');
    end if;
  elsif p_kind = 'number' then
    if p_target is null or p_target <= 0 or p_actual is null or p_actual <= 0
       or p_unit is null or char_length(btrim(p_unit)) < 1 or char_length(p_unit) > 20 then
      return jsonb_build_object('status', 'invalid_input');
    end if;
  else
    return jsonb_build_object('status', 'invalid_input');
  end if;

  v_date := public.local_today(v_tz);
  if v_date < public.player_first_day(v_game.id, v_uid)
     or v_date > public.player_last_day(v_game.id, v_uid) then
    return jsonb_build_object('status', 'game_not_running');
  end if;

  if p_proof is not null and jsonb_typeof(p_proof) <> 'array' then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  if jsonb_array_length(coalesce(p_proof, '[]'::jsonb)) > 3 then
    return jsonb_build_object('status', 'invalid_input');
  end if;

  -- Up to three pieces of proof: a photo in the caller's own folder of the
  -- private bucket, or a link. The folder is checked here as well as in the
  -- storage rule, because the app can send any JSON it likes.
  for v_proof in select e from jsonb_array_elements(coalesce(p_proof, '[]'::jsonb)) e loop
    v_kind := v_proof ->> 'kind';
    if v_kind = 'photo' then
      if public.storage_owner_id(coalesce(v_proof ->> 'path', '')) is distinct from v_uid then
        return jsonb_build_object('status', 'invalid_input');
      end if;
    elsif v_kind = 'link' then
      if coalesce(v_proof ->> 'url', '') !~ '^https?://'
         or char_length(v_proof ->> 'url') > 2048 then
        return jsonb_build_object('status', 'invalid_input');
      end if;
    else
      return jsonb_build_object('status', 'invalid_input');
    end if;
  end loop;

  insert into public.tasks (game_id, user_id, scoring_item_id, local_date, kind,
                            description, target_value, actual_value, unit, minutes,
                            request_id)
  values (v_game.id, v_uid, v_item.id, v_date, p_kind,
          case when p_kind = 'described' then btrim(p_description) end,
          case when p_kind = 'number' then p_target end,
          case when p_kind = 'number' then p_actual end,
          case when p_kind = 'number' then btrim(p_unit) end,
          case when p_kind = 'minutes' then p_minutes end,
          nullif(btrim(coalesce(p_request_id, '')), ''))
  returning id into v_task_id;

  insert into public.task_proofs (task_id, user_id, kind, path, url)
  select v_task_id, v_uid, e ->> 'kind', e ->> 'path', e ->> 'url'
  from jsonb_array_elements(coalesce(p_proof, '[]'::jsonb)) e;

  if v_item.bucket = 'non_negotiable' then
    -- Rest is a non-negotiable day fed by logs (SPEC 13): the day's minutes
    -- add up into one daily total, so logging rest twice in a day is one rest
    -- day with the minutes added (L-8).
    select coalesce(sum(t.minutes), 0)::int into v_minutes_today
    from public.tasks t
    where t.user_id = v_uid and t.scoring_item_id = v_item.id and t.local_date = v_date;

    insert into public.daily_metrics (user_id, scoring_item_id, local_date, value, reported_at)
    values (v_uid, v_item.id, v_date, v_minutes_today, now())
    on conflict (user_id, scoring_item_id, local_date) do update
      set value = excluded.value, reported_at = now();

    -- A rest task has no points of its own; the rest day holds them.
    update public.tasks set status = 'scored' where id = v_task_id;
  end if;

  perform public.rescore_from(v_game.id, v_uid, v_item.id, v_date);

  return jsonb_build_object('status', 'ok', 'task_id', v_task_id);
end;
$$;


-- ---------------------------------------------------------------------------
-- 11. What the app reads (B-8: only through these)
-- ---------------------------------------------------------------------------

-- Each one returns one jsonb object so the app has one parse path, and each
-- one is the whole read path for its screen: no table in this file is
-- readable from the app, so a screen cannot reach a number these functions
-- do not hand it.
--
-- Each one that reads a day is VOLATILE because it closes the game's due
-- days first: a read must never show a past-deadline day as still open (the
-- contract, "Day close"). scoring_config() reads no day, so it closes none.

-- The settings every screen reads instead of holding a number of its own
-- (SC-12), and the caller's own targets. Nobody else's targets, ever (B-8).
create or replace function public.scoring_config(p_game_id uuid)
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

  return jsonb_build_object(
    'scoring_version', v_game.scoring_version,
    -- The caller's pinned zone for this game. Every screen reads its own
    -- "today" from this and never from the device's, so the phone and the
    -- server never disagree about which day a value belongs to (SC-16).
    'time_zone', public.player_time_zone(p_game_id, v_uid),
    'data_deadline_hours', (select s.data_deadline_hours from public.scoring_settings s
                             where s.scoring_version = v_game.scoring_version),
    'steps', (select coalesce(jsonb_agg(jsonb_build_object(
                       'days', m.days, 'multiplier', m.multiplier) order by m.days), '[]'::jsonb)
                from public.multiplier_steps m
                where m.scoring_version = v_game.scoring_version),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                       'key', i.key, 'name', i.name, 'bucket', i.bucket,
                       'measured_by', i.measured_by, 'unit', i.unit,
                       'rounding_step', i.rounding_step, 'max_points', i.max_points,
                       'miss_penalty', i.miss_penalty, 'baseline_bonus', i.baseline_bonus,
                       'absent_means', i.absent_means, 'final_when', i.final_when,
                       'loggable', i.loggable, 'day_word', i.day_word,
                       'shows_time', i.shows_time,
                       'sort_order', i.sort_order) order by i.sort_order), '[]'::jsonb)
                from public.scoring_items i
                where i.scoring_version = v_game.scoring_version),
    'my_targets', (select coalesce(jsonb_object_agg(i.key, jsonb_build_object(
                            'target', t.target, 'target_max', t.target_max,
                            'safe_min', t.safe_min, 'safe_max', t.safe_max)), '{}'::jsonb)
                     from public.game_targets t
                     join public.scoring_items i on i.id = t.scoring_item_id
                     where t.game_id = p_game_id and t.user_id = v_uid));
end;
$$;

-- Home (J1.1): the crew's race. Points, places, each player's running total
-- by day and their latest score. No value, no target, no task words (B-8).
create or replace function public.game_board(p_crew_id uuid)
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
  -- A crew member who is not a player in this game has no pinned zone of
  -- their own, so they read its days in the crew's zone.
  v_tz text;
  v_first_day date;
  v_last_day date;
  v_through date;
  v_players jsonb;
begin
  if not public.is_crew_member(p_crew_id) then
    -- An outsider learns nothing, not even that the crew exists (B-6).
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select c.* into v_crew from public.crews c where c.id = p_crew_id;

  -- The game this screen is about: the one running, else the one starting
  -- next, else the one that ended last.
  select g.* into v_game
  from public.games g
  where g.crew_id = p_crew_id and g.voided_at is null
    -- A game start_game() has not set up has no dates and no zone, so it has
    -- no days to draw and nothing of it scores. Home is told there is no game
    -- rather than handed a game with null dates (QA round 2, finding 21).
    and g.first_day is not null and g.last_day is not null
    and g.time_zone is not null
  order by (case when now() >= g.starts_at and now() < g.ends_at then 0
                 when now() < g.starts_at then 1
                 else 2 end),
           abs(extract(epoch from (now() - g.starts_at)))
  limit 1;

  v_tz := coalesce(public.player_time_zone(v_game.id, v_uid),
                   public.game_time_zone(v_game.id));

  if v_game.id is null then
    -- No game yet: the crew's faces with nothing scored, so Home can still
    -- draw itself and say when the first game starts.
    return jsonb_build_object(
      'crew', jsonb_build_object('id', v_crew.id, 'name', v_crew.name),
      'game', null,
      'me', v_uid,
      'players', (select coalesce(jsonb_agg(jsonb_build_object(
                           'user_id', f.user_id, 'first_name', f.first_name,
                           'photo_path', f.photo_path, 'total', 0, 'place', 1,
                           'joint', public.crew_member_count(p_crew_id) > 1, 'today', 0,
                           'by_day', '[]'::jsonb, 'latest', null)
                         order by f.first_name), '[]'::jsonb)
                    from public.crew_faces(p_crew_id) f));
  end if;

  perform public.close_due_days(v_game.id);

  -- The chart's x-axis is the game's own dates, the same for every player,
  -- and each player's points are still their own local days.
  v_first_day := public.game_first_day(v_game.id);
  v_last_day := public.game_last_day(v_game.id);
  v_through := least(public.local_today(v_tz), v_last_day);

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
           dense_rank() over (order by t.total desc)::int as place,
           count(*) over (partition by t.total) > 1 as joint
    from totals t
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', pl.user_id,
           'first_name', u.first_name,
           'photo_path', u.photo_path,
           'total', pl.total,
           'place', pl.place,
           'joint', pl.joint,
           'today', coalesce((select sum(e.points)
                                from public.scored_items s
                                join public.score_entries e on e.scored_item_id = s.id
                               where s.game_id = v_game.id and s.user_id = pl.user_id
                                 and s.struck_at is null and e.superseded_at is null
                                 and s.local_date = public.local_today(
                                       public.player_time_zone(v_game.id, pl.user_id))), 0)::int,
           'by_day', (select coalesce(jsonb_agg(jsonb_build_object(
                               'local_date', d::date,
                               'running_total', coalesce((
                                 select sum(e.points)
                                   from public.scored_items s
                                   join public.score_entries e on e.scored_item_id = s.id
                                  where s.game_id = v_game.id and s.user_id = pl.user_id
                                    and s.struck_at is null and e.superseded_at is null
                                    and s.local_date <= d::date), 0)::int)
                             order by d), '[]'::jsonb)
                        from generate_series(v_first_day, v_through, interval '1 day') d),
           'latest', (select jsonb_build_object(
                               'item', i.key, 'item_name', i.name,
                               'points', s.total_points,
                               'at', coalesce(s.recorded_at, s.closed_at),
                               'multiplier', nullif(s.multiplier, 1))
                        from public.scored_items s
                        join public.scoring_items i on i.id = s.scoring_item_id
                       where s.game_id = v_game.id and s.user_id = pl.user_id
                         and s.struck_at is null
                       order by coalesce(s.recorded_at, s.closed_at) desc nulls last,
                                s.scored_at desc
                       limit 1))
         order by pl.place, u.first_name), '[]'::jsonb)
    into v_players
  from placed pl
  join public.users u on u.id = pl.user_id;

  return jsonb_build_object(
    'crew', jsonb_build_object('id', v_crew.id, 'name', v_crew.name),
    'game', jsonb_build_object(
      'id', v_game.id, 'starts_at', v_game.starts_at, 'ends_at', v_game.ends_at,
      'first_day', v_first_day, 'last_day', v_last_day,
      'time_zone', v_tz,
      'state', public.game_state(v_game.id),
      -- What the phone needs to read Health for this game. Which workouts
      -- count and where one night is cut from the next are settings, not
      -- something the app decides (SPEC 5.1, SC-12).
      'health', jsonb_build_object(
        'night_starts_at_hour', (select st.night_starts_at_hour
                                   from public.scoring_settings st
                                  where st.scoring_version = v_game.scoring_version),
        'workout_types', (
          select coalesce(jsonb_object_agg(x.key, x.types), '{}'::jsonb)
          from (select i.key, jsonb_agg(w.activity_type order by w.activity_type) as types
                  from public.health_workout_types w
                  join public.scoring_items i on i.id = w.scoring_item_id
                 where w.scoring_version = v_game.scoring_version
                 group by i.key) x))),
    'me', v_uid,
    'players', v_players);
end;
$$;

-- Your day (J5.1), the caller's own. The six non-negotiables in their fixed
-- order with what each counted, the multiplier each holds, today's tasks, and
-- the streaks a day off would end.
create or replace function public.my_day(p_game_id uuid, p_local_date date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_game public.games;
  v_tz text := public.player_time_zone(p_game_id, v_uid);
  v_hours int;
  v_last_day date;
  v_date date;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(p_game_id);

  select s.data_deadline_hours into v_hours from public.scoring_settings s
   where s.scoring_version = v_game.scoring_version;

  v_last_day := public.player_last_day(p_game_id, v_uid);
  v_date := coalesce(p_local_date, public.local_today(v_tz));

  return jsonb_build_object(
    'local_date', v_date,
    -- Whole days after this one until the game's last day.
    'days_left', greatest(v_last_day - v_date, 0),
    'non_negotiable_total', coalesce((
      select sum(e.points)
        from public.scored_items s
        join public.score_entries e on e.scored_item_id = s.id
        join public.scoring_items i on i.id = s.scoring_item_id
       where s.game_id = p_game_id and s.user_id = v_uid and s.local_date = v_date
         and s.struck_at is null and e.superseded_at is null
         and i.bucket = 'non_negotiable'), 0)::int,
    'items', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'item', i.key,
               'value', m.value,
               'target', t.target,
               'target_max', t.target_max,
               'status', public.day_status(p_game_id, v_uid, i.id, v_date),
               'points', s.total_points,
               'multiplier_applied', case when s.on_target then nullif(s.multiplier, 1) end,
               'multiplier_held', nullif(public.multiplier_for_streak(
                   v_game.scoring_version,
                   public.streak_before(p_game_id, v_uid, i.id, v_date)), 1),
               'streak_held', public.streak_before(p_game_id, v_uid, i.id, v_date),
               -- The item holds a streak and nothing is in for this day yet,
               -- which is J5.1's "Go today to keep it" (D-5).
               'keep_warning', public.streak_before(p_game_id, v_uid, i.id, v_date) >= 1
                               and m.value is null,
               'deadline_at', public.item_deadline_at(i.id, v_date, v_tz,
                                                      v_game.ends_at, v_hours),
               'at', coalesce(m.measured_at, m.reported_at))
             order by i.sort_order), '[]'::jsonb)
        from public.scoring_items i
        left join public.game_targets t
          on t.game_id = p_game_id and t.user_id = v_uid and t.scoring_item_id = i.id
        left join public.daily_metrics m
          on m.user_id = v_uid and m.scoring_item_id = i.id and m.local_date = v_date
        left join public.scored_items s
          on s.game_id = p_game_id and s.user_id = v_uid and s.scoring_item_id = i.id
         and s.local_date = v_date and s.task_id is null and s.struck_at is null
       where i.scoring_version = v_game.scoring_version
         and i.bucket = 'non_negotiable'),
    'tasks', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'task_id', k.id,
               'item', i.key,
               'points', s.total_points,
               'multiplier', nullif(s.multiplier, 1),
               'status', k.status)
             order by k.logged_at), '[]'::jsonb)
        from public.tasks k
        join public.scoring_items i on i.id = k.scoring_item_id
        left join public.scored_items s on s.task_id = k.id and s.struck_at is null
       where k.game_id = p_game_id and k.user_id = v_uid and k.local_date = v_date),
    'nice_to_have_warnings', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'item', i.key,
               'multiplier_held', nullif(public.multiplier_for_streak(
                   v_game.scoring_version,
                   public.streak_before(p_game_id, v_uid, i.id, v_date)), 1),
               'streak_held', public.streak_before(p_game_id, v_uid, i.id, v_date))
             order by i.sort_order), '[]'::jsonb)
        from public.scoring_items i
       where i.scoring_version = v_game.scoring_version
         and i.bucket = 'nice_to_have'
         and public.streak_before(p_game_id, v_uid, i.id, v_date) >= 1
         and not public.day_on_target(p_game_id, v_uid, i.id, v_date)));
end;
$$;

-- Item detail (J5.2), the caller's own: the parts of one item's score in
-- words, with their own values and the ledger's own rows.
create or replace function public.my_item_detail(p_game_id uuid, p_item text,
                                                 p_local_date date)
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
  v_target public.game_targets;
  v_tz text := public.player_time_zone(p_game_id, v_uid);
  v_hours int;
  v_first date;
  v_last date;
  v_date date;
  v_streak int;
  v_multiplier numeric;
  v_entries jsonb := '[]'::jsonb;
  v_total int := 0;
  v_next jsonb := null;
  v_step record;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select i.* into v_item from public.scoring_items i
   where i.scoring_version = v_game.scoring_version and i.key = p_item;
  if not found then
    raise exception 'unknown item %', coalesce(p_item, 'null') using errcode = '22023';
  end if;

  perform public.close_due_days(p_game_id);

  select s.data_deadline_hours into v_hours from public.scoring_settings s
   where s.scoring_version = v_game.scoring_version;
  select t.* into v_target from public.game_targets t
   where t.game_id = p_game_id and t.user_id = v_uid and t.scoring_item_id = v_item.id;

  v_first := public.player_first_day(p_game_id, v_uid);
  v_last := public.player_last_day(p_game_id, v_uid);
  v_date := coalesce(p_local_date, public.local_today(v_tz));

  -- The streak this day earned, or, when nothing is in yet, the one the item
  -- holds going into it.
  select coalesce(max(s.streak_days), public.streak_before(p_game_id, v_uid, v_item.id, v_date))
    into v_streak
  from public.scored_items s
  where s.game_id = p_game_id and s.user_id = v_uid and s.scoring_item_id = v_item.id
    and s.local_date = v_date and s.struck_at is null;
  v_multiplier := public.multiplier_for_streak(v_game.scoring_version, v_streak);

  -- Every live ledger row of this day: one parent for a non-negotiable day,
  -- one per task for a nice-to-have.
  select coalesce(jsonb_agg(x.e order by x.scored_at,
                            array_position(
                              array['base', 'consistency', 'baseline', 'miss_penalty'],
                              x.e ->> 'factor')), '[]'::jsonb),
         coalesce(sum((x.e ->> 'points')::int), 0)::int
    into v_entries, v_total
  from (
    select e, s.scored_at
    from public.scored_items s
    cross join lateral jsonb_array_elements(public.ledger_entries(s.id)) e
    where s.game_id = p_game_id and s.user_id = v_uid
      and s.scoring_item_id = v_item.id and s.local_date = v_date
      and s.struck_at is null
  ) x;

  -- The next step, and only when a later day of this game can still reach it
  -- (J5.2 I-3: nothing at the top step).
  select m.days, m.multiplier into v_step
  from public.multiplier_steps m
  where m.scoring_version = v_game.scoring_version and m.days > v_streak
  order by m.days
  limit 1;

  if found and v_date + (v_step.days - v_streak) <= v_last then
    v_next := jsonb_build_object('days_to_go', v_step.days - v_streak,
                                 'multiplier', v_step.multiplier);
  end if;

  return jsonb_build_object(
    'item', v_item.key,
    'target', v_target.target,
    'target_max', v_target.target_max,
    'streak', v_streak,
    'multiplier', nullif(v_multiplier, 1),
    'days', (
      -- Up to five days of this game ending at this day, oldest first.
      select coalesce(jsonb_agg(jsonb_build_object(
               'local_date', d::date,
               'value', (select m.value from public.daily_metrics m
                          where m.user_id = v_uid and m.scoring_item_id = v_item.id
                            and m.local_date = d::date),
               'multiplier', coalesce((select max(s.multiplier) from public.scored_items s
                                        where s.game_id = p_game_id and s.user_id = v_uid
                                          and s.scoring_item_id = v_item.id
                                          and s.local_date = d::date
                                          and s.struck_at is null), 1),
               'status', public.day_status(p_game_id, v_uid, v_item.id, d::date))
             order by d), '[]'::jsonb)
        from generate_series(greatest(v_first, v_date - 4), v_date, interval '1 day') d),
    'entries', v_entries,
    'total', v_total,
    'baseline_value', (select b.value from public.baselines b
                        where b.game_id = p_game_id and b.user_id = v_uid
                          and b.scoring_item_id = v_item.id),
    'deadline_at', public.item_deadline_at(v_item.id, v_date, v_tz, v_game.ends_at, v_hours),
    'status', public.day_status(p_game_id, v_uid, v_item.id, v_date),
    'next_step', v_next);
end;
$$;

-- All your multipliers (J5.3): how one grows, where each streak stands, and
-- the one that ended. The caller's own only.
create or replace function public.my_multipliers(p_game_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_game public.games;
  v_tz text := public.player_time_zone(p_game_id, v_uid);
  v_hours int;
  v_first date;
  v_today date;
  v_item public.scoring_items;
  v_streak_before int;
  v_live boolean;
  v_state text;
  v_streak int;
  v_ended_on date;
  v_ended_streak int;
  v_day date;
  v_items jsonb := '[]'::jsonb;
begin
  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(p_game_id);

  select s.data_deadline_hours into v_hours from public.scoring_settings s
   where s.scoring_version = v_game.scoring_version;

  v_first := public.player_first_day(p_game_id, v_uid);
  v_today := least(public.local_today(v_tz), public.player_last_day(p_game_id, v_uid));

  for v_item in
    select i.* from public.scoring_items i
    where i.scoring_version = v_game.scoring_version
    order by i.sort_order
  loop
    v_live := public.day_on_target(p_game_id, v_uid, v_item.id, v_today);
    v_streak_before := public.streak_before(p_game_id, v_uid, v_item.id, v_today);
    v_ended_on := null;
    v_ended_streak := null;

    if v_live then
      v_state := 'live';
      v_streak := v_streak_before + 1;
    elsif v_streak_before >= 1
          and now() < public.item_deadline_at(v_item.id, v_today, v_tz,
                                              v_game.ends_at, v_hours) then
      -- A streak that is still alive but has nothing in for today yet: the
      -- day is not over, so it is "Go today to keep it" and not an end.
      v_state := 'not_kept_today';
      v_streak := v_streak_before;
    else
      -- The last day of this game that broke a streak.
      v_state := 'ended';
      v_streak := 0;
      v_day := v_today;
      while v_day > v_first loop
        if not public.day_on_target(p_game_id, v_uid, v_item.id, v_day)
           and public.day_on_target(p_game_id, v_uid, v_item.id, v_day - 1) then
          v_ended_on := v_day;
          v_ended_streak := public.streak_before(p_game_id, v_uid, v_item.id, v_day);
          exit;
        end if;
        v_day := v_day - 1;
      end loop;

      -- Neither a live streak nor an ended one: the item is not listed
      -- (J5.3, M-2).
      if v_ended_on is null then
        continue;
      end if;
    end if;

    v_items := v_items || jsonb_build_object(
      'item', v_item.key,
      'state', v_state,
      'streak', coalesce(v_ended_streak, v_streak),
      'multiplier', public.multiplier_for_streak(v_game.scoring_version,
                                                 coalesce(v_ended_streak, v_streak)),
      'ended_on', v_ended_on,
      'ended_at_streak', v_ended_streak,
      'today_value', (select m.value from public.daily_metrics m
                       where m.user_id = v_uid and m.scoring_item_id = v_item.id
                         and m.local_date = v_today),
      'target', (select t.target from public.game_targets t
                  where t.game_id = p_game_id and t.user_id = v_uid
                    and t.scoring_item_id = v_item.id),
      -- Eat is a band, and "Stay inside 2,200 today." without the top of it
      -- is not the target (J5.3, M-2).
      'target_max', (select t.target_max from public.game_targets t
                      where t.game_id = p_game_id and t.user_id = v_uid
                        and t.scoring_item_id = v_item.id));
  end loop;

  return jsonb_build_object(
    'steps', (select coalesce(jsonb_agg(jsonb_build_object(
                       'days', m.days, 'multiplier', m.multiplier) order by m.days), '[]'::jsonb)
                from public.multiplier_steps m
                where m.scoring_version = v_game.scoring_version),
    'items', v_items);
end;
$$;

-- Task scored (J5.4), for the task's owner only: the points and the reason,
-- straight from the ledger.
create or replace function public.task_result(p_task_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.require_auth_uid();
  v_task public.tasks;
  v_game public.games;
  v_item public.scoring_items;
  v_scored public.scored_items;
  v_last date;
  v_entries jsonb;
  v_next jsonb := null;
  v_step record;
begin
  select k.* into v_task from public.tasks k where k.id = p_task_id;
  if not found or v_task.user_id <> v_uid then
    -- A task's words and points are the owner's (B-8).
    raise exception 'not allowed' using errcode = '42501';
  end if;

  select g.* into v_game from public.games g where g.id = v_task.game_id;
  select i.* into v_item from public.scoring_items i where i.id = v_task.scoring_item_id;

  perform public.close_due_days(v_task.game_id);

  if v_item.bucket = 'non_negotiable' then
    -- A rest task has no points of its own: it adds its minutes to the rest
    -- day, so what it earned is that day's parent row (SPEC 13).
    select s.* into v_scored from public.scored_items s
     where s.game_id = v_task.game_id and s.user_id = v_uid
       and s.scoring_item_id = v_item.id and s.local_date = v_task.local_date
       and s.task_id is null;
  else
    select s.* into v_scored from public.scored_items s where s.task_id = p_task_id;
  end if;

  v_entries := case when v_scored.id is null then '[]'::jsonb
                    else public.ledger_entries(v_scored.id) end;
  v_last := public.player_last_day(v_task.game_id, v_uid);

  select m.days, m.multiplier into v_step
  from public.multiplier_steps m
  where m.scoring_version = v_game.scoring_version
    and m.days > coalesce(v_scored.streak_days, 0)
  order by m.days
  limit 1;

  -- Only when a later day of this game can reach it (J5.4).
  if found
     and v_task.local_date + (v_step.days - coalesce(v_scored.streak_days, 0)) <= v_last then
    v_next := jsonb_build_object(
      'days_to_go', v_step.days - coalesce(v_scored.streak_days, 0),
      'multiplier', v_step.multiplier);
  end if;

  return jsonb_build_object(
    'task_id', v_task.id,
    'item', v_item.key,
    'local_date', v_task.local_date,
    'kind', v_task.kind,
    'status', v_task.status,
    'total', case when v_task.status = 'waiting' then null else v_scored.total_points end,
    'entries', v_entries,
    'multiplier', nullif(v_scored.multiplier, 1),
    'streak', coalesce(v_scored.streak_days, 0),
    'capped', exists (select 1 from jsonb_array_elements(v_entries) e
                       where e ->> 'factor' = 'base'
                         and e ->> 'reason' = public.day_cap_words()),
    'level', (select jsonb_build_object('name', l.name, 'description', l.description)
                from public.rubric_levels l where l.id = v_task.rubric_level_id),
    'next_step', v_next);
end;
$$;

-- A member's game (J5.5), for any player in the game. Points, multipliers and
-- days in a row, and not one number behind them: no value, no target, no
-- reason, no task words, no proof (B-8, G-1).
create or replace function public.member_game(p_game_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.games;
  v_subject_tz text;
  v_first date;
  v_through date;
  v_total int;
  v_place int;
  v_joint boolean;
begin
  perform public.require_auth_uid();

  select g.* into v_game from public.games g where g.id = p_game_id;
  if not found or not public.plays_game(p_game_id)
     or not public.plays_game(p_game_id, p_user_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  perform public.close_due_days(p_game_id);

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
    'days', (
      -- Their days of this game, newest first, so a score from yesterday can
      -- be challenged in slice 2 (J5.5 G-3).
      select coalesce(jsonb_agg(jsonb_build_object(
               'local_date', d::date,
               'items', (select coalesce(jsonb_agg(jsonb_build_object(
                                  'item', i.key,
                                  'points', s.total_points,
                                  'multiplier', nullif(s.multiplier, 1),
                                  'streak', coalesce(s.streak_days, 0),
                                  'status', public.day_status(p_game_id, p_user_id,
                                                              i.id, d::date),
                                  'at', coalesce(s.recorded_at, s.closed_at))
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
                                  'points', s.total_points,
                                  'multiplier', nullif(s.multiplier, 1),
                                  'at', coalesce(s.recorded_at, s.closed_at))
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
-- 12. Storage: a task's proof (J1.4)
-- ---------------------------------------------------------------------------

-- Private, like the selfies bucket, with the size and type limits here and
-- not only in the app: anyone can sign in with Apple and the public key is in
-- this repo, so without them the bucket is a file host. A screenshot is
-- bigger than a 512-pixel selfie, hence 5 MB and PNG as well as JPEG.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('task-proofs', 'task-proofs', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- A proof's name is "<account uuid>/<file>", so the folder is the account,
-- exactly as for a selfie.
create policy task_proofs_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'task-proofs'
              and public.storage_owner_id(name) = auth.uid());

-- Your proof is yours (B-8). Slice 2 adds the one exception SPEC 8 names:
-- the crew sees it while a challenge of that task is in its proof or voting
-- stage, and not before or after.
create policy task_proofs_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'task-proofs'
         and public.storage_owner_id(name) = auth.uid());

-- No update and no delete rule: a task cannot be edited or deleted (L-7), so
-- neither can its proof.


-- ---------------------------------------------------------------------------
-- 13. The timed job (SPEC 13, "Day close")
-- ---------------------------------------------------------------------------

-- Each person's days close at their own deadline in their own zone, which is
-- a job and not something a screen can be trusted to do: a member who never
-- opens the app still has to take the penalty for a day with no data.
--
-- Every read also closes the days of the game it reads, so the job is what
-- makes a day close on time rather than what makes it close at all. That is
-- why a project without pg_cron still works, and why this block never fails
-- the migration: the extension has to be in shared_preload_libraries, which
-- is the server's configuration and not something a migration can set.
do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      -- Replacing by name, because pg_cron's own upsert behaviour for a
      -- repeated job name is not documented. Unscheduling a name that has no
      -- job raises, so it has its own handler.
      begin
        perform cron.unschedule('close-due-days');
      exception when others then
        null;
      end;
      perform cron.schedule('close-due-days', '*/15 * * * *',
                            'select public.close_due_days();');
      raise notice 'close_due_days() scheduled with pg_cron every 15 minutes';
    exception when others then
      -- A project where pg_cron cannot be created keeps working: the reads
      -- close the days they read. Say so loudly enough to be seen in the
      -- migration output.
      raise notice 'pg_cron not scheduled (%): close_due_days() runs from the reads only',
        sqlerrm;
    end;
  else
    raise notice 'pg_cron is not available: close_due_days() runs from the reads only';
  end if;
end;
$$;


-- ---------------------------------------------------------------------------
-- 14. Privileges on functions
-- ---------------------------------------------------------------------------

-- Last in the file, for the reason the first migration gives: a function gets
-- Supabase's default privileges for schema public the moment it is created,
-- which hands EXECUTE to anon as well, and default privileges cannot take
-- that back. So every migration ends with this revoke and then grants back
-- only what the app calls. The harness check DEF-2 and the integration test
-- that reads the catalog both fail when anything else is callable.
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

-- What the phone writes: its own daily totals and its own tasks, and nothing
-- else in this schema (B-9).
grant execute on function public.submit_daily_totals(jsonb)                   to authenticated;
grant execute on function public.log_task(text, text, text, numeric, numeric,
                                          text, int, jsonb, uuid, text)       to authenticated;

-- What the app reads. Every screen of slice 1 is one of these (B-8).
grant execute on function public.scoring_config(uuid)          to authenticated;
grant execute on function public.game_board(uuid)              to authenticated;
grant execute on function public.my_day(uuid, date)            to authenticated;
grant execute on function public.my_item_detail(uuid, text, date) to authenticated;
grant execute on function public.my_multipliers(uuid)          to authenticated;
grant execute on function public.task_result(uuid)             to authenticated;
grant execute on function public.member_game(uuid, uuid)       to authenticated;

-- The owner script and the timed job, with the service key. The app is never
-- granted these: a game's players and their frozen targets, a strike and the
-- day close are the server's writes (B-9).
grant execute on function public.start_game(uuid, text)        to service_role;
grant execute on function public.set_baseline(uuid, uuid, text, numeric, int)
  to service_role;
grant execute on function public.close_due_days(uuid)          to service_role;
grant execute on function public.strike_scored_item(uuid, text) to service_role;
grant execute on function public.generate_invite_code()        to service_role;
grant execute on function public.invite_code_alphabet()        to service_role;
-- The owner script writes a task's proof row directly in a test project, and
-- the check constraint on that row calls this, which needs EXECUTE for the
-- role doing the insert.
grant execute on function public.storage_owner_id(text)       to service_role;

-- Everything else in this schema stays the owner's: the scorer, the engine,
-- the helpers and the trigger functions are reached only from inside the
-- functions above, which run as the owner. score_input granted to the app
-- would have scored anything against anybody's item, and player_time_zone
-- granted to the app would have told any account where another one lives.


commit;
