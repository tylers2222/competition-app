/**
 * Whether one of the member's own days reached their target, decided on the
 * phone with the server's test.
 *
 * N-4: the squares on Home and the faded bars on an item screen have to
 * agree with the score, so this is `score_input`'s `kind = 'day'` branch
 * (supabase/migrations/20261130120000_home_scoring.sql, `score_input`) in
 * the same order: the item's rounding grid, then the safe floor and ceiling,
 * then the target or the band. Nothing here holds a number of its own
 * (SC-12, X-14).
 *
 * `scoring_config` sends `rounding_step` on an item and `safe_min` and
 * `safe_max` on a target, and `scoring.ts` transcribes neither. The two
 * types below name them as the payload may or may not carry them, and every
 * read goes through `sentNumber`, so a payload that drops one leaves the
 * item a plain-number row (N-5) rather than a square that disagrees with
 * the score.
 */
import { itemOf, targetOf } from './scoring';
import type { ItemKey, ScoringConfig, ScoringItem, Target } from './scoring';

/** `scoring_items.rounding_step`, the item's no-drift grid. */
type SentItem = ScoringItem & { rounding_step?: number | null };

/** `game_targets.safe_min` and `.safe_max`, the floor and the ceiling. */
type SentTarget = Target & { safe_min?: number | null; safe_max?: number | null };

/** The five numbers `score_input` reads for a day, once they are known good. */
type DayTest = {
  roundingStep: number;
  target: number;
  /** Eat's band ceiling. Null is a floor target. */
  targetMax: number | null;
  safeMin: number | null;
  safeMax: number | null;
};

/**
 * Whether the day reached the target. Null when there is no target to test
 * it against, which is the plain-number row of N-5.
 */
export function onTarget(config: ScoringConfig, item: ItemKey, value: number): boolean | null {
  const test = dayTestFor(config, item);

  if (!test) return null;

  const rounded = roundToStep(value, test.roundingStep);

  // Past the floor or the ceiling nothing scores, so no such day is on
  // target however close to the target it lands (DM step 3).
  if (test.safeMin !== null && rounded < test.safeMin) return false;

  if (test.safeMax !== null && rounded > test.safeMax) return false;

  if (test.targetMax !== null) return rounded >= test.target && rounded <= test.targetMax;

  return rounded >= test.target;
}

/**
 * Whether this item has a target `onTarget` can test a day against, which is
 * what decides between a row of squares and a plain-number row (N-5). One
 * answer for both, so the two cannot disagree.
 */
export function hasTarget(config: ScoringConfig, item: ItemKey): boolean {
  return dayTestFor(config, item) !== null;
}

/** Whether the target is a band, as eat's is. A band is never met early. */
export function isBandTarget(config: ScoringConfig, item: ItemKey): boolean {
  const test = dayTestFor(config, item);

  return test !== null && test.targetMax !== null;
}

function dayTestFor(config: ScoringConfig, item: ItemKey): DayTest | null {
  const sentTarget: SentTarget | null = targetOf(config, item);

  if (!sentTarget) return null;

  const sentItem: SentItem | null = itemOf(config, item);
  const roundingStep = sentNumber(sentItem?.rounding_step);
  const floor = sentNumber(sentTarget.target);

  if (roundingStep === null || roundingStep <= 0 || floor === null) return null;

  return {
    roundingStep,
    target: floor,
    targetMax: sentNumber(sentTarget.target_max),
    safeMin: sentNumber(sentTarget.safe_min),
    safeMax: sentNumber(sentTarget.safe_max),
  };
}

/**
 * The no-drift grid (DM "No drift", step 1): 6 h 02 and 6 h 04 are the same
 * input, so they cannot score differently.
 *
 * Postgres rounds a numeric half away from zero and divides it exactly.
 * Doing the same in binary floating point leaves 2.0999999999999996 where
 * the server holds 2.1, which would turn a day that lands exactly on its
 * target into a miss, so each step cuts the drift off at twelve significant
 * digits.
 */
function roundToStep(value: number, step: number): number {
  const quotient = trim(value / step);
  const whole = quotient < 0 ? -Math.round(-quotient) : Math.round(quotient);

  return trim(whole * step);
}

function trim(value: number): number {
  return Number(value.toPrecision(12));
}

/**
 * A number the payload may not carry. `Number.isFinite` coerces nothing, so
 * a missing key, a null and a number sent as text all read the same here.
 */
function sentNumber(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;

  return Number.isFinite(value) ? value : null;
}
