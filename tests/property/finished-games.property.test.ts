/**
 * Your record's figures, and the crew's wins.
 *
 * The rules under test are R-1 (the total is the sum of the frozen final
 * points), R-2 (a day and an item can be below zero, and an item at zero or
 * less takes no part of the share bar) and C-2 (wins come only from the games
 * the viewer played, and there are none to show with no past games).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { NO_WINS, crewWins, itemShares, recordFigures } from '../../src/lib/finished-games';
import type { ItemKey, MyRecord, Outcome, PastGames, RecordGame } from '../../src/lib/scoring';

type GameFacts = {
  id: string;
  firstDay: string;
  lastDay: string;
  outcome: Outcome | null;
  points: number | null;
  days: readonly number[];
  items?: readonly { item: ItemKey; points: number }[];
};

function game(facts: GameFacts): RecordGame {
  return {
    game_id: facts.id,
    first_day: facts.firstDay,
    last_day: facts.lastDay,
    place: facts.outcome === 'winner' ? 1 : facts.outcome === null ? null : 2,
    outcome: facts.outcome,
    final_points: facts.points,
    players: 4,
    by_day: facts.days.map((points, index) => ({
      local_date: dayAfter(facts.firstDay, index),
      points,
    })),
    by_item: [...(facts.items ?? [])],
  };
}

/** A local date read at noon UTC, as `copy.ts` reads one, plus whole days. */
function dayAfter(firstDay: string, index: number): string {
  const at = Date.parse(`${firstDay}T12:00:00Z`) + index * 86_400_000;

  return new Date(at).toISOString().slice(0, 10);
}

const SEPTEMBER = game({
  id: 'sep',
  firstDay: '2026-09-01',
  lastDay: '2026-09-13',
  outcome: 'winner',
  points: 1048,
  days: [40, 55, -2, 61],
  items: [
    { item: 'sleep', points: 300 },
    { item: 'walk', points: 200 },
    { item: 'eat', points: -20 },
  ],
});

const OCTOBER = game({
  id: 'oct',
  firstDay: '2026-10-05',
  lastDay: '2026-10-17',
  outcome: 'loser',
  points: 712,
  days: [30, 12, 70],
  items: [
    { item: 'sleep', points: 150 },
    { item: 'run', points: 90 },
  ],
});

/** Ended, but the results are not frozen, so it carries no final points. */
const NOVEMBER = game({
  id: 'nov',
  firstDay: '2026-11-02',
  lastDay: '2026-11-14',
  outcome: null,
  points: null,
  days: [20, 25],
});

const RECORD: MyRecord = { games: [SEPTEMBER, OCTOBER] };

describe('the record with no games', () => {
  it('has no total and no best day, and reports nothing as zero points', () => {
    const figures = recordFigures({ games: [] });

    expect(figures.games).toBe(0);
    expect(figures.wins).toBe(0);
    expect(figures.totalPoints).toBeNull();
    expect(figures.pointsADay).toBeNull();
    expect(figures.bestDay).toBeNull();
    expect(itemShares({ games: [] })).toStrictEqual([]);
  });
});

