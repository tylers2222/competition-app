/**
 * Screens 3 and 5 take a value and must either accept it or say exactly
 * what is wrong with it. These are the pure functions behind them, so the
 * rule can be checked at its boundary rather than only in the middle.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { MAX_AGE, MIN_AGE, birthYearRange, birthYears, defaultBirthYear, validateBirthYear } from '../../src/lib/age';
import type { BirthYearProblem } from '../../src/lib/age';
import type { WeightProblem } from '../../src/lib/weight';
import { amountFrom, proofLinkFrom } from '../../src/lib/scoring';
import {
  DEFAULT_KG,
  MAX_KG,
  MIN_KG,
  clampKg,
  displayValue,
  fromDisplayValue,
  kgToLb,
  validateWeightKg,
} from '../../src/lib/weight';

/** Every number, including NaN, the infinities, -0 and fractions. */
const anyNumber = fc.oneof(fc.double(), fc.integer(), fc.constantFrom(1900, 2099, 0, -1));

const YEAR_PROBLEMS: readonly BirthYearProblem[] = ['not-a-year', 'too-young', 'too-old'];

const WEIGHT_PROBLEMS: readonly WeightProblem[] = ['not-a-number', 'below-min', 'above-max'];

describe('birth year', () => {
  it('every value is accepted or given one reason', () => {
    fc.assert(
      fc.property(anyNumber, value => {
        const result = validateBirthYear(value);
        expect(result.ok || YEAR_PROBLEMS.includes(result.problem)).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });

  it('the 18-year boundary is exact', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2000, max: 2100 }), year => {
        const now = new Date(Date.UTC(year, 5, 15));
        const { max } = birthYearRange(now);

        expect(max).toBe(year - MIN_AGE);
        // Exactly 18 is in. One year younger is out. No gap, no overlap.
        expect(validateBirthYear(max, now).ok).toBe(true);
        expect(validateBirthYear(max + 1, now)).toEqual({ ok: false, problem: 'too-young' });
      }),
      { numRuns: 500 },
    );
  });

  it('the 100-year boundary is exact too', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2000, max: 2100 }), year => {
        const now = new Date(Date.UTC(year, 5, 15));
        const { min } = birthYearRange(now);

        expect(min).toBe(year - MAX_AGE);
        expect(validateBirthYear(min, now).ok).toBe(true);
        expect(validateBirthYear(min - 1, now)).toEqual({ ok: false, problem: 'too-old' });
      }),
      { numRuns: 500 },
    );
  });

  it('S3-2 and S3-3: the wheel lists exactly the valid years, and opens inside them', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2000, max: 2100 }), year => {
        const now = new Date(Date.UTC(year, 5, 15));
        const years = birthYears(now);
        const { min, max } = birthYearRange(now);

        expect(years[0]).toBe(min);
        expect(years[years.length - 1]).toBe(max);
        expect(years).toHaveLength(MAX_AGE - MIN_AGE + 1);

        for (const listed of years) expect(validateBirthYear(listed, now).ok).toBe(true);

        expect(years).toContain(defaultBirthYear(now));
      }),
      { numRuns: 300 },
    );
  });
});

