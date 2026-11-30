/**
 * When a Health day happened, against when the phone last said so (QA round
 * 1, finding 6).
 *
 * H-5, D-1 and J5.5 all put a time on a score: "5.2 km this morning", "From
 * Health, this morning", "Gym, 20 min ago". Home and Your day push the
 * phone's Health days on every open, so a row stamped with the moment of
 * the push said "just now" all day and shuffled Home's "Latest" every time
 * the screen was read.
 *
 * Two facts, kept apart: `reported_at` is when a value arrived, which is
 * what the deadline is measured against, and `measured_at` is when the
 * thing happened, which is what a screen says out loud.
 */
import { describe, expect, it } from 'vitest';

import { addDays, closeDueDays, makeScoringGame, scoredDay, sql } from './helpers/stack';

type MetricRow = { reported_at: string; measured_at: string | null; value: string };

async function metric(userId: string, item: string, localDate: string): Promise<MetricRow> {
  const [row] = await sql<MetricRow>(
    `select m.reported_at::text, m.measured_at::text, m.value::text
       from public.daily_metrics m
       join public.scoring_items i on i.id = m.scoring_item_id
      where m.user_id = $1::uuid and i.key = $2 and m.local_date = $3::date`,
    [userId, item, localDate],
  );

  return row!;
}

