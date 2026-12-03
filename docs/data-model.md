# Data model

Status: draft for Tyler's approval. All 6 steps were walked through with Tyler on 2026-11-28 (Linear COM-7).

- Diagram source: [`data-model.eraser`](data-model.eraser). This is Eraser ERD code. Eraser's free AI credits are used up, so to change the diagram, edit this file and paste it into the diagram's code panel.
- Product rules behind it: [`docs/product/`](product/README.md).
- The database product and backend are not chosen yet. This model is relational and does not depend on one.

## Conventions

- Primary keys are UUIDs named `id`. The one exception is the first-run build's `write_log`, which is append-only and uses a bigint `id`, so that the key is also the order the writes happened in.
- Foreign keys are named `<table singular>_id`.
- Timestamps are stored in UTC, as `created_at` and `updated_at`. Events use `<verb>_at`.
- Table and column names are snake_case and plural for tables.
- Rules that need a count or a check across rows (for example, a crew has 3 to 8 members) are app rules, not columns.

## Step 1: users and crews

| Entity | Why it exists |
|---|---|
| `users` | One person with an iPhone. `timezone` is needed for the week-end rule (risk F2). `healthkit_connected_at` records that Apple Health **was asked** once at setup (job 2.4). It is not proof that anything was allowed: Apple hides a refusal, so a refused type looks the same as a type with no data. `first_name` and `last_name` come from Apple on the first sign-in. `photo_path` points at the selfie, and `photo_step_done_at` records that the photo step is done, with a photo or with "Not now". |
| `crews` | One group of 3 to 8 friends (PRD §4). |
| `crew_members` | Links a user to a crew, with a role. `joined_at` lets a person who joins mid-week score right away (job 6.5). `left_at` keeps past weeks correct after someone leaves. |
| `crew_invites` | The invite link shared in the group chat (job 6.2). It can expire and be revoked. Its `code` is 8 characters from 31 symbols: capitals and digits with the look-alikes 0, O, 1, I and L removed. |
| `invite_openings` | The invitations on an account: which invite, which account, when it was opened, when it was declined and when it was joined. Added 2026-11-29 for the first-run build. Without it, an account that opened a link had nowhere to keep that invitation, so screen 2 had no list and "Opening the same link again brings it back" had nothing to bring back. One row per invite and account. Its three states are open (neither timestamp set), declined and joined. |

Tyler's decisions (2026-11-28):

- A person can be in more than one crew. This answers open question 13.
- The crew owner has admin powers: remove members, revoke invites and reset a week. Everyone else is equal.
- Friends join with an invite link that can expire and be revoked.

### The selfie and the account (added 2026-11-29)

The selfie and the time the photo step was done go on `users`, never on
`user_profiles`. `user_profiles` is private to the person (X-7), and the selfie
is the one thing about an account that other people do see.

What other people may read about an account is exactly three things: the first
name, the initial of the last name and the selfie (SPEC 7.2). Not the full last
name, not the email, not the time zone, not the time Health was asked, and not
one of the profile answers. In the first-run build that is not a convention the
app follows. `public.users` is readable only on your own row, and the three
visible fields come from one database function, `public.crew_faces`, so no query
path to the rest exists.

The email is not a column of `users`. Supabase Auth keeps it in `auth.users`,
which the app's API does not reach.

## Step 2: games

| Entity | Why it exists |
|---|---|
| `games` | One competition period of one crew, with the start and end chosen when the game is set up, and `created_by_user_id` for the person who set it up. When `repeats` is true, the next game starts when this one ends and runs the same number of local days, and points to it through `previous_game_id`. `voided` is the owner's week reset and a game cancelled before it started (risks: "a way back"). Nothing is deleted, so past games stay as history (job 5.6). |
| `game_participants` | Who plays in a game, and the frozen result per person: `final_points`, `final_rank` and `outcome`. One row per person, instead of a `winner_id` on the game, so shared titles fit. |

Tyler's decisions (2026-11-28):

- The game length is set during game setup: you start a game, invite friends and choose the start and end dates. This answers open question 7. It changes the docs: a "round" is a game of any length, not a fixed week.
- Games run back to back: each game is one period with one result. When it ends, the next one starts with the same settings until someone stops it.
- No grace period. When the game ends, it ends. Data that is not in by the end time does not count. Tyler: "There's a beauty to getting your data in on time."
- A challenge still open at the end closes at the end time. Without a majority to remove the points, the task keeps them, and the result is final right away.
- Ties share the title. Joint winners split the pot, and joint losers each pay. This answers open question 8.

## Step 3: constants