describe('the total', () => {
  it('is the sum of the frozen final points (R-1)', () => {
    expect(recordFigures(RECORD).totalPoints).toBe(1048 + 712);
    expect(recordFigures(RECORD).games).toBe(2);
    expect(recordFigures(RECORD).wins).toBe(1);
  });

  it('leaves out a game whose results are not frozen, and counts it as a game', () => {
    const figures = recordFigures({ games: [SEPTEMBER, OCTOBER, NOVEMBER] });

    expect(figures.totalPoints).toBe(1048 + 712);
    expect(figures.games).toBe(3);
    // The days of the unfrozen game are out too, so the two figures cover
    // the same games.
    expect(figures.pointsADay).toBe((1048 + 712) / 7);
  });

  it('is null while no game is frozen, which is not a total of zero', () => {
    const figures = recordFigures({ games: [NOVEMBER] });

    expect(figures.totalPoints).toBeNull();
    expect(figures.pointsADay).toBeNull();
  });

  it('is the sum of the frozen games for any record', () => {
    fc.assert(
      fc.property(
        fc.array(fc.option(fc.integer({ min: -500, max: 2000 }), { nil: null }), {
          maxLength: 8,
        }),
        points => {
          const games = points.map((value, index) =>
            game({
              id: `g${index}`,
              firstDay: '2026-01-05',
              lastDay: '2026-01-17',
              outcome: null,
              points: value,
              days: [1],
            }),
          );

          const frozen = points.flatMap(value => (value === null ? [] : [value]));
          const expected = frozen.length === 0 ? null : frozen.reduce((a, b) => a + b, 0);

          expect(recordFigures({ games }).totalPoints).toBe(expected);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('the best day', () => {
  it('is the highest day across every game, below zero days included', () => {
    expect(recordFigures(RECORD).bestDay).toStrictEqual({
      local_date: '2026-10-07',
      points: 70,
    });
  });

  it('can itself be below zero, because a miss takes points off (R-2)', () => {
    const bad = game({
      id: 'bad',
      firstDay: '2026-03-02',
      lastDay: '2026-03-14',
      outcome: 'loser',
      points: -6,
      days: [-4, -2, -9],
    });

    expect(recordFigures({ games: [bad] }).bestDay).toStrictEqual({
      local_date: '2026-03-03',
      points: -2,
    });
  });

  it('is never beaten by another day in the record', () => {
    fc.assert(
      fc.property(
        fc.array(fc.array(fc.integer({ min: -50, max: 90 }), { maxLength: 6 }), { maxLength: 4 }),
        groups => {
          const games = groups.map((days, index) =>
            game({
              id: `g${index}`,
              firstDay: '2026-02-02',
              lastDay: '2026-02-14',
              outcome: null,
              points: 10,
              days,
            }),
          );

          const best = recordFigures({ games }).bestDay;
          const every = groups.flat();

          if (every.length === 0) {
            expect(best).toBeNull();

            return;
          }

          expect(best?.points).toBe(Math.max(...every));
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('where the points came from', () => {
  it('adds each item up over every game, most first', () => {
    expect(itemShares(RECORD).map(share => [share.item, share.points])).toStrictEqual([
      ['sleep', 450],
      ['walk', 200],
      ['run', 90],
      ['eat', -20],
    ]);
  });

  it('gives an item at zero or less no part of the bar (R-2)', () => {
    const shares = itemShares(RECORD);
    const eat = shares.find(share => share.item === 'eat');

    expect(eat?.points).toBe(-20);
    expect(eat?.share).toBe(0);
  });

  it('shares out the points that were earned, and nothing more', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -200, max: 400 }), { minLength: 1, maxLength: 6 }),
        points => {
          const items: ItemKey[] = ['sleep', 'walk', 'gym', 'run', 'eat', 'rest'];

          const shares = itemShares({
            games: [
              game({
                id: 'one',
                firstDay: '2026-04-06',
                lastDay: '2026-04-18',
                outcome: null,
                points: 1,
                days: [1],
                items: points.map((value, index) => ({ item: items[index]!, points: value })),
              }),
            ],
          });

          const earned = points.filter(value => value > 0);
          const total = shares.reduce((carried, share) => carried + share.share, 0);

          expect(total).toBeCloseTo(earned.length === 0 ? 0 : 1, 10);

          for (const share of shares) {
            expect(share.share >= 0).toBe(true);
            expect(share.points > 0 || share.share === 0).toBe(true);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("the crew's wins", () => {
  const PAST: PastGames = {
    games: [
      {
        game_id: 'nov',
        first_day: '2026-11-02',
        last_day: '2026-11-14',
        ends_at: '2026-11-14T23:59:59Z',
        results_frozen_at: '2026-11-15T00:10:00Z',
        my_place: 2,
        my_outcome: 'loser',
        my_points: 900,
        players: 4,
        winners: [{ user_id: 'tyler', first_name: 'Tyler' }],
      },
      {
        game_id: 'oct',
        first_day: '2026-10-05',
        last_day: '2026-10-17',
        ends_at: '2026-10-17T23:59:59Z',
        results_frozen_at: '2026-10-18T00:10:00Z',
        my_place: 1,
        my_outcome: 'winner',
        my_points: 1048,
        players: 4,
        winners: [
          { user_id: 'me', first_name: 'Sam' },
          { user_id: 'tyler', first_name: 'Tyler' },
        ],
      },
    ],
  };

  it('counts a win in each game the viewer played, and names the latest', () => {
    const wins = crewWins(PAST);

    expect(wins.games).toBe(2);
    expect(wins.byMember.get('tyler')).toStrictEqual({
      wins: 2,
      lastWinDay: '2026-11-14',
      wonLastGame: true,
    });

    expect(wins.byMember.get('me')).toStrictEqual({
      wins: 1,
      lastWinDay: '2026-10-17',
      wonLastGame: false,
    });
  });

  it('has nothing to show with no past games, rather than zero for everyone (C-2)', () => {
    const wins = crewWins({ games: [] });

    expect(wins.games).toBe(0);
    expect(wins.byMember.size).toBe(0);
    expect(wins.byMember.get('tyler') ?? NO_WINS).toStrictEqual(NO_WINS);
  });

  it('never counts more wins than there are games', () => {
    fc.assert(
      fc.property(
        fc.array(fc.array(fc.constantFrom('a', 'b', 'c'), { maxLength: 3 }), { maxLength: 6 }),
        rounds => {
          const games: PastGames['games'] = rounds.map((winners, index) => ({
            game_id: `g${index}`,
            first_day: '2026-05-04',
            last_day: '2026-05-16',
            ends_at: '2026-05-16T23:59:59Z',
            results_frozen_at: '2026-05-17T00:10:00Z',
            my_place: 1,
            my_outcome: 'winner',
            my_points: 10,
            players: 3,
            // A game has one row per winner, so a joint win lists each once.
            winners: [...new Set(winners)].map(id => ({ user_id: id, first_name: id })),
          }));

          const wins = crewWins({ games });

          expect(wins.games).toBe(games.length);

          for (const [, held] of wins.byMember) {
            expect(held.wins).toBeLessThanOrEqual(wins.games);
            expect(held.wins).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
