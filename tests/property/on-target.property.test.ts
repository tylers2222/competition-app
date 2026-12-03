/**
 * `onTarget` against the rules the server's `score_input` holds for a day
 * (N-4), driven over many configurations.
 *
 * The cases build `scoring_config` as the server sends it: `rounding_step`
 * on an item, `safe_min` and `safe_max` on a target. `scoring.ts` leaves
 * those three off its types, so they are declared here once and the config
 * stays assignable to `ScoringConfig`.
 *
 * No number is written into the function under test, so every case states
 * the grid, the target and the safe range it reads at.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { onTarget } from '../../src/lib/on-target';
import { ITEM_KEYS } from '../../src/lib/scoring';
import type { ItemKey, ScoringConfig, ScoringItem, Target } from '../../src/lib/scoring';

type ServerTarget = Target & { safe_min: number | null; safe_max: number | null };

type ServerItem = ScoringItem & { unit: string; rounding_step?: number };

type ServerConfig = Omit<ScoringConfig, 'items' | 'my_targets'> & {
  items: ServerItem[];
  my_targets: Partial<Record<ItemKey, ServerTarget>>;
};

/** The rounding steps the two seeded versions use, and two finer ones. */
const STEPS = [0.25, 0.5, 1, 5, 15, 50, 100, 250] as const;

function item(key: ItemKey, roundingStep: number): ServerItem {
  return {
    key,
    name: key,
    bucket: 'non_negotiable',
    measured_by: 'health',
    unit: 'minutes',
    rounding_step: roundingStep,
    max_points: 8,
    miss_penalty: 2,
    absent_means: 'no_data',
    final_when: 'on_data',
    loggable: false,
    day_word: 'days',
    shows_time: false,
    sort_order: 1,
  };
}

function target(over: Partial<ServerTarget> & { target: number }): ServerTarget {
  return { target_max: null, safe_min: null, safe_max: null, ...over };
}

function config(
  items: ServerItem[],
  myTargets: Partial<Record<ItemKey, ServerTarget>>,
): ScoringConfig {
  const built: ServerConfig = {
    scoring_version: 1,
    time_zone: 'Europe/London',
    data_deadline_hours: 36,
    steps: [],
    items,
    my_targets: myTargets,
  };

  return built;
}

/** One item with a grid and a target on that grid, which is how a game sets one. */
function onGrid(key: ItemKey, step: number, multiple: number, over: Partial<ServerTarget> = {}) {
  const floor = step * multiple;

  return {
    config: config([item(key, step)], { [key]: target({ target: floor, ...over }) }),
    target: floor,
  };
}

const anItem = fc.constantFrom(...ITEM_KEYS);
const aStep = fc.constantFrom(...STEPS);

/** A target of 1 to 200 steps, so there is room below it for a miss. */
const aMultiple = fc.integer({ min: 1, max: 200 });

