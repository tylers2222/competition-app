-- ===========================================================================
-- Evidence-based targets: the contract the PubMed load writes into.
--
-- The three migrations before this one gave every target a row and pinned it
-- per game (DM step 3, risk T2). What they cannot hold is the evidence
-- itself: `target_rules` has no age band, no "per week", no range as the
-- studies give it, no strength, no way to say a row is still a sample, and
-- one free-text `citations` column where a table of PMIDs belongs. This file
-- adds exactly that and nothing else. It loads no numbers: which items are in
-- and what each target is are Tyler's call in the research write-up, and the
-- load migration that follows carries them.
--
-- What it changes on a database that has the three earlier migrations on it:
--
--   * public.target_rules gains seven columns: age_min, age_max, period,
--     evidence_strength, range_low, range_high and status. Existing rows take
--     the defaults, which say what they are: adults from 18 with no upper
--     bound, a daily target, and status 'sample'.
--   * public.target_rules swaps its unique key for one that includes age_min,
--     so one item can carry a rule per age band, and gains three checks: the
--     age band is ordered, the evidence range is ordered, and an approved row
--     has an approved_at.
--   * one new table, public.target_rule_citations: one row per study behind a
--     rule, with its PMID, its study type, its sample size, its outcome and
--     its finding in one line. It gets the write log trigger from the same
--     loop the two slices use, row rules on with no policy, and no privilege
--     for the app, exactly as target_rules has.
--   * public.scoring_items.unit allows nine units instead of four. The five
--     new ones (ml, grams, sessions, hours, servings) are what water,
--     protein, exercise frequency and food in servings would be measured in.
--     No scoring item is added here: an item is a scoring decision with max
--     points and a penalty behind it, not a units decision.
--   * `citations` is left exactly as it is, and superseded: the one-line
--     summary stays in `evidence`, the studies move to the new table. It is
--     kept rather than dropped because version 1's sample rows were written
--     with it and a column drop is the one change this file could not undo.
--
-- Nothing else is touched. No function is created or replaced, which is why
-- this file does not end with the function revoke and the grant list that
-- supabase/README.md asks of a migration that adds one: it adds none, so no
-- new EXECUTE reaches PUBLIC and the grants of the three earlier files still
-- stand.
--
-- -------------------------------------------------------------------------
-- What start_game() does NOT yet do, and what that costs the load
-- -------------------------------------------------------------------------
--
-- start_game() is unchanged on purpose. Today it picks a person's rule with
-- `r.sex in ('any', up.sex) and r.goal in ('any', up.goal)`, orders by how
-- specific the sex and the goal are, and takes the first row. It reads
-- neither age nor period. So:
--
--   * A second age band for the same (scoring_version, item, sex, goal) is
--     reachable by the new unique key but invisible to the scorer: it would
--     pick whichever of the two rows sorted first, which is by id, which is
--     arbitrary. A 25-year-old could be given the 65-and-over target.
--   * A rule with period 'week' would be scored as if its number were a
--     day's. "3 sessions a week" would be read as 3 sessions a day.
--
-- Until a behaviour task teaches start_game() the age bands (ages in whole
-- years at game start, from user_profiles.birth_year) and maps a weekly
-- period onto days, the load task has two options and no third:
--
--   1. Write at most one age band per (scoring_version, item, sex, goal),
--      with age_min 18 and age_max null, and period 'day' everywhere. The
--      age columns then only record what the evidence covers.
--   2. Ship the start_game() change in the same pull request as the load.
--
-- This file cannot hold that rule as a constraint: a check cannot see the
-- other rows of the table, and the whole point of the new unique key is that
-- more than one band is legal once the scorer can read them.
--
-- -------------------------------------------------------------------------
-- Where the approved numbers go: a new scoring version, not an edit
-- -------------------------------------------------------------------------
--
-- The approved real rules go in as scoring_version 2, not as an update of
-- version 1's rows. The load task copies scoring_settings, multiplier_steps,
-- scoring_items, health_workout_types, rubrics and rubric_levels from 1 into
-- 2 and inserts the approved rules under 2 with status 'approved'. It leaves
-- the default for new games (games.scoring_version) at 1 until the app can
-- score every version 2 item (docs/data-model.md step 3). Why, in full, in docs/data-model.md step 3. In short: games pin scoring_version and
-- start_game() re-reads target_rules for any game started later, so editing
-- version 1's rows would hand the real targets to a game set up against the
-- samples, and it would also rewrite what version 1's history says its own
-- rules were, because game_targets.target_rule_id points at those rows. The
-- frozen targets of a running game are safe either way; the rules behind them
-- are not.
--
-- Apply after 20261130130000_home_slice2.sql. One transaction, for the reason
-- the three earlier files give. Every statement is `if not exists` or a drop
-- and add of the same name, so applying the file twice changes nothing.
--
-- Order: the columns, the keys and checks, the citations table, the units,
-- the write log, then row rules and privileges.
-- ===========================================================================

