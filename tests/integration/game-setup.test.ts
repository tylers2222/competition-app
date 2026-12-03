/**
 * Game setup, SPEC section 8 (~/scratch/game-setup/SPEC.md): a crew can make
 * itself, invite friends and set a game up with no service key.
 *
 * Every call here is made by a real signed-in account against the real local
 * stack, so what is checked is the functions and the row rules themselves.
 * The service key appears only where the owner script would use it: to seed a
 * game that is already running or already over, which no app call can make
 * (G-3: the earliest first day is tomorrow).
 *
 * Dates are worked out in the game's own zone by the database, never from the
 * machine's clock: a test that read "tomorrow" off the runner would set up a
 * game in the past for half the day.
 */
import { describe, expect, it } from 'vitest';

import {
  ANSWERS,
  addDays,
  admin,
  closeDueDays,
  makeAccount,
  makeScoringGame,
  nextGameOf,
  openInviteAs,
  setBuyIn,
  setRepeats,
  sql,
  type TestAccount,
} from './helpers/stack';

/** A zone with a daylight saving rule, so nothing passes by being UTC. */
const ZONE = 'Europe/Oslo';

type CreateCrewRow = { status: string; crew_id: string | null; invite_code: string | null };

type SetUpGameRow = { status: string; game_id: string | null };

type JoinRow = { status: string; crew_id: string | null };

type InviteRow = { status: string; code: string | null };

type SetUpArgs = {
  p_crew_id: string;
  p_first_day: string | null;
  p_last_day: string | null;
  p_buy_in_cents: number | null;
  p_currency: string | null;
  p_repeats: boolean | null;
  p_time_zone: string | null;
};

const NO_ANSWERS = {
  p_birth_year: null,
  p_sex: null,
  p_weight_kg: null,
  p_goal: null,
} as const;

async function createCrew(account: TestAccount, name: string, answers = true) {
  const { data, error } = await account.client.rpc('create_crew', {
    p_name: name,
    ...(answers ? ANSWERS : NO_ANSWERS),
  });

  if (error) throw error;

  // SAFETY: create_crew returns table (status, crew_id, invite_code), one row.
  return (data as CreateCrewRow[])[0]!;
}

async function joinCrew(account: TestAccount, code: string) {
  const opening = await openInviteAs(account, code);

  if (opening.status !== 'ok') throw new Error(`open_invite said ${opening.status}`);

  const { data, error } = await account.client.rpc('join_crew', {
    p_opening_id: opening.opening_id,
    ...ANSWERS,
  });

  if (error) throw error;

  // SAFETY: join_crew returns table (status, crew_id), one row.
  return (data as JoinRow[])[0]!;
}

/** `set_up_game`, with the arguments the screen sends unless a test changes one. */
async function setUpGame(
  account: TestAccount,
  args: Partial<SetUpArgs> & { p_crew_id: string },
) {
  const { data, error } = await account.client.rpc('set_up_game', {
    p_first_day: null,
    p_last_day: null,
    p_buy_in_cents: 0,
    p_currency: 'USD',
    p_repeats: true,
    p_time_zone: ZONE,
    ...args,
  });

  if (error) throw error;

  // SAFETY: set_up_game returns table (status, game_id), one row.
  return (data as SetUpGameRow[])[0]!;
}

async function cancelGame(account: TestAccount, gameId: string): Promise<string> {
  const { data, error } = await account.client.rpc('cancel_game', { p_game_id: gameId });

  if (error) throw error;

  // SAFETY: cancel_game returns one text status.
  return data as string;
}

async function setGameRepeats(account: TestAccount, gameId: string, repeats: boolean) {
  const { data, error } = await account.client.rpc('set_game_repeats', {
    p_game_id: gameId,
    p_repeats: repeats,
  });

  if (error) throw error;

  // SAFETY: set_game_repeats returns one text status.
  return data as string;
}

async function replaceInvite(account: TestAccount, crewId: string) {
  const { data, error } = await account.client.rpc('replace_crew_invite', {
    p_crew_id: crewId,
  });

  if (error) throw error;

  // SAFETY: replace_crew_invite returns table (status, code), one row.
  return (data as InviteRow[])[0]!;
}

type SetupView = {
  crew: { id: string; name: string; member_count: number; i_am_owner: boolean } | null;
  game: {
    id: string;
    state: string;
    first_day: string;
    last_day: string;
    time_zone: string;
    buy_in_cents: number;
    currency: string;
    repeats: boolean;
    created_by_first_name: string | null;
    i_may_cancel: boolean;
    i_may_set_repeats: boolean;
  } | null;
  invite: { code: string; created_at: string } | null;
  i_may_set_up: boolean;
};

async function setupView(account: TestAccount, crewId: string): Promise<SetupView> {
  const { data, error } = await account.client.rpc('setup_view', { p_crew_id: crewId });

  if (error) throw error;

  // SAFETY: setup_view returns one jsonb object, the shape SetupView names in
  // src/lib/game-setup.ts.
  return data as SetupView;
}

