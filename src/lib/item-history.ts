/**
 * One item's own last 7 or 30 days, turned into what the item screen draws.
 *
 * Two rules from the spec shape every function here.
 *
 * N-2: a day with no data has no key in `HealthDay.values`, and it stays
 * absent all the way to the screen. Nothing here turns it into a 0, and no
 * average or count includes it.
 *
 * N-5: an item the member has no target for shows plain numbers. `onTarget`
 * is null for that item, so there is no square, no target line and no "On
 * target" figure to draw.
 */
import type { HealthDay, HealthItem } from './health-history';
import { onTarget } from './on-target';
import { targetOf } from './scoring';
import type { ScoringConfig, Target } from './scoring';

/** The two windows the item screen offers. It opens on 7. */
export const SPANS = [7, 30] as const;

export type Span = (typeof SPANS)[number];

/**
 * The items Apple Health feeds, which are the ones this screen is about. The
 * type keeps a wrong entry out. `tests/property/item-history.property.test.ts`
 * builds its own list from `HealthItem` and so keeps a missing one out.
 */
const HEALTH_ITEMS: readonly HealthItem[] = ['sleep', 'walk', 'gym', 'run', 'eat'];

/** A route parameter is a string. This is the only way into a `HealthItem`. */
export function asHealthItem(value: string | undefined): HealthItem | null {
  return HEALTH_ITEMS.find(item => item === value) ?? null;
}

/** One bar of the chart. */
export type DayBar = {
  local_date: string;
  /** Null is no data, which is a grey tick and never a zero-height bar (N-2). */
  value: number | null;
  /** Null for a day with no data, and for an item with no target (N-5). */
  onTarget: boolean | null;
};

/**
 * The figures under the chart.
 *
 * `onTarget` and `withData` are counted over the days that have data, which
 * is what check 7 asks: "18 of 28", never "18 of 30".
 */
export type ItemFacts = {
  withData: number;
  days: number;
  /** Days on target, or null when the member has no target for the item. */
  onTarget: number | null;
  average: number | null;
  /**
   * The best day, which the frame names ("7 h 50, Mon"). Null for food: the
   * most or the fewest calories is not the best day (N-6).
   */
  best: DayBar | null;
};

/** One bar of the 30-day "by day of the week" chart. */
export type WeekdayAverage = {
  /** A day of the window that falls on this weekday, which labels the bar. */
  local_date: string;
  average: number | null;
};

export type ItemHistory = {
  /** Oldest first, as the health read returns them. */
  bars: DayBar[];
  facts: ItemFacts;
  /**
   * The target to draw the dashed line at, or null for an item the member
   * has no target for (N-5).
   */
  target: Target | null;
  /**
   * Monday first, or null while fewer than 14 days of the window have data.
   * A 7-day window can never reach 14, so this is the 30-day chart.
   */
  byWeekday: WeekdayAverage[] | null;
};

/** Below this many days with data, a weekday average says more than it knows. */
const WEEKDAY_MINIMUM = 14;

/**
 * `config` is null when the crew has no game: no game means no targets, so
 * every bar is a plain number.
 */
export function itemHistory(
  config: ScoringConfig | null,
  item: HealthItem,
  days: readonly HealthDay[],
): ItemHistory {
  const bars = days.map(day => barOf(config, item, day));
  const values = bars.flatMap(bar => (bar.value === null ? [] : [bar.value]));
  const target = config === null ? null : targetOf(config, item);

  return {
    bars,
    target,
    facts: {
      withData: values.length,
      days: bars.length,
      onTarget: target === null ? null : bars.filter(bar => bar.onTarget === true).length,
      average: mean(values),
      // N-6: eat is a band, so neither end of it is a best day.
      best: item === 'eat' ? null : bestOf(bars),
    },
    byWeekday: values.length < WEEKDAY_MINIMUM ? null : weekdayAverages(bars),
  };
}

function barOf(config: ScoringConfig | null, item: HealthItem, day: HealthDay): DayBar {
  const value = day.values[item] ?? null;

  return {
    local_date: day.local_date,
    value,
    onTarget: config === null || value === null ? null : onTarget(config, item, value),
  };
}

/** The highest day, and the first of them on a tie, so it stays put. */
function bestOf(bars: readonly DayBar[]): DayBar | null {
  let best: DayBar | null = null;

  for (const bar of bars) {
    if (bar.value === null) continue;

    if (best === null || best.value === null || bar.value > best.value) best = bar;
  }

  return best;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;

  return values.reduce((total, value) => total + value, 0) / values.length;
}

/**
 * The average for each weekday the window covers, Monday first.
 *
 * The weekday comes from the local date read at noon UTC, as `copy.ts` reads
 * one: a date names a day, and building it from the phone's zone would slide
 * it for anyone east or west of here.
 */
function weekdayAverages(bars: readonly DayBar[]): WeekdayAverage[] {
  const byWeekday = new Map<number, { local_date: string; values: number[] }>();

  for (const bar of bars) {
    const weekday = mondayFirstIndex(bar.local_date);
    const group = byWeekday.get(weekday) ?? { local_date: bar.local_date, values: [] };

    if (bar.value !== null) group.values.push(bar.value);

    byWeekday.set(weekday, group);
  }

  return [...byWeekday]
    .sort(([left], [right]) => left - right)
    .map(([, group]) => ({ local_date: group.local_date, average: mean(group.values) }));
}

function mondayFirstIndex(localDate: string): number {
  return (new Date(`${localDate}T12:00:00Z`).getUTCDay() + 6) % 7;
}
