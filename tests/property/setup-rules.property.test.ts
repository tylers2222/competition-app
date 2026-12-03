/**
 * The setup rules over every day and every amount, not the handful a example
 * would reach. `setup-rules.ts` is pure and takes "today" as an argument, so
 * this drives the real functions and needs no clock and no mock.
 *
 * The rules are SPEC sections 4 (G-3, G-4, G-5) and the date behaviour
 * docs/game-setup.md asks of the rows.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  BUY_IN_STOPS,
  MAX_BUY_IN_CENTS,
  MAX_LENGTH_DAYS,
  MIN_LENGTH_DAYS,
  OPENING_DRAFT,
  addDays,
  buyInDown,
  buyInUp,
  datesOf,
  daysBetween,
  mayBeFirstDay,
  mayBeLastDay,
  monthGrid,
  withFirstDay,
  withLastDay,
  type LocalDate,
} from '../../src/lib/setup-rules';

/** Any local day from 1970 to 2100, which covers every leap year and offset. */
const day = fc
  .date({ min: new Date('1970-01-01T00:00:00Z'), max: new Date('2100-01-01T00:00:00Z'), noInvalidDate: true })
  .map((at): LocalDate => at.toISOString().slice(0, 10));

const length = fc.integer({ min: MIN_LENGTH_DAYS, max: MAX_LENGTH_DAYS });

const cents = fc.integer({ min: 0, max: MAX_BUY_IN_CENTS / 100 }).map(dollars => dollars * 100);

const draft = fc.record({
  firstDay: fc.option(day, { nil: null }),
  lengthDays: length,
  buyInCents: cents,
  repeats: fc.boolean(),
});

describe('the dates the rows open on', () => {
  it('opens on tomorrow and 7 days, whatever day it is (G-3, G-4)', () => {
    fc.assert(
      fc.property(day, today => {
        const dates = datesOf(OPENING_DRAFT, today);

        expect(dates.firstDay).toBe(addDays(today, 1));
        expect(dates.lengthDays).toBe(7);
        expect(daysBetween(dates.firstDay, dates.lastDay)).toBe(6);
      }),
    );
  });

  it('follows the current day until a day is picked, then keeps the pick', () => {
    fc.assert(
      fc.property(day, fc.integer({ min: 1, max: 400 }), (today, ahead) => {
        const later = addDays(today, ahead);

        // Untouched: a screen left open over midnight offers the new tomorrow.
        expect(datesOf(OPENING_DRAFT, later).firstDay).toBe(addDays(later, 1));

        // Picked: the day they chose survives every later midnight.
        const picked = withFirstDay(OPENING_DRAFT, addDays(today, 30), today);

        expect(datesOf(picked, today).firstDay).toBe(addDays(today, 30));
        expect(datesOf(picked, later).firstDay).toBe(addDays(today, 30));
      }),
    );
  });

  it('never offers a first day before tomorrow (G-3)', () => {
    fc.assert(
      fc.property(draft, day, day, (current, today, wanted) => {
        const moved = withFirstDay(current, wanted, today);

        expect(datesOf(moved, today).firstDay >= addDays(today, 1)).toBe(true);
        expect(mayBeFirstDay(today, today)).toBe(false);
        expect(mayBeFirstDay(addDays(today, 1), today)).toBe(true);
      }),
    );
  });

  it('keeps the length when the start moves, so the end moves with it', () => {
    fc.assert(
      fc.property(draft, day, day, (current, today, wanted) => {
        const before = datesOf(current, today);
        const after = datesOf(withFirstDay(current, wanted, today), today);

        expect(after.lengthDays).toBe(before.lengthDays);
        expect(daysBetween(after.firstDay, after.lastDay)).toBe(after.lengthDays - 1);
      }),
    );
  });

  it('is 1 to 90 days long, however the end is moved (G-4)', () => {
    fc.assert(
      fc.property(draft, day, day, (current, today, wanted) => {
        const dates = datesOf(withLastDay(current, wanted, today), today);

        expect(dates.lengthDays).toBeGreaterThanOrEqual(MIN_LENGTH_DAYS);
        expect(dates.lengthDays).toBeLessThanOrEqual(MAX_LENGTH_DAYS);
        expect(dates.lastDay >= dates.firstDay).toBe(true);
        expect(daysBetween(dates.firstDay, dates.lastDay)).toBe(dates.lengthDays - 1);
      }),
    );
  });

  it('allows exactly the last days a 1 to 90 day game can end on', () => {
    fc.assert(
      fc.property(day, first => {
        expect(mayBeLastDay(addDays(first, -1), first)).toBe(false);
        expect(mayBeLastDay(first, first)).toBe(true);
        expect(mayBeLastDay(addDays(first, MAX_LENGTH_DAYS - 1), first)).toBe(true);
        expect(mayBeLastDay(addDays(first, MAX_LENGTH_DAYS), first)).toBe(false);
      }),
    );
  });

  it('draws one whole month, Monday first, with no neighbouring days', () => {
    fc.assert(
      fc.property(day, anyDay => {
        const firstOfMonth = `${anyDay.slice(0, 7)}-01`;
        const grid = monthGrid(firstOfMonth);
        const days = grid.flatMap(entry => (entry === null ? [] : [entry]));

        // Every day of this month, once, in order, and nothing else: the
        // day number is the testID, so two of them would collide.
        expect(new Set(days).size).toBe(days.length);
        expect(days.every(entry => entry.slice(0, 7) === firstOfMonth.slice(0, 7))).toBe(true);
        expect(days[0]).toBe(firstOfMonth);
        expect(addDays(days[days.length - 1] ?? '', 1).endsWith('-01')).toBe(true);

        // The blanks are only at the front, and put the 1st under its weekday.
        const blanks = grid.findIndex(entry => entry !== null);

        expect(grid.slice(0, blanks).every(entry => entry === null)).toBe(true);
        expect(blanks).toBe((new Date(`${firstOfMonth}T00:00:00Z`).getUTCDay() + 6) % 7);
      }),
    );
  });
});

describe('the buy-in', () => {
  it('stays a whole amount from 0 to 1,000 (G-5)', () => {
    fc.assert(
      fc.property(cents, amount => {
        for (const next of [buyInUp(amount), buyInDown(amount)]) {
          expect(next).toBeGreaterThanOrEqual(0);
          expect(next).toBeLessThanOrEqual(MAX_BUY_IN_CENTS);
          expect(next % 100).toBe(0);
        }
      }),
    );
  });

  it('steps 5 up to 50, 10 up to 100, then 50', () => {
    fc.assert(
      fc.property(fc.constantFrom(...BUY_IN_STOPS), stop => {
        const dollars = stop / 100;
        const step = dollars < 50 ? 5 : dollars < 100 ? 10 : 50;

        if (stop < MAX_BUY_IN_CENTS) expect(buyInUp(stop)).toBe(stop + step * 100);
      }),
    );
  });

  it('comes back down to the amount it went up from', () => {
    fc.assert(
      fc.property(fc.constantFrom(...BUY_IN_STOPS), stop => {
        if (stop < MAX_BUY_IN_CENTS) expect(buyInDown(buyInUp(stop))).toBe(stop);

        if (stop > 0) expect(buyInUp(buyInDown(stop))).toBe(stop);
      }),
    );
  });

  it('stops at both ends rather than running past them', () => {
    expect(buyInDown(0)).toBe(0);
    expect(buyInUp(MAX_BUY_IN_CENTS)).toBe(MAX_BUY_IN_CENTS);
  });
});
