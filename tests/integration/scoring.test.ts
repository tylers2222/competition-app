/**
 * SPEC 5.6, SC-1 to SC-16: the scoring rules, against a real local Supabase
 * with the migrations applied and the sample settings seeded.
 *
 * Nothing here is mocked. A test seeds the data a day would have left behind,
 * then calls the same functions the phone and the timed job call, and reads
 * the ledger back.
 *
 * On the clock: the database clock is real and cannot be moved, so the data
 * moves instead. A game is placed relative to today, and `makeScoringGame`
 * picks a time zone that makes the players' own clock read a chosen hour,
 * because a Health day's deadline is noon the next day in the owner's zone.
 * Days two or more days back are closed in any zone; a test that needs
 * yesterday to be open or closed says what hour it is for the players.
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
  scoredTask,
  seedTask,
  setBaseline,
  sql,
  strikeScoredItem,
} from './helpers/stack';

type Entry = { factor: string; points: number; reason: string };

const pointsOf = (entries: Entry[], factor: string): number | undefined =>
  entries.find(entry => entry.factor === factor)?.points;

const reasonOf = (entries: Entry[], factor: string): string | undefined =>
  entries.find(entry => entry.factor === factor)?.reason;

/** A description long enough to reach each seeded rubric level. */
const WORDS = {
  quickPush: 'Fixed the login bug',
  goodSession: 'Fixed the login bug and wrote the migration for the new table, then reviewed it.',
  solidSession:
    'Fixed the login bug, wrote the migration for the new table, reviewed it with the team, ' +
    'then paired on the scoring engine for the rest of the afternoon and left it green in CI. ' +
    'A long day of real work.',
};

