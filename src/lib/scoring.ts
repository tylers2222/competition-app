/**
 * The shapes the scoring functions of the database return, and the small
 * amount of item knowledge the app holds on its own.
 *
 * `build/contract.md` fixes one jsonb object per function, with snake_case
 * keys. These types are that contract, transcribed once, so a screen can be
 * read against it line by line. They are deliberately NOT renamed to
 * camelCase on the way in: seven nested shapes would mean about 250 lines of
 * transcription whose only job is to drift from the contract. `backend.ts`
 * maps the flat first-run rows because those are flat; these stay as the
 * server sends them.
 *
 * Nothing here holds a scoring number. Every step, deadline, penalty, target
 * and max is read from `scoring_config` (SC-12, X-14), which is why
 * `ScoringConfig` is an argument to almost every piece of copy.
 */

/** The eight items of DM step 4, in the contract's seeded order. */
export const NON_NEGOTIABLES = ['sleep', 'walk', 'gym', 'run', 'eat', 'rest'] as const;

export const NICE_TO_HAVES = ['side_project', 'overtime'] as const;

export type NonNegotiable = (typeof NON_NEGOTIABLES)[number];

export type NiceToHave = (typeof NICE_TO_HAVES)[number];

export type ItemKey = NonNegotiable | NiceToHave;

export const ITEM_KEYS: readonly ItemKey[] = [...NON_NEGOTIABLES, ...NICE_TO_HAVES];

export function isItemKey(value: string): value is ItemKey {
  return ITEM_KEYS.some(key => key === value);
}

export function isNonNegotiable(item: ItemKey): item is NonNegotiable {
  return NON_NEGOTIABLES.some(key => key === item);
}

/** 5.1: what a day with no row means, and when its points stop being "so far". */
export type AbsentMeans = 'no_data' | 'nothing_done';

export type FinalWhen = 'on_data' | 'day_end';

/**
 * What a day or a task is, from the owner's side.
 *
 * `no_data` is before the deadline (no points yet, "Fix"); `no_data_penalised`
 * is after it (the penalty, and nothing else). X-15: neither is ever a 0.
 */
export type ItemStatus =
  | 'final'
  | 'so_far'
  | 'nothing_yet'
  | 'no_data'
  | 'no_data_penalised'
  | 'not_logged';

/** A ledger row's factor (5.5). */
export type Factor = 'base' | 'consistency' | 'baseline' | 'miss_penalty';

export type ScoreEntry = {
  factor: Factor;
  points: number;
  /** Owner only. The member's game never carries one (B-8). */
  reason: string;
};

// --------------------------------------------------------- scoring_config

export type MultiplierStep = {
  days: number;
  multiplier: number;
};

export type ScoringItem = {
  key: ItemKey;
  name: string;
  bucket: 'non_negotiable' | 'nice_to_have';
  measured_by: 'health' | 'person';
  max_points: number;
  miss_penalty: number;
  absent_means: AbsentMeans;
  final_when: FinalWhen;
  loggable: boolean;
  /** Plural, as `scoring_items.day_word` holds it: 'days' or 'nights'. */
  day_word: string;
  /**
   * Whether a row says when the thing happened ("5.2 km this morning")
   * rather than measuring itself against the target. True for the workouts,
   * which happen at a moment; a day's steps accumulate and have none.
   */
  shows_time: boolean;
  sort_order: number;
};

/** The caller's own target for an item. `target_max` is eat's band ceiling. */
export type Target = {
  target: number;
  target_max: number | null;
};

export type ScoringConfig = {
  scoring_version: number;
  /**
   * The zone this game counts the caller's days in, pinned when they joined
   * it. Every screen reads "today" from this, never from the device, so the
   * phone and the server never disagree about which day a value is on.
   */
  time_zone: string;
  data_deadline_hours: number;
  /** Ascending by days. */
  steps: MultiplierStep[];
  items: ScoringItem[];
  my_targets: Partial<Record<ItemKey, Target>>;
};

/** The lowest multiplier that earns a chip (D-4). Read, never written as 1.25. */
export function firstStep(config: ScoringConfig): MultiplierStep | null {
  return config.steps[0] ?? null;
}

