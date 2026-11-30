/**
 * Everything the app asks Apple Health for: the authorization request of
 * first-run screen 7, and the daily totals the home screens send on.
 *
 * Home spec section 3: the phone reads sleep, steps, workouts and food for
 * the current game's days and writes its own daily totals when the app
 * opens, comes to the front, or is pulled to refresh. Only daily totals
 * leave the phone (DM step 3); no sample does.
 *
 * The whole HealthKit surface stays behind this file, which is what makes
 * the library swappable while its native dependency is unsettled (see
 * eng-notes.md). It imports nothing from `backend.ts`: reading and sending
 * are separate jobs, and `health-sync.ts` joins them.
 */
import {
  CategoryValueSleepAnalysis,
  isHealthDataAvailable,
  queryCategorySamples,
  queryStatisticsCollectionForQuantity,
  queryWorkoutSamples,
  requestAuthorization,
} from '@kingstinct/react-native-healthkit';
import type {
  QuantityTypeIdentifier,
  UnitForIdentifier,
} from '@kingstinct/react-native-healthkit';
import { Platform } from 'react-native';

import type { DailyTotal, HealthReadSettings } from './scoring';

/**
 * S7-2: exactly four read types, and nothing to write. These are the four
 * the spec names: sleep, steps, workouts and the calories eaten.
 *
 * Note this is NOT active energy burned. Screen 7's "Food" row is dietary
 * energy, the calories a food app records, which is what the crew's game
 * scores (SPEC screen 7, "From your food app").
 */
export const HEALTH_READ_TYPES = [
  'HKCategoryTypeIdentifierSleepAnalysis',
  'HKQuantityTypeIdentifierStepCount',
  'HKWorkoutTypeIdentifier',
  'HKQuantityTypeIdentifierDietaryEnergyConsumed',
] as const;

/** S7-6: some phones cannot use Health at all, and then Continue just moves on. */
export function isHealthAvailable(): boolean {
  if (Platform.OS !== 'ios') return false;

  try {
    return isHealthDataAvailable();
  } catch {
    return false;
  }
}

/**
 * What came of asking. A refusal is not one of these: Apple does not tell an
 * app whether a read was granted, and a refused type looks exactly like a
 * type with no data (S7-4). That is why the account column means "asked".
 *
 * `failed` is the sheet never opening, which is not the same as asking. S7-5
 * stores the time the request finished, so an account that was never asked
 * must not be marked, or it is never asked again.
 */
export type HealthRequest = 'asked' | 'unavailable' | 'failed';

/**
 * S7-4: whatever the person allows or turns off, closing the sheet goes to
 * screen 8 with no message and no second request. So this resolves either
 * way and never reports a refusal.
 */
export async function requestHealthAccess(): Promise<HealthRequest> {
  if (!isHealthAvailable()) return 'unavailable';

  try {
    await requestAuthorization({ toRead: HEALTH_READ_TYPES });

    return 'asked';
  } catch {
    return 'failed';
  }
}

// ------------------------------------------------------- the daily totals

/**
 * Asleep, not in bed and not awake. Apple splits sleep into stages, and
 * counting `inBed` would score the time a phone spent on a nightstand.
 */
const ASLEEP: ReadonlySet<number> = new Set([
  CategoryValueSleepAnalysis.asleepUnspecified,
  CategoryValueSleepAnalysis.asleepCore,
  CategoryValueSleepAnalysis.asleepDeep,
  CategoryValueSleepAnalysis.asleepREM,
]);

/**
 * The 'YYYY-MM-DD' a moment falls on in a zone. Kept here rather than
 * imported from `copy.ts` so this file stays about Health and nothing else.
 */
function localDateOf(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).format(at);
}

/** How far the zone is from UTC at a given moment, in minutes. */
function offsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(at);

  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find(part => part.type === type)?.value ?? '0');

  const asIfUtc = Date.UTC(
    read('year'),
    read('month') - 1,
    read('day'),
    read('hour') % 24,
    read('minute'),
    read('second'),
  );

  return (asIfUtc - at.getTime()) / 60_000;
}

/**
 * The moment `hours` into a local day. Two passes: the first guess uses the
 * offset at the naive instant, the second uses the offset at that guess, so
 * a day that starts either side of a clock change still lands on midnight.
 * The one hour a zone repeats when the clocks go back is ambiguous by
 * definition and resolves to the first of the two.
 */
