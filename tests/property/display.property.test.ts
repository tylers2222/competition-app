/**
 * The text the frame shows about other people: a crew's game line, the
 * friend count on screen 2's card, and the initials a face falls back to.
 * Screens 2 and 8 both rest on these (S2-1, S7-5, S8-2, X-8).
 *
 * The clock and the time zone are arguments, so each case states the moment
 * it is read at instead of depending on the machine's.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { friendCount, gameLine, initialsOf } from '../../src/lib/display';

const GAME = {
  startsAt: '2026-12-01T08:00:00Z',
  endsAt: '2026-12-07T21:59:59Z',
};

const BEFORE = new Date('2026-11-29T12:00:00Z');
const DURING = new Date('2026-12-03T12:00:00Z');
const AFTER = new Date('2026-12-09T12:00:00Z');

describe('the game line', () => {
  it('names the day the game starts, short on screen 2 and long on screen 8', () => {
    expect(gameLine(GAME, 'short', 'UTC', BEFORE)).toBe('Starts Tue 1 Dec.');
    expect(gameLine(GAME, 'long', 'UTC', BEFORE)).toBe('Game starts Tuesday 1 Dec.');
  });

  it('names the day it ends while it runs', () => {
    expect(gameLine(GAME, 'short', 'UTC', DURING)).toBe('Game on. Ends Mon 7 Dec.');
    expect(gameLine(GAME, 'long', 'UTC', DURING)).toBe('Game on. Ends Monday 7 Dec.');
  });

  it('says no game is set when there is none, or the last one is over', () => {
    expect(gameLine(null, 'short', 'UTC', DURING)).toBe('No game set yet.');
    expect(gameLine(GAME, 'short', 'UTC', AFTER)).toBe('No game set yet.');
    expect(gameLine(GAME, 'long', 'UTC', AFTER)).toBe('No game set yet.');
    expect(gameLine({ startsAt: GAME.startsAt, endsAt: null }, 'long', 'UTC', BEFORE)).toBe(
      'No game set yet.',
    );
  });

  it("reads the day in the person's own time zone", () => {
    // 08:00 UTC on 1 December is still 30 November in Honolulu, and the line
    // must not slide a day for a crew-mate abroad.
    expect(gameLine(GAME, 'short', 'Pacific/Honolulu', BEFORE)).toBe('Starts Mon 30 Nov.');
  });

  it('is one of the three lines for any moment', () => {
    const lines = ['Starts Tue 1 Dec.', 'Game on. Ends Mon 7 Dec.', 'No game set yet.'];

    fc.assert(
      fc.property(
        fc.date({ min: new Date('2026-01-01T00:00:00Z'), max: new Date('2027-01-01T00:00:00Z') }),
        now => {
          expect(lines).toContain(gameLine(GAME, 'short', 'UTC', now));
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe('the friend count', () => {
  it('says "1 friend" for one and counts the rest', () => {
    expect(friendCount(1)).toBe('1 friend');
    expect(friendCount(0)).toBe('0 friends');
    expect(friendCount(4)).toBe('4 friends');
    expect(friendCount(7)).toBe('7 friends');
  });

  it('is singular for one and plural for every other count', () => {
    fc.assert(
      fc.property(fc.nat({ max: 50 }), count => {
        expect(friendCount(count).endsWith('friend')).toBe(count === 1);
      }),
      { numRuns: 200 },
    );
  });
});

describe('the initials on a face with no selfie', () => {
  it('takes the first letter of each name, upper case', () => {
    expect(initialsOf('Tyler', 'Stewart')).toBe('TS');
    expect(initialsOf('tyler', 's')).toBe('TS');
  });

  it('is one letter when there is only one name', () => {
    expect(initialsOf('Tyler')).toBe('T');
    expect(initialsOf('Tyler', null)).toBe('T');
    expect(initialsOf('Tyler', '  ')).toBe('T');
  });

  it('is empty when there is no name at all', () => {
    expect(initialsOf(null, null)).toBe('');
  });
});
