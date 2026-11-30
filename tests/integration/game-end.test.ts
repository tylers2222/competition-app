/**
 * SC-14 and E-1: a game that has ended is never rescored, and the day close
 * settles (QA round 1, finding 2).
 *
 * Two things have to hold at once. Nothing may move a day that closed inside
 * a game that has ended, whatever path it comes down. And the close itself
 * has to finish: a day whose deadline is the game end is due the moment the
 * game ends, and a day struck before its deadline still has to be marked
 * closed, or `close_due_days()` reports it as due for ever and walks the
 * item again on every read.
 */
import { describe, expect, it } from 'vitest';

import {
  addDays,
  admin,
  boardTotal,
  closeDueDays,
  makeScoringGame,
  putMetrics,
  scoredDay,
  sql,
  strikeScoredItem,
} from './helpers/stack';

/** A game whose last day has already ended in the crew's own zone. */
async function endedGame() {
  // 20:00 for the crew and a last day of yesterday: the game closed at
  // midnight, twenty hours ago.
  return makeScoringGame({ localHour: 20, firstDayOffset: -4, lastDayOffset: -1 });
}

describe('a game that has ended', () => {
  it('finding 2: set_baseline refuses, so a late "your usual" cannot move a final board', async () => {
    const game = await endedGame();
    const night = addDays(game.today, -2);

    await putMetrics(
      [{ userId: game.me.userId, item: 'sleep', localDate: night, value: 480 }],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const before = await scoredDay(game.gameId, game.me.userId, 'sleep', night);
    const totalBefore = await boardTotal(game.gameId, game.me.userId);

    expect(before!.closed).toBe(true);
    expect(before!.entries.some(entry => entry.factor === 'baseline')).toBe(false);

    // 7 h is under the 8 h that night, so a baseline bonus would land on it
    // if anything still rescored the game.
    const { data: answer } = await admin.rpc('set_baseline', {
      p_game_id: game.gameId,
      p_user_id: game.me.userId,
      p_item: 'sleep',
      p_value: 420,
    });

    expect(answer.status).toBe('game_ended');

    const after = await scoredDay(game.gameId, game.me.userId, 'sleep', night);

    expect(after!.entries).toEqual(before!.entries);
    expect(after!.total_points).toBe(before!.total_points);
    expect(await boardTotal(game.gameId, game.me.userId)).toBe(totalBefore);
  });

  it('finding 2: a baseline written straight into the table still moves nothing', async () => {
    // The guard on set_baseline is the front door. This is the engine's own
    // promise: with the row there, every rescoring path still has to leave a
    // closed day of an ended game alone.
    const game = await endedGame();
    const night = addDays(game.today, -2);

    await putMetrics(
      [{ userId: game.me.userId, item: 'sleep', localDate: night, value: 480 }],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const before = await scoredDay(game.gameId, game.me.userId, 'sleep', night);

    await sql(
      `insert into public.baselines (game_id, user_id, scoring_item_id, value)
       select $1::uuid, $2::uuid, i.id, 420
       from public.scoring_items i where i.key = 'sleep' and i.scoring_version = 1`,
      [game.gameId, game.me.userId],
    );

    expect(await closeDueDays(game.gameId)).toBe(0);

    const after = await scoredDay(game.gameId, game.me.userId, 'sleep', night);

    expect(after!.entries).toEqual(before!.entries);
    expect(after!.total_points).toBe(before!.total_points);
  });

  it('finding 2: the last day still closes, once, and then nothing moves', async () => {
    const game = await endedGame();

    // Nobody opened the app while it ran, so every day is still open when
    // the game ends. The close has to happen, or the penalties of the last
    // days never land on the final board.
    const firstRun = await closeDueDays(game.gameId);

    expect(firstRun).toBeGreaterThan(0);

    const lastDay = await scoredDay(game.gameId, game.me.userId, 'sleep', game.lastDay);
    const totalAfterClose = await boardTotal(game.gameId, game.me.userId);

    expect(lastDay!.closed).toBe(true);
    expect(lastDay!.no_data).toBe(true);
    // A day's deadline is never past the game end (SPEC 5.5).
    expect(new Date(lastDay!.closed_at!).getTime()).toBeLessThanOrEqual(
      new Date(game.endsAt).getTime(),
    );

    // Idempotent: the second run has nothing to close and writes nothing.
    expect(await closeDueDays(game.gameId)).toBe(0);
    expect(await boardTotal(game.gameId, game.me.userId)).toBe(totalAfterClose);

    const again = await scoredDay(game.gameId, game.me.userId, 'sleep', game.lastDay);

    expect(again!.closed_at).toBe(lastDay!.closed_at);
    expect(again!.entries).toEqual(lastDay!.entries);
  });

  it('finding 2: a strike after the end takes its own points and rescores nothing', async () => {
    const game = await endedGame();
    const first = addDays(game.today, -3);
    const second = addDays(game.today, -2);

    await putMetrics(
      [
        { userId: game.me.userId, item: 'walk', localDate: first, value: 9400 },
        { userId: game.me.userId, item: 'walk', localDate: second, value: 9400 },
      ],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const secondBefore = await scoredDay(game.gameId, game.me.userId, 'walk', second);

    // Two days in a row, so the second carries the first step.
    expect(secondBefore!.streak_days).toBe(2);
    expect(Number(secondBefore!.multiplier)).toBe(1.25);

    const firstDay = await scoredDay(game.gameId, game.me.userId, 'walk', first);

    await strikeScoredItem(firstDay!.id);

    const secondAfter = await scoredDay(game.gameId, game.me.userId, 'walk', second);

    // The struck day loses its own points, and the day after it keeps the
    // multiplier the game ended with (SC-14).
    expect(secondAfter!.streak_days).toBe(2);
    expect(Number(secondAfter!.multiplier)).toBe(1.25);
    expect(secondAfter!.entries).toEqual(secondBefore!.entries);
  });
});

describe('a day struck before it closed', () => {
  it('finding 2: gets its closing instant, so the close settles', async () => {
    const game = await makeScoringGame({ localHour: 20 });
    const day = addDays(game.today, -1);

    try {
      // A deadline far enough out that yesterday is still open, so the day
      // is scored and struck before anything closes it.
      await sql('update public.scoring_settings set data_deadline_hours = 30 where scoring_version = 1');
      await putMetrics(
        [{ userId: game.me.userId, item: 'walk', localDate: day, value: 9400 }],
        game.timeZone,
      );
      await closeDueDays(game.gameId);

      const open = await scoredDay(game.gameId, game.me.userId, 'walk', day);

      expect(open!.closed).toBe(false);

      await strikeScoredItem(open!.id);

      // Now the deadline passes. Before the fix the struck row had no
      // closing instant, so this day was reported as due on every run and
      // close_due_days never returned 0.
      await sql('update public.scoring_settings set data_deadline_hours = 12 where scoring_version = 1');

      expect(await closeDueDays(game.gameId)).toBeGreaterThan(0);

      const struck = await scoredDay(game.gameId, game.me.userId, 'walk', day);

      expect(struck!.struck).toBe(true);
      expect(struck!.closed).toBe(true);
      expect(struck!.total_points).toBe(0);

      expect(await closeDueDays(game.gameId)).toBe(0);
    } finally {
      await sql('update public.scoring_settings set data_deadline_hours = 12 where scoring_version = 1');
    }
  });
});