function momentIn(localDate: string, hours: number, timeZone: string): Date {
  const naive = Date.parse(`${localDate}T00:00:00Z`) + hours * 3_600_000;
  const first = new Date(naive - offsetMinutes(new Date(naive), timeZone) * 60_000);

  return new Date(naive - offsetMinutes(first, timeZone) * 60_000);
}

/**
 * One row per day that has data. A day with none gets no row (X-15).
 *
 * `moments` is when the last thing that makes up the day happened, which the
 * server keeps apart from when the row arrived: a screen says "5.2 km this
 * morning" about the run and not about the sync (H-5, D-1). Only a workout
 * has one.
 */
function rowsFrom(
  item: DailyTotal['item'],
  totals: ReadonlyMap<string, number>,
  days: ReadonlySet<string>,
  moments?: ReadonlyMap<string, number>,
): DailyTotal[] {
  return [...totals]
    .flatMap(([local_date, value]) => {
      if (!days.has(local_date) || value <= 0) return [];

      const at = moments?.get(local_date);

      return [
        at === undefined
          ? { item, local_date, value: Math.round(value) }
          : { item, local_date, value: Math.round(value), at: new Date(at).toISOString() },
      ];
    })
    .sort((a, b) => a.local_date.localeCompare(b.local_date));
}

/**
 * A cumulative quantity, summed per local day by HealthKit itself.
 *
 * The statistics collection query is what de-duplicates overlapping sources:
 * adding up raw samples would count the same steps twice for anyone wearing
 * a Watch beside their phone. The anchor is local midnight of the first day,
 * so the one-day intervals line up with the person's own days.
 */
async function dailySums<T extends QuantityTypeIdentifier>(
  identifier: T,
  unit: UnitForIdentifier<T>,
  from: Date,
  to: Date,
  timeZone: string,
): Promise<Map<string, number>> {
  const totals = new Map<string, number>();

  const collection = await queryStatisticsCollectionForQuantity(
    identifier,
    ['cumulativeSum'],
    from,
    { day: 1 },
    { filter: { date: { startDate: from, endDate: to } }, unit },
  );

  for (const entry of collection) {
    const sum = entry.sumQuantity?.quantity;

    if (sum === undefined || !entry.startDate) continue;
    totals.set(localDateOf(entry.startDate, timeZone), sum);
  }

  return totals;
}

/** Minutes asleep per night, with overlapping samples counted once. */
async function sleepMinutes(
  from: Date,
  to: Date,
  timeZone: string,
  nightStartsAtHour: number,
): Promise<Map<string, number>> {
  const samples = await queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', {
    filter: { date: { startDate: from, endDate: to } },
    limit: 0,
    ascending: true,
  });

  /** The night each sample belongs to, as spans to merge. */
  const nights = new Map<string, { start: number; end: number }[]>();

  for (const sample of samples) {
    if (!ASLEEP.has(sample.value)) continue;

    // The night that ends on the morning of date D runs to 18:00 on D, so
    // moving the end on by six hours and reading its date names that night:
    // 17:00 stays on D, 19:00 becomes the night of D+1.
    const shifted = new Date(sample.endDate.getTime() + (24 - nightStartsAtHour) * 3_600_000);
    const night = localDateOf(shifted, timeZone);
    const spans = nights.get(night) ?? [];

    spans.push({ start: sample.startDate.getTime(), end: sample.endDate.getTime() });
    nights.set(night, spans);
  }

  const totals = new Map<string, number>();

  for (const [night, spans] of nights) {
    totals.set(night, mergedMinutes(spans));
  }

  return totals;
}

/** The length of the union of a set of spans, in minutes. */
function mergedMinutes(spans: { start: number; end: number }[]): number {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let total = 0;
  let openFrom = 0;
  let openTo = 0;

  for (const span of sorted) {
    if (span.end <= span.start) continue;

    if (span.start > openTo) {
      total += openTo - openFrom;
      openFrom = span.start;
      openTo = span.end;
    } else if (span.end > openTo) {
      openTo = span.end;
    }
  }

  return (total + openTo - openFrom) / 60_000;
}

/** A day's total and when the last thing counted towards it finished. */
type DayTotals = { values: Map<string, number>; moments: Map<string, number> };

