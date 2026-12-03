/**
 * The lines the four pre-game screens show.
 *
 * Section 5 of the spec fixes some of this word for word: the eight rows of
 * "How points work" and the note under them, and the sentence a day with no
 * data carries. The rest is pinned because a rule hangs off it: no figure is
 * ever a 0 (X-15), food has no best day (N-6), and an item with no target
 * shows no "On target" figure (N-5).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { DayBar, ItemFacts } from '../../src/lib/item-history';
import {
  CREW_NOTE_NO_GAMES,
  POINT_RULES,
  POINT_RULES_NOTE,
  WINS_LABEL,
  countingStarts,
  crewNote,
  crewSubtitle,
  emptyDayNote,
  itemFactRows,
  itemNote,
  perDayFigure,
  pointsFigure,
  recordSubtitle,
  spanLabel,
  targetSubtitle,
  winsLine,
} from '../../src/lib/pre-game-copy';
import type { ItemKey, Target } from '../../src/lib/scoring';

const BEST: DayBar = { local_date: '2026-12-07', value: 520, onTarget: true };

function facts(over: Partial<ItemFacts>): ItemFacts {
  return { withData: 7, days: 7, onTarget: 5, average: 470, best: BEST, ...over };
}

describe('how points work', () => {
  it('has the spec’s eight rows, in its order and its words', () => {
    expect(POINT_RULES.map(rule => [rule.line, rule.says])).toStrictEqual([
      ['On your target', 'Full points'],
      ['Close to it', 'Part of the points'],
      ['A miss', 'Points off'],
      ['No data in time', 'Points off'],
      ['Days in a row on target', "Multiply that item's points"],
      ['A day off', 'Back to ×1'],
      ['A task you log', 'Points, with proof'],
      ['A challenge', 'The crew votes'],
    ]);
  });

  it('carries the spec’s note under the table', () => {
    expect(POINT_RULES_NOTE).toBe(
      'Your crew sees your points. Your numbers stay yours, unless you show them or a day is challenged.',
    );
  });

  it('names no point value and no multiplier size', () => {
    const table = [...POINT_RULES.map(rule => `${rule.line} ${rule.says}`), POINT_RULES_NOTE];

    for (const line of table) {
      // "×1" is the absence of a multiplier, which the spec's own row says.
      expect(line.replace('×1', '')).not.toMatch(/\d/u);
    }
  });

  it('says when counting starts, and says nothing when nothing counts', () => {
    expect(countingStarts('2026-12-07')).toBe('Counting starts Monday 7 Dec.');
    expect(countingStarts(null)).toBeUndefined();
  });
});

describe('a figure that is not in yet', () => {
  it('is a dash, never a zero (R-1, X-15)', () => {
    expect(pointsFigure(null)).toBe('—');
    expect(perDayFigure(null)).toBe('—');
  });

  it('keeps a total below zero, because a miss takes points off (R-2)', () => {
    expect(pointsFigure(-40)).toBe('−40');
    expect(pointsFigure(1760)).toBe('1,760');
    expect(perDayFigure(-2.25)).toBe('−2.3');
    expect(perDayFigure(251.4285)).toBe('251.4');
  });

  it('writes a real zero as a zero, which is a measured total and not a gap', () => {
    expect(pointsFigure(0)).toBe('0');
  });
});

describe('the item screen', () => {
  const EIGHT_HOURS: Target = { target: 480, target_max: null };

  it('names the target the server holds, and when there is none', () => {
    expect(targetSubtitle('sleep', EIGHT_HOURS, 'nights')).toBe('Your target is 8 h a night.');
    expect(targetSubtitle('walk', { target: 9000, target_max: null }, 'days')).toBe(
      'Your target is 9,000 a day.',
    );

    // Not "your target comes when the game starts": a member who joined
    // after `start_game()` ran never gets one for this game, and eat has
    // none until a weight is saved. The screen says only what it knows.
    expect(targetSubtitle('sleep', null, 'nights')).toBe('No target yet.');
    expect(targetSubtitle('eat', null, 'days')).toBe('No target yet.');
  });

  it('offers 7 days and 30 days', () => {
    expect(spanLabel(7)).toBe('7 days');
    expect(spanLabel(30)).toBe('30 days');
  });

  it('counts "on target" out of the days with data', () => {
    const rows = itemFactRows('sleep', facts({ onTarget: 18, withData: 28 }), 'nights');

    expect(rows[0]).toStrictEqual({ label: 'On target', value: '18 of 28 nights' });
  });

  it('shows days with data instead, for an item with no target (N-5)', () => {
    const rows = itemFactRows('sleep', facts({ onTarget: null, withData: 2 }), 'nights');

    expect(rows.map(row => row.label)).toStrictEqual([
      'Days with data',
      'Average',
      'Best night',
    ]);
    expect(rows[0]?.value).toBe('2 of 7');
  });

  it('gives food no Best row (N-6)', () => {
    const rows = itemFactRows('eat', facts({ best: null }), 'days');

    expect(rows.map(row => row.label)).toStrictEqual(['On target', 'Average']);
  });

  it('hides every figure for a window with no data, and counts the days', () => {
    const rows = itemFactRows('sleep', facts({ withData: 0, average: null, best: null }), 'nights');

    expect(rows).toStrictEqual([{ label: 'Days with data', value: '0 of 7' }]);
  });

  it('writes a dash for an average that is missing, never a zero (X-15)', () => {
    const rows = itemFactRows('sleep', facts({ withData: 3, average: null, best: null }), 'nights');

    expect(rows.find(row => row.label === 'Average')?.value).toBe('—');
  });

  it('says where the days come from, and when they start to count', () => {
    expect(itemNote('2026-12-07')).toBe(
      'From Apple Health. Only you see this. Nothing before Monday scores.',
    );

    expect(itemNote(null)).toBe('From Apple Health. Only you see this.');
  });

  it('says what a day with no data will cost, and never that it is not a miss', () => {
    const items: ItemKey[] = ['sleep', 'walk', 'gym', 'run', 'eat'];

    for (const item of items) {
      const note = emptyDayNote(item);

      expect(note).toContain('Once the game starts, a day like this takes points off.');
      expect(note).toContain('A grey tick is a day with no data.');
      // N-2: refused and empty look the same to the app, so the note cannot
      // claim either, and it never reassures that a dash is safe.
      expect(note).not.toMatch(/refus|denied|not a miss|does not count against/iu);
      expect(note).toContain('Health');
    }
  });
});

describe('the record and the crew', () => {
  it('counts the games with the crew', () => {
    expect(recordSubtitle('Northside', 4, null)).toBe('4 games with Northside.');
    expect(recordSubtitle('Northside', 1, '2026-12-07')).toBe('1 game with Northside.');
    expect(recordSubtitle('Northside', 0, '2026-12-07')).toBe('It starts Monday.');
    expect(recordSubtitle('Northside', 0, null)).toBe('No finished games yet.');
  });

  it('says who is in and when, and only who is in with no game', () => {
    expect(crewSubtitle(4, '2026-12-07')).toBe('4 are in for Monday 7 Dec.');
    expect(crewSubtitle(1, '2026-12-07')).toBe('1 is in for Monday 7 Dec.');
    expect(crewSubtitle(4, null)).toBe('4 members.');
    expect(crewSubtitle(1, null)).toBe('1 member.');
  });

  it('says which games the wins are counted from (C-2)', () => {
    expect(WINS_LABEL).toBe('Wins in the games you played');
    expect(crewNote(4)).toContain('Wins are counted from the 4 games you played with this crew.');
    expect(crewNote(1)).toContain('Wins are counted from the 1 game you played with this crew.');
  });

  it('does not promise that nobody sees a number, because a challenge does', () => {
    for (const note of [CREW_NOTE_NO_GAMES, crewNote(3)]) {
      expect(note).toContain(
        'Your numbers stay yours, unless you show them or a day is challenged.',
      );

      expect(note).not.toMatch(/nobody sees/iu);
    }
  });

  it('names a win by when it was, and says plainly when there is none', () => {
    expect(winsLine({ wins: 2, lastWinDay: '2026-11-14', wonLastGame: true })).toBe(
      'Won the last game',
    );

    expect(winsLine({ wins: 1, lastWinDay: '2026-10-17', wonLastGame: false })).toBe(
      'Won on 17 Oct',
    );

    expect(winsLine({ wins: 0, lastWinDay: null, wonLastGame: false })).toBe('No wins yet');
  });
});

describe('every line', () => {
  it('reads a date as the day it names, in any order of figures', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 364 }),
        fc.integer({ min: 0, max: 40 }),
        (offset, members) => {
          const day = new Date(Date.UTC(2026, 0, 1) + offset * 86_400_000)
            .toISOString()
            .slice(0, 10);

          // Noon UTC, so a date never slides a day: the weekday in the line
          // is the weekday of the date itself.
          const weekday = new Intl.DateTimeFormat('en-GB', {
            weekday: 'long',
            timeZone: 'UTC',
          }).format(new Date(`${day}T12:00:00Z`));

          expect(countingStarts(day)).toContain(weekday);
          expect(crewSubtitle(members, day)).toContain(weekday);
        },
      ),
      { numRuns: 400 },
    );
  });
});