/** Today in a zone, read by the database. Never the runner's own date. */
async function todayIn(zone: string): Promise<string> {
  const [row] = await sql<{ today: string }>(
    "select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as today",
    [zone],
  );

  return row!.today;
}

type GameRow = {
  first_day: string | null;
  last_day: string | null;
  time_zone: string | null;
  buy_in_cents: number;
  currency: string;
  repeats: boolean;
  created_by: string | null;
  voided: boolean;
  results_frozen: boolean;
  /** G-2: the instants are midnight of the first day and midnight after the last. */
  starts_at_day_start: boolean;
  ends_at_day_end: boolean;
};

/**
 * One game as the table holds it, with its two instants checked against its
 * two dates in its own zone by the database.
 */
async function gameRow(gameId: string): Promise<GameRow | null> {
  const rows = await sql<GameRow>(
    `select to_char(g.first_day, 'YYYY-MM-DD') as first_day,
            to_char(g.last_day, 'YYYY-MM-DD') as last_day,
            g.time_zone, g.buy_in_cents, g.currency, g.repeats,
            g.created_by_user_id::text as created_by,
            g.voided_at is not null as voided,
            g.results_frozen_at is not null as results_frozen,
            g.starts_at = public.day_start_at(g.first_day, g.time_zone) as starts_at_day_start,
            g.ends_at = public.day_start_at(g.last_day + 1, g.time_zone) as ends_at_day_end
       from public.games g where g.id = $1::uuid`,
    [gameId],
  );

  return rows[0] ?? null;
}

async function gamesOf(crewId: string) {
  return sql<{ id: string; first_day: string | null; voided: boolean }>(
    `select id::text as id, to_char(first_day, 'YYYY-MM-DD') as first_day,
            voided_at is not null as voided
       from public.games where crew_id = $1::uuid order by created_at`,
    [crewId],
  );
}

/** A player's frozen targets, by item. Read as the owner: no key may read them. */
async function targetsOf(gameId: string, userId: string) {
  const rows = await sql<{ item: string; target: string }>(
    `select i.key as item, t.target::text as target
       from public.game_targets t
       join public.scoring_items i on i.id = t.scoring_item_id
      where t.game_id = $1::uuid and t.user_id = $2::uuid
      order by i.key`,
    [gameId, userId],
  );

  return new Map(rows.map(row => [row.item, Number(row.target)]));
}

/** Who plays, and the first local day each of them can score (J1.1). */
async function playersOf(gameId: string) {
  const rows = await sql<{ user_id: string; first_day: string }>(
    `select p.user_id::text as user_id,
            to_char(public.player_first_day(p.game_id, p.user_id), 'YYYY-MM-DD') as first_day
       from public.game_participants p where p.game_id = $1::uuid`,
    [gameId],
  );

  return new Map(rows.map(row => [row.user_id, row.first_day]));
}

const MATE_NAMES = ['Dan', 'Priya', 'Jonas', 'Mina', 'Omar', 'Lena', 'Sam'];

/**
 * A crew made the way the app makes one: the first account calls
 * `create_crew` and becomes its owner, the rest join on its link.
 */
async function makeAppCrew(members = 2) {
  const owner = await makeAccount('Tyler');
  const created = await createCrew(owner, 'Northside');

  expect(created.status).toBe('ok');

  const mates: TestAccount[] = [];

  for (let seat = 1; seat < members; seat += 1) {
    const mate = await makeAccount(MATE_NAMES[seat - 1] ?? `Mate${seat}`);

    expect((await joinCrew(mate, created.invite_code!)).status).toBe('ok');
    mates.push(mate);
  }

  return {
    owner,
    mates,
    /** The member who is not the owner, which is who sets the game up (3a). */
    mate: mates[0]!,
    crewId: created.crew_id!,
    code: created.invite_code!,
  };
}

/** Tomorrow and a week, in the game's zone, which is what the screen opens on. */
async function nextWeek(zone = ZONE) {
  const first = addDays(await todayIn(zone), 1);

  return { first, last: addDays(first, 6) };
}

