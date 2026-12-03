/**
 * The item screen's window and its figures.
 *
 * The rules under test are the ones a reader of the screen would notice if
 * they broke: a day with no data never becomes a zero (N-2), an item with no
 * target shows no "On target" figure (N-5), food has no best day (N-6), and
 * every count is over the days that have data (check 7).
 *
 * The configs here carry the numbers the migration seeds for scoring
 * version 1, as `on-target.property.test.ts` does.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { HealthDay, HealthItem } from '../../src/lib/health-history';
import { asHealthItem, itemHistory } from '../../src/lib/item-history';
import type { ItemKey, ScoringConfig, ScoringItem, Target } from '../../src/lib/scoring';

/**
 * `scoring_config` as the server sends it: `rounding_step` on an item, and
 * `safe_min` and `safe_max` on a target. `scoring.ts` leaves the three off
 * its types, so they are declared here and the config stays assignable to
 * `ScoringConfig`, exactly as `on-target.property.test.ts` builds one.
 */
type ServerTarget = Target & { safe_min: number | null; safe_max: number | null };

type ServerItem = ScoringItem & { rounding_step: number };

type ServerConfig = Omit<ScoringConfig, 'items' | 'my_targets'> & {
  items: ServerItem[];
  my_targets: Partial<Record<ItemKey, ServerTarget>>;
};

function item(key: ItemKey, roundingStep: number): ServerItem {
  return {
    key,
    name: key,
    bucket: 'non_negotiable',
    measured_by: 'health',
    rounding_step: roundingStep,
    max_points: 8,
    miss_penalty: 2,
    absent_means: 'no_data',
    final_when: 'on_data',
    loggable: false,
    day_word: key === 'sleep' ? 'nights' : 'days',
    shows_time: false,
    sort_order: 1,
  };
}

function config(myTargets: Partial<Record<ItemKey, ServerTarget>>): ScoringConfig {
  const built: ServerConfig = {
    scoring_version: 1,
    time_zone: 'Europe/London',
    data_deadline_hours: 36,
    steps: [],
    items: [item('sleep', 15), item('walk', 100), item('eat', 50)],
    my_targets: myTargets,
  };

  return built;
}

/** The numbers the migration seeds, with eat's band for an 80 kg member cutting. */
const WITH_TARGETS = config({
  sleep: { target: 480, target_max: null, safe_min: 300, safe_max: 840 },
  walk: { target: 9000, target_max: null, safe_min: null, safe_max: null },
  eat: { target: 2250, target_max: 2650, safe_min: 1600, safe_max: 4000 },
});

/** A member who joined after `start_game()` ran: the items, no targets. */
const NO_TARGETS = config({});

/** 30 November 2026 is a Monday, so a 7-day window here is Mon to Sun. */
const WEEK = [
  '2026-11-30',
  '2026-12-01',
  '2026-12-02',
  '2026-12-03',
  '2026-12-04',
  '2026-12-05',
  '2026-12-06',
];

function week(values: readonly (number | null)[]): HealthDay[] {
  return WEEK.map((local_date, index) => {
    const value = values[index] ?? null;

    return { local_date, values: value === null ? {} : { sleep: value } };
  });
}

/** `days` days of sleep ending 6 December 2026, every one with the value. */
function sleepRun(days: number, value: number): HealthDay[] {
  const end = Date.UTC(2026, 11, 6);

  return Array.from({ length: days }, (_, index) => {
    const at = new Date(end - (days - 1 - index) * 86_400_000);

    return { local_date: at.toISOString().slice(0, 10), values: { sleep: value } };
  });
}

describe('the route parameter', () => {
  it('parses every item Apple Health feeds, and nothing else', () => {
    // A `Record` of `HealthItem`, so this list cannot fall behind the type:
    // a sixth Health item stops this file compiling until it is added here.
    const every: Record<HealthItem, null> = {
      sleep: null,
      walk: null,
      gym: null,
      run: null,
      eat: null,
    };

    for (const item of Object.keys(every)) {
      expect(asHealthItem(item)).toBe(item);
    }

    expect(asHealthItem('rest')).toBeNull();
    expect(asHealthItem('side_project')).toBeNull();
    expect(asHealthItem('')).toBeNull();
    expect(asHealthItem(undefined)).toBeNull();
  });
});

describe('a day with no data', () => {
  it('draws no bar and counts towards nothing', () => {
    // 7 h 50 is 7 h 45 on the 15 min grid, so the second night misses 8 h.
    const history = itemHistory(WITH_TARGETS, 'sleep', week([480, null, 470, null, null, null, null]));

    expect(history.bars.map(bar => bar.value)).toStrictEqual([480, null, 470, null, null, null, null]);
    expect(history.bars.map(bar => bar.onTarget)).toStrictEqual([
      true,
      null,
      false,
      null,
      null,
      null,
      null,
    ]);
    expect(history.facts.withData).toBe(2);
    expect(history.facts.days).toBe(7);
    expect(history.facts.average).toBe(475);
  });

  it('leaves every figure empty for a window with nothing in it', () => {
    const history = itemHistory(WITH_TARGETS, 'sleep', week([]));

    expect(history.facts.withData).toBe(0);
    expect(history.facts.average).toBeNull();
    expect(history.facts.best).toBeNull();
    expect(history.facts.onTarget).toBe(0);
    expect(history.byWeekday).toBeNull();
  });

  it('never reports a value of zero, whatever the window holds', () => {
    fc.assert(
      fc.property(
        fc.array(fc.option(fc.integer({ min: 1, max: 1400 }), { nil: null }), {
          minLength: 7,
          maxLength: 7,
        }),
        values => {
          const history = itemHistory(WITH_TARGETS, 'sleep', week(values));

          for (const bar of history.bars) {
            expect(bar.value === null || bar.value > 0).toBe(true);
          }

          expect(history.facts.withData).toBe(values.filter(value => value !== null).length);
        },
      ),
      { numRuns: 400 },
    );
  });
});