| Entity | Why it exists |
|---|---|
| `user_profiles` | The inputs the PubMed synthesis needs from a person: body weight, birth year (age), sex and goal (open question 5). One row per user. Private to the person, crew-mates included (X-7). `goal` allows `maintain`, which the first-run flow does not offer: it asks for `cut` or `bulk` only. |
| `data_sources` | Which plug-in feeds each person's metric. Scoring reads `daily_metrics`, never the provider, so a person can swap a food app without changing the rules (PRD §6.4, principle 10). |
| `daily_metrics` | One daily total per person, metric and local day. Private to the owner (PRD §6.3). A missing row means "no data", never zero (principle 9). |
| `target_rules` | The PubMed synthesis as versioned rules: a formula from profile inputs to a target, a safe min and max, the evidence and citations, and Tyler's approval (principle 7, risk T2). Since 2026-11-30 it also carries the age band, the period the evidence measures, the range it gives, how strong it is and whether it is a sample. See "Contract for evidence-based targets" below. |
| `target_rule_citations` | One row per study behind a rule: its PMID or link, first author, year, title, study type, sample size, outcome and its finding in one line. Added 2026-11-30, because a PubMed target that cannot be checked is common wisdom with a number on it. |
| `game_targets` | Each person's target and safe limits per constant, copied from the rule and frozen when the game starts. |
| `baselines` | A person's own past from Apple Health history, so they can beat it from day one (scoring.md). It has either a `scoring_item_id` or a `task_category_id`, so task categories can have baselines too (step 4). |

Tyler's decisions (2026-11-28):

- Only daily totals go to the server. Detailed Apple Health samples stay on the phone.
- Targets are frozen when a game starts. A change to weight or goal counts from the next game.
- Every target has a safe floor and ceiling from the evidence. Going past them does not earn the constant. This answers open question 6.
- The app may store body weight, age (as birth year), sex and goal.

In step 4, the fixed steps / sleep / food list became the `scoring_items` table. Every `metric` column in step 3 is now a `scoring_item_id`.

### Contract for evidence-based targets (2026-11-30)

`supabase/migrations/20261130140000_target_evidence.sql` adds what the PubMed synthesis needs to say and nothing else. It loads no numbers. **Which metrics are in the first release, and what each target is, is Tyler's decision in the research write-up** (risk T2). The migration is the shape those answers go into.

| Column or table | What it holds |
|---|---|
| `target_rules.age_min` | The first age the rule's evidence covers, in whole years at game start. Not null, default 18. A row that says nothing means adults. |
| `target_rules.age_max` | The last age it covers. Null is no upper bound, which is what most evidence gives. A real null, never 120 as a magic number. |
| `target_rules.period` | `day` or `week`, the period the evidence itself measures. Exercise frequency is weekly in the meta-analyses, so a rule can say so instead of a weekly number being read as a day's. |
| `target_rules.evidence_strength` | `strong`, `moderate` or `weak`, the research template's three words. Null is "nobody has said yet", which is every sample row. |
| `target_rules.range_low`, `range_high` | The range the evidence gives, in the item's unit, kept apart from the scoring band. Nothing scores off them. They are what shows that 7.3 h was picked out of 7 to 9 and not invented. |
| `target_rules.status` | `sample`, `approved` or `retired`. Default `sample`, so a row is never approved by leaving a column out. A rule is retired, never deleted, because `game_targets.target_rule_id` points at it. |
| `target_rules.evidence` | Unchanged. One line a person can read. |
| `target_rules.citations` | **Superseded** by `target_rule_citations`. Left in place for version 1's sample rows. |
| unique key | Now `(scoring_version, scoring_item_id, sex, goal, age_min)`. The old four-column key is dropped. Bands partition the ages, so two bands starting at the same age are one band. |
| new checks | The age band is ordered, the evidence range is ordered, and a row with status `approved` has an `approved_at`. |
| `target_rule_citations` | One row per study behind a rule, deleted with it. `pmid` (digits, as text), `url`, `first_author`, `year`, `title`, `study_type` (`meta_analysis`, `systematic_review`, `rct`, `cohort`, `cross_sectional`, `guideline`, `other`), `sample_size` (null when the paper does not say, never 0), `outcome`, `finding` in one line, `numbers_from` (`abstract` or `full_text`), `sort_order`. Unique per rule and PMID, and per rule and URL for a source with no PMID. A row has to carry a PMID or a URL, so somebody can check it. |
| `scoring_items.unit` | Nine units instead of four: `minutes`, `steps`, `metres`, `kcal`, `ml`, `grams`, `sessions`, `hours`, `servings`. The five new ones are what water, protein, exercise frequency and food in servings would be measured in. No new scoring item is added. |

Both target tables are closed to the app, as `target_rules` already was. Row rules are on with no policy and the app holds no privilege. The owner script and the load migration write them with the service key.

#### Approved numbers go in as scoring version 2

The approved rules are inserted as a **new** `scoring_version` (2), not as an update of version 1's rows. The load task copies `scoring_settings`, `multiplier_steps`, `scoring_items`, `health_workout_types`, `rubrics` and `rubric_levels` from 1 into 2, and inserts the approved rules under 2 with status `approved`. It leaves the default for new games (`games.scoring_version`) at 1; see "The approved targets as loaded" below for when it moves to 2.

Two reasons, both about what an edit in place would break:

1. A game pins `scoring_version`, and `start_game()` re-reads `target_rules` for every game that starts later. Editing version 1's rows would hand the real targets to a crew who set their game up against the samples.
2. `game_targets.target_rule_id` points at the rule a frozen target came from. Editing that rule rewrites what the sample-era game history says its own rules were.

