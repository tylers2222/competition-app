/**
 * What a pre-game screen may read from the game `game_board` sends it, and
 * whether the caller is a player in it.
 *
 * `game_board` sends the game that is running, else the one starting next,
 * else the one that ended last. The last of the three is the one these rules
 * exist for: its dates are behind us, its targets are spent, and its pot
 * closed. Every case below names the state it is about.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { gameFacts, playsGame } from '../../src/lib/game-facts';
import type { Game, GameBoard, GameState } from '../../src/lib/scoring';

function game(state: GameState): Game {
  return {
    id: `game-${state}`,
    starts_at: '2026-12-07T00:00:00Z',
    ends_at: '2026-12-20T23:59:59Z',
    first_day: '2026-12-07',
    last_day: '2026-12-20',
    time_zone: 'Europe/London',
    state,
    health: { night_starts_at_hour: 18, workout_types: { gym: [50, 20] } },
  };
}

function board(over: Partial<GameBoard>): GameBoard {
  return {
    crew: { id: 'crew', name: 'Northside' },
    game: game('upcoming'),
    me: 'me',
    players: [],
    ...over,
  };
}

function player(userId: string) {
  return {
    user_id: userId,
    first_name: userId,
    photo_path: null,
    total: 0,
    place: 1,
    joint: false,
    today: 0,
    by_day: [],
    latest: null,
  };
}

describe('a game still to come', () => {
  it('gives its dates, its targets and its pot', () => {
    const facts = gameFacts(game('upcoming'));

    expect(facts.ahead).toStrictEqual({ firstDay: '2026-12-07', lastDay: '2026-12-20' });
    expect(facts.hasTargets).toBe(true);
    expect(facts.potOpen).toBe(true);
  });
});

describe('the game that ended last', () => {
  it('gives no dates, no targets and no pot, however it reaches a screen', () => {
    const facts = gameFacts(game('ended'));

    expect(facts.ahead).toBeNull();
    expect(facts.hasTargets).toBe(false);
    expect(facts.potOpen).toBe(false);
  });

  it('still says how to read Apple Health, which its state cannot change', () => {
    expect(gameFacts(game('ended')).window).toStrictEqual({
      timeZone: 'Europe/London',
      settings: { night_starts_at_hour: 18, workout_types: { gym: [50, 20] } },
    });
  });
});

describe('a game already running', () => {
  it('keeps its targets, because a day is still scored against them', () => {
    expect(gameFacts(game('running')).hasTargets).toBe(true);
  });

  it('promises no date and offers no pot choice, both of which have passed', () => {
    const facts = gameFacts(game('running'));

    expect(facts.ahead).toBeNull();
    expect(facts.potOpen).toBe(false);
  });
});

describe('a crew with no game', () => {
  it('has nothing to read and no Health window of its own', () => {
    expect(gameFacts(null)).toStrictEqual({
      ahead: null,
      hasTargets: false,
      potOpen: false,
      window: null,
    });
  });
});

describe('every state', () => {
  it('only promises a date for a game that has not started', () => {
    fc.assert(
      fc.property(fc.constantFrom<GameState>('upcoming', 'running', 'ended'), state => {
        const facts = gameFacts(game(state));

        expect(facts.ahead === null).toBe(state !== 'upcoming');
        expect(facts.potOpen).toBe(state === 'upcoming');
        expect(facts.hasTargets).toBe(state !== 'ended');
        // A date on the screen is always a date the screen may show.
        expect(facts.ahead === null || facts.potOpen).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('reads Health for any game at all, and for no game never', () => {
    fc.assert(
      fc.property(
        fc.option(fc.constantFrom<GameState>('upcoming', 'running', 'ended'), { nil: null }),
        state => {
          const facts = gameFacts(state === null ? null : game(state));

          expect(facts.window === null).toBe(state === null);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('whether the caller plays this game', () => {
  it('is false for a crew member who joined after the game was set up', () => {
    expect(playsGame(board({ players: [player('tyler'), player('priya')] }))).toBe(false);
  });

  it('is true once they are one of its players', () => {
    expect(playsGame(board({ players: [player('tyler'), player('me')] }))).toBe(true);
  });

  it('is false with no game, whoever is listed', () => {
    expect(playsGame(board({ game: null, players: [player('me')] }))).toBe(false);
  });

  it('asks only whether the caller is among the players', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('me', 'tyler', 'priya'), { maxLength: 5 }), names => {
        const subject = board({ players: names.map(player) });

        expect(playsGame(subject)).toBe(names.includes('me'));
      }),
      { numRuns: 200 },
    );
  });
});