describe('what a Health day says about when it happened', () => {
  it('finding 6: pushing the same total again does not restamp it', async () => {
    const game = await makeScoringGame({ localHour: 14 });

    const send = () =>
      game.me.client.rpc('submit_daily_totals', {
        p_rows: [{ item: 'walk', local_date: game.today, value: 6400 }],
      });

    await send();

    const first = await metric(game.me.userId, 'walk', game.today);

    await send();
    await send();

    const again = await metric(game.me.userId, 'walk', game.today);

    // Three pushes of one unchanged total: the row still arrived when it
    // first arrived.
    expect(again.reported_at).toBe(first.reported_at);

    // A total that actually changed is a new arrival.
    await game.me.client.rpc('submit_daily_totals', {
      p_rows: [{ item: 'walk', local_date: game.today, value: 7000 }],
    });

    const moved = await metric(game.me.userId, 'walk', game.today);

    expect(Number(moved.value)).toBe(7000);
    expect(new Date(moved.reported_at).getTime()).toBeGreaterThan(
      new Date(first.reported_at).getTime(),
    );
  });

  it('finding 6: a workout is dated by when it finished, not by the sync', async () => {
    const game = await makeScoringGame({ localHour: 14 });

    // The run finished at 07:10 local. The phone says so, and the push is
    // happening now.
    const [morning] = await sql<{ at: string }>(
      `select (($1::date::timestamp + interval '7 hours 10 minutes') at time zone $2)::text as at`,
      [game.today, game.timeZone],
    );

    const { data: sent } = await game.me.client.rpc('submit_daily_totals', {
      p_rows: [
        { item: 'run', local_date: game.today, value: 5200, at: new Date(morning!.at).toISOString() },
      ],
    });

    expect(sent.status).toBe('ok');

    const row = await metric(game.me.userId, 'run', game.today);

    expect(new Date(row.measured_at!).toISOString()).toBe(new Date(morning!.at).toISOString());
    expect(new Date(row.reported_at).getTime()).toBeGreaterThan(
      new Date(row.measured_at!).getTime(),
    );

    // The ledger's own "when", which is what Home's "Latest" and the member
    // rows read, is the run and not the push.
    const scored = await scoredDay(game.gameId, game.me.userId, 'run', game.today);

    expect(new Date(scored!.recorded_at!).toISOString()).toBe(
      new Date(morning!.at).toISOString(),
    );

    const { data: day } = await game.me.client.rpc('my_day', {
      p_game_id: game.gameId,
      p_local_date: game.today,
    });

    const run = day.items.find((item: { item: string }) => item.item === 'run');

    expect(new Date(run.at).toISOString()).toBe(new Date(morning!.at).toISOString());
  });

  it('finding 6: a day that accumulates has no moment, and falls back to its arrival', async () => {
    const game = await makeScoringGame({ localHour: 14 });

    await game.me.client.rpc('submit_daily_totals', {
      p_rows: [{ item: 'walk', local_date: game.today, value: 9400 }],
    });

    const row = await metric(game.me.userId, 'walk', game.today);

    expect(row.measured_at).toBeNull();

    const scored = await scoredDay(game.gameId, game.me.userId, 'walk', game.today);

    expect(new Date(scored!.recorded_at!).toISOString()).toBe(
      new Date(row.reported_at).toISOString(),
    );
  });

  it('finding 6: a total that arrives after its deadline is still never scored', async () => {
    // The guard that stops the restamping must not have opened the late
    // door: yesterday's deadline was noon today, and it is 14:00.
    const game = await makeScoringGame({ localHour: 14 });
    const yesterday = addDays(game.today, -1);

    await closeDueDays(game.gameId);

    const closed = await scoredDay(game.gameId, game.me.userId, 'walk', yesterday);

    expect(closed!.no_data).toBe(true);

    const { data: late } = await game.me.client.rpc('submit_daily_totals', {
      p_rows: [{ item: 'walk', local_date: yesterday, value: 9400 }],
    });

    expect(late.scored).toBe(0);

    const after = await scoredDay(game.gameId, game.me.userId, 'walk', yesterday);

    expect(after!.no_data).toBe(true);
    expect(after!.total_points).toBe(closed!.total_points);
  });
  it('finding 22: a time the day cannot hold is dropped, and the total still scores', async () => {
    const game = await makeScoringGame({ localHour: 14 });

    // Four times the phone could send with today's run. Each is read in the
    // crew's zone: last night at 22:00 (inside the night window), an hour
    // from now, next week, and last year.
    const [times] = await sql<{ night: string; soon: string; week: string; year: string }>(
      `select (($1::date::timestamp - interval '2 hours') at time zone $2)::text as night,
              (now() + interval '1 hour')::text as soon,
              (now() + interval '7 days')::text as week,
              (now() - interval '1 year')::text as year`,
      [game.today, game.timeZone],
    );

    const sendRun = async (at: string, value: number) => {
      const { data } = await game.me.client.rpc('submit_daily_totals', {
        p_rows: [{ item: 'run', local_date: game.today, value, at: new Date(at).toISOString() }],
      });

      expect(data.status).toBe('ok');

      return metric(game.me.userId, 'run', game.today);
    };

    // A run that ended late last night belongs to this morning's day: kept.
    const night = await sendRun(times!.night, 5000);

    expect(new Date(night.measured_at!).toISOString()).toBe(new Date(times!.night).toISOString());

    // Times that cannot be true of this day are not kept, so the row reads
    // as arriving when it arrived, and the value still lands.
    for (const [at, value] of [
      [times!.soon, 5100],
      [times!.year, 5200],
      // Last, so a kept time would be the one Home sorts by.
      [times!.week, 5300],
    ] as const) {
      const row = await sendRun(at, value);

      expect(row.measured_at).toBeNull();
      expect(Number(row.value)).toBe(value);
    }

    // Home's "Latest" for this player is no longer dated next week.
    const { data: board } = await game.me.client.rpc('game_board', { p_crew_id: game.crewId });
    const me = board.players.find((player: { user_id: string }) => player.user_id === game.me.userId);

    expect(me.latest).not.toBeNull();
    expect(new Date(me.latest.at).getTime()).toBeLessThanOrEqual(Date.now() + 60_000);

    // The ledger's own "when" falls back to the arrival, not next week.
    const scored = await scoredDay(game.gameId, game.me.userId, 'run', game.today);

    expect(new Date(scored!.recorded_at!).getTime()).toBeLessThanOrEqual(Date.now() + 60_000);
  });
});