The frozen targets of a game that is already running are safe either way. The rules behind them are not.

#### The approved targets as loaded (2026-11-30)

`20261130150000_approved_targets.sql` loads the write-up's section "Approved targets" ([Baseline Targets](https://claude.ai/artifact/G6UoNx7JShQGkSZFqYmz9Z)) as scoring version 2. Version 2's rules are not samples: each is status `approved`, `approved_at` 2026-11-30 09:38:03 UTC (Tyler's delegated OK in the intake thread), with its evidence strength, the range the evidence gives, and its PubMed studies in `target_rule_citations`. Version 1's rows are untouched and stay `sample`.

- 15 daily rules: sleep, walk, rest (one each), eat (sex × goal, plus three sex `any` rows with the female numbers) and drink (per sex, plus `any`). The write-up's protein rules (R12 to R14) are not loaded: Tyler dropped Protein on 1 Dec 2026 to keep food on calories only. All are `age_min` 18, `age_max` null, `period` `day`: option 1 above.
- Items: Gym is labelled Strength and counts strength workouts only; Run is not in version 2; Drinks (ml, 4 / 1 / 0 points) is new; there is no Protein item. Strength has no rule yet, so it freezes no target and scores nothing.
- The weekly rules (Strength 60 min, Cardio 150 or 300 min) are not loaded. They wait for a scorer that reads `period`.
- `start_game()` now skips a rule with any per-kg part for a profile with no weight. Before, version 2's eat rules would have frozen their base alone.
- New games still default to version 1. The default moves to 2 once the phone reads water and `copy.ts` has a line for Drinks; until then every version 2 player would miss Drinks every day.

#### What `start_game()` does not yet do

The contract migration (`20261130140000_target_evidence.sql`) left `start_game()` unchanged. `20261130150000_approved_targets.sql` changes one thing: a rule with a per-kg part gives no target to a profile with no weight. `20261203130000_game_setup_rules.sql` splits its body into two helpers and changes nothing about how a rule is picked. None of them teaches it age or period. It picks a person's rule by sex and goal only, orders by how specific those two are, and takes the first row. It reads neither `age_min` nor `period`. So:

- A second age band for the same version, item, sex and goal is legal in the table but invisible to the scorer. It would pick whichever row sorted first, which is by `id`, which is arbitrary. A 25-year-old could be given the 65-and-over target.
- A rule with period `week` would be scored as if its number were a day's. "3 sessions a week" would be read as 3 sessions a day.

Until a behaviour task teaches `start_game()` the age bands and maps a weekly period onto days, the load has two options and no third. Write at most one age band per (version, item, sex, goal), with `period` `day` everywhere, so the age columns only record what the evidence covers. Or ship the `start_game()` change in the same pull request as the load. A check constraint cannot hold this, because a check cannot see the other rows of the table, and the point of the new unique key is that more than one band becomes legal once the scorer can read them.

## Step 4: scoring

| Entity | Why it exists |
|---|---|
| `scoring_items` | The fixed list of things that score, the same for everyone. Each item is a **non-negotiable** (sleep, gym, run, walk, eat, rest) or a **nice-to-have** (side project, overtime). Each has `max_points` and a `miss_penalty`. `measured_by` says whether a data source or the person reports it. Versioned. |
| `rubrics`, `rubric_levels` | The fixed options Jev picks from, each worth set points (open question 2). Versioned, so the rubric can change without changing old scores. |
| `task_categories` | Jev classifies each task into a category (gym, coding, …), so a baseline compares like with like. |
| `tasks` | Anything the person logs: quantitative (target versus actual) or qualitative. `status` keeps a Jev null as `scoring_failed`, never zero (principle 9). `struck` means a challenge took the points. |
| `jev_results` | The Jev cache. One row per unique input. See "No drift" below. |
| `jev_attempts` | One row per call to Jev, including retries and nulls. Gives the null rate (A9, risk T3). |
| `scored_items` | The parent of every set of points: one row per logged task (`task_id`) or per non-negotiable day (`local_date`), never both. Unique per task, and unique per (game, user, item, day). A challenge targets this row, and `struck_at` here strikes every point under it. |
| `score_entries` | The points ledger. The board is the sum of a person's rows in a game whose parent is not struck. Each row hangs off a `scored_item` and has one factor (`base`, `consistency`, `baseline`, `miss_penalty`) and a `reason`. Penalty rows have negative points. Nothing is deleted. |

### No drift: the same input always gets the same score

Tyler: "6h of 8h sleep, Jev last time gave it a 7 … if 2 numbers are the same and there's drift users will complain."

1. **Normalize the input.** Before Jev sees it, the input is rounded to a fixed grid (for example, sleep to 15 minutes, steps to 100) and written as canonical JSON. 6 h 02 min and 6 h 04 min are the same input.
2. **Fingerprint it.** `fingerprint` = hash of (purpose, scoring item, normalized input, rubric version, Jev model version). It is unique in `jev_results`.
3. **Cache first.** Before calling Jev, look up the fingerprint. On a hit, reuse the stored answer. Jev is called once per unique input, ever.
4. **Pin versions per game.** `games.scoring_version` and `games.jev_model_version` are set when the game starts. Everyone in a game is scored by the same rubric and model, even if a newer one ships mid-game.
5. **Never rescore a final game.** Results stay as they were. A new rubric or model starts with the next game.

So two people with the same input in the same game always get the same points, and rescoring a game gives the same answer from the cache.

Tyler's decisions (2026-11-28):

- **Two buckets:** non-negotiables (sleep, gym, run, walk, eat, rest) and nice-to-haves (side project, overtime, coding after work). Nice-to-haves are scored by Jev, up to a max.
- **Score all, then subtract.** Points for what you did, minus a penalty for each missed non-negotiable. This overrides the recommendation (score each item and add, with no penalty), and it changes the [Decided] rule "missing a constant earns nothing".
- **Partial points for non-negotiables**, for how close you got, scored through Jev with the no-drift design above. The engineering design is delegated to the Engineering Lead.
- **The item list and max points are fixed for everyone.** They are not set per game.
- **Rest means downtime with no screens.** The person logs it.
- **A challenge strikes the whole thing, bonuses included** (2026-11-28, after review). Points hang off a parent `scored_items` row. Striking it removes the base, streak and baseline points together. A strike also rescores later days of that item in the game, because a streak built on a struck day must break. The Jev cache keeps everything else the same.
- **Jev classifies the task category.**
- **Jev may see task text and proof.** This answers open question 11. Because non-negotiables get partial points through Jev, the normalized daily totals (for example, 6 h of sleep) also go to Jev. This changes the open-question 11 assumption that health data never goes to Jev.

### The multiplier (2026-11-30)

Tyler approved Home option C, round 3 ("approve + build"). This answers the consistency half of open question 2.

| Entity | Why it exists |
|---|---|
| `multiplier_steps` | The streak steps as data: how many days in a row earn which multiplier. One set per scoring version, pinned per game by `games.scoring_version`. The values are samples until Tyler sets them (2 days ×1.25, 4 days ×1.5, 7 days ×2). |
| `scoring_settings` | One row per scoring version for the rules that are not per item, starting with `data_deadline_hours`: how many hours after a day ends, in the person's local time, its Health data must be in (sample: 12, so noon the next day). Samples until Tyler sets them. Step 5 adds the length of each challenge stage (sample 24 h each) and the data request answer window (sample 24 h). Step 6 adds the pot choice window (assumption: until the end of the game's first day). |