export function itemOf(config: ScoringConfig, item: ItemKey): ScoringItem | null {
  return config.items.find(entry => entry.key === item) ?? null;
}

/**
 * How this item counts a day. Sleep says "4 nights in a row" and everything
 * else says "4 days", and that is `scoring_items.day_word`, not something
 * the app decides (X-14).
 */
export function dayWordOf(config: ScoringConfig, item: ItemKey): string {
  return itemOf(config, item)?.day_word ?? 'days';
}

export function targetOf(config: ScoringConfig, item: ItemKey): Target | null {
  return config.my_targets[item] ?? null;
}

/** The six non-negotiables in the order `scoring_items.sort_order` gives. */
export function itemsInBucket(
  config: ScoringConfig,
  bucket: ScoringItem['bucket'],
): ScoringItem[] {
  return config.items
    .filter(entry => entry.bucket === bucket)
    .sort((a, b) => a.sort_order - b.sort_order);
}

// -------------------------------------------------------------- game_board

export type GameState = 'upcoming' | 'running' | 'ended';

/**
 * What the phone needs to read Apple Health for this game. Both are
 * settings of the game's scoring version, never a set in the app (SPEC 5.1).
 */
export type HealthReadSettings = {
  /**
   * Where one night is cut from the next: a night belongs to the morning it
   * ends on, and the window runs from this hour the day before.
   */
  night_starts_at_hour: number;
  /** HKWorkoutActivityType raw values per item, for the items fed by them. */
  workout_types: Partial<Record<ItemKey, number[]>>;
};

export type Game = {
  id: string;
  starts_at: string;
  ends_at: string;
  first_day: string;
  last_day: string;
  /** The caller's pinned zone for this game, as `scoring_config` sends it. */
  time_zone: string;
  state: GameState;
  health: HealthReadSettings;
};

export type DayPoint = {
  local_date: string;
  running_total: number;
};

export type LatestScore = {
  item: ItemKey;
  item_name: string;
  points: number;
  /** Null while a day is scored but neither recorded nor closed yet. */
  at: string | null;
  multiplier: number | null;
};

export type BoardPlayer = {
  user_id: string;
  first_name: string | null;
  photo_path: string | null;
  total: number;
  place: number;
  joint: boolean;
  today: number;
  by_day: DayPoint[];
  latest: LatestScore | null;
};

export type GameBoard = {
  crew: { id: string; name: string };
  /**
   * Null when the crew has no game with days yet: none at all, or only one
   * that start_game has not set up (no dates, no zone). A game sent here
   * always has every field of `Game`.
   */
  game: Game | null;
  me: string;
  /** Sorted by place, then name. */
  players: BoardPlayer[];
};

// ------------------------------------------------------------------ my_day

export type DayItem = {
  item: ItemKey;
  value: number | null;
  target: number | null;
  target_max: number | null;
  status: ItemStatus;
  points: number | null;
  /** The multiplier today's points use; null at ×1 or not on target yet. */
  multiplier_applied: number | null;
  /** The multiplier yesterday's streak holds; null below the first step. */
  multiplier_held: number | null;
  streak_held: number;
  /** The item holds a streak and nothing is in for today (D-5). */
  keep_warning: boolean;
  deadline_at: string;
  at: string | null;
};

export type DayTask = {
  task_id: string;
  item: ItemKey;
  points: number | null;
  multiplier: number | null;
  status: 'scored' | 'waiting';
};

export type NiceToHaveWarning = {
  item: ItemKey;
  /** Null below the first step, as everywhere else. */
  multiplier_held: number | null;
  streak_held: number;
};

export type MyDay = {
  local_date: string;
  days_left: number;
  non_negotiable_total: number;
  /** Six, in fixed order. */
  items: DayItem[];
  tasks: DayTask[];
  nice_to_have_warnings: NiceToHaveWarning[];
};

// ---------------------------------------------------------- my_item_detail

export type DetailDay = {
  local_date: string;
  value: number | null;
  multiplier: number;
  status: ItemStatus;
  /**
   * Whether the day reached the target. Optional: the contract does not list
   * it yet (see its "Changes"), and the chart falls back to reading the
   * value against the target when it is absent. It only fades a bar.
   */
  on_target?: boolean;
};