describe('SPEC 8.1: a member who is not the owner sets up a game', () => {
  it('writes the dates, the zone, the buy-in and the repeat, and every member plays', async () => {
    const crew = await makeAppCrew(2);
    const { first, last } = await nextWeek();

    const result = await setUpGame(crew.mate, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
      p_buy_in_cents: 2500,
      // The phone's region gives a lower-case code on some locales.
      p_currency: 'nok',
      p_repeats: true,
    });

    expect(result.status).toBe('ok');
    expect(result.game_id).not.toBeNull();

    expect(await gameRow(result.game_id!)).toEqual({
      first_day: first,
      last_day: last,
      time_zone: ZONE,
      buy_in_cents: 2500,
      currency: 'NOK',
      repeats: true,
      created_by: crew.mate.userId,
      voided: false,
      results_frozen: false,
      starts_at_day_start: true,
      ends_at_day_end: true,
    });

    // W-1 and W-3: everyone in the crew is a player, with their targets
    // frozen from their own profile. 82.4 kg while cutting is 2,300 kcal on
    // the 50 grid.
    const players = await playersOf(result.game_id!);

    expect([...players.keys()].sort()).toEqual([crew.owner.userId, crew.mate.userId].sort());
    expect([...players.values()]).toEqual([first, first]);

    for (const player of [crew.owner, crew.mate]) {
      const targets = await targetsOf(result.game_id!, player.userId);

      // The version 1 samples: 28 kcal per kg while cutting, on the 50 grid,
      // and 8 h of sleep for everybody.
      expect(targets.size).toBe(6);
      expect(targets.get('eat')).toBe(2300);
      expect(targets.get('sleep')).toBe(480);
    }

    // The game has not started: 3e says the start date is what starts it.
    const [state] = await sql<{ state: string }>(
      'select public.game_state($1::uuid) as state',
      [result.game_id!],
    );

    expect(state!.state).toBe('upcoming');
  });

  it('setup_view tells each screen what it may do', async () => {
    const crew = await makeAppCrew(2);
    const { first, last } = await nextWeek();

    const { game_id: gameId } = await setUpGame(crew.mate, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
      p_buy_in_cents: 1000,
      p_repeats: false,
    });

    const mine = await setupView(crew.mate, crew.crewId);

    expect(mine.crew).toEqual({
      id: crew.crewId,
      name: 'Northside',
      member_count: 2,
      i_am_owner: false,
    });
    expect(mine.game).toEqual({
      id: gameId,
      state: 'upcoming',
      first_day: first,
      last_day: last,
      time_zone: ZONE,
      buy_in_cents: 1000,
      currency: 'USD',
      repeats: false,
      created_by_first_name: 'Dan',
      i_may_cancel: true,
      i_may_set_repeats: true,
    });
    expect(mine.invite).toEqual({ code: crew.code, created_at: expect.any(String) });
    expect(mine.i_may_set_up).toBe(false);

    // The owner did not create it and may still cancel it (3a).
    const theirs = await setupView(crew.owner, crew.crewId);

    expect(theirs.crew!.i_am_owner).toBe(true);
    expect(theirs.game!.i_may_cancel).toBe(true);

    // An outsider learns nothing, and it does not raise, so a stale crew id
    // does not break Home.
    const outsider = await makeAccount('Stranger');

    expect(await setupView(outsider, crew.crewId)).toEqual({
      crew: null,
      game: null,
      invite: null,
      i_may_set_up: false,
    });
  });

  it('a crew with no game, or with only a row a script left, may set one up', async () => {
    const crew = await makeAppCrew(1);

    expect((await setupView(crew.owner, crew.crewId)).i_may_set_up).toBe(true);
    expect((await setupView(crew.owner, crew.crewId)).game).toBeNull();

    // A games row a script left with no first_day has never been set up, so
    // it is not a game and must not block setup (SPEC 9.3).
    const { error } = await admin.from('games').insert({
      crew_id: crew.crewId,
      starts_at: new Date(Date.now() + 86_400_000).toISOString(),
      ends_at: new Date(Date.now() + 8 * 86_400_000).toISOString(),
    });

    expect(error).toBeNull();

    const view = await setupView(crew.owner, crew.crewId);

    expect(view.game).toBeNull();
    expect(view.i_may_set_up).toBe(true);

    const { first, last } = await nextWeek();

    expect(
      (await setUpGame(crew.owner, {
        p_crew_id: crew.crewId,
        p_first_day: first,
        p_last_day: last,
      })).status,
    ).toBe('ok');
  });
});