`scoring_items` gains two settings, all data:

- `absent_means`: what a day with no daily total means for the item: `no_data` (sleep, walk, eat) or `nothing_done` (gym, run, and the items a person logs).
- `final_when`: when a day's points stop being "so far": `on_data` (sleep, gym, run) or `day_end` (walk, eat, rest, side project, overtime).

Tyler's decisions (2026-11-30):

- **A streak multiplies the score.** It is not a flat bonus.
- **A streak multiplies only its own item's points**: sleep on sleep, gym on gym, side project on side project.
- **A day off ends the streak**, for every item: no days off allowed, no exceptions per item, no weekend rule. Tyler: "We'd be getting too granular if we did this for everything. A day off ends the multiplier."
- **No data on time takes points off and ends the streak.** Tyler: "There should be penalty for not surfacing data on time."

Rules (Product Lead, home spec, 2026-11-30; Tyler can change them):

- A non-negotiable day is **on target** when it reaches the person's target and stays inside the safe limits. A nice-to-have day is on target when at least one task of that item scored more than 0 and was not struck.
- The **streak** on a day is the number of on-target days in a row for that item, up to and including that day, inside one game. Any day that is not on target ends it.
- A **miss** is a closed non-negotiable day that is not on target. It keeps its partial points, takes the miss penalty and ends the streak. A gym or run day with no workout is a miss. A nice-to-have day with no on-target task ends its streak and takes no penalty.
- **The data deadline:** a day's Health data (sleep, walk, gym, run, eat) counts if it is in by `data_deadline_hours` after the day ends, in the person's local time, or by the game end if that comes first (step 2). Rest, side project and overtime close at the end of the day, because a task counts for the day it is logged.
- The **multiplier** on a day is the highest step the streak has reached, or ×1. A task gets its item's multiplier on the day it was logged.
- **The sum:** base × multiplier, rounded to the nearest whole point (halves round up), then plus the baseline bonus, then minus the miss penalty. The baseline bonus and the penalty are not multiplied.
- **The ledger:** no new factor. The `consistency` row holds the extra points the multiplier gave, rounded (base × multiplier) − base, with a reason such as "4 nights in a row". There is no consistency row at ×1. The reason is the label on the left of the line; the multiplier is the row's own value on the right (frame J5.2 and J5.4), so it is not in the reason as well.
- **Missing data:** a sleep, walk or eat day with no daily total at its deadline earns no base points, takes the item's `miss_penalty`, and ends the streak. It has only a `miss_penalty` row, never a zero `base` row, and is shown as "No data" with the penalty. Before the deadline it is shown as "No data" with no points.
- **Late data:** data that arrives before the deadline scores the day, and the later days of that item are rescored. Data that arrives after the deadline changes nothing.
- **Outside the safe range nothing is earned**, the baseline bonus included: fifteen hours in bed beats your usual and is still not a night that scores (2026-11-30, QA round 1).
- **A struck day** ends the streak, and the later days of that item are rescored (2026-11-28).
- **No carry-over:** every streak starts at zero when a game starts, because targets are frozen per game.
- **Who sees it:** every player sees each item's points, multiplier and days in a row. Only the owner reads `score_entries.reason`, because a reason can hold a raw number ("7 h 40 of 8 h").