export type NextStep = {
  days_to_go: number;
  multiplier: number;
};

export type MyItemDetail = {
  item: ItemKey;
  target: number | null;
  target_max: number | null;
  streak: number;
  multiplier: number | null;
  /** Up to 5 days of this game ending at the day asked for, oldest first. */
  days: DetailDay[];
  entries: ScoreEntry[];
  total: number;
  baseline_value: number | null;
  deadline_at: string;
  status: ItemStatus;
  next_step: NextStep | null;
};

// --------------------------------------------------------- my_multipliers

export type StreakState = 'live' | 'not_kept_today' | 'ended';

export type MultiplierRow = {
  item: ItemKey;
  state: StreakState;
  streak: number;
  multiplier: number;
  ended_on: string | null;
  ended_at_streak: number | null;
  today_value: number | null;
  target: number | null;
  /** Eat's band ceiling, so a keep line names the whole band. */
  target_max: number | null;
};

export type MyMultipliers = {
  steps: MultiplierStep[];
  /** Items with neither a live nor an ended streak are omitted. */
  items: MultiplierRow[];
};

// ------------------------------------------------------------- task_result

export type TaskKind = 'described' | 'number' | 'minutes';

export type RubricLevel = {
  name: string;
  description: string;
};

export type TaskResult = {
  task_id: string;
  item: ItemKey;
  local_date: string;
  kind: TaskKind;
  /** SC-15: `waiting` is never a 0. */
  status: 'scored' | 'waiting';
  total: number | null;
  entries: ScoreEntry[];
  multiplier: number | null;
  streak: number;
  capped: boolean;
  level: RubricLevel | null;
  next_step: NextStep | null;
};

// ------------------------------------------------------------- member_game

/** The challenge on one row of a member's game, if there is one (slice 2). */
export type ChallengeState = {
  id: string;
  stage: ChallengeStage;
  outcome: ChallengeOutcome | null;
};

/** B-8: points, multipliers and streak lengths only. No value, no reason. */
export type MemberDayItem = {
  item: ItemKey;
  /** The parent row a challenge targets. Null when the day has none. */
  scored_item_id: string | null;
  points: number | null;
  multiplier: number | null;
  streak: number;
  status: ItemStatus;
  at: string | null;
  /** G-5: whether tapping this row opens Ask to challenge. */
  challengeable: boolean;
  challenge: ChallengeState | null;
  /** Its points were struck, so the row is not "nothing yet" (C-17, X-16). */
  struck: boolean;
};

export type MemberDayTask = {
  item: ItemKey;
  scored_item_id: string;
  points: number | null;
  multiplier: number | null;
  at: string | null;
  challengeable: boolean;
  challenge: ChallengeState | null;
};

export type MemberDay = {
  local_date: string;
  /** The six non-negotiables. */
  items: MemberDayItem[];
  tasks: MemberDayTask[];
};

/** The caller's own request of this person, so the button can say so (R-1). */
export type MemberRequest = {
  request_id: string;
  item: ItemKey;
  period: RequestPeriod;
  answer: RequestAnswer | null;
  answer_deadline: string;
  seen_at: string | null;
};

/** J3.4: the card every player sees on the owner's game, until it ends (R-7). */
export type DeclineCard = {
  request_id: string;
  item: ItemKey;
  item_name: string;
  answer: 'declined' | 'not_answered';
  period: RequestPeriod;
  asked_at: string;
  answered_at: string | null;
  requester_user_id: string;
  requester_first_name: string | null;
};

export type MemberGame = {
  user_id: string;
  first_name: string | null;
  photo_path: string | null;
  place: number;
  joint: boolean;
  total: number;
  today: number;
  /** G-6: whether "Ask to see Jonas's data" may be shown. */
  can_ask_data: boolean;
  my_requests: MemberRequest[];
  declines: DeclineCard[];
  /** Newest first, first_day..today (G-3). */
  days: MemberDay[];
};

// ------------------------------------------------------- what the app writes

