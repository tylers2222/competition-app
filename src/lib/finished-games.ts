/**
 * What this crew's finished games add up to: the member's own record, and the
 * crew's wins.
 *
 * Both read games the caller played, and nothing else. `my_record` and
 * `past_games` list the same games (the contract), so the two screens cannot
 * disagree about how many there were (check 20).
 *
 * R-2: a day and an item can be below zero, because a miss takes points off.
 * Nothing here clamps a number at zero. An item at zero or less keeps its
 * points and takes no part of the share bar.
 */
import type { ItemKey, MyRecord, PastGames, RecordGame } from './scoring';

export type RecordDay = { local_date: string; points: number };

export type RecordFigures = {
  games: number;
  wins: number;
  /**
   * R-1: the sum of the member's frozen final points. Null until a game's
   * results are frozen, which is a figure that is not in yet and never a 0.
   */
  totalPoints: number | null;
  /**
   * The same total over the days those games scored. Null with no total.
   *
   * The days are the `by_day` rows of the frozen games, so the figure covers
   * exactly the games the total covers.
   */
  pointsADay: number | null;
  /** The member's best day across every game in the record. */
  bestDay: RecordDay | null;
};

export function recordFigures(record: MyRecord): RecordFigures {
  const frozen = record.games.flatMap(game =>
    game.final_points === null
      ? []
      : [{ points: game.final_points, days: game.by_day.length }],
  );

  const totalPoints = frozen.length === 0 ? null : sum(frozen.map(game => game.points));
  const days = sum(frozen.map(game => game.days));

  return {
    games: record.games.length,
    wins: record.games.filter(game => game.outcome === 'winner').length,
    totalPoints,
    pointsADay: totalPoints === null || days === 0 ? null : totalPoints / days,
    bestDay: bestDayOf(record.games),
  };
}

/**
 * The best day, oldest first on a tie: the record reads as a story in order,
 * so the first time they reached that number is the one it points at.
 */
function bestDayOf(games: readonly RecordGame[]): RecordDay | null {
  let best: RecordDay | null = null;

  for (const game of games) {
    for (const day of game.by_day) {
      if (best === null || day.points > best.points) best = day;
    }
  }

  return best;
}

export type ItemShare = {
  item: ItemKey;
  points: number;
  /** 0 to 1. An item at zero or less takes no part of the bar (R-2). */
  share: number;
};

/**
 * Where the member's points came from, over every game in the record, most
 * first. The share is of the points that were earned, so an item that cost
 * points is listed with what it cost and widens nothing.
 */
export function itemShares(record: MyRecord): ItemShare[] {
  const totals = new Map<ItemKey, number>();

  for (const game of record.games) {
    for (const row of game.by_item) {
      totals.set(row.item, (totals.get(row.item) ?? 0) + row.points);
    }
  }

  const earned = sum([...totals.values()].filter(points => points > 0));

  return [...totals]
    .map(([item, points]) => ({
      item,
      points,
      share: points > 0 && earned > 0 ? points / earned : 0,
    }))
    .sort((left, right) => right.points - left.points);
}

export type MemberWins = {
  wins: number;
  /** The last day of the newest game they won, for "Won on 3 Dec". */
  lastWinDay: string | null;
  /** True when they won the newest of these games. */
  wonLastGame: boolean;
};

/** A member who won none of these games. */
export const NO_WINS: MemberWins = { wins: 0, lastWinDay: null, wonLastGame: false };

export type CrewWins = {
  /**
   * How many of these games the viewer played, which is what every count
   * below is out of. C-2: with none the crew screen hides wins, rather than
   * telling a member who joined last week that someone has none.
   */
  games: number;
  byMember: ReadonlyMap<string, MemberWins>;
};

/**
 * Who has won which of the games the viewer played.
 *
 * C-2: `past_games` lists only those games, so these counts say nothing
 * about a game the viewer was not in, and the screen's label says so.
 */
export function crewWins(past: PastGames): CrewWins {
  const byMember = new Map<string, MemberWins>();
  // Newest first, as `past_games` returns them.
  const newest = past.games[0] ?? null;

  for (const game of past.games) {
    for (const winner of game.winners) {
      const held = byMember.get(winner.user_id) ?? NO_WINS;

      byMember.set(winner.user_id, {
        wins: held.wins + 1,
        lastWinDay: held.lastWinDay ?? game.last_day,
        wonLastGame: held.wonLastGame || game.game_id === newest?.game_id,
      });
    }
  }

  return { games: past.games.length, byMember };
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