describe('SPEC 8.2: setup is refused, and nothing is saved', () => {
  it('a non-member is refused', async () => {
    const crew = await makeAppCrew(1);
    const outsider = await makeAccount('Outsider');
    const { first, last } = await nextWeek();

    expect(
      await setUpGame(outsider, {
        p_crew_id: crew.crewId,
        p_first_day: first,
        p_last_day: last,
      }),
    ).toEqual({ status: 'not_member', game_id: null });

    expect(await gamesOf(crew.crewId)).toEqual([]);
  });

  it('a first day of today or earlier is refused', async () => {
    const crew = await makeAppCrew(1);
    const today = await todayIn(ZONE);

    for (const first of [today, addDays(today, -1), addDays(today, -30)]) {
      expect(
        await setUpGame(crew.owner, {
          p_crew_id: crew.crewId,
          p_first_day: first,
          p_last_day: addDays(today, 7),
        }),
      ).toEqual({ status: 'start_passed', game_id: null });
    }

    expect(await gamesOf(crew.crewId)).toEqual([]);
  });

  it('a last day before the first is refused', async () => {
    const crew = await makeAppCrew(1);
    const { first } = await nextWeek();

    expect(
      await setUpGame(crew.owner, {
        p_crew_id: crew.crewId,
        p_first_day: first,
        p_last_day: addDays(first, -1),
      }),
    ).toEqual({ status: 'invalid_dates', game_id: null });

    expect(await gamesOf(crew.crewId)).toEqual([]);
  });

  it('91 days is refused and 90 is not (G-4)', async () => {
    const crew = await makeAppCrew(1);
    const { first } = await nextWeek();

    expect(
      await setUpGame(crew.owner, {
        p_crew_id: crew.crewId,
        p_first_day: first,
        p_last_day: addDays(first, 90),
      }),
    ).toEqual({ status: 'invalid_dates', game_id: null });

    expect(await gamesOf(crew.crewId)).toEqual([]);

    expect(
      (await setUpGame(crew.owner, {
        p_crew_id: crew.crewId,
        p_first_day: first,
        p_last_day: addDays(first, 89),
      })).status,
    ).toBe('ok');
  });

  it('a missing date is refused, not taken as a default', async () => {
    const crew = await makeAppCrew(1);
    const { first, last } = await nextWeek();

    for (const dates of [
      { p_first_day: null, p_last_day: last },
      { p_first_day: first, p_last_day: null },
    ]) {
      expect(await setUpGame(crew.owner, { p_crew_id: crew.crewId, ...dates })).toEqual({
        status: 'invalid_dates',
        game_id: null,
      });
    }

    expect(await gamesOf(crew.crewId)).toEqual([]);
  });

  it('a buy-in below 0, above 1,000 or not a whole amount is refused (G-5)', async () => {
    const crew = await makeAppCrew(1);
    const { first, last } = await nextWeek();

    for (const cents of [-1, -100, 100100, 500000, 1050, 1, null]) {
      expect(
        await setUpGame(crew.owner, {
          p_crew_id: crew.crewId,
          p_first_day: first,
          p_last_day: last,
          p_buy_in_cents: cents,
        }),
      ).toEqual({ status: 'invalid_buy_in', game_id: null });
    }

    expect(await gamesOf(crew.crewId)).toEqual([]);

    // 0 is a game with no pot, and 1,000 is the top of the range.
    for (const cents of [0, 100000]) {
      const result = await setUpGame(crew.owner, {
        p_crew_id: crew.crewId,
        p_first_day: first,
        p_last_day: last,
        p_buy_in_cents: cents,
      });

      expect(result.status).toBe('ok');
      expect(await cancelGame(crew.owner, result.game_id!)).toBe('ok');
    }
  });

  it('a zone this server does not know is refused', async () => {
    const crew = await makeAppCrew(1);
    const { first, last } = await nextWeek();

    for (const zone of ['Mars/Olympus', 'Europe/Osloo', '', null]) {
      expect(
        await setUpGame(crew.owner, {
          p_crew_id: crew.crewId,
          p_first_day: first,
          p_last_day: last,
          p_time_zone: zone,
        }),
      ).toEqual({ status: 'unknown_time_zone', game_id: null });
    }

    expect(await gamesOf(crew.crewId)).toEqual([]);
  });

  it('a crew with an upcoming or running game is refused, with that game (G-1)', async () => {
    const crew = await makeAppCrew(2);
    const { first, last } = await nextWeek();

    const firstGame = await setUpGame(crew.owner, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
    });

    expect(firstGame.status).toBe('ok');

    // Another member, other dates, other amount: the answer carries the game
    // that won, so Home can show it (SPEC section 6).
    expect(
      await setUpGame(crew.mate, {
        p_crew_id: crew.crewId,
        p_first_day: addDays(first, 30),
        p_last_day: addDays(first, 40),
        p_buy_in_cents: 5000,
      }),
    ).toEqual({ status: 'game_exists', game_id: firstGame.game_id });

    expect((await gamesOf(crew.crewId)).filter(row => !row.voided)).toHaveLength(1);

    // The same for a game that is already running, which only the owner
    // script can make (G-3).
    const running = await makeScoringGame({ players: 1, timeZone: ZONE });
    const { first: nextFirst } = await nextWeek();

    expect(
      await setUpGame(running.me, {
        p_crew_id: running.crewId,
        p_first_day: nextFirst,
        p_last_day: addDays(nextFirst, 6),
      }),
    ).toEqual({ status: 'game_exists', game_id: running.gameId });
  });
});

describe('SPEC 8.3: two members set up a game at the same moment', () => {
  it('one game exists', async () => {
    const crew = await makeAppCrew(2);
    const { first, last } = await nextWeek();

    // Both in flight at once. One after the other would pass against a
    // function with no lock at all, which would make the test worthless.
    const both = await Promise.all([
      setUpGame(crew.owner, {
        p_crew_id: crew.crewId,
        p_first_day: first,
        p_last_day: last,
        p_buy_in_cents: 1000,
      }),
      setUpGame(crew.mate, {
        p_crew_id: crew.crewId,
        p_first_day: addDays(first, 1),
        p_last_day: addDays(last, 1),
        p_buy_in_cents: 2000,
      }),
    ]);

    const statuses = both.map(row => row.status).sort();

    expect(statuses).toEqual(['game_exists', 'ok']);

    const live = (await gamesOf(crew.crewId)).filter(row => !row.voided);

    expect(live).toHaveLength(1);

    // The refused call was told about the one that won.
    const won = both.find(row => row.status === 'ok')!;
    const lost = both.find(row => row.status === 'game_exists')!;

    expect(lost.game_id).toBe(won.game_id);
    expect(live[0]!.id).toBe(won.game_id);
  });
});

