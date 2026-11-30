/**
 * One time zone per player per game, pinned when the game starts, and the
 * game's own dates read in the crew's zone (QA round 1, findings 1 and 5).
 *
 * Both are the same bug seen from two sides: a day boundary that follows a
 * column somebody can still write. `users.timezone` is the app's own write
 * (first-run saves it at sign-in), so a deadline measured against it is a
 * deadline a member can move after the fact, and a game whose dates are read
 * in UTC is a game that starts on the wrong day for everyone not in UTC.
 *
 * Nothing here is mocked: each test makes real accounts, starts a real game
 * and calls the same functions the phone and the timed job call.
 */
import { describe, expect, it } from 'vitest';

import {
  addDays,
  admin,
  boardTotal,
  closeDueDays,
  makeAccount,
  makeCrew,
  makeScoringGame,
  putMetrics,
  scoredDay,
  sql,
} from './helpers/stack';

describe('the time zone a game counts a player s days in', () => {
  it('finding 1: moving your own zone cannot reopen a closed day or move its penalty', async () => {
    // It is 20:00 for the crew, so the day before yesterday closed long ago
    // and its deadline (noon yesterday, their zone) is well in the past.
    const game = await makeScoringGame({ localHour: 20, players: 1 });
    const missed = addDays(game.today, -2);

    await closeDueDays(game.gameId);

    const closed = await scoredDay(game.gameId, game.me.userId, 'sleep', missed);

    expect(closed!.no_data).toBe(true);
    expect(closed!.total_points).toBe(-2);

    const deadlineWas = closed!.closed_at;
    const totalWas = await boardTotal(game.gameId, game.me.userId);

    // The member flies west on paper: twelve hours back would put that
    // deadline in the future again, and the sleep they never reported would
    // be "in time".
    await sql("update public.users set timezone = 'Etc/GMT+12' where id = $1::uuid", [
      game.me.userId,
    ]);

    const { data: sent } = await game.me.client.rpc('submit_daily_totals', {
      p_rows: [{ item: 'sleep', local_date: missed, value: 480 }],
    });

    expect(sent.status).toBe('ok');
    expect(sent.scored).toBe(0);

    await closeDueDays(game.gameId);

    const after = await scoredDay(game.gameId, game.me.userId, 'sleep', missed);

    // Same penalty, same closing instant, same board. The zone the day was
    // scored in is the one pinned on the membership row, not the one on the
    // account (SC-16, L-7).
    expect(after!.no_data).toBe(true);
    expect(after!.total_points).toBe(-2);
    expect(after!.closed_at).toBe(deadlineWas);
    expect(after!.base_points).toBeNull();
    expect(await boardTotal(game.gameId, game.me.userId)).toBe(totalWas);
  });

  it('finding 1: a task cannot be dated to yesterday by changing your zone', async () => {
    // 01:00 for the crew: twelve hours west it would still be yesterday.
    const game = await makeScoringGame({ localHour: 1, players: 1 });

    await sql("update public.users set timezone = 'Etc/GMT+12' where id = $1::uuid", [
      game.me.userId,
    ]);

    const { data: logged } = await game.me.client.rpc('log_task', {
      p_item: 'rest',
      p_kind: 'minutes',
      p_minutes: 30,
      p_game_id: game.gameId,
    });

    expect(logged.status).toBe('ok');

    const [row] = await sql<{ local_date: string }>(
      "select to_char(local_date, 'YYYY-MM-DD') as local_date from public.tasks where id = $1::uuid",
      [logged.task_id],
    );

    expect(row!.local_date).toBe(game.today);
  });

  it('finding 1: the phone is told which zone to count its days in', async () => {
    const game = await makeScoringGame({ players: 2, playerZones: ['Etc/GMT-10', 'Etc/GMT+10'] });
    const [east, west] = game.players;

    const { data: eastConfig } = await east!.client.rpc('scoring_config', {
      p_game_id: game.gameId,
    });

    const { data: westConfig } = await west!.client.rpc('scoring_config', {
      p_game_id: game.gameId,
    });

    expect(eastConfig.time_zone).toBe('Etc/GMT-10');
    expect(westConfig.time_zone).toBe('Etc/GMT+10');

    // Home sends the same zone with the game, because that is the one call
    // the Health read has in hand.
    const { data: board } = await east!.client.rpc('game_board', { p_crew_id: game.crewId });

    expect(board.game.time_zone).toBe('Etc/GMT-10');
    expect(board.game.health.night_starts_at_hour).toBe(18);
    expect(board.game.health.workout_types.run).toEqual([37]);
    expect([...board.game.health.workout_types.gym].sort((a: number, b: number) => a - b)).toEqual([
      11, 20, 50, 63,
    ]);
  });

  it('finding 5: the game s dates come from setup in the crew s zone, never from UTC', async () => {
    // A crew eleven hours east of UTC. Their game starts at midnight their
    // time, which is 13:00 the day before in UTC, so a UTC reading of
    // starts_at names the day before the one they chose.
    const zone = 'Etc/GMT-11';
    const today = await dateIn(zone);
    const firstDay = addDays(today, -2);
    const lastDay = addDays(today, 2);

    const [bounds] = await sql<{ starts_at: string; ends_at: string }>(
      `select ($1::date::timestamp at time zone $3) as starts_at,
              (($2::date + 1)::timestamp at time zone $3) as ends_at`,
      [firstDay, lastDay, zone],
    );

    const { data: crew } = await admin
      .from('crews')
      .insert({ name: 'Eastside' })
      .select('id')
      .single();

    const { data: game } = await admin
      .from('games')
      .insert({
        crew_id: crew!.id,
        starts_at: bounds!.starts_at,
        ends_at: bounds!.ends_at,
      })
      .select('id')
      .single();

    // Setup has not said which zone yet, so the game has no days and
    // nothing of it scores. It does not quietly pick one.
    const { data: without } = await admin.rpc('start_game', { p_game_id: game!.id });

    expect(without.status).toBe('no_time_zone');

    const [before] = await sql<{ first_day: string | null }>(
      "select to_char(first_day, 'YYYY-MM-DD') as first_day from public.games where id = $1::uuid",
      [game!.id],
    );

    expect(before!.first_day).toBeNull();

    const { data: started } = await admin.rpc('start_game', {
      p_game_id: game!.id,
      p_time_zone: zone,
    });

    expect(started.status).toBe('ok');

    const [dates] = await sql<{ first_day: string; last_day: string; time_zone: string }>(
      `select to_char(first_day, 'YYYY-MM-DD') as first_day,
              to_char(last_day, 'YYYY-MM-DD') as last_day, time_zone
         from public.games where id = $1::uuid`,
      [game!.id],
    );

    expect(dates!.time_zone).toBe(zone);
    expect(dates!.first_day).toBe(firstDay);
    expect(dates!.last_day).toBe(lastDay);

    // Read in UTC the same instants give the day before, which is the day
    // the crew would have been given.
    const [utc] = await sql<{ first_day: string }>(
      `select to_char((($1::timestamptz) at time zone 'UTC')::date, 'YYYY-MM-DD') as first_day`,
      [bounds!.starts_at],
    );

    expect(utc!.first_day).toBe(addDays(firstDay, -1));
  });

  it('finding 21: Home is told there is no game while start_game has not run', async () => {
    // The owner has inserted next week's game and not run setup yet, so it
    // has no dates and no zone.
    const owner = await makeAccount('Owner', 'Test');
    const crew = await makeCrew({ ownerId: owner.userId });

    const { data: before, error } = await owner.client.rpc('game_board', {
      p_crew_id: crew.crewId,
    });

    expect(error).toBeNull();
    // The "no game yet" shape Home already draws, never a game with null
    // dates or a null zone for the phone to read days in.
    expect(before.game).toBeNull();
    expect(before.players.map((player: { user_id: string }) => player.user_id)).toEqual([
      owner.userId,
    ]);

    const [game] = await sql<{ id: string }>(
      'select id::text from public.games where crew_id = $1::uuid',
      [crew.crewId],
    );

    const { data: started } = await admin.rpc('start_game', {
      p_game_id: game!.id,
      p_time_zone: 'Etc/GMT-10',
    });

    expect(started.status).toBe('ok');

    // Once setup has run, every field the app's Game type says is a string is
    // one.
    const { data: after } = await owner.client.rpc('game_board', { p_crew_id: crew.crewId });

    expect(after.game.id).toBe(game!.id);
    expect(after.game.state).toBe('upcoming');

    expect(after.game).toEqual(
      expect.objectContaining({
        starts_at: expect.any(String),
        ends_at: expect.any(String),
        first_day: expect.any(String),
        last_day: expect.any(String),
        time_zone: 'Etc/GMT-10',
      }),
    );
  });

  it('finding 21: a game not set up does not hide the crew s last game', async () => {
    // A game that ended last week, set up, and the next one inserted without
    // setup: the board keeps showing the one that has days.
    const ended = await makeScoringGame({ firstDayOffset: -10, lastDayOffset: -3 });

    await sql(
      `insert into public.games (crew_id, starts_at, ends_at)
       values ($1::uuid, now() - interval '1 hour', now() + interval '7 days')`,
      [ended.crewId],
    );

    const { data: board } = await ended.me.client.rpc('game_board', { p_crew_id: ended.crewId });

    expect(board.game.id).toBe(ended.gameId);
    expect(board.game.state).toBe('ended');
    expect(board.game.time_zone).toBe(ended.timeZone);
  });

  it('finding 5: a new player s zone is pinned from their account, once', async () => {
    const game = await makeScoringGame({ players: 2, playerZones: ['UTC', 'Etc/GMT-9'] });

    const pinned = await sql<{ user_id: string; time_zone: string }>(
      'select user_id::text, time_zone from public.game_participants where game_id = $1::uuid',
      [game.gameId],
    );

    const zoneOf = (userId: string) => pinned.find(row => row.user_id === userId)?.time_zone;

    expect(zoneOf(game.players[0]!.userId)).toBe('UTC');
    expect(zoneOf(game.players[1]!.userId)).toBe('Etc/GMT-9');

    // Running setup again leaves a pinned zone alone, whatever the account
    // says now.
    await sql("update public.users set timezone = 'Etc/GMT+8' where id = $1::uuid", [
      game.players[1]!.userId,
    ]);

    const { data: again } = await admin.rpc('start_game', { p_game_id: game.gameId });

    expect(again.status).toBe('ok');

    const after = await sql<{ user_id: string; time_zone: string }>(
      'select user_id::text, time_zone from public.game_participants where game_id = $1::uuid',
      [game.gameId],
    );

    expect(after.find(row => row.user_id === game.players[1]!.userId)?.time_zone).toBe('Etc/GMT-9');
  });

  it('finding 5: an unknown zone on an account falls back to the crew s, not to UTC', async () => {
    const game = await makeScoringGame({
      players: 1,
      timeZone: 'Etc/GMT-7',
      playerZones: ['Mars/Olympus'],
    });

    const [pinned] = await sql<{ time_zone: string }>(
      'select time_zone from public.game_participants where game_id = $1::uuid',
      [game.gameId],
    );

    expect(pinned!.time_zone).toBe('Etc/GMT-7');

    // And it scores: a zone nothing recognises must not stop the day walk.
    await putMetrics(
      [{ userId: game.me.userId, item: 'walk', localDate: addDays(game.today, -2), value: 9400 }],
      game.timeZone,
    );
    await closeDueDays(game.gameId);

    const day = await scoredDay(game.gameId, game.me.userId, 'walk', addDays(game.today, -2));

    expect(day!.on_target).toBe(true);
  });
});

/** Today's date in one zone, read from the database's own clock. */
async function dateIn(zone: string): Promise<string> {
  const [row] = await sql<{ day: string }>(
    "select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as day",
    [zone],
  );

  return row!.day;
}