begin;


-- ---------------------------------------------------------------------------
-- 1. What a rule has to say about its evidence (DM step 3, T2)
-- ---------------------------------------------------------------------------

-- The age band the rule's evidence covers, in whole years at the moment the
-- game starts. `age_min` is not null with a default of 18, because every rule
-- covers somebody and the group is adults: a row that forgets to say means
-- "adults". `age_max` null is "no upper bound", which is what most of the
-- evidence gives, and it is a real null rather than 120 so that nothing has
-- to read a magic number as "and older".
--
-- Whole years at game start, and not at any other moment: a game's targets
-- are frozen when it starts (DM step 3), so a birthday in the middle of a
-- game cannot move a target that is already frozen.
alter table public.target_rules
  add column if not exists age_min int not null default 18
    check (age_min between 0 and 120);
alter table public.target_rules
  add column if not exists age_max int
    check (age_max is null or age_max between 0 and 120);

-- The period the evidence itself measures. Most of it is a day. Exercise
-- frequency is not: the meta-analyses count sessions and minutes a week, and
-- writing a weekly number into a column the scorer reads as a day is how
-- "3 sessions a week" becomes "3 sessions a day". So the period is the rule's
-- own, stated, and the mapping onto days is a decision somebody has to make
-- and write down rather than one a column quietly makes.
--
-- The default is 'day', which is what every existing row is.
alter table public.target_rules
  add column if not exists period text not null default 'day'
    check (period in ('day', 'week'));

-- How good the evidence is, in the three words the research template uses.
-- Null is "nobody has said yet", which is every sample row: it is not weak
-- evidence, it is no evidence. The reason for the word lives in `evidence`
-- and in the citations.
alter table public.target_rules
  add column if not exists evidence_strength text
    check (evidence_strength is null or evidence_strength in ('strong', 'moderate', 'weak'));

-- The range the evidence gives, in the item's unit, kept apart from the
-- scoring band on purpose. `target_base`/`target_max_base` are what the
-- person is scored against; `range_low`/`range_high` are what the studies
-- found, so a target chosen inside a range can be checked against the range
-- it came from, and a later reviewer can see that 7.3 h was picked out of 7
-- to 9 and not invented. Nothing scores off these two columns.
alter table public.target_rules
  add column if not exists range_low numeric(10,2);
alter table public.target_rules
  add column if not exists range_high numeric(10,2);

-- Where the row stands. 'sample' is a placeholder nobody has approved,
-- 'approved' is a number Tyler signed off (T2), 'retired' is a row kept for
-- the history that points at it and not to be used again. The default is
-- 'sample', so a row is never approved by leaving a column out, and version
-- 1's eight rows become exactly what they already say they are in their
-- `evidence` text.
--
-- A row is never deleted. game_targets.target_rule_id points at the rule a
-- frozen target came from, so dropping a rule would take the answer to "what
-- was this target" with it. 'retired' is the delete.
alter table public.target_rules
  add column if not exists status text not null default 'sample'
    check (status in ('sample', 'approved', 'retired'));

-- `citations` is superseded by public.target_rule_citations below and stays
-- where it is. `evidence` keeps its job: one line a person can read.
comment on column public.target_rules.citations is
  'Superseded 2026-11-30 by public.target_rule_citations. Kept for version 1''s '
  'sample rows. New rules put their studies in that table and their one-line '
  'summary in target_rules.evidence.';


-- ---------------------------------------------------------------------------
-- 2. The keys and the checks (one rule per age band, per sex, per goal)
-- ---------------------------------------------------------------------------