describe('SPEC 8.4: a friend who joins is a player at once (W-1)', () => {
  it('joining before the start plays from the first day', async () => {
    const crew = await makeAppCrew(1);
    const { first, last } = await nextWeek();

    const { game_id: gameId } = await setUpGame(crew.owner, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
    });

    const friend = await makeAccount('Omar');

    expect((await joinCrew(friend, crew.code)).status).toBe('ok');

    const players = await playersOf(gameId!);

    expect(players.size).toBe(2);
    expect(players.get(friend.userId)).toBe(first);

    const targets = await targetsOf(gameId!, friend.userId);

    expect(targets.size).toBe(6);
    expect(targets.get('eat')).toBe(2300);
  });

  it('joining a running game scores from the join day', async () => {
    const running = await makeScoringGame({ players: 1, timeZone: ZONE });

    const { data: invite, error } = await admin
      .from('crew_invites')
      .insert({ crew_id: running.crewId })
      .select('code')
      .single();

    if (error) throw error;

    const friend = await makeAccount('Lena');

    expect((await joinCrew(friend, invite.code)).status).toBe('ok');

    const players = await playersOf(running.gameId);

    expect(players.size).toBe(2);
    expect(players.get(friend.userId)).toBe(running.today);
    expect(players.get(running.me.userId)).toBe(running.firstDay);

    expect((await targetsOf(running.gameId, friend.userId)).size).toBe(6);

    // The game they joined is the crew's live game, so they cannot set a
    // second one up either.
    const { first, last } = await nextWeek();

    expect(
      await setUpGame(friend, {
        p_crew_id: running.crewId,
        p_first_day: first,
        p_last_day: last,
      }),
    ).toEqual({ status: 'game_exists', game_id: running.gameId });
  });
});

describe('SPEC 8.5: targets freeze at the start, not at setup (W-3)', () => {
  it('a weight change before the start changes that player s target', async () => {
    const crew = await makeAppCrew(2);
    const { first, last } = await nextWeek();

    const { game_id: gameId } = await setUpGame(crew.owner, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
    });

    expect((await targetsOf(gameId!, crew.owner.userId)).get('eat')).toBe(2300);

    const { data: saved } = await crew.owner.client.rpc('set_my_profile', {
      p_goal: 'bulk',
      p_weight_kg: 100,
    });

    expect(saved.status).toBe('ok');

    // 100 kg while bulking: 35 kcal per kg.
    const mine = await targetsOf(gameId!, crew.owner.userId);

    expect(mine.get('eat')).toBe(3500);
    expect(mine.size).toBe(6);

    // Only that player's own targets moved.
    expect((await targetsOf(gameId!, crew.mate.userId)).get('eat')).toBe(2300);
  });

  it('a change after the start does not', async () => {
    const running = await makeScoringGame({ players: 1, timeZone: ZONE });

    expect((await targetsOf(running.gameId, running.me.userId)).get('eat')).toBe(2300);

    const { data: saved } = await running.me.client.rpc('set_my_profile', {
      p_goal: 'bulk',
      p_weight_kg: 100,
    });

    expect(saved.status).toBe('ok');

    const mine = await targetsOf(running.gameId, running.me.userId);

    expect(mine.get('eat')).toBe(2300);
    expect(mine.size).toBe(6);
  });
});

describe('SPEC 8.6: cancel before the start (G-8)', () => {
  it('the creator and the owner can, another member cannot, nobody can after the start', async () => {
    const crew = await makeAppCrew(3);
    const [creator, third] = crew.mates;
    const { first, last } = await nextWeek();

    const { game_id: gameId } = await setUpGame(creator!, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
    });

    // A member who did not create it, and is not the owner.
    expect(await cancelGame(third!, gameId!)).toBe('not_allowed');
    expect((await gameRow(gameId!))!.voided).toBe(false);
    expect((await setupView(third!, crew.crewId)).game!.i_may_cancel).toBe(false);

    // An outsider cannot tell this game from one that does not exist (B-1).
    const outsider = await makeAccount('Nobody');

    expect(await cancelGame(outsider, gameId!)).toBe('not_found');
    expect(await cancelGame(outsider, crew.crewId)).toBe('not_found');

    expect(await cancelGame(creator!, gameId!)).toBe('ok');
    expect((await gameRow(gameId!))!.voided).toBe(true);

    // A second tap is a retry, not an error.
    expect(await cancelGame(creator!, gameId!)).toBe('ok');

    // A cancelled game is not in past games, and the crew can set up again.
    const { data: past } = await creator!.client.rpc('past_games', { p_crew_id: crew.crewId });

    expect(past.games).toEqual([]);
    expect((await setupView(creator!, crew.crewId)).i_may_set_up).toBe(true);

    const again = await setUpGame(creator!, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
    });

    expect(again.status).toBe('ok');

    // The crew's owner may cancel a game somebody else created.
    expect(await cancelGame(crew.owner, again.game_id!)).toBe('ok');
  });

  it('a running game cannot be cancelled', async () => {
    const running = await makeScoringGame({ players: 1, timeZone: ZONE });

    // The creator of a game the owner script made is nobody, so the one
    // person who could cancel it is the crew's owner.
    await sql('update public.games set created_by_user_id = $2::uuid where id = $1::uuid', [
      running.gameId,
      running.me.userId,
    ]);
    await sql(
      "update public.crew_members set role = 'owner' where crew_id = $1::uuid and user_id = $2::uuid",
      [running.crewId, running.me.userId],
    );

    expect(await cancelGame(running.me, running.gameId)).toBe('already_started');
    expect((await gameRow(running.gameId))!.voided).toBe(false);
    expect((await setupView(running.me, running.crewId)).game!.i_may_cancel).toBe(false);
  });
});

