/**
 * `dayOnTarget` is the app's copy of one decision the server already makes:
 * the `'day'` branch of `score_input`. N-4 says the two must agree, so the
 * cases here are the three steps of that branch, in its order, with the
 * numbers the migration seeds for scoring version 1 (sleep 8 h on a 15 min
 * grid, walk 9,000 steps on a 100 step grid, eat a band per person on a
 * 50 kcal grid).
 *
 * The eat figures are the ones the target rules give an 80 kg member who is
 * cutting: 28, 33, 20 and 50 kcal per kg, each rounded to the 50 kcal grid.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { dayOnTarget } from '../../src/lib/on-target';
import type { DayScoringConfig } from '../../src/lib/on-target';
import type { ScoringConfig } from '../../src/lib/scoring';

/**
 * Every caller holds what `scoringConfig(gameId)` returned, so `ScoringConfig`
 * has to be one of these. Nothing but the compiler can check that, and if it
 * stops being true the annotation below stops compiling.
 */
type ServerConfigFits = ScoringConfig extends DayScoringConfig ? true : false;

const CONFIG: DayScoringConfig = {
  items: [
    { key: 'sleep', rounding_step: 15 },
    { key: 'walk', rounding_step: 100 },
    { key: 'gym', rounding_step: 5 },
    { key: 'eat', rounding_step: 50 },
  ],
  my_targets: {
    sleep: { target: 480, target_max: null, safe_min: 300, safe_max: 840 },
    walk: { target: 9000, target_max: null, safe_min: null, safe_max: null },
    eat: { target: 2250, target_max: 2650, safe_min: 1600, safe_max: 4000 },
  },
};

describe('the config a screen already holds', () => {
  it('is accepted as it is, so a screen passes scoringConfig(gameId) straight in', () => {
    const fits: ServerConfigFits = true;

    expect(fits).toBe(true);
  });
});

describe('a member with no target for the item', () => {
  it('is neither on target nor off it, so no screen draws a line', () => {
    fc.assert(
      fc.property(fc.integer({ min: -10_000, max: 100_000 }), value => {
        expect(dayOnTarget(CONFIG, 'gym', value)).toBeNull();
        expect(dayOnTarget(CONFIG, 'run', value)).toBeNull();
        expect(dayOnTarget(CONFIG, 'rest', value)).toBeNull();
      }),
      { numRuns: 300 },
    );
  });
});

describe('the item grid', () => {
  it('counts 7 h 53 as 8 h and 7 h 52 as 7 h 45, as the 15 min grid does', () => {
    expect(dayOnTarget(CONFIG, 'sleep', 480)).toBe(true);
    expect(dayOnTarget(CONFIG, 'sleep', 473)).toBe(true);
    expect(dayOnTarget(CONFIG, 'sleep', 472)).toBe(false);
  });

  it('rounds half a step up, so 8,950 steps reach a 9,000 step target', () => {
    expect(dayOnTarget(CONFIG, 'walk', 8950)).toBe(true);
    expect(dayOnTarget(CONFIG, 'walk', 8949)).toBe(false);
  });

  it('gives one answer for every value that lands on the same grid point', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: -50, max: 49 }),
        (point, offset) => {
          const value = point * 100;

          expect(dayOnTarget(CONFIG, 'walk', value + offset)).toBe(
            dayOnTarget(CONFIG, 'walk', value),
          );
        },
      ),
      { numRuns: 500 },
    );
  });

  it('compares the value as it stands when the config carries no grid for the item', () => {
    const noGrid: DayScoringConfig = { items: [{ key: 'walk' }], my_targets: CONFIG.my_targets };

    expect(dayOnTarget(noGrid, 'walk', 8999)).toBe(false);
    expect(dayOnTarget(noGrid, 'walk', 9000)).toBe(true);
  });
});

describe('the safe floor and the safe ceiling', () => {
  it('refuses a day past a limit however far it beats the target', () => {
    expect(dayOnTarget(CONFIG, 'sleep', 840)).toBe(true);
    expect(dayOnTarget(CONFIG, 'sleep', 848)).toBe(false);
    expect(dayOnTarget(CONFIG, 'eat', 4100)).toBe(false);
  });

  it('checks the limit after the grid, so 14 h 01 of sleep is still 14 h', () => {
    expect(dayOnTarget(CONFIG, 'sleep', 841)).toBe(true);
  });

  it('is false for every value outside the limits by more than half a step', () => {
    fc.assert(
      fc.property(fc.integer({ min: 849, max: 5000 }), value => {
        expect(dayOnTarget(CONFIG, 'sleep', value)).toBe(false);
      }),
      { numRuns: 300 },
    );

    fc.assert(
      fc.property(fc.integer({ min: 0, max: 292 }), value => {
        expect(dayOnTarget(CONFIG, 'sleep', value)).toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});

describe('a target with a band', () => {
  it('is on target inside the band and off it on either side', () => {
    expect(dayOnTarget(CONFIG, 'eat', 2250)).toBe(true);
    expect(dayOnTarget(CONFIG, 'eat', 2400)).toBe(true);
    expect(dayOnTarget(CONFIG, 'eat', 2650)).toBe(true);
    expect(dayOnTarget(CONFIG, 'eat', 2200)).toBe(false);
    expect(dayOnTarget(CONFIG, 'eat', 2700)).toBe(false);
  });

  it('never counts a day over the band as on target (check 5)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2676, max: 10_000 }), value => {
        expect(dayOnTarget(CONFIG, 'eat', value)).toBe(false);
      }),
      { numRuns: 400 },
    );
  });
});

describe('a target with no band and no limits', () => {
  it('stays on target once the value passes it', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 60_000 }),
        fc.integer({ min: 0, max: 60_000 }),
        (first, second) => {
          const lower = Math.min(first, second);
          const higher = Math.max(first, second);

          if (dayOnTarget(CONFIG, 'walk', lower) === true) {
            expect(dayOnTarget(CONFIG, 'walk', higher)).toBe(true);
          }
        },
      ),
      { numRuns: 500 },
    );
  });
});
