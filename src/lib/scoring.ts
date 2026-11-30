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

/** B-8: points, multipliers and streak lengths only. No value, no reason. */
export type MemberDayItem = {
  item: ItemKey;
  points: number | null;
  multiplier: number | null;
  streak: number;
  status: ItemStatus;
  at: string | null;
};

export type MemberDayTask = {
  item: ItemKey;
  points: number | null;
  multiplier: number | null;
  at: string | null;
};

export type MemberDay = {
  local_date: string;
  /** The six non-negotiables. */
  items: MemberDayItem[];
  tasks: MemberDayTask[];
};

export type MemberGame = {
  user_id: string;
  first_name: string | null;
  photo_path: string | null;
  place: number;
  joint: boolean;
  total: number;
  today: number;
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