describe('an item with no target', () => {
  it('has no "On target" figure and no square on any day', () => {
    const history = itemHistory(NO_TARGETS, 'sleep', week([480, 300, 520]));

    expect(history.facts.onTarget).toBeNull();
    expect(history.bars.every(bar => bar.onTarget === null)).toBe(true);
    expect(history.facts.average).toBe(frac(480, 300, 520));
  });

  it('is the state of every item when the crew has no game', () => {
    const history = itemHistory(null, 'walk', [
      { local_date: '2026-12-06', values: { walk: 9000 } },
    ]);

    expect(history.facts.onTarget).toBeNull();
    expect(history.bars[0]?.onTarget).toBeNull();
    expect(history.bars[0]?.value).toBe(9000);
  });
});

describe('the figures', () => {
  it('counts "on target" out of the days with data, not out of the window', () => {
    // 5 h is inside the safe range but short of the 8 h target, and 7 h 50
    // rounds down to 7 h 45, so two of the four nights are on target.
    const history = itemHistory(WITH_TARGETS, 'sleep', week([480, 300, null, 500, null, null, 470]));

    expect(history.facts.onTarget).toBe(2);
    expect(history.facts.withData).toBe(4);
  });

  it('gives food no best day (N-6) and every other item one', () => {
    const food = itemHistory(WITH_TARGETS, 'eat', [
      { local_date: '2026-12-05', values: { eat: 2400 } },
      { local_date: '2026-12-06', values: { eat: 3100 } },
    ]);

    expect(food.facts.best).toBeNull();
    expect(food.facts.average).toBe(2750);

    const walk = itemHistory(WITH_TARGETS, 'walk', [
      { local_date: '2026-12-05', values: { walk: 4000 } },
      { local_date: '2026-12-06', values: { walk: 12_000 } },
    ]);

    // The best day names itself, because the row reads "12,000, Sun 6 Dec".
    expect(walk.facts.best).toStrictEqual({
      local_date: '2026-12-06',
      value: 12_000,
      onTarget: true,
    });
  });

  it('keeps the average between the smallest and the largest day', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 1400 }), { minLength: 1, maxLength: 7 }),
        values => {
          const history = itemHistory(WITH_TARGETS, 'sleep', week(values));
          const average = history.facts.average;

          expect(average).not.toBeNull();
          expect(average!).toBeGreaterThanOrEqual(Math.min(...values));
          expect(average!).toBeLessThanOrEqual(Math.max(...values));
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('the day of the week chart', () => {
  it('stays hidden until 14 days of the window have data', () => {
    expect(itemHistory(WITH_TARGETS, 'sleep', sleepRun(13, 480)).byWeekday).toBeNull();
    expect(itemHistory(WITH_TARGETS, 'sleep', sleepRun(14, 480)).byWeekday).not.toBeNull();
  });

  it('is never drawn for a 7-day window, which cannot reach 14 days', () => {
    fc.assert(
      fc.property(
        fc.array(fc.option(fc.integer({ min: 1, max: 1400 }), { nil: null }), {
          minLength: 7,
          maxLength: 7,
        }),
        values => {
          expect(itemHistory(WITH_TARGETS, 'sleep', week(values)).byWeekday).toBeNull();
        },
      ),
      { numRuns: 200 },
    );
  });

  it('has one bar per weekday the window covers, Monday first', () => {
    const history = itemHistory(WITH_TARGETS, 'sleep', sleepRun(30, 480));
    const bars = history.byWeekday;

    expect(bars).toHaveLength(7);
    expect(bars?.map(bar => weekdayIndex(bar.local_date))).toStrictEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(bars?.every(bar => bar.average === 480)).toBe(true);
  });

  it('averages each weekday over its own days with data', () => {
    // Four weeks of 480, then two more Mondays of 240. Monday's average is
    // the mean of its six days; every other weekday keeps 480.
    const days = [
      ...sleepRun(28, 480),
      { local_date: '2026-12-07', values: { sleep: 240 } },
      { local_date: '2026-12-14', values: { sleep: 240 } },
    ];

    const bars = itemHistory(WITH_TARGETS, 'sleep', days).byWeekday;
    const monday = bars?.find(bar => weekdayIndex(bar.local_date) === 0);

    expect(monday?.average).toBe((480 * 4 + 240 * 2) / 6);
  });
});

function weekdayIndex(localDate: string): number {
  return (new Date(`${localDate}T12:00:00Z`).getUTCDay() + 6) % 7;
}

function frac(...values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}