-- The unique key gains age_min, so sleep can carry one rule for 18 to 64 and
-- another for 65 and over. It is age_min and not the pair, because the bands
-- of one item partition the ages: two bands that start at the same age are
-- the same band, whatever their tops say.
--
-- The old key is `target_rules_scoring_version_scoring_item_id_sex_goal_key`,
-- which is what PostgreSQL named the inline `unique (scoring_version,
-- scoring_item_id, sex, goal)` of 20261130120000_home_scoring.sql. The block
-- after the swap checks that the name was right: a typo would leave the old
-- four-column key in place, the new one would be added beside it, and the
-- second age band this whole file exists for would be refused by a key nobody
-- knew was still there.
alter table public.target_rules
  drop constraint if exists target_rules_version_item_sex_goal_age_key;
alter table public.target_rules
  add constraint target_rules_version_item_sex_goal_age_key
  unique (scoring_version, scoring_item_id, sex, goal, age_min);

alter table public.target_rules
  drop constraint if exists target_rules_scoring_version_scoring_item_id_sex_goal_key;

do $$
declare
  v_left text;
begin
  select string_agg(c.conname::text, ', ')
    into v_left
  from pg_catalog.pg_constraint c
  where c.conrelid = 'public.target_rules'::regclass
    and c.contype = 'u'
    and (
      select array_agg(a.attname::text order by a.attname::text)
      from pg_catalog.pg_attribute a
      where a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    ) = array['goal', 'scoring_item_id', 'scoring_version', 'sex'];

  if v_left is not null then
    raise exception
      'target_rules still has a unique key over (scoring_version, scoring_item_id, sex, goal): %. '
      'It would refuse a second age band. Drop it by its real name above.', v_left;
  end if;
end;
$$;

-- Each of the three is dropped by name and added again, so a second run of
-- the file converges on the definition here instead of failing on a
-- constraint that is already there.

-- An age band runs upwards. age_max is the last age the band covers, so
-- 18 to 64 and 65 upwards is (18, 64) and (65, null) and the two meet with no
-- gap and no overlap.
alter table public.target_rules
  drop constraint if exists target_rules_age_band_ordered;
alter table public.target_rules
  add constraint target_rules_age_band_ordered
  check (age_max is null or age_max >= age_min);

-- So does a range. Either end may be missing: evidence with a floor and no
-- ceiling is ordinary.
alter table public.target_rules
  drop constraint if exists target_rules_range_ordered;
alter table public.target_rules
  add constraint target_rules_range_ordered
  check (range_low is null or range_high is null or range_high >= range_low);

-- Approval is a fact with a time on it (T2). A row that says 'approved' and
-- cannot say when is a row nobody can audit, and `approved_at` is what the
-- load's own check would have to read anyway.
alter table public.target_rules
  drop constraint if exists target_rules_approved_has_time;
alter table public.target_rules
  add constraint target_rules_approved_has_time
  check (status <> 'approved' or approved_at is not null);


