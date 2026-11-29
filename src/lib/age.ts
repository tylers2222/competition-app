/**
 * Screen 3's birth year, and the rule behind it.
 *
 * SPEC screen 3: the wheel lists this year minus 100 to this year minus 18,
 * oldest at the top, and opens on this year minus 30. The app is for adults
 * because the game has a money pot and the targets come from studies of
 * adults.
 *
 * The rule is a pure function of "now" so it can be checked at the boundary
 * rather than only in the middle.
 */

export const MIN_AGE = 18;
export const MAX_AGE = 100;
const DEFAULT_AGE = 30;

export type BirthYearRange = { min: number; max: number };

/**
 * S3-2. Inclusive at both ends: in 2026 that is 1926 to 2008, and someone
 * born in 2008 turns 18 during 2026, so the youngest listed year is exactly
 * the boundary and not a year inside it.
 */
export function birthYearRange(now: Date = new Date()): BirthYearRange {
  const thisYear = now.getFullYear();
  return { min: thisYear - MAX_AGE, max: thisYear - MIN_AGE };
}

/** S3-3: the wheel opens here. */
export function defaultBirthYear(now: Date = new Date()): number {
  return now.getFullYear() - DEFAULT_AGE;
}

/** Oldest first, as the wheel is drawn. */
export function birthYears(now: Date = new Date()): number[] {
  const { min, max } = birthYearRange(now);
  return Array.from({ length: max - min + 1 }, (_, index) => min + index);
}

export type BirthYearProblem = 'not-a-year' | 'too-young' | 'too-old';

/**
 * Every value is either accepted or given one reason. Returning a reason
 * rather than a boolean is what lets a caller say something useful instead
 * of refusing silently.
 */
export function validateBirthYear(
  year: unknown,
  now: Date = new Date(),
): { ok: true; year: number } | { ok: false; problem: BirthYearProblem } {
  if (typeof year !== 'number' || !Number.isInteger(year) || !Number.isFinite(year)) {
    return { ok: false, problem: 'not-a-year' };
  }
  const { min, max } = birthYearRange(now);
  if (year > max) return { ok: false, problem: 'too-young' };
  if (year < min) return { ok: false, problem: 'too-old' };
  return { ok: true, year };
}