describe('the sample scorer and the multiplier', () => {
  it('SC-1: four nights on target, 8 h 10 of 8 h, above your usual, makes 13', async () => {
    const game = await makeScoringGame();
    const day = (offset: number) => addDays(game.today, offset);

    await putMetrics([
      { userId: game.me.userId, item: 'sleep', localDate: day(-5), value: 480 },
      { userId: game.me.userId, item: 'sleep', localDate: day(-4), value: 480 },
      { userId: game.me.userId, item: 'sleep', localDate: day(-3), value: 480 },
      { userId: game.me.userId, item: 'sleep', localDate: day(-2), value: 490 },
    ]);
    await setBaseline(game.gameId, game.me.userId, 'sleep', 415);
    await closeDueDays(game.gameId);

    const wednesday = await scoredDay(game.gameId, game.me.userId, 'sleep', day(-2));

    expect(wednesday).not.toBeNull();
    expect(wednesday!.streak_days).toBe(4);
    expect(Number(wednesday!.multiplier)).toBe(1.5);
    expect(wednesday!.base_points).toBe(8);
    expect(wednesday!.total_points).toBe(13);

    expect(wednesday!.entries.map(entry => entry.factor)).toEqual([
      'base',
      'consistency',
      'baseline',
    ]);
    expect(pointsOf(wednesday!.entries, 'base')).toBe(8);
    expect(pointsOf(wednesday!.entries, 'consistency')).toBe(4);
    expect(pointsOf(wednesday!.entries, 'baseline')).toBe(1);

    // The reason says what the owner did, not what the grid rounded it to.
    expect(reasonOf(wednesday!.entries, 'base')).toBe('8 h 10 of 8 h');
    // The reason is the label on the left of the line; the multiplier is the
    // row's own value on the right, and printing it in both read "4 nights in
    // a row, ×1.5 | ×1.5" (J5.2).
    expect(reasonOf(wednesday!.entries, 'consistency')).toBe('4 nights in a row');
    expect(reasonOf(wednesday!.entries, 'baseline')).toBe('Above your usual 6 h 55');
  });

  it('SC-2: a side project on the third day running, base 8, makes 10', async () => {
    const game = await makeScoringGame();
    const day = (offset: number) => addDays(game.today, offset);

    await seedTask({
      gameId: game.gameId,
      userId: game.me.userId,
      item: 'side_project',
      localDate: day(-2),
      description: WORDS.solidSession,
    });
    await seedTask({
      gameId: game.gameId,
      userId: game.me.userId,
      item: 'side_project',
      localDate: day(-1),
      description: WORDS.solidSession,
    });
    await closeDueDays(game.gameId);

    const { data: logged, error } = await game.me.client.rpc('log_task', {
      p_item: 'side_project',
      p_kind: 'described',
      p_description: WORDS.solidSession,
    });

    expect(error).toBeNull();
    expect(logged.status).toBe('ok');

    const scored = await scoredTask(logged.task_id);

    expect(scored!.streak_days).toBe(3);
    expect(Number(scored!.multiplier)).toBe(1.25);
    expect(scored!.base_points).toBe(8);
    expect(scored!.total_points).toBe(10);
    expect(pointsOf(scored!.entries, 'consistency')).toBe(2);
    expect(reasonOf(scored!.entries, 'consistency')).toBe('3 days in a row');
  });

  it('SC-3: base 7 at ×1.25 is 8.75, which rounds up to 9', async () => {
    const game = await makeScoringGame();
    const day = (offset: number) => addDays(game.today, offset);

    for (const offset of [-2, -1]) {
      await seedTask({
        gameId: game.gameId,
        userId: game.me.userId,
        item: 'side_project',
        localDate: day(offset),
        targetValue: 8,
        actualValue: 8,
        unit: 'hours',
      });
    }

    await closeDueDays(game.gameId);

    // 7 of 8 hours against a max of 8 points is a base of 7, on target.
    const { data: logged } = await game.me.client.rpc('log_task', {
      p_item: 'side_project',
      p_kind: 'number',
      p_target: 8,
      p_actual: 7,
      p_unit: 'hours',
    });

    const scored = await scoredTask(logged.task_id);

    expect(scored!.base_points).toBe(7);
    expect(scored!.streak_days).toBe(3);
    expect(Number(scored!.multiplier)).toBe(1.25);
    expect(pointsOf(scored!.entries, 'consistency')).toBe(2);
    expect(scored!.total_points).toBe(9);
  });

  it('SC-4: 7 h 40 of 8 h keeps its partial points, takes the penalty and ends the streak', async () => {
    const game = await makeScoringGame({ localHour: 20 });
    const day = (offset: number) => addDays(game.today, offset);

    await putMetrics(
      [
        { userId: game.me.userId, item: 'sleep', localDate: day(-5), value: 480 },
        { userId: game.me.userId, item: 'sleep', localDate: day(-4), value: 480 },
        { userId: game.me.userId, item: 'sleep', localDate: day(-3), value: 480 },
        { userId: game.me.userId, item: 'sleep', localDate: day(-2), value: 460 },
        { userId: game.me.userId, item: 'sleep', localDate: day(-1), value: 480 },
      ],
      game.timeZone,
    );
    await setBaseline(game.gameId, game.me.userId, 'sleep', 415);
    await closeDueDays(game.gameId);

    const saturday = await scoredDay(game.gameId, game.me.userId, 'sleep', day(-2));

    expect(saturday!.on_target).toBe(false);
    expect(saturday!.streak_days).toBe(0);
    expect(saturday!.base_points).toBe(7);
    expect(saturday!.closed).toBe(true);
    // 7 and the baseline bonus, minus the sleep penalty, and no consistency row.
    expect(saturday!.entries.map(entry => entry.factor)).toEqual([
      'base',
      'baseline',
      'miss_penalty',
    ]);
    expect(pointsOf(saturday!.entries, 'miss_penalty')).toBe(-2);
    expect(reasonOf(saturday!.entries, 'miss_penalty')).toBe('Under your 8 h target');
    expect(saturday!.total_points).toBe(6);

    const sunday = await scoredDay(game.gameId, game.me.userId, 'sleep', day(-1));

    expect(sunday!.streak_days).toBe(1);
    expect(Number(sunday!.multiplier)).toBe(1);
  });

  it('SC-5: a gym day with no workout is a miss, and the next on-target day starts at one', async () => {
    const game = await makeScoringGame();
    const day = (offset: number) => addDays(game.today, offset);

    await putMetrics([
      { userId: game.me.userId, item: 'gym', localDate: day(-4), value: 45 },
      { userId: game.me.userId, item: 'gym', localDate: day(-2), value: 45 },
    ]);
    await closeDueDays(game.gameId);

    const monday = await scoredDay(game.gameId, game.me.userId, 'gym', day(-4));
    const tuesday = await scoredDay(game.gameId, game.me.userId, 'gym', day(-3));
    const wednesday = await scoredDay(game.gameId, game.me.userId, 'gym', day(-2));

    expect(monday!.streak_days).toBe(1);

    expect(tuesday!.base_points).toBeNull();
    expect(tuesday!.no_data).toBe(false);
    expect(tuesday!.entries.map(entry => entry.factor)).toEqual(['miss_penalty']);
    expect(tuesday!.total_points).toBe(-2);
    expect(tuesday!.streak_days).toBe(0);

    expect(wednesday!.streak_days).toBe(1);
    expect(Number(wednesday!.multiplier)).toBe(1);
  });

  it('SC-6: a nice-to-have day with no task ends the streak and takes no penalty', async () => {
    const game = await makeScoringGame();
    const day = (offset: number) => addDays(game.today, offset);

    await seedTask({
      gameId: game.gameId,
      userId: game.me.userId,
      item: 'overtime',
      localDate: day(-4),
      description: WORDS.goodSession,
    });
    await seedTask({
      gameId: game.gameId,
      userId: game.me.userId,
      item: 'overtime',
      localDate: day(-1),
      description: WORDS.goodSession,
    });
    await closeDueDays(game.gameId);

    // Saturday and Sunday: no task, so no row at all and nothing taken off.
    const quietDays = await sql<{ count: number }>(
      `select count(*)::int as count
       from public.scored_items s
       join public.scoring_items i on i.id = s.scoring_item_id
       where s.game_id = $1::uuid and i.key = 'overtime'
         and s.local_date in ($2::date, $3::date)`,
      [game.gameId, day(-3), day(-2)],
    );

    expect(quietDays[0]!.count).toBe(0);

    // The contrast that makes the rule worth checking: rest is a
    // non-negotiable the person logs, so a day with nothing logged is a miss
    // and does take its penalty.
    const restDay = await scoredDay(game.gameId, game.me.userId, 'rest', day(-3));

    expect(restDay!.entries.map(entry => entry.factor)).toEqual(['miss_penalty']);
    expect(restDay!.total_points).toBe(-1);

    const [penalties] = await sql<{ count: number }>(
      `select count(*)::int as count
       from public.scored_items s
       join public.score_entries e on e.scored_item_id = s.id
       join public.scoring_items i on i.id = s.scoring_item_id
       where s.game_id = $1::uuid and i.key = 'overtime' and e.factor = 'miss_penalty'`,
      [game.gameId],
    );

    expect(penalties!.count).toBe(0);

    const monday = await sql<{ streak_days: number }>(
      `select s.streak_days
       from public.scored_items s
       join public.scoring_items i on i.id = s.scoring_item_id
       where s.game_id = $1::uuid and i.key = 'overtime' and s.local_date = $2::date`,
      [game.gameId, day(-1)],
    );

    expect(monday[0]!.streak_days).toBe(1);
  });

  it('SC-7: no data by the deadline is penalised, and data after it changes nothing', async () => {
    const game = await makeScoringGame({ localHour: 20 });
    const day = (offset: number) => addDays(game.today, offset);

    await putMetrics(
      [
        { userId: game.me.userId, item: 'sleep', localDate: day(-4), value: 485 },
        { userId: game.me.userId, item: 'sleep', localDate: day(-2), value: 485 },
      ],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const missing = await scoredDay(game.gameId, game.me.userId, 'sleep', day(-3));

    expect(missing!.no_data).toBe(true);
    expect(missing!.base_points).toBeNull();
    expect(missing!.entries.map(entry => entry.factor)).toEqual(['miss_penalty']);
    expect(missing!.total_points).toBe(-2);

    const afterTheGap = await scoredDay(game.gameId, game.me.userId, 'sleep', day(-2));

    expect(afterTheGap!.streak_days).toBe(1);

    const totalBefore = await boardTotal(game.gameId, game.me.userId);

    // The phone sends that day now, long after noon the next day.
    const { data: late } = await game.me.client.rpc('submit_daily_totals', {
      p_rows: [{ item: 'sleep', local_date: day(-3), value: 485 }],
    });

    expect(late.status).toBe('ok');
    expect(late.scored).toBe(0);
    expect(late.ignored).toBe(1);

    await closeDueDays(game.gameId);

    const afterwards = await scoredDay(game.gameId, game.me.userId, 'sleep', day(-3));

    expect(afterwards!.no_data).toBe(true);
    expect(afterwards!.total_points).toBe(-2);
    expect(await boardTotal(game.gameId, game.me.userId)).toBe(totalBefore);
  });

  it('SC-7: data that arrives before the deadline scores that day and rescores the later days', async () => {
    // Eight in the morning for the players, so yesterday's sleep is still
    // open: its deadline is noon today in their own zone.
    const game = await makeScoringGame({ localHour: 8 });
    const day = (offset: number) => addDays(game.today, offset);

    await putMetrics(
      [{ userId: game.me.userId, item: 'sleep', localDate: day(-2), value: 485 }],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const { data: todaysSleep } = await game.me.client.rpc('submit_daily_totals', {
      p_rows: [{ item: 'sleep', local_date: game.today, value: 485 }],
    });

    expect(todaysSleep.status).toBe('ok');
    expect(todaysSleep.scored).toBe(1);

    const before = await scoredDay(game.gameId, game.me.userId, 'sleep', game.today);

    expect(before!.streak_days).toBe(1);
    expect(Number(before!.multiplier)).toBe(1);

    // Yesterday arrives, still inside its deadline.
    const { data: yesterday } = await game.me.client.rpc('submit_daily_totals', {
      p_rows: [{ item: 'sleep', local_date: day(-1), value: 485 }],
    });

    expect(yesterday.scored).toBe(1);

    const fixed = await scoredDay(game.gameId, game.me.userId, 'sleep', day(-1));

    expect(fixed!.on_target).toBe(true);
    expect(fixed!.entries.some(entry => entry.factor === 'miss_penalty')).toBe(false);

    const after = await scoredDay(game.gameId, game.me.userId, 'sleep', game.today);

    expect(after!.streak_days).toBe(3);
    expect(Number(after!.multiplier)).toBe(1.25);
  });

  it('SC-8: a struck day stops counting and the streak built on it breaks', async () => {
    const game = await makeScoringGame();
    const day = (offset: number) => addDays(game.today, offset);

    await putMetrics([
      { userId: game.me.userId, item: 'run', localDate: day(-4), value: 5000 },
      { userId: game.me.userId, item: 'run', localDate: day(-3), value: 5000 },
      { userId: game.me.userId, item: 'run', localDate: day(-2), value: 5000 },
    ]);
    await closeDueDays(game.gameId);

    const saturday = await scoredDay(game.gameId, game.me.userId, 'run', day(-3));
    const sundayBefore = await scoredDay(game.gameId, game.me.userId, 'run', day(-2));

    expect(sundayBefore!.streak_days).toBe(3);
    expect(Number(sundayBefore!.multiplier)).toBe(1.25);

    const totalBefore = await boardTotal(game.gameId, game.me.userId);

    await strikeScoredItem(saturday!.id);

    const struck = await scoredDay(game.gameId, game.me.userId, 'run', day(-3));
    const sundayAfter = await scoredDay(game.gameId, game.me.userId, 'run', day(-2));

    expect(struck!.struck).toBe(true);
    expect(sundayAfter!.streak_days).toBe(1);
    expect(Number(sundayAfter!.multiplier)).toBe(1);
    expect(sundayAfter!.entries.some(entry => entry.factor === 'consistency')).toBe(false);
    expect(await boardTotal(game.gameId, game.me.userId)).toBeLessThan(totalBefore);
  });

  it('SC-9: a streak does not carry over to the next game', async () => {
    const ended = await makeScoringGame({ firstDayOffset: -10, lastDayOffset: -4 });
    const day = (offset: number) => addDays(ended.today, offset);

    await putMetrics(
      [-9, -8, -7, -6, -5, -4].map(offset => ({
        userId: ended.me.userId,
        item: 'sleep',
        localDate: day(offset),
        value: 480,
      })),
    );
    await closeDueDays(ended.gameId);

    const lastNight = await scoredDay(ended.gameId, ended.me.userId, 'sleep', day(-4));

    expect(lastNight!.streak_days).toBe(6);
    expect(Number(lastNight!.multiplier)).toBe(1.5);

    // The next game of the same crew, back to back with the one that ended.
    // The membership is older than either game, so this player's first day is
    // the new game's first day.
    const [bounds] = await sql<{ starts_at: string; ends_at: string }>(
      `select ($1::date::timestamp at time zone 'UTC') as starts_at,
              (($2::date + 1)::timestamp at time zone 'UTC') as ends_at`,
      [day(-3), day(3)],
    );

    const { data: next, error: nextError } = await admin
      .from('games')
      .insert({
        crew_id: ended.crewId,
        starts_at: bounds!.starts_at,
        ends_at: bounds!.ends_at,
        time_zone: 'UTC',
        first_day: day(-3),
        last_day: day(3),
      })
      .select('id')
      .single();

    if (nextError) throw nextError;

    const { data: started } = await admin.rpc('start_game', { p_game_id: next.id });

    expect(started.status).toBe('ok');

    await putMetrics([
      { userId: ended.me.userId, item: 'sleep', localDate: day(-2), value: 480 },
    ]);
    await closeDueDays(next.id);

    const firstNight = await scoredDay(next.id, ended.me.userId, 'sleep', day(-2));

    expect(firstNight!.streak_days).toBe(1);
    expect(Number(firstNight!.multiplier)).toBe(1);
  });

  it('SC-10: two tasks on one day share the item s max points, and the second says so', async () => {
    const game = await makeScoringGame();

    // Yesterday on target, so today's tasks carry a multiplier worth seeing:
    // both of them have to carry the same one.
    await seedTask({
      gameId: game.gameId,
      userId: game.me.userId,
      item: 'side_project',
      localDate: addDays(game.today, -1),
      description: WORDS.solidSession,
    });
    await closeDueDays(game.gameId);

    const { data: first } = await game.me.client.rpc('log_task', {
      p_item: 'side_project',
      p_kind: 'described',
      p_description: WORDS.quickPush,
    });

    const { data: second } = await game.me.client.rpc('log_task', {
      p_item: 'side_project',
      p_kind: 'described',
      p_description: WORDS.goodSession,
    });

    const firstScore = await scoredTask(first.task_id);
    const secondScore = await scoredTask(second.task_id);

    expect(firstScore!.base_points).toBe(5);
    expect(secondScore!.base_points).toBe(3);
    expect(reasonOf(secondScore!.entries, 'base')).toBe("Day's max reached");
    expect(firstScore!.base_points! + secondScore!.base_points!).toBe(8);

    // Every task of the item that day gets the same multiplier (SPEC 5.4).
    expect(Number(firstScore!.multiplier)).toBe(1.25);
    expect(Number(secondScore!.multiplier)).toBe(1.25);
    expect(firstScore!.total_points).toBe(6);

    const { data: result } = await game.me.client.rpc('task_result', {
      p_task_id: second.task_id,
    });

    expect(result.capped).toBe(true);
    // 3 of the day's 8 points left, then the day's multiplier on top.
    expect(result.total).toBe(4);
    expect(result.level.name).toBe('Good session');
  });

  it('SC-13: the same input in the same game gives the same points, and a second close writes nothing', async () => {
    const game = await makeScoringGame({ localHour: 20 });
    const day = (offset: number) => addDays(game.today, offset);

    await putMetrics(
      [
        { userId: game.me.userId, item: 'walk', localDate: day(-4), value: 9400 },
        { userId: game.me.userId, item: 'walk', localDate: day(-3), value: 9400 },
        { userId: game.me.userId, item: 'walk', localDate: day(-2), value: 9400 },
      ],
      game.timeZone,
    );

    expect(await closeDueDays(game.gameId)).toBeGreaterThan(0);

    const once = await scoredDay(game.gameId, game.me.userId, 'walk', day(-2));

    const [logBefore] = await sql<{ count: number }>(
      "select count(*)::int as count from public.write_log where table_name = 'score_entries'",
    );

    expect(await closeDueDays(game.gameId)).toBe(0);

    const twice = await scoredDay(game.gameId, game.me.userId, 'walk', day(-2));

    const [logAfter] = await sql<{ count: number }>(
      "select count(*)::int as count from public.write_log where table_name = 'score_entries'",
    );

    expect(twice).toEqual(once);
    expect(logAfter!.count).toBe(logBefore!.count);
  });

  it('SC-14: a game that has ended is not rescored, and data sent afterwards changes nothing', async () => {
    const game = await makeScoringGame({ firstDayOffset: -6, lastDayOffset: -2 });
    const day = (offset: number) => addDays(game.today, offset);

    await putMetrics([
      { userId: game.me.userId, item: 'walk', localDate: day(-4), value: 9400 },
      { userId: game.me.userId, item: 'walk', localDate: day(-3), value: 9400 },
    ]);
    await closeDueDays(game.gameId);

    const totalBefore = await boardTotal(game.gameId, game.me.userId);
    const dayBefore = await scoredDay(game.gameId, game.me.userId, 'walk', day(-3));

    const { data: sent } = await game.me.client.rpc('submit_daily_totals', {
      p_rows: [{ item: 'walk', local_date: day(-2), value: 20000 }],
    });

    expect(sent.status).toBe('ok');
    expect(sent.scored).toBe(0);

    expect(await closeDueDays(game.gameId)).toBe(0);
    expect(await boardTotal(game.gameId, game.me.userId)).toBe(totalBefore);
    expect(await scoredDay(game.gameId, game.me.userId, 'walk', day(-3))).toEqual(dayBefore);

    // A task cannot be logged into it at all.
    const { data: logged } = await game.me.client.rpc('log_task', {
      p_item: 'side_project',
      p_kind: 'described',
      p_description: WORDS.goodSession,
    });

    expect(logged.status).toBe('game_not_running');
  });

  it('SC-15: a scorer that answers nothing leaves the task waiting, and a retry scores it', async () => {
    const game = await makeScoringGame();

    // A rubric whose lowest level is out of reach. This is a setting, not a
    // stand-in: the level picker reads min_chars from the rubric.
    await sql(
      `update public.rubric_levels l set min_chars = 400
       from public.rubrics r
       join public.scoring_items i on i.id = r.scoring_item_id
       where l.rubric_id = r.id and i.key = 'side_project'`,
    );

    try {
      const { data: logged } = await game.me.client.rpc('log_task', {
        p_item: 'side_project',
        p_kind: 'described',
        p_description: WORDS.quickPush,
      });

      expect(logged.status).toBe('ok');

      const { data: waiting } = await game.me.client.rpc('task_result', {
        p_task_id: logged.task_id,
      });

      expect(waiting.status).toBe('waiting');
      expect(waiting.total).toBeNull();
      expect(waiting.entries).toEqual([]);
      expect(await scoredTask(logged.task_id)).toBeNull();

      // The rubric is fixed, and the retry the timed job runs scores it.
      await sql(
        `update public.rubric_levels l set min_chars = 1
         from public.rubrics r
         join public.scoring_items i on i.id = r.scoring_item_id
         where l.rubric_id = r.id and i.key = 'side_project' and l.sort_order = 1`,
      );
      await closeDueDays(game.gameId);

      const { data: scored } = await game.me.client.rpc('task_result', {
        p_task_id: logged.task_id,
      });

      expect(scored.status).toBe('scored');
      expect(scored.total).toBe(5);
    } finally {
      await sql(
        `update public.rubric_levels l
            set min_chars = case l.sort_order when 1 then 1 when 2 then 60 else 160 end
          from public.rubrics r
          join public.scoring_items i on i.id = r.scoring_item_id
          where l.rubric_id = r.id and i.key = 'side_project'`,
      );
    }
  });

  it('SC-16: a day closes at its deadline in the owner s own zone, and the last day at the game end', async () => {
    // Three players: one keeps the game's own zone, and two sit ten hours
    // either side of it. The last day is far enough off that the game end
    // cannot be the earlier of the two deadlines under test.
    //
    // The zones are pinned when the game starts and there is no path that
    // moves one afterwards, so the test states them at setup.
    const game = await makeScoringGame({
      players: 3,
      localHour: 20,
      lastDayOffset: 3,
      playerZones: [undefined, 'Etc/GMT-10', 'Etc/GMT+10'],
    });

    const [home, east, west] = game.players;

    const { data: eastDay } = await east!.client.rpc('my_day', {
      p_game_id: game.gameId,
      p_local_date: game.today,
    });

    const { data: westDay } = await west!.client.rpc('my_day', {
      p_game_id: game.gameId,
      p_local_date: game.today,
    });

    const sleepOf = (day: { items: { item: string; deadline_at: string }[] }) =>
      day.items.find(item => item.item === 'sleep')!;

    const eastDeadline = new Date(sleepOf(eastDay).deadline_at).getTime();
    const westDeadline = new Date(sleepOf(westDay).deadline_at).getTime();

    // The same date, twenty hours apart: noon the next day in each own zone.
    expect(westDeadline - eastDeadline).toBe(20 * 60 * 60 * 1000);

    // The last day's deadline is the game end: noon the day after it would
    // be later, and the game end comes first (SPEC 5.5).
    const { data: lastDay } = await home!.client.rpc('my_day', {
      p_game_id: game.gameId,
      p_local_date: game.lastDay,
    });

    expect(new Date(sleepOf(lastDay).deadline_at).toISOString()).toBe(
      new Date(game.endsAt).toISOString(),
    );

    // A day with no row gets its penalty and nothing else.
    const closed = await scoredDay(game.gameId, home!.userId, 'eat', addDays(game.today, -3));

    expect(closed!.no_data).toBe(true);
    expect(closed!.entries.length).toBe(1);
    expect(closed!.entries[0]!.factor).toBe('miss_penalty');
  });

  it('SC-11: changing a setting changes the results, with no code change', async () => {
    const game = await makeScoringGame({ localHour: 8 });
    const day = (offset: number) => addDays(game.today, offset);

    await putMetrics(
      [{ userId: game.me.userId, item: 'walk', localDate: day(-2), value: 9400 }],
      game.timeZone,
    );
    await closeDueDays(game.gameId);
    await game.me.client.rpc('submit_daily_totals', {
      p_rows: [
        { item: 'walk', local_date: day(-1), value: 9400 },
        { item: 'walk', local_date: game.today, value: 9400 },
      ],
    });

    const atSample = await scoredDay(game.gameId, game.me.userId, 'walk', game.today);

    expect(atSample!.streak_days).toBe(3);
    expect(Number(atSample!.multiplier)).toBe(1.25);
    expect(pointsOf(atSample!.entries, 'consistency')).toBe(2);

    try {
      // The first step is a sample. Make it bigger and the same three days
      // earn more, through the same functions.
      await sql('update public.multiplier_steps set multiplier = 1.75 where days = 2');
      await game.me.client.rpc('submit_daily_totals', {
        p_rows: [{ item: 'walk', local_date: game.today, value: 9400 }],
      });

      const atNewStep = await scoredDay(game.gameId, game.me.userId, 'walk', game.today);

      expect(Number(atNewStep!.multiplier)).toBe(1.75);
      expect(pointsOf(atNewStep!.entries, 'consistency')).toBe(5);
      expect(reasonOf(atNewStep!.entries, 'consistency')).toBe('3 days in a row');

      // The deadline is a sample too. At zero hours, yesterday closed when
      // the day ended, so an item with nothing in takes its penalty.
      const beforeChange = await scoredDay(game.gameId, game.me.userId, 'eat', day(-1));

      expect(beforeChange).toBeNull();

      await sql('update public.scoring_settings set data_deadline_hours = 0 where scoring_version = 1');
      await closeDueDays(game.gameId);

      const afterChange = await scoredDay(game.gameId, game.me.userId, 'eat', day(-1));

      expect(afterChange!.no_data).toBe(true);
      expect(afterChange!.total_points).toBe(-2);
    } finally {
      await sql('update public.multiplier_steps set multiplier = 1.25 where days = 2');
      await sql('update public.scoring_settings set data_deadline_hours = 12 where scoring_version = 1');
    }
  });
});
