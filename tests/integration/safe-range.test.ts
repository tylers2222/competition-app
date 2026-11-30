/**
 * The safe floor and ceiling (SPEC 5.3, DM step 3, QA round 1 finding 14).
 *
 * Every target has a floor and a ceiling from the evidence, and going past
 * one earns nothing: nobody wins by under-eating or by lying in bed all
 * day. The baseline bonus is the one that got through, because it only
 * asked whether the day beat "your usual" and fifteen hours beats any usual.
 */
import { describe, expect, it } from 'vitest';

import {
  addDays,
  closeDueDays,
  makeScoringGame,
  putMetrics,
  scoredDay,
  setBaseline,
  sql,
} from './helpers/stack';

describe('a day outside the safe range', () => {
  it('finding 14: earns no points at all, the baseline bonus included', async () => {
    const game = await makeScoringGame({ localHour: 20 });
    const night = addDays(game.today, -2);

    const [limits] = await sql<{ safe_max: string; baseline_bonus: number }>(
      `select t.safe_max::text, i.baseline_bonus
         from public.game_targets t
         join public.scoring_items i on i.id = t.scoring_item_id
        where t.game_id = $1::uuid and t.user_id = $2::uuid and i.key = 'sleep'`,
      [game.gameId, game.me.userId],
    );

    // The setting has to be the one under test, or this proves nothing.
    expect(Number(limits!.safe_max)).toBeGreaterThan(0);
    expect(limits!.baseline_bonus).toBeGreaterThan(0);

    const tooLong = Number(limits!.safe_max) + 60;

    // The night first, then "your usual", well under it so the bonus would
    // land. Setting the baseline is what rescores and closes the day, so a
    // night written after it would arrive at a day already closed empty.
    await putMetrics(
      [{ userId: game.me.userId, item: 'sleep', localDate: night, value: tooLong }],
      game.timeZone,
    );
    await setBaseline(game.gameId, game.me.userId, 'sleep', 400);
    await closeDueDays(game.gameId);

    const day = await scoredDay(game.gameId, game.me.userId, 'sleep', night);

    expect(day!.on_target).toBe(false);
    expect(day!.base_points).toBe(0);
    expect(day!.entries.some(entry => entry.factor === 'baseline')).toBe(false);
    expect(day!.entries.some(entry => entry.factor === 'consistency')).toBe(false);
    // Nothing earned, and the miss takes the item's penalty.
    expect(day!.total_points).toBeLessThan(0);
    expect(day!.streak_days).toBe(0);
  });

  it('finding 14: a day inside the range still earns the bonus for beating your usual', async () => {
    // The other half of the same rule: the guard must not have taken the
    // bonus away from the days that earn it (SC-1, SC-4).
    const game = await makeScoringGame({ localHour: 20 });
    const night = addDays(game.today, -2);

    await putMetrics(
      [{ userId: game.me.userId, item: 'sleep', localDate: night, value: 490 }],
      game.timeZone,
    );
    await setBaseline(game.gameId, game.me.userId, 'sleep', 400);
    await closeDueDays(game.gameId);

    const day = await scoredDay(game.gameId, game.me.userId, 'sleep', night);

    expect(day!.on_target).toBe(true);
    expect(day!.entries.some(entry => entry.factor === 'baseline')).toBe(true);
  });
});