describe('onTarget', () => {
  it('is null for an item the game set no target for', () => {
    fc.assert(
      fc.property(anItem, anItem, aStep, aMultiple, (withTarget, other, step, multiple) => {
        fc.pre(withTarget !== other);

        const built = config([item(withTarget, step), item(other, step)], {
          [withTarget]: target({ target: step * multiple }),
        });

        // Spec check 19: one item without a target leaves the rest alone.
        expect(onTarget(built, other, step * multiple)).toBeNull();
        expect(onTarget(built, withTarget, step * multiple)).toBe(true);
      }),
    );
  });

  it('is null for every item when the game set no targets at all', () => {
    fc.assert(
      fc.property(anItem, aStep, fc.double({ min: 0, max: 100_000, noNaN: true }), (key, step, value) => {
        expect(onTarget(config([item(key, step)], {}), key, value)).toBeNull();
      }),
    );
  });

  it('reads a floor target as "this much or more", on the item\'s grid', () => {
    fc.assert(
      fc.property(anItem, aStep, aMultiple, (key, step, multiple) => {
        const { config: built, target: floor } = onGrid(key, step, multiple);

        expect(onTarget(built, key, floor)).toBe(true);
        expect(onTarget(built, key, floor + step)).toBe(true);
        // Inside half a step the grid pulls the day up onto the target.
        expect(onTarget(built, key, floor - step / 4)).toBe(true);
        expect(onTarget(built, key, floor - (step * 3) / 4)).toBe(false);
        expect(onTarget(built, key, 0)).toBe(false);
      }),
    );
  });

  it('never turns a day on target into a miss when the day got bigger', () => {
    fc.assert(
      fc.property(
        anItem,
        aStep,
        aMultiple,
        fc.double({ min: 0, max: 50_000, noNaN: true }),
        fc.double({ min: 0, max: 50_000, noNaN: true }),
        (key, step, multiple, value, more) => {
          const { config: built } = onGrid(key, step, multiple);

          if (onTarget(built, key, value) === true) {
            expect(onTarget(built, key, value + more)).toBe(true);
          }
        },
      ),
    );
  });

  it('reads a band as "inside it", and over it is not on target', () => {
    fc.assert(
      fc.property(anItem, aStep, aMultiple, fc.integer({ min: 1, max: 20 }), (key, step, multiple, width) => {
        const { config: built, target: low } = onGrid(key, step, multiple, {
          target_max: step * (multiple + width),
        });

        const high = step * (multiple + width);

        expect(onTarget(built, key, low)).toBe(true);
        expect(onTarget(built, key, high)).toBe(true);
        expect(onTarget(built, key, (low + high) / 2)).toBe(true);
        // N-4: over the band is not on target, however far over.
        expect(onTarget(built, key, high + (step * 3) / 4)).toBe(false);
        expect(onTarget(built, key, high * 2 + step)).toBe(false);
        expect(onTarget(built, key, low - (step * 3) / 4)).toBe(false);
      }),
    );
  });

  it('is false past the safe ceiling, even well over a floor target', () => {
    fc.assert(
      fc.property(anItem, aStep, aMultiple, fc.integer({ min: 1, max: 50 }), (key, step, multiple, over) => {
        const ceiling = step * (multiple + over);
        const { config: built, target: floor } = onGrid(key, step, multiple, { safe_max: ceiling });

        expect(onTarget(built, key, floor)).toBe(true);
        expect(onTarget(built, key, ceiling)).toBe(true);
        expect(onTarget(built, key, ceiling + (step * 3) / 4)).toBe(false);
      }),
    );
  });

  it('is false below the safe floor, whatever the target asks', () => {
    fc.assert(
      fc.property(
        anItem,
        aStep,
        aMultiple,
        fc.integer({ min: 1, max: 50 }),
        (key, step, multiple, under) => {
          const safeMin = step * multiple;

          // A target under the safe floor is not how a game is set up. The
          // server tests the safe range first all the same, so a day under
          // the floor earns nothing and is never on target (DM step 3).
          const built = config([item(key, step)], {
            [key]: target({ target: step * Math.max(1, multiple - under), safe_min: safeMin }),
          });

          expect(onTarget(built, key, safeMin)).toBe(true);
          expect(onTarget(built, key, safeMin - (step * 3) / 4)).toBe(false);
        },
      ),
    );
  });

  it('answers a boolean or null for any value, and never throws', () => {
    fc.assert(
      fc.property(
        anItem,
        aStep,
        fc.double({ min: 0, max: 1_000_000, noNaN: true }),
        fc.double({ min: 0.01, max: 1_000_000, noNaN: true }),
        (key, step, value, floor) => {
          const built = config([item(key, step)], { [key]: target({ target: floor }) });
          const answer = onTarget(built, key, value);

          expect(answer === true || answer === false).toBe(true);
        },
      ),
    );
  });

  it('makes an item a plain-number row when the payload drops its grid', () => {
    fc.assert(
      fc.property(anItem, aStep, aMultiple, (key, step, multiple) => {
        const floor = step * multiple;
        const withGrid = item(key, step);

        const noStep = config([{ ...withGrid, rounding_step: undefined }], {
          [key]: target({ target: floor }),
        });

        const noItem = config([], { [key]: target({ target: floor }) });

        // N-5: no grid to round on means no square anyone could trust.
        expect(onTarget(noStep, key, floor)).toBeNull();
        expect(onTarget(noItem, key, floor)).toBeNull();
        // The same payload with the grid back does answer.
        expect(onTarget(config([withGrid], { [key]: target({ target: floor }) }), key, floor)).toBe(
          true,
        );
      }),
    );
  });

  it('rounds the way the seeded sleep item does', () => {
    // sleep: 15 minute grid, an 8 h target. 7 h 53 is "8 h 10 of 8 h"'s
    // neighbour on the grid; 7 h 52 is a step below it.
    const built = config([item('sleep', 15)], { sleep: target({ target: 480 }) });

    expect(onTarget(built, 'sleep', 473)).toBe(true);
    expect(onTarget(built, 'sleep', 472)).toBe(false);
    expect(onTarget(built, 'sleep', 490)).toBe(true);
  });
});