/** One Health day of one item, in the unit the contract fixes. */
export type DailyTotal = {
  item: 'sleep' | 'walk' | 'gym' | 'run' | 'eat';
  local_date: string;
  value: number;
  /**
   * When it happened, for an item that happens at a moment: the end of the
   * last workout of that day. A day that accumulates has no such moment and
   * leaves it out, and the server then dates the row by its arrival.
   */
  at?: string;
};

/**
 * `scored` and `ignored` are absent on a refusal, which answers
 * `{ "status": "invalid_input" }` alone.
 */
export type SubmitTotalsResult = {
  status: string;
  scored?: number;
  ignored?: number;
};

export type TaskProof =
  | { kind: 'photo'; path: string }
  | { kind: 'link'; url: string };

/** J1.4: at most three pieces of proof on one task. */
export const MAX_PROOF = 3;

export type LogTaskInput = {
  /** The game the screen was opened from, so a task lands in that crew's game. */
  gameId: string;
  /**
   * One press of "Log it". A retry after a timeout carries the same id and
   * gets the first task back instead of logging a second one.
   */
  requestId: string;
  item: ItemKey;
  kind: TaskKind;
  /** `described` only. */
  description: string | null;
  /** `number` only, both above 0. */
  target: number | null;
  actual: number | null;
  unit: string | null;
  /** `minutes` (rest) only. */
  minutes: number | null;
  proof: TaskProof[];
};

export type LogTaskResult = {
  status: string;
  task_id: string | null;
};

// ------------------------------------------------- reading what was typed

/**
 * A typed amount, with a comma decimal read as a decimal. iOS shows a
 * decimal pad whose separator follows the phone's region, so "1,5" is what a
 * German keyboard gives for one and a half and `Number` makes NaN of it.
 *
 * Returns NaN for anything that is not one number, which is what keeps "Log
 * it" grey.
 */
export function amountFrom(typed: string): number {
  const cleaned = typed.trim().replace(',', '.');

  return cleaned === '' || /[,\s]/.test(cleaned) ? Number.NaN : Number(cleaned);
}

/**
 * A pasted link as a piece of proof. The frame's own example is
 * "github.com/dan-ok/ledger/pull/41", with no scheme, and the server takes
 * only `http://` or `https://`, so a bare host is read as https rather than
 * refused (L-4).
 *
 * Null is "that is not a link", which the screen says out loud.
 */
