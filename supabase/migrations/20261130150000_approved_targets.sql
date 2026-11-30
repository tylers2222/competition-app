-- ===========================================================================
-- Evidence-based targets: the approved rows, as scoring version 2.
--
-- Source: the research write-up's section "Approved targets"
-- (~/scratch/baselines/WRITEUP.md, published as the Artifact "Baseline
-- Targets", https://claude.ai/artifact/G6UoNx7JShQGkSZFqYmz9Z). Every number
-- below is copied from its table 4.1, every one-line `evidence` from 4.3,
-- every PMID from 4.4, and the item list from 4.5. Nothing is rounded, moved
-- or filled in here. The eat coefficients carry decimals because they are a
-- goal multiplier times the predicted-need equation (write-up 4.1); every
-- result rounds to 50 kcal.
--
-- Approval (risk T2, write-up D17). Tyler said on 30 Nov 2026, "You dont need
-- to confirm with me", relayed by the Head of Operations in the intake thread
-- (board message msg_9266a8e8-2446-4c7b-bc6e-4ce421b0bfb5_4, posted
-- 2026-11-30T09:38:03Z), with his OK to load the baseline targets. That
-- message is the approval, so its time is `approved_at` on every row.
-- `approved_by_user_id` stays null: a migration cannot know Tyler's users.id
-- on every database it runs on, and a guessed id is worse than none.
--
-- What it writes, on top of 20261130140000_target_evidence.sql:
--
--   * scoring_version 2: its settings, streak steps, items, Health workout
--     types and rubrics, copied from version 1 except where the write-up
--     changes them (4.5): Gym is labelled Strength and counts only the two
--     strength workouts (D11); Run is not carried over (D2); Protein and
--     Drinks are new.
--   * the 18 daily rules R1 to R18 (4.1), status 'approved', age 18 and
--     over with no upper bound (D4), period 'day'.
--   * their studies in public.target_rule_citations (4.4).
--   * start_game() gives no target from a rule that needs a weight to a
--     profile without one (D13, QA check 1).
--
-- What it does NOT write:
--
--   * The weekly rules R19 to R21 (Strength and Cardio, 4.2). start_game()
--     and the scorer read no period, so a weekly 60 min would be scored as a
--     daily 60 min (D3, contract option 1). Strength is in version 2 with no
--     rule, so it freezes no target and scores nothing (score_metric_day
--     returns early without a frozen target), and Cardio is not an item yet.
--   * Any change to version 1. Its rows keep status 'sample', and a game
--     pinned to it keeps its frozen targets (the contract: a new version, not
--     an update in place).
--   * The default for new games. games.scoring_version stays 1 until the
--     phone reads dietary protein and water from Health and copy.ts has a
--     line for both. A game on version 2 before that would give every player
--     a miss on Protein and Drinks every day. See section 7.
--
-- Safe to apply twice: every insert is `on conflict do nothing` on a unique
-- key, and the function is `create or replace`.
-- ===========================================================================

begin;


-- ---------------------------------------------------------------------------
-- 1. Version 2's settings and streak steps: the same as version 1
-- ---------------------------------------------------------------------------

-- Every column of version 1's row, including the challenge, data request and
-- pot settings 20261130130000_home_slice2.sql added without a default.
insert into public.scoring_settings (
  scoring_version, data_deadline_hours, night_starts_at_hour,
  challenge_asking_hours, challenge_proof_hours, challenge_voting_hours,
  data_request_hours, pot_window
)
select 2, s.data_deadline_hours, s.night_starts_at_hour,
       s.challenge_asking_hours, s.challenge_proof_hours, s.challenge_voting_hours,
       s.data_request_hours, s.pot_window
from public.scoring_settings s
where s.scoring_version = 1
on conflict (scoring_version) do nothing;

insert into public.multiplier_steps (scoring_version, days, multiplier)
select 2, m.days, m.multiplier
from public.multiplier_steps m
where m.scoring_version = 1
on conflict (scoring_version, days) do nothing;


-- ---------------------------------------------------------------------------
-- 2. Version 2's items (write-up 4.5)
-- ---------------------------------------------------------------------------

-- Carried over from version 1 with its own settings, in a new list order
-- that puts Protein and Drinks after Eat. Gym keeps its key, so the phone's
-- Health read and copy.ts still find it, and takes the label Strength (D11).
insert into public.scoring_items (
  scoring_version, key, name, bucket, measured_by, unit, rounding_step,
  max_points, miss_penalty, baseline_bonus, absent_means, final_when,
  loggable, day_word, shows_time, sort_order
)
select 2, i.key, coalesce(o.name, i.name), i.bucket, i.measured_by, i.unit, i.rounding_step,
       i.max_points, i.miss_penalty, i.baseline_bonus, i.absent_means, i.final_when,
       i.loggable, i.day_word, i.shows_time, o.sort_order
from public.scoring_items i
join (values
  ('sleep',        null::text, 1),
  ('walk',         null,       2),
  ('gym',          'Strength', 3),
  ('eat',          null,       4),
  ('rest',         null,       7),
  ('side_project', null,       8),
  ('overtime',     null,       9)
) as o(key, name, sort_order) on o.key = i.key
where i.scoring_version = 1
on conflict (scoring_version, key) do nothing;

-- The two new daily items. Unit, rounding step, how they are measured, what
-- an absent day means and when the day is final are the write-up's (4.5).
--
-- POINTS PENDING THE LEAD. max_points, miss_penalty and baseline_bonus are
-- not in the write-up ("the lead sets them", 4.5). The numbers below are the
-- load task's recommendation, asked on the board (write-up thread reply _8),
-- and follow the version 1 samples: Protein like Walk (6, 2), Drinks like
-- Rest (4, 1). No baseline bonus for either: points stop at the target, and
-- a bonus for beating "your usual" would reward eating or drinking more
-- than the target asks (D13, D14).
insert into public.scoring_items (
  scoring_version, key, name, bucket, measured_by, unit, rounding_step,
  max_points, miss_penalty, baseline_bonus, absent_means, final_when,
  loggable, day_word, shows_time, sort_order
) values
  (2, 'protein', 'Protein', 'non_negotiable', 'health', 'grams',   5, 6, 2, 0, 'no_data', 'day_end', false, 'days', false, 5),
  (2, 'drink',   'Drinks',  'non_negotiable', 'health', 'ml',    250, 4, 1, 0, 'no_data', 'day_end', false, 'days', false, 6)
on conflict (scoring_version, key) do nothing;

-- Strength counts traditional (50) and functional (20) strength training
-- only. HIIT and cross training count toward Cardio once it exists (D11).
insert into public.health_workout_types (scoring_version, scoring_item_id, activity_type, name)
select 2, i.id, w.activity_type, w.name
from public.scoring_items i
join (values
  ('gym', 50, 'Traditional strength training'),
  ('gym', 20, 'Functional strength training')
) as w(key, activity_type, name) on w.key = i.key
where i.scoring_version = 2
on conflict (scoring_version, scoring_item_id, activity_type) do nothing;

-- The nice-to-haves keep version 1's rubrics, level for level.
insert into public.rubrics (scoring_version, scoring_item_id, name)
select 2, i2.id, r1.name
from public.rubrics r1
join public.scoring_items i1 on i1.id = r1.scoring_item_id
join public.scoring_items i2 on i2.scoring_version = 2 and i2.key = i1.key
where r1.scoring_version = 1
on conflict (scoring_version, scoring_item_id) do nothing;

insert into public.rubric_levels (rubric_id, name, description, points, min_chars, sort_order)
select r2.id, l.name, l.description, l.points, l.min_chars, l.sort_order
from public.rubric_levels l
join public.rubrics r1 on r1.id = l.rubric_id and r1.scoring_version = 1
join public.scoring_items i1 on i1.id = r1.scoring_item_id
join public.scoring_items i2 on i2.scoring_version = 2 and i2.key = i1.key
join public.rubrics r2 on r2.scoring_version = 2 and r2.scoring_item_id = i2.id
on conflict (rubric_id, sort_order) do nothing;


-- ---------------------------------------------------------------------------
-- 3. The 18 approved daily rules (write-up 4.1 and 4.3)
-- ---------------------------------------------------------------------------

-- Copied column for column from table 4.1. "Empty" there is null here, or 0
-- for a per-kg column. R9 to R11 and R18 are the female numbers under sex
-- 'any', for a profile with no sex (D5). Age 18 and over, no upper bound, on
-- every row (D4): age_min and age_max take the contract's defaults.
insert into public.target_rules (
  scoring_version, scoring_item_id, sex, goal,
  target_base, target_per_kg, target_max_base, target_max_per_kg,
  safe_min_base, safe_min_per_kg, safe_max_base, safe_max_per_kg,
  round_to, range_low, range_high, evidence_strength, evidence,
  period, status, approved_at
)
select 2, i.id, r.sex, r.goal,
       r.target_base, r.target_per_kg, r.target_max_base, r.target_max_per_kg,
       r.safe_min_base, r.safe_min_per_kg, r.safe_max_base, r.safe_max_per_kg,
       r.round_to, r.range_low, r.range_high, r.strength, e.evidence,
       'day', 'approved', timestamptz '2026-11-30 09:38:03+00'
from public.scoring_items i
join (values
  -- row  item       sex       goal        target  /kg     band top /kg      floor   /kg     ceiling /kg    grid  range low/high  strength
  ('R1',  'sleep',   'any',    'any',       420,    0,      540,     0,       420,    0,      null,  0,      15,   420,  540,    'strong'),
  ('R2',  'walk',    'any',    'any',      8000,    0,     null,     0,      4000,    0,      null,  0,     100,  7000, 10000,    'moderate'),
  ('R3',  'eat',     'male',   'cut',      1360,   11.6,   1530,    13.05,   1275,   10.875, 2040,  17.4,   50,   null, null,    'moderate'),
  ('R4',  'eat',     'male',   'maintain', 1530,   13.05,  1870,    15.95,   1275,   10.875, 2040,  17.4,   50,   null, null,    'moderate'),
  ('R5',  'eat',     'male',   'bulk',     1785,   15.225, 1955,    16.675,  1275,   10.875, 2040,  17.4,   50,   null, null,    'moderate'),
  ('R6',  'eat',     'female', 'cut',      1080,   10.4,   1215,    11.7,    1012.5,  9.75,  1620,  15.6,   50,   null, null,    'moderate'),
  ('R7',  'eat',     'female', 'maintain', 1215,   11.7,   1485,    14.3,    1012.5,  9.75,  1620,  15.6,   50,   null, null,    'moderate'),
  ('R8',  'eat',     'female', 'bulk',     1417.5, 13.65,  1552.5,  14.95,   1012.5,  9.75,  1620,  15.6,   50,   null, null,    'moderate'),
  ('R9',  'eat',     'any',    'cut',      1080,   10.4,   1215,    11.7,    1012.5,  9.75,  1620,  15.6,   50,   null, null,    'moderate'),
  ('R10', 'eat',     'any',    'maintain', 1215,   11.7,   1485,    14.3,    1012.5,  9.75,  1620,  15.6,   50,   null, null,    'moderate'),
  ('R11', 'eat',     'any',    'bulk',     1417.5, 13.65,  1552.5,  14.95,   1012.5,  9.75,  1620,  15.6,   50,   null, null,    'moderate'),
  ('R12', 'protein', 'any',    'cut',         0,    1.8,   null,     0,       null,   0.8,   null,   3.0,    5,   null, null,    'moderate'),
  ('R13', 'protein', 'any',    'bulk',        0,    1.6,   null,     0,       null,   0.8,   null,   3.0,    5,   null, null,    'moderate'),
  ('R14', 'protein', 'any',    'maintain',    0,    1.2,   null,     0,       null,   0.8,   null,   3.0,    5,   null, null,    'moderate'),
  ('R15', 'rest',    'any',    'any',        30,    0,     null,     0,       null,   0,     null,   0,      5,    10,   30,    'weak'),
  ('R16', 'drink',   'female', 'any',      1500,    0,     null,     0,      1500,    0,     null,   0,    250,  1500, 2000,    'moderate'),
  ('R17', 'drink',   'male',   'any',      2000,    0,     null,     0,      1500,    0,     null,   0,    250,  2000, 3000,    'weak'),
  ('R18', 'drink',   'any',    'any',      1500,    0,     null,     0,      1500,    0,     null,   0,    250,  1500, 2000,    'moderate')
) as r(row_id, key, sex, goal, target_base, target_per_kg, target_max_base, target_max_per_kg,
       safe_min_base, safe_min_per_kg, safe_max_base, safe_max_per_kg, round_to,
       range_low, range_high, strength)
  on r.key = i.key
join (values
  ('sleep',   '7 h asleep is the lowest-risk point; healthy band 7 to 9 h (Yin 2017; Liu 2017; AASM/SRS 2015). Strong for 7 h, moderate for 9 h.'),
  ('walk',    'Benefit levels off at about 8,000 steps (range 7,000 to 10,000); under 4,000 is the high-risk group (Paluch 2022; Ding 2025; Saint-Maurice 2020). Moderate.'),
  ('eat',     'Band around predicted need from 6,497 doubly labelled water measurements (Bajunaid 2025); deficit and surplus sizes from trials in people who lift. Strong for need, weak for the exact edges.'),
  ('protein', 'Lean-mass gains level off at about 1.6 g/kg with training (Morton 2018); more in a deficit (Longland 2016); 0.8 g/kg covers 97.5% of adults (Rand 2003). Moderate.'),
  ('rest',    '30 min: the dose tested for a phone-free wind-down (He 2020) and the home practice in mindfulness courses (Parsons 2017); 10 min already helps (Fincham 2023). Weak.'),
  ('drink',   'EFSA intakes less the water in food; under about 1.5 L the body conserves water (Armstrong 2018). Moderate for 1.5 L, weak above it.')
) as e(key, evidence) on e.key = i.key
where i.scoring_version = 2
on conflict (scoring_version, scoring_item_id, sex, goal, age_min) do nothing;


-- ---------------------------------------------------------------------------
-- 4. The studies behind each rule (write-up 4.4)
-- ---------------------------------------------------------------------------

-- Every rule of an item gets that item's studies. First author, year and
-- title are PubMed's own (esummary, fetched 2026-11-30); study type, sample
-- size, outcome, finding and where the numbers came from are the research
-- file's evidence table row. Sample size is the people studied, and null
-- where the paper or the abstract gives no head count (a guideline, a review
-- of data sets, an abstract that names studies but not people).
insert into public.target_rule_citations (
  target_rule_id, pmid, url, first_author, year, title, study_type,
  sample_size, outcome, finding, numbers_from, sort_order
)
select t.id, c.pmid, 'https://pubmed.ncbi.nlm.nih.gov/' || c.pmid || '/',
       c.first_author, c.year, c.title, c.study_type, c.sample_size,
       c.outcome, c.finding, c.numbers_from, c.sort_order
from public.target_rules t
join public.scoring_items i on i.id = t.scoring_item_id
join (values
    ('sleep', '28889101', 'Yin J', 2017, 'Relationship of Sleep Duration With All-Cause Mortality and Cardiovascular Events: A Systematic Review and Dose-Response Meta-Analysis of Prospective Cohort Studies', 'meta_analysis', 3582016, 'All-cause death, CVD, CHD, stroke', 'U-shape; lowest risk at about 7 h a day, little difference by sex; RR 1.06 per hour under 7 h, 1.13 per hour over 7 h (death)', 'abstract', 1),
    ('sleep', '27067616', 'Liu TZ', 2017, 'Sleep duration and risk of all-cause mortality: A flexible, non-linear, meta-regression of 40 prospective cohort studies', 'meta_analysis', 2200425, 'All-cause death', 'J-shape vs 7 h: 5 h RR 1.06, 6 h 1.04, 8 h 1.03, 9 h 1.13, 10 h 1.25', 'abstract', 2),
    ('sleep', '30371228', 'Kwok CS', 2018, 'Self-Reported Sleep Duration and Quality and Cardiovascular Disease and Mortality: A Dose-Response Meta-Analysis', 'meta_analysis', 3340684, 'Death, CVD', 'Above 8 h: 9 h RR 1.14, 10 h 1.30, 11 h 1.47; no significant rise below 7 h', 'abstract', 3),
    ('sleep', '38995667', 'Zhou M', 2024, 'Associations of accelerometer-measured sleep duration with incident cardiovascular disease and cardiovascular mortality', 'cohort', 92261, 'CVD, CVD death', 'Measured under 7 h vs 7 to 9 h: CVD death HR 1.29; over 9 h not linked; L-shaped', 'abstract', 4),
    ('sleep', '38066693', 'Saint-Maurice PF', 2024, 'Associations between actigraphy-measured sleep duration, continuity, and timing with mortality in the UK Biobank', 'cohort', 88282, 'All-cause, cancer, CVD death', 'Measured 5 h vs 7.0 h: HR 1.29 for death', 'abstract', 5),
    ('sleep', '12683469', 'Van Dongen HP', 2003, 'The cumulative cost of additional wakefulness: dose-response effects on neurobehavioral functions and sleep physiology from chronic sleep restriction and total sleep deprivation', 'rct', 48, 'Cognitive performance', '14 nights of 6 h or 4 h in bed: cumulative deficits up to 2 nights of total deprivation; people did not notice', 'abstract', 6),
    ('sleep', '25979105', 'Watson NF', 2015, 'Recommended Amount of Sleep for a Healthy Adult: A Joint Consensus Statement of the American Academy of Sleep Medicine and Sleep Research Society', 'guideline', null, 'Recommendation', 'Adults 7 h or more a night; over 9 h may suit young adults, recovery or illness, otherwise uncertain', 'full_text', 7),
    ('sleep', '29073412', 'Hirshkowitz M', 2015, 'National Sleep Foundation''s sleep time duration recommendations: methodology and results summary', 'guideline', null, 'Recommendation', '7 to 9 h for young adults and adults; 7 to 8 h for older adults', 'abstract', 8),
    ('walk', '35247352', 'Paluch AE', 2022, 'Daily steps and all-cause mortality: a meta-analysis of 15 international cohorts', 'meta_analysis', 47471, 'All-cause mortality', 'Risk falls until 6,000 to 8,000 steps/day (age 60+) and 8,000 to 10,000 (under 60). Q4 (median 10,901) against Q1 (3,553): HR 0.47.', 'abstract', 1),
    ('walk', '40713949', 'Ding D', 2025, 'Daily steps and health outcomes in adults: a systematic review and dose-response meta-analysis', 'meta_analysis', null, 'All-cause mortality, CVD, cancer, T2D, dementia, depression, falls', 'Non-linear, inflection about 5,000 to 7,000 steps/day; 7,000 against 2,000 steps: all-cause mortality HR 0.53 (0.46 to 0.60). GRADE moderate for most outcomes.', 'abstract', 2),
    ('walk', '32207799', 'Saint-Maurice PF', 2020, 'Association of Daily Step Count and Step Intensity With Mortality Among US Adults', 'cohort', 4840, 'All-cause mortality', '8,000 against 4,000 steps: HR 0.49. 12,000 against 4,000: HR 0.35. Intensity not significant after adjusting for steps.', 'abstract', 3),
    ('walk', '37676198', 'Stens NA', 2023, 'Relationship of Daily Step Counts to All-Cause Mortality and Cardiovascular Events', 'meta_analysis', 111309, 'All-cause mortality, incident CVD', 'Benefit from 2,517 (mortality) and 2,735 (CVD) steps against 2,000. Most benefit by about 8,800 and about 7,200 steps/day. No sex difference. Hip-worn devices showed stronger associations than wrist-worn or pedometers.', 'abstract', 4),
    ('walk', '37555441', 'Banach M', 2023, 'The association between daily step count and all-cause and cardiovascular mortality: a meta-analysis', 'meta_analysis', 226889, 'All-cause and CV mortality', 'Each +1,000 steps: all-cause mortality HR 0.85. Benefit above 3,867 steps (all-cause) and 2,337 steps (CV).', 'abstract', 5),
    ('walk', '34417979', 'Jayedi A', 2022, 'Daily Step Count and All-Cause Mortality: A Dose-Response Meta-analysis of Prospective Cohort Studies', 'meta_analysis', null, 'All-cause mortality', 'Each +1,000 steps: HR 0.88. Linear fall from 2,700 to 17,000 steps. 10,000 steps: HR 0.44. Certainty rated strong.', 'abstract', 6),
    ('eat', '39806218', 'Bajunaid R', 2025, 'Predictive equation derived from 6,497 doubly labelled water measurements enables the detection of erroneous self-reported energy intake', 'other', 6497, 'Total energy expenditure; misreporting of intake', 'ln(TEE) rises 0.417 per unit ln(body weight); model explains 69.8%; mean absolute error 11.2% for one person; 28 to 38% of adults in two national surveys reported intake below the 95% prediction limit; athletes under-predicted', 'full_text', 1),
    ('eat', '8641250', 'Black AE', 1996, 'Human energy expenditure in affluent societies: an analysis of 574 doubly-labelled water measurements', 'other', 574, 'TEE, BMR, physical activity level', 'Females 11% lower than males after adjusting for weight, height and age; TEE higher than then-current assumptions', 'abstract', 2),
    ('eat', '21558571', 'Garthe I', 2011, 'Effect of two different weight-loss rates on body composition and strength and power-related performance in elite athletes', 'rct', 24, 'Lean mass, strength during weight loss', '0.7%/week loss (intake −19%): lean mass +2.1%; 1.0%/week (intake −30%): lean mass unchanged', 'abstract', 3),
    ('eat', '34623696', 'Murphy C', 2022, 'Energy deficiency impairs resistance training gains in lean mass but not strength: A meta-analysis and meta-regression', 'meta_analysis', null, 'Lean mass, strength', 'Deficit impaired lean-mass gains (ES −0.57) but not strength; about 500 kcal/day deficit prevented lean-mass gains', 'abstract', 4),
    ('eat', '37914977', 'Helms ER', 2023, 'Effect of Small and Large Energy Surpluses on Strength, Muscle, and Skinfold Thickness in Resistance-Trained Individuals: A Parallel Groups Design', 'rct', 21, 'Skinfolds, muscle thickness, 1-RM', '5% vs 15% surplus for 8 weeks: faster gain mainly added fat, not muscle or strength', 'abstract', 5),
    ('eat', '12519869', 'Loucks AB', 2003, 'Luteinizing hormone pulsatility is disrupted at a threshold of energy availability in regularly menstruating women', 'rct', 29, 'LH pulsatility', 'LH pulses disrupted below 30 kcal/kg lean body mass/day energy availability (5 days)', 'abstract', 6),
    ('eat', '24222017', 'Jensen MD', 2014, '2013 AHA/ACC/TOS guideline for the management of overweight and obesity in adults: a report of the American College of Cardiology/American Heart Association Task Force on Practice Guidelines and The Obesity Society', 'guideline', null, 'Weight loss in adults with overweight or obesity', 'Deficit ≥500 kcal/day, usually 1,200 to 1,500 kcal/day women and 1,500 to 1,800 men; under 800 kcal/day only with medical supervision', 'full_text', 7),
    ('protein', '28698222', 'Morton RW', 2018, 'A systematic review, meta-analysis and meta-regression of the effect of protein supplementation on resistance training-induced gains in muscle mass and strength in healthy adults', 'meta_analysis', 1863, 'Fat-free mass, strength with training', 'Gains level off at 1.62 g/kg/day (95% CI 1.03 to 2.20; p = 0.079); authors suggest ~2.2 g/kg to maximise', 'abstract', 1),
    ('protein', '33300582', 'Tagawa R', 2020, 'Dose-response relationship between protein intake and muscle mass increase: a systematic review and meta-analysis of randomized controlled trials', 'meta_analysis', 5402, 'Lean body mass', '+0.39 kg per 0.1 g/kg below 1.3 g/kg; +0.12 kg above it', 'abstract', 2),
    ('protein', '26817506', 'Longland TM', 2016, 'Higher compared with lower dietary protein during an energy deficit combined with intense exercise promotes greater lean mass gain and fat mass loss: a randomized trial', 'rct', 40, 'Lean and fat mass in a 40% deficit', '2.4 vs 1.2 g/kg: lean mass +1.2 vs +0.1 kg; fat −4.8 vs −3.5 kg', 'abstract', 3),
    ('protein', '12499330', 'Rand WM', 2003, 'Meta-analysis of nitrogen balance studies for estimating protein requirements in healthy adults', 'meta_analysis', 235, 'Protein requirement', 'Median requirement 0.65 g/kg; allowance for 97.5% 0.83 g/kg; no significant sex or age difference', 'abstract', 4),
    ('protein', '30383278', 'Devries MC', 2018, 'Changes in Kidney Function Do Not Differ between Healthy Adults Consuming Higher- Compared with Lower- or Normal-Protein Diets: A Systematic Review and Meta-Analysis', 'meta_analysis', 1358, 'Kidney function (GFR)', 'Higher protein did not change GFR in adults without kidney disease', 'abstract', 5),
    ('protein', '27807480', 'Antonio J', 2016, 'A High Protein Diet Has No Harmful Effects: A One-Year Crossover Study in Resistance-Trained Males', 'rct', 14, 'Lipids, liver and kidney markers, body composition', '2.5 to 3.3 g/kg for a year: no harmful effects found', 'abstract', 6),
    ('rest', '32040492', 'He JW', 2020, 'Effect of restricting bedtime mobile phone use on sleep, arousal, mood, and working memory: A randomized pilot trial', 'rct', 38, 'Sleep, arousal, mood, working memory', 'No phone 30 min before bed for 4 weeks: shorter sleep latency, longer sleep, better sleep quality, mood and working memory', 'abstract', 1),
    ('rest', '28527330', 'Parsons CE', 2017, 'Home practice in Mindfulness-Based Cognitive Therapy and Mindfulness-Based Stress Reduction: A systematic review and meta-analysis of participants'' mindfulness practice and its association with outcomes', 'meta_analysis', 1427, 'Home mindfulness practice in MBSR, MBCT', 'Participants did 64% of assigned practice, about 30 min a day, 6 days a week; more practice linked to better outcomes (r = 0.26)', 'abstract', 2),
    ('rest', '37304656', 'Fincham GW', 2023, 'Effects of Mindfulness Meditation Duration and Type on Well-being: an Online Dose-Ranging Randomized Controlled Trial', 'rct', 161, 'Well-being, distress', '~10 vs ~30 min a day, sitting or movement: all improved; no difference by dose', 'abstract', 3),
    ('rest', '30153464', 'Basso JC', 2019, 'Brief, daily meditation enhances attention, memory, mood, and emotional regulation in non-experienced meditators', 'rct', null, 'Mood, attention, memory, stress response', '13 min of guided meditation a day helped after 8 weeks, not after 4', 'abstract', 4),
    ('drink', '30563134', 'Armstrong LE', 2018, 'Water Intake, Water Balance, and the Elusive Daily Water Requirement', 'systematic_review', null, 'Water needs; plasma vasopressin', 'Vasopressin rises when total water is under 1.8 L a day; EFSA AI women 2.0 L, men 2.5 L; NAM women 2.7 L, men 3.7 L; AIs come from survey intakes; food gives 20 to 38% of water', 'abstract', 1),
    ('drink', '30285042', 'Hooton TM', 2018, 'Effect of Increased Daily Water Intake in Premenopausal Women With Recurrent Urinary Tract Infections: A Randomized Clinical Trial', 'rct', 140, 'Cystitis episodes', 'Adding 1.5 L water a day: 1.7 vs 3.2 episodes a year', 'abstract', 2),
    ('drink', '34525269', 'Majdi M', 2021, 'Total and drinking water intake and risk of all-cause and cardiovascular mortality: A systematic review and dose-response meta-analysis of prospective cohort studies', 'meta_analysis', 116816, 'All-cause and CVD death', 'Per extra cup of total water: all-cause ES 0.98, CVD ES 0.97; pooled total water and all-cause death ES 0.94 (not significant), CVD death ES 0.86', 'abstract', 3),
    ('drink', '24416202', 'Killer SC', 2014, 'No evidence of dehydration with moderate daily coffee intake: a counterbalanced cross-over study in a free-living population', 'rct', 50, 'Hydration markers', '4 × 200 mL coffee (4 mg/kg caffeine) hydrated the same as water', 'abstract', 4),
    ('drink', '26702122', 'Maughan RJ', 2016, 'A randomized trial to assess the potential of different beverages to affect hydration status: development of a beverage hydration index', 'rct', 72, 'Urine output after 1 L of 13 drinks', 'Tea, coffee, cola, juice, lager, sports drink same as water; milk and rehydration solution kept more', 'abstract', 5),
    ('drink', '34887267', 'Rangan GK', 2021, 'Clinical characteristics and outcomes of hyponatraemia associated with oral water intake in adults: a systematic review', 'systematic_review', 590, 'Water intoxication', 'Median 8 L a day; 31% had no underlying condition; 13% died', 'abstract', 6)
) as c(key, pmid, first_author, year, title, study_type, sample_size,
       outcome, finding, numbers_from, sort_order)
  on c.key = i.key
where t.scoring_version = 2
on conflict (target_rule_id, pmid) do nothing;


-- ---------------------------------------------------------------------------
-- 5. The checks the load owes (write-up 4.6)
-- ---------------------------------------------------------------------------

-- A typo in a key above would join nothing and load nothing, quietly. These
-- turn that into a failed migration.
do $$
declare
  v_rules int;
  v_bad int;
begin
  select count(*) into v_rules
  from public.target_rules where scoring_version = 2 and status = 'approved';
  if v_rules <> 18 then
    raise exception 'version 2 should have 18 approved rules, has %', v_rules;
  end if;

  -- One age band per rule, daily only (4.6 checks 3 and 4).
  select count(*) into v_bad
  from public.target_rules
  where scoring_version = 2 and (period <> 'day' or age_min <> 18 or age_max is not null);
  if v_bad > 0 then
    raise exception '% version 2 rules are not daily for ages 18 and over', v_bad;
  end if;

  -- Every rule has its studies (4.6 check 6): 8 sleep, 6 walk, 7 eat,
  -- 6 protein, 4 rest, 6 drink.
  select count(*) into v_bad
  from public.target_rules t
  join public.scoring_items i on i.id = t.scoring_item_id
  where t.scoring_version = 2
    and (select count(*) from public.target_rule_citations c where c.target_rule_id = t.id)
        <> case i.key when 'sleep' then 8 when 'walk' then 6 when 'eat' then 7
                      when 'protein' then 6 when 'rest' then 4 when 'drink' then 6 end;
  if v_bad > 0 then
    raise exception '% version 2 rules are missing studies', v_bad;
  end if;

  -- Version 1 is untouched (4.6 check 5).
  select count(*) into v_bad
  from public.target_rules where scoring_version = 1 and status <> 'sample';
  if v_bad > 0 then
    raise exception '% version 1 rules are no longer samples', v_bad;
  end if;
end;
$$;


-- ---------------------------------------------------------------------------
-- 6. start_game(): no weight, no weight-based target (D13)
-- ---------------------------------------------------------------------------

-- The same function as 20261130120000_home_scoring.sql, with one change: a
-- rule with any per-kg part is skipped for a profile with no weight. Version
-- 1 is not affected: its only per-kg rules (eat) have a base of 0, which the
-- `t.target > 0` filter already skipped. Version 2's eat rules have a base,
-- so without this a profile with no weight would be given the base alone.
--
-- `create or replace` keeps the function's privileges, so it stays callable
-- by service_role only and nothing reaches PUBLIC (supabase/README.md). The
-- revoke and grant below say so anyway, for this one function.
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
      and t.target > 0
      -- A rule that needs a weight gives nothing to a profile without one
      -- (write-up D13), instead of the base alone.
      and not (t.needs_weight and up.weight_kg is null)
    on conflict (game_id, user_id, scoring_item_id) do nothing
    returning 1
  )
  select count(*)::int into v_targets from frozen;

  return jsonb_build_object('status', 'ok', 'participants', v_players,
                            'targets', v_targets);
end;
$$;

revoke all on function public.start_game(uuid, text) from public, anon, authenticated;
grant execute on function public.start_game(uuid, text) to service_role;


-- ---------------------------------------------------------------------------
-- 7. Which version a new game uses: still 1, on purpose
-- ---------------------------------------------------------------------------

-- games.scoring_version keeps its default of 1. Version 2 has two items the
-- phone cannot fill yet (Protein and Drinks: no Health read for dietary
-- protein or water, no line in src/lib/copy.ts), and an item with no data is
-- a miss at the deadline. The task that adds them sets the default:
--
--   alter table public.games alter column scoring_version set default 2;

commit;