describe('weight', () => {
  it('every value is accepted or given one reason', () => {
    fc.assert(
      fc.property(anyNumber, value => {
        const result = validateWeightKg(value);
        expect(result.ok || WEIGHT_PROBLEMS.includes(result.problem)).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });

  it('S5-3: the range boundaries are exact and clamping never leaves them', () => {
    expect(validateWeightKg(MIN_KG).ok).toBe(true);
    expect(validateWeightKg(MAX_KG).ok).toBe(true);
    expect(validateWeightKg(MIN_KG - 0.1)).toEqual({ ok: false, problem: 'below-min' });
    expect(validateWeightKg(MAX_KG + 0.1)).toEqual({ ok: false, problem: 'above-max' });
    expect(validateWeightKg(DEFAULT_KG).ok).toBe(true);

    fc.assert(
      fc.property(fc.double({ min: -1e6, max: 1e6, noNaN: true }), value => {
        const clamped = clampKg(value);
        expect(clamped).toBeGreaterThanOrEqual(MIN_KG);
        expect(clamped).toBeLessThanOrEqual(MAX_KG);
        expect(validateWeightKg(clamped).ok).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });

  it('S5-4: switching the unit back and forth never changes the weight', () => {
    const kilos = fc
      .integer({ min: MIN_KG * 10, max: MAX_KG * 10 })
      .map(tenths => tenths / 10);

    fc.assert(
      fc.property(kilos, kg => {
        let current = kg;

        // Five times each way, as the criterion says.
        for (let round = 0; round < 5; round++) {
          const shownInPounds = displayValue(current, 'lb');
          const shownInKilos = displayValue(current, 'kg');
          expect(shownInPounds).toBeCloseTo(kgToLb(current), 5);
          expect(shownInKilos).toBeCloseTo(current, 5);
          // Switching does not write, so the stored value is untouched.
          current = fromDisplayValue(shownInKilos, 'kg');
        }

        expect(current).toBeCloseTo(kg, 5);
      }),
      { numRuns: 2000 },
    );
  });

  it('S5-2: the defaults are the ones the spec names', () => {
    expect(DEFAULT_KG).toBe(70);
    expect(displayValue(70, 'kg')).toBe(70);
    expect(displayValue(70, 'lb')).toBe(154.3);
  });
});

describe('what is typed into Log (L-3, L-4)', () => {
  it('reads a comma decimal as a decimal', () => {
    // iOS shows the decimal pad its region asks for, so "1,5" is what a
    // German keyboard gives for one and a half. `Number` makes NaN of it,
    // which left "Log it" grey with a valid number on the screen.
    expect(amountFrom('1,5')).toBe(1.5);
    expect(amountFrom('1.5')).toBe(1.5);
    expect(amountFrom(' 2 ')).toBe(2);

    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999 }), fc.integer({ min: 0, max: 99 }), (whole, part) => {
        const fraction = String(part).padStart(2, '0');

        expect(amountFrom(`${whole},${fraction}`)).toBe(Number(`${whole}.${fraction}`));
      }),
      { numRuns: 500 },
    );
  });

  it('a value that is not one number stays NaN, so the button stays grey', () => {
    for (const typed of ['', '  ', 'two', '1,5,6', '1 5', '1-2', 'NaN']) {
      expect(Number.isNaN(amountFrom(typed))).toBe(true);
    }

    // A separator with nothing after it yet is a number half typed, not a
    // refusal: "1," is 1 until the next key.
    expect(amountFrom('1,')).toBe(1);
  });

  it('L-4: a pasted link with no scheme is read as one', () => {
    // The frame's own example has no "https://", and the server takes only
    // a URL, so refusing it failed the paste the frame draws.
    expect(proofLinkFrom('github.com/dan-ok/ledger/pull/41')).toEqual({
      kind: 'link',
      url: 'https://github.com/dan-ok/ledger/pull/41',
    });
    expect(proofLinkFrom(' https://example.com/x ')).toEqual({
      kind: 'link',
      url: 'https://example.com/x',
    });
    expect(proofLinkFrom('http://example.com')).toEqual({
      kind: 'link',
      url: 'http://example.com',
    });
  });

  it('L-4: anything the server would refuse is refused here instead', () => {
    for (const typed of ['', 'not a link', 'hello', 'ftp://example.com', 'example', 'a.b c']) {
      expect(proofLinkFrom(typed)).toBeNull();
    }

    // Whatever it accepts is something the server's own check takes.
    fc.assert(
      fc.property(fc.webUrl(), url => {
        const link = proofLinkFrom(url);

        if (link?.kind === 'link') expect(link.url).toMatch(/^https?:\/\//);
      }),
      { numRuns: 300 },
    );
  });
});
