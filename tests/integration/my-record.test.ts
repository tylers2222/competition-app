/**
 * Your record (docs/pre-game-contract.md "Server read", pre-game spec R-1 and
 * R-2, acceptance checks 21 and 22).
 *
 * my_record() answers about the caller and nobody else, so these tests read it
 * as each player in turn and as somebody outside the crew. Every number is
 * counted out from the seeded items rather than copied from a run: an
 * on-target walk day earns walk's six points, and a closed day with no data
 * takes each item's miss penalty, two points for sleep, walk, gym, run and
 * eat and one for rest.
 */
import { describe, expect, it } from 'vitest';

import { NON_NEGOTIABLES, type MyRecord, type NonNegotiable } from '../../src/lib/scoring';

import {
  addDays,
  boardTotal,
  closeDueDays,
  endGameNow,
  makeScoringGame,
  putMetrics,
  scoredDay,
  sql,
  strikeScoredItem,
  type ScoringGame,
  type TestAccount,
} from './helpers/stack';

/** A closed day nobody fed: all six penalties and no base row anywhere. */
const NO_DATA_DAY = -11;

/** What an on-target walk day is worth over the same day with no data. */
const WALK_WIN = 8;

const GAME_DAYS = 7;

/** Walk over seven days with three on-target days: 3 × 6 and 4 × −2. */
const WALK_WITH_THREE_WINS = 10;

/** Every other item, all seven days missed: 7 × −2, and 7 × −1 for rest. */
const ALL_MISSED = -14;

const REST_ALL_MISSED = -7;

/**
 * A finished game of `wins.length` players, with `wins[seat]` on-target walk
 * days each. The seeded days are two apart so no streak multiplies anything,
 * as game-pot.test.ts seeds them. The game ends and its results freeze before
 * the test reads a thing, because that is the only state the record is about.
 */
async function endedGame(wins: number[]): Promise<ScoringGame> {
  // 20:00 for the crew, so the local date cannot turn over mid-test.
  const game = await makeScoringGame({
    players: wins.length,
    localHour: 20,
    firstDayOffset: -(GAME_DAYS - 1),
    lastDayOffset: 1,
  });

  const rows = wins.flatMap((days, seat) =>
    Array.from({ length: days }, (_, index) => ({
      userId: game.players[seat]!.userId,
      item: 'walk',
      localDate: addDays(game.today, -(GAME_DAYS - 1) + index * 2),
      value: 9400,
    })),
  );

  await putMetrics(rows, game.timeZone);
  await closeDueDays(game.gameId);
  await endGameNow(game.gameId);
  // The close after the end time is what freezes each player's place and
  // points, and what the record then reads back (E-1).
  await closeDueDays(game.gameId);

  return game;
}

/** A game of this crew that has already ended, with nobody in it yet. */
async function endedGameRow(
  crewId: string,
  timeZone: string,
  firstDay: string,
  lastDay: string,
): Promise<string> {
  const [row] = await sql<{ id: string }>(
    `insert into public.games (crew_id, starts_at, ends_at, time_zone, first_day, last_day)
     values ($1::uuid, ($3::date::timestamp at time zone $2),
             (($4::date + 1)::timestamp at time zone $2), $2, $3::date, $4::date)
     returning id::text as id`,
    [crewId, timeZone, firstDay, lastDay],
  );

  return row!.id;
}

/** One player into that game, where start_game() would have enrolled the crew. */
async function addPlayer(gameId: string, userId: string, timeZone: string): Promise<void> {
  await sql(
    `insert into public.game_participants (game_id, user_id, time_zone, joined_at)
     select $1::uuid, $2::uuid, $3, g.starts_at
     from public.games g where g.id = $1::uuid`,
    [gameId, userId, timeZone],
  );
}

async function recordOf(who: TestAccount, crewId: string): Promise<MyRecord> {
  const { data, error } = await who.client.rpc('my_record', { p_crew_id: crewId });

  if (error) throw error;

  // SAFETY: my_record() returns the one jsonb object the pre-game contract
  // fixes, and these test clients are untyped, so the contract's type is
  // applied here. A key the function should not carry fails the test below.
  return data as MyRecord;
}