### Days, time zones and the end of a game (2026-11-30)

From QA round 1 on the home build. Both findings were one shape: a day
boundary that followed something somebody could still change.

**One time zone per player per game, pinned.** `game_participants.time_zone`
is the zone that player's days of that game are counted in. It is written
once, when they join the game, from the zone their phone saved at sign-in,
and it is never read from `users.timezone` again. The app may write that
column, so a deadline measured against it is a deadline a member can move:
miss Tuesday, set the zone twelve hours west, and Tuesday's data is "in
time" again, the penalty goes and the streak is back. The same switch dates
a task to yesterday, and an honest traveller gets the reverse, with on-time
days turning into "No data" on a later rescore.

- A game's dates and deadlines are read in the pinned zone, never the live
  one. No scoring path reads `users.timezone`; the one function that did is
  gone.
- The app is sent the same zone (`scoring_config.time_zone`, and
  `game_board.game.time_zone`), and reads its own "today" from it instead of
  from the device. The phone and the server cannot disagree about which day
  a value belongs to.
- A zone the server does not know, or an account with none, falls back to
  the crew's zone for that game rather than to UTC.
- Changing `users.timezone` counts from the next game, like a change to
  weight or goal.

**One time zone per game, chosen at setup.** `games.time_zone` is the crew's
zone for that game, and `games.first_day` / `last_day` are read off
`starts_at` and `ends_at` in it. There is no fallback: `start_game` answers
`no_time_zone` and writes no dates, and a game with no dates has no days, so
nothing of it scores. Reading those instants in UTC instead gave an
all-Sydney crew a game that started a day early and a mixed crew an extra
last day, and nothing said so.

**A closed day never reopens, and an ended game is never rescored** (SC-14,
E-1). `scored_items.closed_at` is only ever set, never cleared. Once a game
has ended, no path writes a day of it that already closed: the engine
refuses, `set_baseline` refuses outright, and a strike takes its own points
and rescores nothing. What still happens after the end is the one close a
day whose deadline was the game end is owed, because its penalty belongs to
the final board. A day struck before its deadline is marked closed at that
deadline too, so the close settles instead of reporting it as due for ever.