function emptyTotals(): DayTotals {
  return { values: new Map(), moments: new Map() };
}

function add(totals: DayTotals, day: string, amount: number, endedAt: number): void {
  totals.values.set(day, (totals.values.get(day) ?? 0) + amount);
  totals.moments.set(day, Math.max(totals.moments.get(day) ?? 0, endedAt));
}

/**
 * Gym minutes and running metres per day, from the workouts in the window.
 *
 * Which workout counts as which item is a setting, so a test project can add
 * one and the next read picks it up (SPEC 5.1, DM open question 6). The raw
 * `HKWorkoutActivityType` values arrive in `settings.workout_types`.
 */
async function workoutTotals(
  from: Date,
  to: Date,
  timeZone: string,
  settings: HealthReadSettings,
): Promise<{ gym: DayTotals; run: DayTotals }> {
  const workouts = await queryWorkoutSamples({
    filter: { date: { startDate: from, endDate: to } },
    limit: 0,
    ascending: true,
  });

  const gymTypes = new Set(settings.workout_types.gym ?? []);
  const runTypes = new Set(settings.workout_types.run ?? []);
  const gym = emptyTotals();
  const run = emptyTotals();

  for (const workout of workouts) {
    const day = localDateOf(workout.startDate, timeZone);
    const endedAt = workout.endDate.getTime();

    if (gymTypes.has(workout.workoutActivityType)) {
      // The proxy reports duration in seconds (`HKUnit.second()`), which is
      // its `unit` string; anything else is read from the span instead.
      const seconds =
        workout.duration.unit === 's'
          ? workout.duration.quantity
          : (endedAt - workout.startDate.getTime()) / 1000;

      add(gym, day, seconds / 60, endedAt);
    }

    if (runTypes.has(workout.workoutActivityType)) {
      add(run, day, workout.totalDistance?.quantity ?? 0, endedAt);
    }
  }

  return { gym, run };
}

/**
 * Every Health day of the game, in the units the contract fixes: sleep in
 * minutes asleep, walk in steps, gym in minutes, run in metres, eat in kcal.
 *
 * Each type is read on its own and a failure is swallowed, because Apple
 * never says whether a read was refused (S7-4): a refused type and a type
 * with no data look the same, and one refusal must not cost the other four.
 */
export async function readGameTotals(
  firstDay: string,
  lastDay: string,
  timeZone: string,
  settings: HealthReadSettings,
  now: Date = new Date(),
): Promise<DailyTotal[]> {
  if (!isHealthAvailable()) return [];

  const from = momentIn(firstDay, 0, timeZone);
  // Never past this moment: a day that has not happened has no data, and
  // asking for it only widens the query.
  const end = momentIn(lastDay, 24, timeZone);
  const to = now < end ? now : end;

  if (to <= from) return [];

  const days = new Set<string>();

  for (let day = firstDay; day <= lastDay; day = nextDay(day)) {
    days.add(day);
  }

  const [steps, energy, sleep, workouts] = await Promise.all([
    attempt(() => dailySums('HKQuantityTypeIdentifierStepCount', 'count', from, to, timeZone)),
    attempt(() =>
      dailySums('HKQuantityTypeIdentifierDietaryEnergyConsumed', 'kcal', from, to, timeZone),
    ),
    // A night that ends on the first day started the evening before it.
    attempt(() =>
      sleepMinutes(
        momentIn(firstDay, settings.night_starts_at_hour - 24, timeZone),
        to,
        timeZone,
        settings.night_starts_at_hour,
      ),
    ),
    attempt(() => workoutTotals(from, to, timeZone, settings)),
  ]);

  const gym = workouts?.gym ?? emptyTotals();
  const run = workouts?.run ?? emptyTotals();

  return [
    ...rowsFrom('sleep', sleep ?? new Map(), days),
    ...rowsFrom('walk', steps ?? new Map(), days),
    ...rowsFrom('gym', gym.values, days, gym.moments),
    ...rowsFrom('run', run.values, days, run.moments),
    ...rowsFrom('eat', energy ?? new Map(), days),
  ];
}

async function attempt<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

function nextDay(localDate: string): string {
  const at = new Date(`${localDate}T12:00:00Z`);

  at.setUTCDate(at.getUTCDate() + 1);

  return at.toISOString().slice(0, 10);
}