describe('G-6: the repeat switch', () => {
  it('any member turns it off or on until the game ends, and the game stays', async () => {
    const crew = await makeAppCrew(2);
    const { first, last } = await nextWeek();

    const { game_id: gameId } = await setUpGame(crew.owner, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
      p_repeats: true,
    });

    expect((await gameRow(gameId!))!.repeats).toBe(true);

    // The member who did not create it, and is not the owner.
    expect(await setGameRepeats(crew.mate, gameId!, false)).toBe('ok');

    const off = await gameRow(gameId!);

    expect(off!.repeats).toBe(false);
    expect(off!.voided).toBe(false);

    // Setting it to what it already is is 'ok'.
    expect(await setGameRepeats(crew.mate, gameId!, false)).toBe('ok');
    expect(await setGameRepeats(crew.mate, gameId!, true)).toBe('ok');
    expect((await gameRow(gameId!))!.repeats).toBe(true);

    const outsider = await makeAccount('Nosy');

    expect(await setGameRepeats(outsider, gameId!, false)).toBe('not_found');
    expect((await gameRow(gameId!))!.repeats).toBe(true);
  });

  it('a game that is over answers game_over', async () => {
    const over = await makeScoringGame({
      players: 1,
      timeZone: ZONE,
      firstDayOffset: -8,
      lastDayOffset: -1,
    });

    expect(await setGameRepeats(over.me, over.gameId, true)).toBe('game_over');

    const crew = await makeAppCrew(1);
    const { first, last } = await nextWeek();

    const { game_id: gameId } = await setUpGame(crew.owner, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
    });

    expect(await cancelGame(crew.owner, gameId!)).toBe('ok');
    expect(await setGameRepeats(crew.owner, gameId!, true)).toBe('game_over');
  });
});

describe('SPEC 8.7: the buy-in is written once, and the app cannot write games', () => {
  it('no app call changes the buy-in of an existing game', async () => {
    const crew = await makeAppCrew(1);
    const { first, last } = await nextWeek();

    const { game_id: gameId } = await setUpGame(crew.owner, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
      p_buy_in_cents: 1000,
    });

    // The one call that writes a buy-in refuses a crew that has a game, so
    // there is no path from the app to the amount of this one.
    expect(
      (await setUpGame(crew.owner, {
        p_crew_id: crew.crewId,
        p_first_day: first,
        p_last_day: last,
        p_buy_in_cents: 10000,
      })).status,
    ).toBe('game_exists');

    expect((await gameRow(gameId!))!.buy_in_cents).toBe(1000);
  });

  it('the app has no write of its own on games, crews, members or invites', async () => {
    const crew = await makeAppCrew(1);
    const { first, last } = await nextWeek();

    const { game_id: gameId } = await setUpGame(crew.owner, {
      p_crew_id: crew.crewId,
      p_first_day: first,
      p_last_day: last,
      p_buy_in_cents: 1000,
    });

    const update = await crew.owner.client
      .from('games')
      .update({ buy_in_cents: 0 })
      .eq('id', gameId!)
      .select('id');

    // Either refused outright, or no row is matched. Both leave the amount.
    expect(update.error === null ? update.data : []).toEqual([]);
    expect((await gameRow(gameId!))!.buy_in_cents).toBe(1000);

    const inserts = await Promise.all([
      crew.owner.client.from('games').insert({
        crew_id: crew.crewId,
        starts_at: new Date().toISOString(),
        ends_at: new Date(Date.now() + 86_400_000).toISOString(),
      }),
      crew.owner.client.from('crews').insert({ name: 'Mine' }),
      crew.owner.client
        .from('crew_members')
        .insert({ crew_id: crew.crewId, user_id: crew.owner.userId }),
      crew.owner.client.from('crew_invites').insert({ crew_id: crew.crewId }),
    ]);

    for (const attempt of inserts) {
      expect(attempt.error).not.toBeNull();
    }

    expect((await gamesOf(crew.crewId)).filter(row => !row.voided)).toHaveLength(1);
  });
});