export function proofLinkFrom(typed: string): TaskProof | null {
  const trimmed = typed.trim();

  if (trimmed === '' || /\s/.test(trimmed)) return null;

  const url = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  // A host with a dot in it and a top-level name of at least two letters.
  if (!/^https?:\/\/[^\s/?#@]+\.[a-z]{2,}([/?#]|$)/i.test(url)) return null;

  return url.length > 2048 ? null : { kind: 'link', url };
}

// ===========================================================================
// Slice 2: the challenge, the data request, the end of a game and You.
//
// Same rule as above: these are the shapes the database functions return,
// transcribed once, with the server's own snake_case keys. Nothing here holds
// a length, a window or an amount: the stage lengths come from
// `challenge_preview`, the answer window from `request_options`, and every
// amount from the game (C-1, N-2, SC-12).
// ===========================================================================

/** Somebody the screen shows a face and a name for. */
export type Person = {
  user_id: string;
  first_name: string | null;
  photo_path: string | null;
};

// ------------------------------------------------------------- the challenge

export type ChallengeStage = 'asking' | 'proof' | 'voting' | 'closed';

export type ChallengeOutcome = 'not_challenged' | 'kept' | 'struck';

/** `yes`/`no` in the asking stage, `keep`/`strike` in the voting stage. */
export type ChallengeVote = 'yes' | 'no' | 'keep' | 'strike';

/** Why a score cannot be challenged (G-5, C-2, C-3). Null means it can. */
export type ChallengeRefusal =
  | 'not_found'
  | 'not_allowed'
  | 'own_score'
  | 'game_not_running'
  | 'struck'
  | 'no_points'
  | 'already_challenged';

/** The three stage lengths, from the settings. */
export type ChallengeSteps = {
  asking_hours: number;
  proof_hours: number;
  voting_hours: number;
};

/** J2.2. Also the answer to "can this night be challenged?" (R-6). */
export type ChallengePreview = {
  scored_item_id: string;
  game_id: string;
  challengeable: boolean;
  refusal: ChallengeRefusal | null;
  item: ItemKey;
  item_name: string;
  local_date: string;
  is_task: boolean;
  points: number;
  multiplier: number | null;
  struck: boolean;
  at: string | null;
  status: ItemStatus;
  challenged: Person;
  steps: ChallengeSteps;
};

/** A piece of proof a task was logged with, as the crew may read it. */
export type ProofItem = {
  kind: 'photo' | 'link';
  path: string | null;
  url: string | null;
};

/** What the challenged person sent (C-11). */
export type ChallengeProof = {
  photo_path: string | null;
  body: string | null;
  sent_at: string;
};

/**
 * The private side of a challenged score, which is readable from the proof
 * stage until the challenge closes and at no other time (C-13, C-18, B-11).
 * `challenge_view.evidence` is null outside that window — and for a day
 * challenge `kind` and the task fields are null, because there is no task.
 */
export type ChallengeEvidence = {
  /** The challenged day's own total, in the item's unit. Null for a task. */
  value: number | null;
  at: string | null;
  kind: TaskKind | null;
  description: string | null;
  target_value: number | null;
  actual_value: number | null;
  unit: string | null;
  task_proofs: ProofItem[];
  proof: ChallengeProof | null;
};

/** The counts, once the challenge has closed and not before (J2.3, J2.7). */
export type ChallengeResultCounts = {
  yes: number;
  no: number;
  keep: number;
  strike: number;
};

/** J2.3, J2.4, J2.5, J2.6 and J2.7: one challenge at whichever stage it is. */
export type ChallengeView = {
  challenge_id: string;
  game_id: string;
  scored_item_id: string;
  stage: ChallengeStage;
  outcome: ChallengeOutcome | null;
  /** Null once it has closed. */
  stage_ends_at: string | null;
  closed_at: string | null;
  item: ItemKey;
  item_name: string;
  local_date: string;
  is_task: boolean;
  points: number;
  multiplier: number | null;
  struck: boolean;
  challenged: Person;
  asker: { user_id: string; first_name: string | null };
  i_am_challenged: boolean;
  has_proof: boolean;
  can_vote: boolean;
  my_asking_vote: 'yes' | 'no' | null;
  my_voting_vote: 'keep' | 'strike' | null;
  eligible: number;
  voted: number;
  result: ChallengeResultCounts | null;
  seen: boolean;
  /**
   * The three stage lengths of this game's settings, so every stage can say
   * how long the next one is ("gets 24 h to show proof") without a second
   * call and without a number of its own (C-1, SC-12).
   */
  steps: ChallengeSteps;
  evidence: ChallengeEvidence | null;
};

// ---------------------------------------------------------- the data request

export type RequestPeriod = 'today' | 'game_so_far';

export type RequestAnswer = 'shown' | 'declined' | 'not_answered';

/** One day of what the owner showed, or would show (R-2). */
export type RequestRow = {
  local_date: string;
  value: number | null;
  points: number | null;
  /** The day's parent row, so a shown night can be challenged (R-6). */
  scored_item_id: string | null;
  status: ItemStatus;
};

/** J3.1. `periods` carries the days each choice stands for right now. */
export type RequestOptions = {
  game_id: string;
  can_ask: boolean;
  owner: Person;
  answer_window_hours: number;
  periods: { period: RequestPeriod; first_day: string; last_day: string }[];
  items: {
    item: ItemKey;
    name: string;
    sort_order: number;
    /** R-1: one open request per owner and item. */
    open_request_id: string | null;
    /** R-1: the periods this person has already answered for. */
    answered_periods: RequestPeriod[];
  }[];
};

/** J3.2, the owner's side: exactly what the requester would see (R-2). */
export type RequestPreview = {
  request_id: string;
  game_id: string;
  item: ItemKey;
  item_name: string;
  unit: string;
  period: RequestPeriod;
  first_day: string;
  last_day: string;
  asked_at: string;
  answer_deadline: string;
  answer: RequestAnswer | null;
  answered_at: string | null;
  requester: Person;
  rows: RequestRow[];
};

/** J3.3, the requester's side, for good (R-5). */
export type ShownData = {
  request_id: string;
  game_id: string;
  item: ItemKey;
  item_name: string;
  unit: string;
  period: RequestPeriod;
  first_day: string;
  last_day: string;
  answered_at: string | null;
  owner: Person;
  rows: RequestRow[];
};

// ------------------------------------------- the end of a game and the pot

export type Outcome = 'winner' | 'loser' | 'neither';

export type FinalPlace = Person & {
  place: number;
  outcome: Outcome;
  final_points: number;
  in_pot: boolean;
};

export type DebtSummary = {
  debt_id: string;
  amount_cents: number;
  currency: string;
  marked_paid_at: string | null;
  confirmed_at: string | null;
};

/** J4.1. `players` is empty until the results are frozen (E-1). */
export type GameResult = {
  crew: { id: string; name: string };
  game: {
    id: string;
    starts_at: string;
    ends_at: string;
    first_day: string;
    last_day: string;
    state: GameState;
    results_frozen_at: string | null;
    buy_in_cents: number;
    currency: string;
  };
  me: string;
  seen_at: string | null;
  players: FinalPlace[];
  pot: {
    buy_in_cents: number;
    currency: string;
    players: number;
    players_in_pot: number;
    total_cents: number;
  };
  my_debts: {
    owing: (DebtSummary & { payee_user_id: string; payee_first_name: string | null })[];
    owed: (DebtSummary & { payer_user_id: string; payer_first_name: string | null })[];
  };
  next_game: {
    id: string;
    first_day: string;
    last_day: string;
    buy_in_cents: number;
    currency: string;
    pot_window_open: boolean;
  } | null;
};

/** J4.2. No payment detail: the app never holds or moves money (P-4). */
export type DebtView = {
  debt_id: string;
  crew: { id: string; name: string };
  game: { id: string; first_day: string; last_day: string };
  i_am: 'payer' | 'payee' | 'player';
  payer: Person;
  payee: Person;
  amount_cents: number;
  currency: string;
  marked_paid_at: string | null;
  confirmed_at: string | null;
  pot: {
    buy_in_cents: number;
    currency: string;
    players: number;
    players_in_pot: number;
    payee_takes_cents: number;
  };
};

/** J4.3. `my_choice` null is "has not chosen", which is out once closed (N-1). */
export type PotChoiceView = {
  crew: { id: string; name: string };
  game: {
    id: string;
    starts_at: string;
    ends_at: string;
    first_day: string;
    last_day: string;
    state: GameState;
    buy_in_cents: number;
    currency: string;
  };
  is_first_game: boolean;
  window_open: boolean;
  window_ends_at: string | null;
  my_choice: boolean | null;
  /** When this screen last opened itself for this player (J4.3, once). */
  seen_at: string | null;
  players: number;
  players_in_pot: number;
};

/** J4.4. Your own goal and weight; nobody else ever reads them (X-7). */
export type MyProfileView = {
  me: {
    user_id: string;
    first_name: string | null;
    last_name: string | null;
    photo_path: string | null;
  };
  profile: {
    goal: 'cut' | 'bulk' | 'maintain' | null;
    weight_kg: number | null;
    birth_year: number | null;
    sex: 'female' | 'male' | null;
  };
  crew: { id: string; name: string };
  sources: { item: ItemKey; name: string; source: 'apple_health' }[];
  game: {
    id: string;
    first_day: string;
    last_day: string;
    state: GameState;
    buy_in_cents: number;
    currency: string;
  } | null;
  pot: {
    amount_cents: number;
    currency: string;
    in_pot: boolean | null;
    window_open: boolean;
  } | null;
  past_games: number;
};

/** J4.4 > Past games (Y-3), newest first. */
export type PastGames = {
  games: {
    game_id: string;
    first_day: string;
    last_day: string;
    ends_at: string;
    results_frozen_at: string | null;
    my_place: number | null;
    my_outcome: Outcome | null;
    my_points: number | null;
    players: number;
    winners: { user_id: string; first_name: string | null }[];
  }[];
};

// ----------------------------------------------------------------- my_record

/**
 * One finished game the caller played. Place, outcome and final points are
 * null until the results are frozen, as in `past_games`.
 */
export type RecordGame = {
  game_id: string;
  first_day: string;
  last_day: string;
  place: number | null;
  outcome: Outcome | null;
  /** The frozen final points. The record's total is the sum of these (R-1). */
  final_points: number | null;
  players: number;
  /** Oldest first. A day can be below zero (R-2). */
  by_day: { local_date: string; points: number }[];
  /** One row per item that scored. An item can be below zero (R-2). */
  by_item: { item: ItemKey; points: number }[];
};

/**
 * The caller's own record in one crew, oldest game first. The same games as
 * `past_games` lists, and an empty list when there are none.
 */
export type MyRecord = {
  games: RecordGame[];
};

// ---------------------------------------------------------- what waits (6.6)

/**
 * One row per thing that waits for you, soonest deadline first, then newest.
 * `kind` says which screen the row opens and which of these fields it carries
 * (SPEC 6.6). A row is here exactly while its condition holds (W-1).
 */
export type WaitingRow =
  | {
      kind: 'challenge_vote';
      challenge_id: string;
      item: ItemKey;
      item_name: string;
      local_date: string;
      points: number;
      challenged_user_id: string;
      challenged_first_name: string | null;
      asker_first_name: string | null;
      deadline_at: string;
    }
  | {
      kind: 'challenge_proof';
      challenge_id: string;
      item: ItemKey;
      item_name: string;
      local_date: string;
      points: number;
      asker_first_name: string | null;
      deadline_at: string;
    }
  | {
      kind: 'challenge_proof_vote';
      challenge_id: string;
      item: ItemKey;
      item_name: string;
      local_date: string;
      points: number;
      challenged_user_id: string;
      challenged_first_name: string | null;
      has_proof: boolean;
      deadline_at: string;
    }
  | {
      kind: 'challenge_result';
      challenge_id: string;
      item: ItemKey;
      item_name: string;
      local_date: string;
      outcome: ChallengeOutcome;
      challenged_user_id: string;
      challenged_first_name: string | null;
      deadline_at: null;
    }
  | {
      kind: 'data_request';
      request_id: string;
      item: ItemKey;
      item_name: string;
      period: RequestPeriod;
      first_day: string;
      last_day: string;
      requester_user_id: string;
      requester_first_name: string | null;
      deadline_at: string;
    }
  | {
      kind: 'data_request_answered';
      request_id: string;
      item: ItemKey;
      item_name: string;
      period: RequestPeriod;
      answer: RequestAnswer;
      owner_user_id: string;
      owner_first_name: string | null;
      deadline_at: null;
    }
  | {
      kind: 'debt_owed';
      debt_id: string;
      game_id: string;
      payee_user_id: string;
      payee_first_name: string | null;
      amount_cents: number;
      currency: string;
      deadline_at: null;
    }
  | {
      kind: 'debt_confirm';
      debt_id: string;
      game_id: string;
      payer_user_id: string;
      payer_first_name: string | null;
      amount_cents: number;
      currency: string;
      deadline_at: null;
    }
  | {
      kind: 'pot_choice';
      game_id: string;
      amount_cents: number;
      currency: string;
      deadline_at: string;
    };

export type WhatWaits = {
  rows: WaitingRow[];
  /** J4.1 opens on the first open after a game ends, once per player. */
  result_unseen: boolean;
  /**
   * J4.3 opens on the first open of a game whose pot choice is open and
   * unmade. Its own row above stays until the choice is made (W-1), so this
   * is the one that says whether the screen shows itself — and it is a row
   * on the server, so it survives a relaunch.
   */
  pot_choice_unseen: boolean;
};

// ------------------------------------------------- what the app writes (J2–J4)

/**
 * A write's answer. `ok`, or why not. The app shows the message for the
 * reason; an unknown name is treated as a plain failure, as in slice 1.
 */
export type WriteStatus = { status: string };

export type AskChallengeResult = {
  status: string;
  challenge_id?: string | null;
  stage?: ChallengeStage | null;
};

export type CastVoteResult = { status: string; stage?: ChallengeStage | null };

export type AskRequestResult = { status: string; request_id?: string | null };

export type AnswerRequestResult = { status: string; answer?: RequestAnswer | null };

export type PotChoiceResult = { status: string; in_pot?: boolean | null };