**When a Health day happened is not when it arrived.**
`daily_metrics.reported_at` is the arrival, which the deadline is measured
against, and it moves only when the value does. `daily_metrics.measured_at`
is when the thing happened, which is what a screen says ("5.2 km this
morning"). The phone sends it for a workout, where Health has a sample end;
a day of steps accumulates and has no such moment.

### Settings added in the home build (2026-11-30)

Still the same rule: a sample is a row, never a literal.

| Setting | Why it exists |
|---|---|
| `scoring_settings.night_starts_at_hour` | Where the phone cuts one night from the next when it reads Health. A night belongs to the morning it ends on. Sample: 18, Apple's own cut. |
| `health_workout_types` | Which Apple Health workouts count as which item, as `HKWorkoutActivityType` raw values. Samples: strength, functional strength, HIIT and cross training for gym, running for run. This is DM open question 6 held as data. |
| `scoring_items.shows_time` | Whether a row says when the thing happened ("From Health, this morning") instead of measuring itself against the target. True for the workouts, which happen at a moment. |
| `tasks.request_id` | The phone's own name for one press of "Log it", so a press that saved and then timed out logs one task and not two. |

## Step 5: proof, challenges, votes and data requests

| Entity | Why it exists |
|---|---|
| `task_proofs` | A photo, screenshot or link attached to a task (scoring.md, honesty layer 2). Private by default. Visible to the crew while the task has a challenge in its proof or voting stage, or to a requester after the owner reveals it. |
| `challenges` | A player challenges one `scored_item` of another player: a task or a whole non-negotiable day. It moves through three stages: `asking` (the crew votes on whether to challenge), `proof` (the challenged person may send proof) and `voting` (the crew votes keep or strike), then `closed` with an outcome: `not_challenged`, `kept` or `struck`. Each stage has its own end time: the earlier of the stage's start plus its length and the game end. One challenge per scored item per game. |
| `challenge_votes` | One vote per eligible player per stage: yes or no in `asking`, keep or strike in `voting`. The challenged person cannot vote. The player who asked counts as a yes in `asking`. |
| `challenge_proofs` | What the challenged person sends in the `proof` stage: a photo, a text, or both. It hangs off the challenge, so a Health day (a run) can carry proof, not only a task. Private bucket. |
| `data_requests` | "Tyler requests John's sleep for the week" (PRD §6.3). It names one owner, one thing (a `scoring_item_id`, or a task's proof) and one period. The owner reveals or declines. Once it is `revealed`, it stays open to the requester for good. |

Tyler's decisions (2026-11-28):

- Friends can challenge tasks **and** non-negotiable days (for example, steps from a shaken phone). A challenge shows the daily total to the crew.
- **A challenge has three steps** (Tyler, 2026-11-30, Home round 2; this replaces the single keep-or-strike vote of 2026-11-28): the crew votes on whether to challenge, the challenged person gets time to show proof (a photo or a written text; either is enough), then the crew votes keep or strike on the evidence.
- **The vote to challenge passes when more players say yes than no** among the votes cast. The challenged person does not vote; the player who asked counts as a yes. A tie fails, and the points stay.
- **No proof:** when the proof stage ends without proof, the crew votes without it. Sending proof ends the proof stage at once.
- **The vote on the evidence:** strike wins only with more strike votes than keep votes among the votes cast. A tie or no votes keeps the points. A strike removes base, streak and baseline together (step 4).
- **What the crew sees:** from the proof stage until the challenge closes, every player sees the challenged day's total (or the task's words and its proof) and the challenge proof. Then they are private again. During the vote to challenge, only the points show.
- A stage closes when every eligible player has voted, or at its end time. At the game end an open challenge closes at once: in the first two stages the points stay; in the voting stage the votes cast decide (step 2).
- Votes are not shown by name. Players see how many have voted, and the count when the vote closes.
- **A reveal is a one-way switch.** When the owner approves, the data is open to the requester for good: no token, no expiry, no record of each view. This drops the `access_grants` and `data_access_log` tables, and overrides A8 (the token ends after the period) and job 7.5 (the owner sees who looked and when). A reveal should get its own UI moment; this is for the Design Lead.
- A declined data request changes no points, but the crew can see that it was declined. They can still challenge. This answers open question 10.

## Step 6: stakes

| Entity | Why it exists |
|---|---|
| `games.buy_in_amount`, `games.currency` | One buy-in per game, set at game setup and frozen for the game. It can be zero. |
| `game_participants.in_pot` | Each player opts in or out of the pot. A player who is out still plays for bragging rights. |
| `debts` | Who owes whom when a game ends. The payer marks it paid (`marked_paid_at`), and the person paid confirms it (`confirmed_at`, job 5.5). The app never holds or moves money (principle 12). |

The winner's title has no table. It comes from `game_participants.outcome` of the crew's last final game.

Tyler's decisions (2026-11-28):

- Everyone in the pot pays in, and the winner takes the pot. Joint winners split it. This answers open question 9.
- The game creator sets the buy-in at setup, and each player opts in or out.

### What the home build added, and where (2026-11-30, slice 2)

Three facts of step 2 and step 6 are built as rows of their own rather than as
columns of `game_participants`, because they are written at a different moment
and read by different screens. `game_participants` stays what `start_game`
writes: who plays, from when, and in which zone.

| Entity | Why it exists |
|---|---|
| `game_results` | The frozen result per player: `final_points`, `place`, `outcome` (`winner`, `loser`, `neither`) and `seen_at`. Written once by the server at the first close after the game's end time, from the ledger sums as they stood (E-1). `seen_at` is what makes the result screen open once per player (J4.1). `games.results_frozen_at` says the game has been settled, and is only ever set. |
| `pot_choices` | Each player's own choice for one game, with the time they chose. No row is "has not chosen", which is out of the pot once the window closes, so there is no default to mistake for a choice (N-1). |
| `pot_choice_views` | Who has been shown the pot choice for a game, so J4.3 opens itself on the first open and not again. A row of its own rather than a time on `pot_choices`, because the screen is shown before there is a choice to hang it off, and a `pot_choices` row written to record a screen would be a choice nobody made. |
| `debts` | As step 6 says, with the amount in whole cents and the currency copied from the game, because the pot is split to the cent and a split of a float does not add back up. |

`games` also gains `buy_in_cents`, `currency`, `repeats`, `previous_game_id`
and `results_frozen_at`. The buy-in is money, so it is cents and not a
decimal. `public.set_up_game()` writes it once, when the game is created; no
path changes it after that, and the app has no direct write to `games` at all
(game setup, below). `repeats` and
`previous_game_id` are step 2's "games run back to back": at the end time the
next game exists, with the same buy-in and the same number of local days, and
its targets are frozen from each player's profile as it stands then, which is
how a change to a goal or a weight counts from the next game (Y-1).

The challenge stage lengths, the data request answer window and the pot choice
window are columns of `scoring_settings`, pinned per game by
`games.scoring_version` like every other sample.

### Game setup (2026-12-03)

This lets the app make a crew, an invite and a game with no service key. The
rules are in `~/scratch/game-setup/SPEC.md`; the screens and their testIDs are
in [`game-setup.md`](game-setup.md). The contract is
`supabase/migrations/20261203120000_game_setup.sql` and the rules behind it are
`supabase/migrations/20261203130000_game_setup_rules.sql`.

What changes in the tables:

| Change | Why |
|---|---|
| `games.created_by_user_id` | Who set the game up. Null for a game a script or the repeat made, which have no person behind them. `cancel_game` needs it: only the creator or the crew's owner may cancel (SPEC 3a). |
| No index for "one working link" | C-3 is a rule, and live data may hold several live invites of one crew, so a unique index would refuse to apply. The functions hold it instead: `create_crew` makes one link, and `replace_crew_invite` revokes every live link of the crew and makes one new one. Both run under the crew lock. |
| No column for "one game at a time" | G-1 is a check across rows, which this model keeps as an app rule. `set_up_game` enforces it under a `for update` lock on the crew row, the way `join_crew` enforces "at most 8 members". A `games` row with no `first_day` has never been set up and does not count as a game, so it must not block setup. |

`games.voided_at` now means two things: the owner's week reset, and a game
cancelled before it started (G-8). A cancelled game is not in past games.

The six functions the app calls. All are `security definer`, `set search_path
= ''`, closed to every role, then granted to `authenticated` only. Each name is
also in `APP_CALLABLE` in `tests/integration/scoring-access.test.ts`.

| Function | Arguments | Returns | Refusals (SPEC 6) | May call |
|---|---|---|---|---|
| `create_crew` | `p_name text, p_birth_year int, p_sex text, p_weight_kg numeric, p_goal text` | `table (status text, crew_id uuid, invite_code text)` | `already_in_crew` (C-5, or the same tap twice: `crew_id` is the crew they are in, and Home opens on it), `invalid_name` | any signed-in person |
| `set_up_game` | `p_crew_id uuid, p_first_day date, p_last_day date, p_buy_in_cents int, p_currency text, p_repeats boolean, p_time_zone text` | `table (status text, game_id uuid)` | `not_member`, `game_exists` (G-1; `game_id` is the game that won), `start_passed` (G-3), `invalid_dates` (G-2, G-4), `invalid_buy_in` (G-5), `unknown_time_zone` | any member |
| `cancel_game` | `p_game_id uuid` | `text` | `not_found` (no such game, or the caller is not in its crew), `not_allowed` (a member who is neither the creator nor the owner), `already_started` | the creator or the crew's owner |
| `set_game_repeats` | `p_game_id uuid, p_repeats boolean` | `text` | `not_found`, `game_over` | any member |
| `replace_crew_invite` | `p_crew_id uuid` | `table (status text, code text)` | `not_found`, `not_allowed` | the crew's owner (C-4) |
| `setup_view` | `p_crew_id uuid` | `jsonb` | none; a non-member gets `crew` null and every flag false | any signed-in person |

#### How each rule is held

**Setup.** `set_up_game` checks the membership, locks the crew row, then runs
`close_due_days` for each game of the crew that has ended and has no
`results_frozen_at`. That is how a repeating game's successor exists before the
G-1 check, instead of a second game being written beside it. Then G-1, then the
zone, the dates, the start date and the buy-in. A null is a refusal and never a
default. The dates are the facts the game keeps: `starts_at` is midnight of the
first day and `ends_at` is midnight after the last, both in the game's zone. A
null currency is `USD`, and a currency that is not three letters is
`invalid_buy_in`, because an amount and its currency are one input. Last it
calls `start_game()`, so the days, the players and the targets exist from the
moment of setup and the start date is what starts the game (SPEC 3e). An answer
other than `ok` raises, so a game this server cannot run saves nothing.

**Who plays.** `join_crew` adds the person who joins to the crew's one live
game, as a player with targets (W-1, SPEC 9.6). It adds that one person and
does not re-run `start_game`, which would also fill in a target another player
is missing in the middle of a game. A friend who joins before the start plays
from the first day; one who joins a running game scores from their join day.

**The targets.** They freeze at the start, not at setup (W-3, SPEC 9.7). A
trigger on `user_profiles` recomputes that person's targets for the games of
theirs that have not started yet, and never touches a running game. So the last
write before `starts_at` is the one that stands, with no clock job that could
miss a midnight. It deletes the old rows and freezes again rather than updating
them, because a change can take a target away: a profile that loses its weight
loses every target that needs one.

**The repeat.** The next game runs the same number of local days when the game
it repeats ends on a day boundary in its own zone, which is every game
`set_up_game` writes (SPEC 9.8). Counted in hours, as it was, a clock change
inside the next game's window moved its end off midnight and gave one local day
to two games. A game whose end was moved by hand keeps the old arithmetic.
`finish_due_games` also makes no successor when the crew already has a live
game, which is G-1 from the other side.

**`start_game`.** Unchanged in signature, answer, grant and behaviour, and
still `service_role` only, which is why the app never needs execute on it. Its
body is now two internal helpers, `add_players` and `freeze_targets`, each of
which can run for one person: that is what the late joiner and the trigger
call. They are granted to nobody, as is `crew_live_game`, the one definition of
"the crew's game that is upcoming or running, set up, and not cancelled".

`setup_view` is the one reader both Home and the crew screen use for what
`game_board` does not already give them: the invite code, the buy-in, the
currency, the repeat flag and what this caller is allowed to do. Its shape is
`SetupView` in `src/lib/game-setup.ts`. It is `stable`, so it closes nothing
itself; `game_board`, which Home calls beside it, is the read that runs the
close.

Two answers differ from the contract's comments:

1. `set_game_repeats` answers `not_found`, not `not_allowed`, to a caller who
   is not in the game's crew, so a game in somebody else's crew cannot be told
   from one that does not exist (B-1). Nothing answers its `not_allowed`.
   `cancel_game` answers `not_found` to an outsider for the same reason, and
   keeps `not_allowed` for the member who is neither the creator nor the owner.
2. A `set_up_game` with no `p_repeats` is taken as on, because the repeat is on
   when setup opens (G-6). A `set_game_repeats` with no position raises: there
   is no default for turning a switch to nothing.

One thing this section still does **not** decide: the buy-in the setup rows
open on ($0 or $10) is with Tyler. There is no default in the database, in
`src/` or here. The screen always sends an amount.

## Step 7: sign-in

Added after the walkthrough, when Tyler asked where the login tables were.

| Entity | Why it exists |
|---|---|
| `user_identities` | Links a user to a sign-in provider. `provider` + `provider_subject` (Apple's stable user ID) is unique. Apple can hide the real email behind a relay address, so `is_private_relay_email` records that. |
| `sessions` | One row per signed-in device, with a hashed refresh token. Revoking a session signs a lost phone out. |
| `devices` | Each phone and its push token, so the app can notify the crew when a challenge or data request opens (jobs 4.5 and 7.2). |

Tyler's decisions (2026-11-28):

- Sign in with Apple only. The `provider` enum can take more providers later without a schema change.
- If the backend we pick has built-in auth (for example, Supabase or Firebase), it owns identities and sessions, and only `users` and `devices` stay ours. The backend is still open.

## Changes to the product docs

Tyler's answers in this walkthrough change some product docs. The Product Lead should update them:

1. **Weekly rounds become games of any length** (scoring.md "When someone wins", jobs 1 and 5). Each game's start and end are set at setup, and games can repeat back to back.
2. **No grace period**: data and challenges count only until the game ends (risk F2, open question 7).
3. **Missing a constant earns nothing → partial points plus a miss penalty** (scoring.md "Constants", principle "no penalty"). The constants are now the non-negotiables (sleep, gym, run, walk, eat, rest), fixed for everyone.
4. **Health data goes to Jev**, as normalized daily totals for partial points. Proof also goes to Jev (open question 11).
5. **Rest** is a new non-negotiable, logged by the person as downtime with no screens.

## Open questions

These are not decided. The schema can hold any answer, because each one is stored as data, not structure.

1. **Point values**: the `max_points` and `miss_penalty` of each scoring item, and the points of each rubric level (open questions 1 and 2).
2. **Consistency and baseline bonuses**: consistency is answered (2026-11-30): a streak multiplies its own item's points; see "The multiplier" in step 4. The steps are samples. The baseline bonus is still open: the build adds a flat bonus on a day that beats "your usual", outside the multiplier, as a sample (open question 3).
3. **Input normalization grid** for the Jev cache: how coarsely to round each item (for example, 15 minutes of sleep). The rounding should be small enough to stay fair and coarse enough to stop drift.
4. **PubMed target formulas** for each non-negotiable, including gym, run and rest (risk T2).
5. **How rest is proven**: Apple's Screen Time data is not in HealthKit. For now, rest is self-reported with proof and can be challenged.
6. **Gym and run data source**: assumed to be Apple Health workouts. Confirm the workout types that count. They are rows in `health_workout_types` (one per workout, per scoring version), so confirming them is a data change and not a code change.
7. ~~**Database product and backend**~~: **decided 2026-11-29. Supabase, with the app talking to it directly and no API server of our own** (Tyler; SPEC section 7). Postgres, Auth with Sign in with Apple, and Storage for the selfies and later for proof. Every rule is a row rule or a database function, because the app holds only the public key and the repo is public. The first-run build is in `supabase/migrations/20261129120000_first_run.sql` and the scoring build of Home slice 1 in `supabase/migrations/20261130120000_home_scoring.sql`, with `supabase/README.md` beside them. It also adds a write log: one row per insert, update and delete on every table, because there is no API layer left to log writes (SPEC 7.3).
8. **A struck day**: does it count as a missed non-negotiable (miss penalty), or just zero?
9. **Schema review findings** (Fable 5.2 review, 2026-11-28) still to apply: unique constraints, ledger duplicate guard, versioned scoring items, a final-game lock, date-based game boundaries, enforcing the one-way reveal, privacy of `reason` / the Jev cache / food targets / proof storage, and locking tasks after scoring.