describe('SPEC 8.8: the repeat', () => {
  it('repeat off: the game ends and no next game exists', async () => {
    const game = await makeScoringGame({
      players: 1,
      timeZone: ZONE,
      firstDayOffset: -8,
      lastDayOffset: -1,
    });

    await closeDueDays(game.gameId);

    expect(await nextGameOf(game.gameId)).toBeNull();
    expect((await gameRow(game.gameId))!.results_frozen).toBe(true);
  });

  it('repeat on: the next game has the same days and buy-in, across a clock change', async () => {
    // Daylight saving ends in New York on 1 November 2026, inside this game.
    // Counted in hours the next game would have run eight local days and
    // ended at 01:00, which would put 9 November in two games (SPEC 9.8).
    const zone = 'America/New_York';

    const game = await makeScoringGame({
      players: 2,
      timeZone: zone,
      firstDay: '2026-10-26',
      lastDay: '2026-11-01',
    });

    await setBuyIn(game.gameId, 2500);
    await setRepeats(game.gameId);
    await closeDueDays(game.gameId);

    const next = await nextGameOf(game.gameId);

    expect(next).not.toBeNull();
    expect(next!.first_day).toBe('2026-11-02');
    expect(next!.last_day).toBe('2026-11-08');
    expect(next!.buy_in_cents).toBe(2500);

    expect(await gameRow(next!.id)).toEqual({
      first_day: '2026-11-02',
      last_day: '2026-11-08',
      time_zone: zone,
      buy_in_cents: 2500,
      currency: 'USD',
      repeats: true,
      created_by: null,
      voided: false,
      results_frozen: false,
      starts_at_day_start: true,
      ends_at_day_end: true,
    });

    // It starts where the one before it ended, both games run seven local
    // days, and its own end is midnight, so no local day is in two games.
    const [check] = await sql<{
      starts_at_end: boolean;
      days_before: number;
      days_after: number;
      ends_at_midnight: string;
    }>(
      `select n.starts_at = p.ends_at as starts_at_end,
              (p.last_day - p.first_day + 1) as days_before,
              (n.last_day - n.first_day + 1) as days_after,
              (n.ends_at at time zone n.time_zone)::time::text as ends_at_midnight
         from public.games p, public.games n
        where p.id = $1::uuid and n.id = $2::uuid`,
      [game.gameId, next!.id],
    );

    expect(check).toEqual({
      starts_at_end: true,
      days_before: 7,
      days_after: 7,
      ends_at_midnight: '00:00:00',
    });

    // start_game has run on it: both players, with their targets.
    expect((await playersOf(next!.id)).size).toBe(2);
    expect((await targetsOf(next!.id, game.me.userId)).size).toBe(6);

    // And only one successor, however often the close runs.
    await closeDueDays(game.gameId);

    const [count] = await sql<{ count: number }>(
      'select count(*)::int as count from public.games where previous_game_id = $1::uuid',
      [game.gameId],
    );

    expect(count!.count).toBe(1);
  });

  it('a crew that already has a live game gets no second one from the repeat', async () => {
    const game = await makeScoringGame({
      players: 1,
      timeZone: ZONE,
      firstDayOffset: -8,
      lastDayOffset: -1,
    });

    await setRepeats(game.gameId);

    // The crew's next game, written the way the owner script writes one. No
    // app call reaches this state, because G-1 refuses setup while a game is
    // live and setup settles an ended game before it looks; a script can,
    // and then the repeat has nothing to add (G-1 from the other side).
    const { first, last } = await nextWeek();

    const [chosen] = await sql<{ id: string }>(
      `insert into public.games (crew_id, starts_at, ends_at, time_zone, first_day, last_day)
       values ($1::uuid, public.day_start_at($2::date, $4),
               public.day_start_at($3::date + 1, $4), $4, $2::date, $3::date)
       returning id::text as id`,
      [game.crewId, first, last, ZONE],
    );

    await closeDueDays(game.gameId);

    expect(await nextGameOf(game.gameId)).toBeNull();
    expect((await gameRow(game.gameId))!.results_frozen).toBe(true);
    expect((await setupView(game.me, game.crewId)).game!.id).toBe(chosen!.id);
  });

  it('setup settles a game that is over first, so it sees the repeat s successor', async () => {
    const game = await makeScoringGame({
      players: 1,
      timeZone: ZONE,
      firstDayOffset: -8,
      lastDayOffset: -1,
    });

    await setRepeats(game.gameId);

    const { first, last } = await nextWeek();

    const refused = await setUpGame(game.me, {
      p_crew_id: game.crewId,
      p_first_day: first,
      p_last_day: last,
    });

    const successor = await nextGameOf(game.gameId);

    expect(successor).not.toBeNull();
    expect(refused).toEqual({ status: 'game_exists', game_id: successor!.id });
  });
});