-- ---------------------------------------------------------------------------
-- 3. The studies behind a rule (the research template's evidence table)
-- ---------------------------------------------------------------------------

-- One row per study, hanging off the rule it supports. A table and not more
-- free text in `citations`, because the research rule is that every PMID is
-- fetched and checked before it is cited: a row with a PMID pattern, a first
-- author, a year and a title is a row a script can re-fetch and compare,
-- which is exactly the check `citations` as prose cannot be given.
--
-- `numbers_from` is the honesty column. The template asks where a sample size
-- and a finding came from, and "the abstract" and "the full text I read" are
-- different claims.
--
-- The row is deleted with its rule, not kept: a citation with no rule says
-- nothing, and a rule is retired rather than deleted (section 1).
create table if not exists public.target_rule_citations (
  id              uuid primary key default gen_random_uuid(),
  target_rule_id  uuid not null references public.target_rules (id) on delete cascade,
  -- A PubMed id is digits, up to nine of them. Text and not a number: it is
  -- an identifier, nothing adds it up, and a leading zero would be lost.
  pmid            text check (pmid is null or pmid ~ '^[0-9]{1,9}$'),
  url             text check (url is null or url ~ '^https?://'),
  first_author    text not null check (char_length(first_author) between 1 and 120),
  year            int not null check (year between 1900 and 2100),
  title           text not null check (char_length(title) between 1 and 400),
  study_type      text not null check (study_type in (
                    'meta_analysis', 'systematic_review', 'rct', 'cohort',
                    'cross_sectional', 'guideline', 'other')),
  -- Null is "the paper does not say", which happens with a guideline. It is
  -- never 0 for unknown: a missing number and a study of nobody are not the
  -- same thing (principle 9, the same rule daily_metrics follows).
  sample_size     int check (sample_size is null or sample_size >= 0),
  outcome         text not null check (char_length(outcome) between 1 and 200),
  finding         text not null check (char_length(finding) between 1 and 300),
  numbers_from    text not null check (numbers_from in ('abstract', 'full_text')),
  sort_order      int not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- The same study cited twice on one rule is a mistake, and this is also the
  -- conflict target the load migration needs to be safe to run again.
  unique (target_rule_id, pmid),
  -- A citation has to be findable by somebody who wants to check it. A PMID
  -- or a link, and either will do: PubMed has no id for a WHO guideline PDF.
  constraint target_rule_citations_findable
    check (pmid is not null or url is not null)
);

-- A unique index treats two nulls as different rows, so the key above does
-- not stop a link-only citation being inserted twice, and a load migration
-- would seed it again on every run. This is that row's key. It is partial
-- because `url` is free to repeat on rows that already have a PMID of their
-- own (the DOI link and the PubMed link of the same paper are both fine).
create unique index if not exists target_rule_citations_url_key
  on public.target_rule_citations (target_rule_id, url)
  where pmid is null;


-- ---------------------------------------------------------------------------
-- 4. The units the new non-negotiables need (scoring_items.unit)
-- ---------------------------------------------------------------------------

-- Water is millilitres, protein is grams, exercise frequency is sessions,
-- sleep in the studies is hours, and food the person reports can be servings.
-- The four units of 20261130120000_home_scoring.sql cannot hold any of them,
-- so the list grows. The check is dropped by name and added again, which is
-- also what makes this file safe to run twice.
--
-- Adding a unit adds nothing to the app. The copy that turns a number into
-- words is written per item and not per unit: src/lib/copy.ts switches on
-- MEASURED_IN[item], which knows four kinds of number, so a new item needs a
-- line there before anything about it can be shown. This column is the
-- contract, not the screen.
--
-- No scoring item is inserted here. An item carries max points, a miss
-- penalty, a rounding grid, whether Health or the person reports it and where
-- it sits in the list; those are the scoring decisions of SPEC 5.1 and open
-- question 1, and they follow Tyler's approval of the write-up, not a units
-- change.
alter table public.scoring_items drop constraint if exists scoring_items_unit_check;
alter table public.scoring_items
  add constraint scoring_items_unit_check
  check (unit in ('minutes', 'steps', 'metres', 'kcal',
                  'ml', 'grams', 'sessions', 'hours', 'servings'));


-- ---------------------------------------------------------------------------
-- 5. The write log (first-run SPEC 7.3, B-10)
-- ---------------------------------------------------------------------------

-- The same loop over the tables that are still missing the triggers, copied
-- from 20261130130000_home_slice2.sql as supabase/README.md asks, so no list
-- has to be kept in step with the schema (AU-1). Here it reaches exactly one
-- table, public.target_rule_citations.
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
-- 6. Row rules and privileges (B-8, B-9, B-13)
-- ---------------------------------------------------------------------------

-- The same as target_rules, because a citation is only as reachable as the
-- rule it hangs on: row rules on, no policy, and no privilege for the app.
-- target_rules itself is readable by nobody but the owner and the service
-- key, so a table of its citations cannot be looser. Nothing on a screen
-- needs a table path to it either: the evidence a person sees comes out of
-- the read functions of 20261130120000_home_scoring.sql, which hand out the
-- words and never a row.
--
-- Row rules on with no policy on purpose, as slice 1 says: a table with RLS
-- on and no policy answers nothing to anon or authenticated even if a later
-- migration grants select by accident.
alter table public.target_rule_citations enable row level security;

-- The first migration turned Supabase's default privileges for tables in this
-- schema off, so this table starts with nothing granted. The revoke is here
-- anyway, so the paragraph above is true whatever the project's defaults are.
-- Named, never `all tables in schema public`: that form would take the column
-- grant on public.users with it (supabase/README.md).
revoke all on public.target_rule_citations from anon, authenticated;

-- service_role keeps Supabase's default access, as it does on target_rules.
-- It is the owner script and the load migration, and it never reaches the
-- app (B-7).

commit;
