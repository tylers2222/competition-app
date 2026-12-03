/**
 * Which items Home shows before the game starts, and what the member's own
 * last days of each one come to.
 *
 * Pure: the days arrive from `health-history.ts`, which reads them on the
 * phone, and nothing here reaches the server or the clock. "Today" is an
 * argument, read in the game's zone (SC-16).
 *
 * N-2: a day with no data has no key and stays a dash. No path here turns
 * one into a 0.
 */
import { hasTarget, isBandTarget, onTarget } from './on-target';
import type { HealthDay, HealthItem } from './health-history';
import { itemOf } from './scoring';
import type { ScoringConfig } from './scoring';

/**
 * The window Home draws and the Get ready checks read, in days. An item
 * screen offers 7 and 30; this is the 7 (section 3's assumption).
 */
export const WINDOW_DAYS = 7;

/** The five items the phone reads from Apple Health, in the seeded order. */
export const HEALTH_ITEMS: readonly HealthItem[] = ['sleep', 'walk', 'gym', 'run', 'eat'];

/**
 * One square of a row's week.
 *
 * `soon` is today before it is settled: the day can still reach the target,
 * so it is neither a hit nor a miss. `none` is a day with no data.
 */
export type DayMark = 'hit' | 'miss' | 'none' | 'soon';

/** One square and the day it is about, so a row can key them by their day. */
export type DaySquare = { local_date: string; mark: DayMark };

/** What Home knows about one item over the days it read. */
export type ItemWeek = {
  /** One per day, oldest first. Empty when there is no target (N-5). */
  marks: DaySquare[];
  /** The newest day that has data. Null when none of them has any. */
  latest: { local_date: string; value: number } | null;
  /** The mean over the days with data. Null when there are none (N-2). */
  average: number | null;
  /** How many of the days have data, and how many days were read. */
  withData: number;
  days: number;
};

/**
 * The items to draw. With a game they are the Health items its own scoring
 * version lists, so a version that dropped Run does not show Run. With no
 * game there is no version to ask, so the five stand in.
 *
 * An item the phone cannot read is left out whatever a version calls it: a
 * row with no Health values behind it would be a row that can only ever say
 * there is nothing.
 */
export function healthItemsOf(config: ScoringConfig | null): HealthItem[] {
  if (!config) return [...HEALTH_ITEMS];

  return config.items
    .filter(item => item.measured_by === 'health')
    .sort((a, b) => a.sort_order - b.sort_order)
    .flatMap(item => HEALTH_ITEMS.filter(known => known === item.key));
}

export function itemWeek(
  config: ScoringConfig | null,
  item: HealthItem,
  days: HealthDay[],
  today: string,
): ItemWeek {
  let total = 0;
  let withData = 0;
  let latest: ItemWeek['latest'] = null;

  for (const day of days) {
    const value = day.values[item];

    if (value === undefined) continue;

    total += value;
    withData += 1;
    latest = { local_date: day.local_date, value };
  }

  return {
    marks: marksOf(config, item, days, today),
    latest,
    average: withData === 0 ? null : total / withData,
    withData,
    days: days.length,
  };
}

function marksOf(
  config: ScoringConfig | null,
  item: HealthItem,
  days: HealthDay[],
  today: string,
): DaySquare[] {
  if (!config || !hasTarget(config, item)) return [];

  const band = isBandTarget(config, item);

  return days.map(day => ({ local_date: day.local_date, mark: markOf(config, item, day, today, band) }));
}

function markOf(
  config: ScoringConfig,
  item: HealthItem,
  day: HealthDay,
  today: string,
  band: boolean,
): DayMark {
  const value = day.values[item];

  if (value === undefined) return 'none';

  const hit = onTarget(config, item, value) === true;

  // Today is still open for an item that is final at the day's end. A floor
  // target already passed cannot be lost, so it fills; a band can still be
  // left behind by the next meal. Last night's sleep is final with its data.
  const open = day.local_date >= today && itemOf(config, item)?.final_when === 'day_end';

  if (open) return hit && !band ? 'hit' : 'soon';

  return hit ? 'hit' : 'miss';
}