describe('SPEC 8.9: creating a crew', () => {
  it('makes the person its owner, saves their answers and makes a link', async () => {
    const person = await makeAccount('Tyler');
    const created = await createCrew(person, 'Northside');

    expect(created.status).toBe('ok');
    expect(created.crew_id).not.toBeNull();
    expect(created.invite_code).toMatch(/^[A-HJKM-NP-Z2-9]{8}$/);

    const { data: members } = await admin
      .from('crew_members')
      .select('user_id, role, left_at')
      .eq('crew_id', created.crew_id!);

    expect(members).toEqual([
      { user_id: person.userId, role: 'owner', left_at: null },
    ]);

    const { data: profile } = await person.client
      .from('user_profiles')
      .select('birth_year, sex, weight_kg, goal')
      .eq('user_id', person.userId)
      .single();

    expect(profile!.birth_year).toBe(ANSWERS.p_birth_year);
    expect(profile!.sex).toBe(ANSWERS.p_sex);
    expect(Number(profile!.weight_kg)).toBe(ANSWERS.p_weight_kg);
    expect(profile!.goal).toBe(ANSWERS.p_goal);

    // The link works: a friend joins on it.
    const friend = await makeAccount('Dan');

    expect((await joinCrew(friend, created.invite_code!)).status).toBe('ok');
  });

  it('creating it twice leaves one crew', async () => {
    const person = await makeAccount('Tyler');

    // Both in flight at once, which is what a double tap looks like.
    const both = await Promise.all([
      createCrew(person, 'Northside'),
      createCrew(person, 'Northside'),
    ]);

    const { data: members } = await admin
      .from('crew_members')
      .select('crew_id')
      .eq('user_id', person.userId);

    expect(members).toHaveLength(1);

    const statuses = both.map(row => row.status).sort();

    expect(statuses[0]).toBe('already_in_crew');
    expect(statuses[1]).toBe('ok');

    // Both answers carry the crew the person is in, so Home opens on it.
    for (const row of both) {
      expect(row.crew_id).toBe(members![0]!.crew_id);
    }

    // A third tap, with the answers already saved, says the same.
    const again = await createCrew(person, 'Northside', false);

    expect(again).toEqual({
      status: 'already_in_crew',
      crew_id: members![0]!.crew_id,
      invite_code: null,
    });
  });

  it('a name outside 1 to 40 characters is refused and makes nothing', async () => {
    for (const name of ['', '   ', 'x'.repeat(41)]) {
      const person = await makeAccount('Tyler');

      expect(await createCrew(person, name)).toEqual({
        status: 'invalid_name',
        crew_id: null,
        invite_code: null,
      });

      const { data: members } = await admin
        .from('crew_members')
        .select('crew_id')
        .eq('user_id', person.userId);

      expect(members).toEqual([]);

      // C-2: the answers are still saved, so nobody answers them twice.
      const { data: profile } = await person.client
        .from('user_profiles')
        .select('goal')
        .eq('user_id', person.userId)
        .single();

      expect(profile!.goal).toBe(ANSWERS.p_goal);
    }
  });

  it('a person already in a crew cannot create another one (C-5)', async () => {
    const crew = await makeAppCrew(2);

    expect((await createCrew(crew.mate, 'Mine', false)).status).toBe('already_in_crew');

    const { data: members } = await admin
      .from('crew_members')
      .select('crew_id')
      .eq('user_id', crew.mate.userId);

    expect(members).toEqual([{ crew_id: crew.crewId }]);
  });
});

describe('SPEC 8.10: one working link, replaced by the owner only (C-3, C-4)', () => {
  it('a member cannot replace it, and after the owner does the old code is dead', async () => {
    const crew = await makeAppCrew(2);

    const liveCodes = async () =>
      sql<{ code: string }>(
        `select code from public.crew_invites
          where crew_id = $1::uuid and revoked_at is null order by created_at`,
        [crew.crewId],
      );

    expect((await liveCodes()).map(row => row.code)).toEqual([crew.code]);

    expect(await replaceInvite(crew.mate, crew.crewId)).toEqual({
      status: 'not_allowed',
      code: null,
    });

    const outsider = await makeAccount('Far away');

    expect(await replaceInvite(outsider, crew.crewId)).toEqual({
      status: 'not_found',
      code: null,
    });

    // Nothing was replaced by either of those.
    expect((await liveCodes()).map(row => row.code)).toEqual([crew.code]);

    const replaced = await replaceInvite(crew.owner, crew.crewId);

    expect(replaced.status).toBe('ok');
    expect(replaced.code).toMatch(/^[A-HJKM-NP-Z2-9]{8}$/);
    expect(replaced.code).not.toBe(crew.code);

    // C-3: one working link, and it is the one the screens are handed.
    expect((await liveCodes()).map(row => row.code)).toEqual([replaced.code]);
    expect((await setupView(crew.mate, crew.crewId)).invite!.code).toBe(replaced.code);

    // The old code says it no longer works, and tells the newcomer nothing
    // about the crew.
    const newcomer = await makeAccount('Newcomer');
    const opened = await openInviteAs(newcomer, crew.code);

    expect(opened.status).toBe('revoked');
    expect(opened.crew_id).toBeNull();

    // The new one works.
    expect((await joinCrew(newcomer, replaced.code!)).status).toBe('ok');
  });
});