function sumOf(rows: { points: number }[]): number {
  let total = 0;

  for (const row of rows) total += row.points;

  return total;
}

/** One item's points in the record's only game. */
function itemPoints(record: MyRecord, item: NonNegotiable): number {
  const row = record.games[0]!.by_item.find(entry => entry.item === item);

  return row!.points;
}

/** One day's points in the record's only game. */
function dayPoints(record: MyRecord, localDate: string): number {
  const row = record.games[0]!.by_day.find(entry => entry.local_date === localDate);

  return row!.points;
}

describe('R-1, R-2: your own record in one crew', () => {
  it('gives their points by day and by item, with the frozen result', async () => {
    const game = await endedGame([3, 0]);
    const record = await recordOf(game.me, game.crewId);

    expect(record.games).toHaveLength(1);

    const only = record.games[0]!;

    // The key set is the contract. Anything else here would be a number the
    // screen never asked for, which is the whole of B-8 for this read.
    expect(Object.keys(only).sort()).toEqual([
      'by_day',
      'by_item',
      'final_points',
      'first_day',
      'game_id',
      'last_day',
      'outcome',
      'place',
      'players',
    ]);
    expect(Object.keys(only.by_day[0]!).sort()).toEqual(['local_date', 'points']);
    expect(Object.keys(only.by_item[0]!).sort()).toEqual(['item', 'points']);

    expect(only.game_id).toBe(game.gameId);
    expect(only.first_day).toBe(game.firstDay);
    expect(only.last_day).toBe(game.lastDay);
    // A count, never the crew (B-8).
    expect(only.players).toBe(2);
    expect(only.place).toBe(1);
    expect(only.outcome).toBe('winner');

    // Seven days, oldest first, walked on the first, third and fifth.
    expect(only.by_day.map(day => day.local_date)).toEqual(
      Array.from({ length: GAME_DAYS }, (_, index) => addDays(game.firstDay, index)),
    );
    expect(only.by_day.map(day => day.points)).toEqual([
      NO_DATA_DAY + WALK_WIN,
      NO_DATA_DAY,
      NO_DATA_DAY + WALK_WIN,
      NO_DATA_DAY,
      NO_DATA_DAY + WALK_WIN,
      NO_DATA_DAY,
      NO_DATA_DAY,
    ]);

    // R-2: a day below zero is a day of the record, not a gap in it.
    expect(only.by_day.every(day => day.points < 0)).toBe(true);

    expect(only.by_item).toEqual([
      { item: 'sleep', points: ALL_MISSED },
      { item: 'walk', points: WALK_WITH_THREE_WINS },
      { item: 'gym', points: ALL_MISSED },
      { item: 'run', points: ALL_MISSED },
      { item: 'eat', points: ALL_MISSED },
      { item: 'rest', points: REST_ALL_MISSED },
    ]);
    expect(only.by_item.map(row => row.item)).toEqual([...NON_NEGOTIABLES]);

    // R-1 and E-1: three win days at −3 and four at −11 is −53, which is what
    // the four missed items, walk and rest add up to the other way round, and
    // what the board froze.
    expect(sumOf(only.by_day)).toBe(-53);
    expect(sumOf(only.by_item)).toBe(-53);
    expect(only.final_points).toBe(-53);
    expect(only.final_points).toBe(await boardTotal(game.gameId, game.me.userId));
  });

  it('gives each member their own record and nothing of anyone else', async () => {
    const game = await endedGame([3, 0]);
    const [me, other] = game.players;

    const mine = await recordOf(me!, game.crewId);
    const theirs = await recordOf(other!, game.crewId);

    expect(mine.games[0]!.final_points).toBe(-53);
    expect(mine.games[0]!.place).toBe(1);

    // The seat that fed nothing: every day and every item missed.
    expect(theirs.games[0]!.final_points).toBe(-77);
    expect(theirs.games[0]!.place).toBe(2);
    expect(theirs.games[0]!.outcome).toBe('loser');
    expect(theirs.games[0]!.by_day.map(day => day.points)).toEqual(
      Array.from({ length: GAME_DAYS }, () => NO_DATA_DAY),
    );
    expect(theirs.games[0]!.by_item).toEqual([
      { item: 'sleep', points: ALL_MISSED },
      { item: 'walk', points: ALL_MISSED },
      { item: 'gym', points: ALL_MISSED },
      { item: 'run', points: ALL_MISSED },
      { item: 'eat', points: ALL_MISSED },
      { item: 'rest', points: REST_ALL_MISSED },
    ]);

    // The same game read twice, and neither answer carries the other account
    // or anything of its own.
    expect(theirs.games[0]!.game_id).toBe(mine.games[0]!.game_id);
    expect(JSON.stringify(theirs)).not.toContain(me!.userId);
    expect(JSON.stringify(mine)).not.toContain(other!.userId);
  });

  it('refuses a caller who is not in the crew, exactly as past_games does', async () => {
    const game = await endedGame([1]);
    const outsider = await makeScoringGame();

    const refused = await outsider.me.client.rpc('my_record', { p_crew_id: game.crewId });
    const past = await outsider.me.client.rpc('past_games', { p_crew_id: game.crewId });

    // The same refusal as the read it mirrors, and that refusal is 42501.
    expect(refused.error?.code).toBe(past.error?.code);
    expect(refused.error?.code).toBe('42501');
    expect(refused.data).toBeNull();
  });

  it('check 22: a member with no finished game gets an empty list, not an error', async () => {
    const game = await makeScoringGame({ players: 1, localHour: 20 });

    // The crew's only game is still running, so there is no record yet.
    expect(await recordOf(game.me, game.crewId)).toEqual({ games: [] });
  });

  it('check 21: a cancelled game and a game they did not play are not in it', async () => {
    const game = await endedGame([1, 0]);
    const [me, other] = game.players;

    // An older game of this crew that only the other player was in.
    // start_game() enrols every member, so this one is seeded by hand.
    const notMine = await endedGameRow(
      game.crewId,
      game.timeZone,
      addDays(game.firstDay, -20),
      addDays(game.firstDay, -14),
    );

    await addPlayer(notMine, other!.userId, game.timeZone);

    // An older one again that both played and the crew cancelled.
    const voided = await endedGameRow(
      game.crewId,
      game.timeZone,
      addDays(game.firstDay, -40),
      addDays(game.firstDay, -34),
    );

    await addPlayer(voided, me!.userId, game.timeZone);
    await sql('update public.games set voided_at = now() where id = $1::uuid', [voided]);

    expect((await recordOf(me!, game.crewId)).games.map(row => row.game_id)).toEqual([game.gameId]);

    // The other player has both of theirs, oldest first.
    const theirs = await recordOf(other!, game.crewId);

    expect(theirs.games.map(row => row.game_id)).toEqual([notMine, game.gameId]);

    // That game was never scored and never frozen, so it is an entry of nulls
    // and empty lists rather than a missing one.
    const older = theirs.games[0]!;

    expect(older.place).toBeNull();
    expect(older.outcome).toBeNull();
    expect(older.final_points).toBeNull();
    expect(older.by_day).toEqual([]);
    expect(older.by_item).toEqual([]);
    expect(older.players).toBe(1);
  });

  it('SC-14: a struck day leaves both lists, and the frozen total stays put', async () => {
    const game = await endedGame([3, 0]);
    const winDay = game.firstDay;
    const struck = await scoredDay(game.gameId, game.me.userId, 'walk', winDay);

    const before = await recordOf(game.me, game.crewId);

    await strikeScoredItem(struck!.id);

    const after = await recordOf(game.me, game.crewId);

    // Walk's six points for that day are off the board, so both ways of
    // folding the ledger drop by six and still agree with each other.
    expect(itemPoints(after, 'walk')).toBe(itemPoints(before, 'walk') - 6);
    expect(dayPoints(after, winDay)).toBe(dayPoints(before, winDay) - 6);
    expect(sumOf(after.games[0]!.by_day)).toBe(sumOf(after.games[0]!.by_item));
    expect(sumOf(after.games[0]!.by_day)).toBe(await boardTotal(game.gameId, game.me.userId));

    // game_results froze before the strike and is written once, so this is
    // the one case where the record's total is not the sum of its own days.
    expect(after.games[0]!.final_points).toBe(before.games[0]!.final_points);
    expect(sumOf(after.games[0]!.by_day)).toBe(after.games[0]!.final_points! - 6);
  });
});
