/**
 * Talking to the local Supabase the CI job starts.
 *
 * These are integration tests: nothing here is mocked. Each test makes real
 * accounts through the admin API, signs them in, and calls the database as
 * those accounts, so what is being checked is the row rules and the
 * functions themselves rather than a stand-in for them.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Client as PgClient } from 'pg';
import { randomUUID } from 'node:crypto';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceKey) {
  throw new Error(
    'These tests need a running local Supabase. Set SUPABASE_URL, SUPABASE_ANON_KEY and ' +
      'SUPABASE_SERVICE_ROLE_KEY from `supabase status -o env`.',
  );
}

/**
 * The service key bypasses every row rule, so it stands in for the owner
 * script of SPEC 7.2: it is the only thing that may make crews, invites and
 * games. It exists in CI only and never in the app or the repo (B-7).
 */
export const admin: SupabaseClient = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export type TestAccount = {
  userId: string;
  email: string;
  /** Signed in as this person, with their own rights and nobody else's. */
  client: SupabaseClient;
};

const PASSWORD = 'first-run-test-password';

/** A fresh signed-in account. The trigger on auth.users gives it a public row. */
export async function makeAccount(firstName = 'Test', lastName = 'Person'): Promise<TestAccount> {
  const email = `${randomUUID()}@example.test`;

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });

  if (createError) throw createError;
  const userId = created.user!.id;

  const client = createClient(url!, anonKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error: signInError } = await client.auth.signInWithPassword({
    email,
    password: PASSWORD,
  });

  if (signInError) throw signInError;

  // The app writes the name straight after Apple returns it, so the test
  // accounts look like accounts that have signed in once.
  const { error: nameError } = await client
    .from('users')
    .update({ first_name: firstName, last_name: lastName })
    .eq('id', userId);

  if (nameError) throw nameError;

  return { userId, email, client };
}

/** A crew with a game and a working invite code, made the way the owner script would. */
export async function makeCrew(
  options: { name?: string; ownerId?: string; expiresAt?: string | null; revokedAt?: string | null } = {},
): Promise<{ crewId: string; code: string; inviteId: string }> {
  const { data: crew, error: crewError } = await admin
    .from('crews')
    .insert({ name: options.name ?? 'Northside' })
    .select('id')
    .single();

  if (crewError) throw crewError;

  if (options.ownerId) {
    const { error } = await admin
      .from('crew_members')
      .insert({ crew_id: crew.id, user_id: options.ownerId, role: 'owner' });

    if (error) throw error;
  }

  const starts = new Date(Date.now() + 86_400_000).toISOString();
  const ends = new Date(Date.now() + 14 * 86_400_000).toISOString();

  const { error: gameError } = await admin
    .from('games')
    .insert({ crew_id: crew.id, starts_at: starts, ends_at: ends });

  if (gameError) throw gameError;

  const { data: invite, error: inviteError } = await admin
    .from('crew_invites')
    .insert({
      crew_id: crew.id,
      created_by_user_id: options.ownerId ?? null,
      expires_at: options.expiresAt ?? null,
      revoked_at: options.revokedAt ?? null,
    })
    .select('id, code')
    .single();

  if (inviteError) throw inviteError;

  return { crewId: crew.id, code: invite.code, inviteId: invite.id };
}

export const ANSWERS = {
  p_birth_year: 1990,
  p_sex: 'male',
  p_weight_kg: 82.4,
  p_goal: 'cut',
} as const;

/** Opens the invite on this account and returns the invitation's id. */
export async function openInviteAs(account: TestAccount, code: string) {
  const { data, error } = await account.client.rpc('open_invite', { p_code: code });

  if (error) throw error;

  // SAFETY: open_invite returns table (status text, opening_id uuid, crew_id uuid, ...),
  // always one row, and the callers open codes they just made.
  return (data as { status: string; opening_id: string; crew_id: string }[])[0]!;
}

/**
 * A direct query, for the few checks that read the catalog. PostgREST does
 * not expose `pg_trigger`, and the alternative would be adding a helper
 * function to the migration, which would widen what the app can call just
 * to make a test easier.
 */
export async function sql<T extends Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  const connectionString = process.env.SUPABASE_DB_URL;

  if (!connectionString) throw new Error('Set SUPABASE_DB_URL from `supabase status -o env`.');

  const client = new PgClient({ connectionString });
  await client.connect();

  try {
    const result = await client.query(text, values);

    // SAFETY: the caller names the columns of the query it wrote; pg returns those rows.
    return result.rows as T[];
  } finally {
    await client.end();
  }
}

type LoggedValue = string | number | boolean | null;

export type LogRow = {
  id: string;
  table_name: string;
  row_id: string;
  action: string;
  actor: string;
  row_before: Record<string, LoggedValue> | null;
  row_after: Record<string, LoggedValue> | null;
};

/**
 * The log rows written for one table row, newest last.
 *
 * Read as the database owner, over the direct connection: no API key can
 * read the log, the service key included (AU-5), so the REST API cannot be
 * used here.
 */
export async function logRowsFor(table: string, rowId: string): Promise<LogRow[]> {
  return sql<LogRow>(
    `select id::text, table_name, row_id::text, action, actor, row_before, row_after
       from public.write_log
      where table_name = $1 and row_id = $2::uuid
      order by id`,
    [table, rowId],
  );
}

/** How many log rows one table has, read as the owner like logRowsFor. */
export async function logCountFor(table: string): Promise<number> {
  const [row] = await sql<{ count: number }>(
    'select count(*)::int as count from public.write_log where table_name = $1',
    [table],
  );

  return row?.count ?? 0;
}

// ---------------------------------------------------------------------------
// Scoring (home slice 1)
// ---------------------------------------------------------------------------

/**
 * A date arithmetic helper, so a test can say "two days before today" without
 * a date library. Dates in this layer are local days, written YYYY-MM-DD.
 */
export function addDays(localDate: string, days: number): string {
  const at = new Date(`${localDate}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);

  return at.toISOString().slice(0, 10);
}

export type ScoringGameOptions = {
  /** How many accounts play. The first one is `me`. */
  players?: number;
  /** The game's first day, relative to today. Default six days ago. */
  firstDayOffset?: number;
  /** The game's last day, relative to today. Default tomorrow. */
  lastDayOffset?: number;
  /**
   * Fixed days, `YYYY-MM-DD`, instead of the offsets. For a test about a
   * calendar date rather than about a distance from today: the clock change
   * of 1 November 2026 has to stay inside the game's window whenever the
   * test is run.
   */
  firstDay?: string;
  lastDay?: string;
  /**
   * The hour the players' own clock should read now, 0 to 23. The time zone is
   * picked to make it so, which is what makes a deadline test deterministic:
   * a Health day's deadline is noon the next day in the owner's zone, so
   * whether yesterday has closed depends on the hour it is for them. The
   * database clock is real and cannot be moved, so the zone moves instead.
   */
  localHour?: number;
  /** A fixed zone, when the test cares which one rather than what time it is. */
  timeZone?: string;
  /**
   * A zone per player, pinned when the game starts. The game's own zone is
   * `timeZone`; a seat with no entry here keeps it. There is no path that
   * changes a pinned zone afterwards, which is the point of pinning it
   * (SC-16), so a test that wants players in different zones says so here.
   */
  playerZones?: (string | undefined)[];
};

export type ScoringGame = {
  crewId: string;
  gameId: string;
  players: TestAccount[];
  /** The first player. */
  me: TestAccount;
  timeZone: string;
  /** Today in the players' zone. */
  today: string;
  firstDay: string;
  lastDay: string;
  startsAt: string;
  endsAt: string;
};

const PLAYER_NAMES = ['Priya', 'Tyler', 'Jonas', 'Dan', 'Mina', 'Sam', 'Lena', 'Omar'];

/**
 * A fixed-offset zone in which the clock reads p_hour now. Etc/GMT-5 is
 * UTC+5: the sign in those names is inverted, and they have no daylight
 * saving, so the offset the test picks is the offset it gets all day.
 */
async function zoneWhereLocalHourIs(hour: number): Promise<string> {
  const [clock] = await sql<{ utc_hour: number }>(
    "select extract(hour from now() at time zone 'UTC')::int as utc_hour",
  );

  let offset = (((hour - clock!.utc_hour) % 24) + 24) % 24;

  if (offset > 14) offset -= 24;

  if (offset === 0) return 'UTC';

  return offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
}

/**
 * A crew with a game, its players, their frozen targets and a clock the test
 * controls. Made the way the owner script makes one: the crew, the members and
 * the game with the service key, then `start_game`, which is what freezes each
 * player's targets from the rules and their profile.
 */
export async function makeScoringGame(options: ScoringGameOptions = {}): Promise<ScoringGame> {
  const timeZone =
    options.timeZone ??
    (options.localHour === undefined ? 'UTC' : await zoneWhereLocalHourIs(options.localHour));

  const [clock] = await sql<{ today: string }>(
    "select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as today",
    [timeZone],
  );

  const today = clock!.today;
  const firstDay = options.firstDay ?? addDays(today, options.firstDayOffset ?? -6);
  const lastDay = options.lastDay ?? addDays(today, options.lastDayOffset ?? 1);

  const [bounds] = await sql<{ starts_at: string; ends_at: string }>(
    `select ($1::date::timestamp at time zone $3) as starts_at,
            (($2::date + 1)::timestamp at time zone $3) as ends_at`,
    [firstDay, lastDay, timeZone],
  );

  const players: TestAccount[] = [];

  for (let seat = 0; seat < (options.players ?? 1); seat += 1) {
    players.push(await makeAccount(PLAYER_NAMES[seat] ?? `Player${seat}`, 'Test'));
  }

  const { data: crew, error: crewError } = await admin
    .from('crews')
    .insert({ name: 'Northside' })
    .select('id')
    .single();

  if (crewError) throw crewError;

  const { data: game, error: gameError } = await admin
    .from('games')
    .insert({
      crew_id: crew.id,
      starts_at: bounds!.starts_at,
      ends_at: bounds!.ends_at,
      time_zone: timeZone,
      first_day: firstDay,
      last_day: lastDay,
    })
    .select('id')
    .single();

  if (gameError) throw gameError;

  for (const player of players) {
    // joined_at is before the game started, so every player's first day is
    // the game's first day and not the day the test ran.
    const { error: memberError } = await admin
      .from('crew_members')
      .insert({ crew_id: crew.id, user_id: player.userId, joined_at: bounds!.starts_at });

    if (memberError) throw memberError;

    const { error: profileError } = await admin
      .from('user_profiles')
      .insert({ user_id: player.userId, birth_year: 1990, sex: 'male', weight_kg: 82.4, goal: 'cut' });

    if (profileError) throw profileError;

    // start_game pins each player's zone from this column, once.
    const { error: zoneError } = await admin
      .from('users')
      .update({ timezone: options.playerZones?.[players.indexOf(player)] ?? timeZone })
      .eq('id', player.userId);

    if (zoneError) throw zoneError;
  }

  const { data: started, error: startError } = await admin.rpc('start_game', {
    p_game_id: game.id,
    p_time_zone: timeZone,
  });

  if (startError) throw startError;

  if (started.status !== 'ok') throw new Error(`start_game said ${started.status}`);

  return {
    crewId: crew.id,
    gameId: game.id,
    players,
    me: players[0]!,
    timeZone,
    today,
    firstDay,
    lastDay,
    startsAt: bounds!.starts_at,
    endsAt: bounds!.ends_at,
  };
}

export type MetricRow = {
  userId: string;
  item: string;
  localDate: string;
  value: number;
  /** When it arrived. Default noon of its own day, which is inside any deadline. */
  reportedAt?: string;
  /** When it happened, for an item that happens at a moment (a workout). */
  measuredAt?: string;
};

/**
 * Daily totals as the database would already hold them, written over the
 * direct connection. There is no app path that backdates a total — that is
 * the point of the deadline — so a history has to be seeded like this, and
 * the arrival time is part of the data a test sets.
 */
export async function putMetrics(rows: MetricRow[], timeZone = 'UTC'): Promise<void> {
  const payload = rows.map(row => ({
    user_id: row.userId,
    item: row.item,
    local_date: row.localDate,
    value: row.value,
    reported_at: row.reportedAt ?? null,
    measured_at: row.measuredAt ?? null,
  }));

  await sql(
    `insert into public.daily_metrics (user_id, scoring_item_id, local_date, value,
                                       reported_at, measured_at)
     select (r ->> 'user_id')::uuid, i.id, (r ->> 'local_date')::date, (r ->> 'value')::numeric,
            coalesce((r ->> 'reported_at')::timestamptz,
                     (((r ->> 'local_date')::date::timestamp + interval '12 hours') at time zone $2)),
            (r ->> 'measured_at')::timestamptz
     from jsonb_array_elements($1::jsonb) r
     join public.scoring_items i on i.key = (r ->> 'item') and i.scoring_version = 1
     on conflict (user_id, scoring_item_id, local_date) do update
       set value = excluded.value, reported_at = excluded.reported_at,
           measured_at = excluded.measured_at`,
    [JSON.stringify(payload), timeZone],
  );
}

export type SeedTask = {
  gameId: string;
  userId: string;
  item: string;
  localDate: string;
  description?: string;
  targetValue?: number;
  actualValue?: number;
  unit?: string;
  minutes?: number;
};

/**
 * A task on a day that has already gone by. `log_task` only ever writes the
 * caller's own local today (L-7: nothing backdates a task), so a history of
 * task days is seeded over the direct connection. The row lands as `waiting`,
 * exactly as a task the scorer has not answered for yet, and `close_due_days`
 * scores it through the same path a retry takes.
 */
export async function seedTask(task: SeedTask): Promise<string> {
  let kind = 'number';

  if (task.minutes !== undefined) kind = 'minutes';
  else if (task.description !== undefined) kind = 'described';

  const [row] = await sql<{ id: string }>(
    `insert into public.tasks (game_id, user_id, scoring_item_id, local_date, kind,
                               description, target_value, actual_value, unit, minutes, logged_at)
     select $1::uuid, $2::uuid, i.id, $3::date, $4,
            $5, $6::numeric, $7::numeric, $8, $9::int,
            ($3::date::timestamp + interval '20 hours') at time zone 'UTC'
     from public.scoring_items i
     where i.key = $10 and i.scoring_version = 1
     returning id`,
    [
      task.gameId,
      task.userId,
      task.localDate,
      kind,
      task.description ?? null,
      task.targetValue ?? null,
      task.actualValue ?? null,
      task.unit ?? null,
      task.minutes ?? null,
      task.item,
    ],
  );

  return row!.id;
}

/** The timed job, as the service key runs it. Returns how many days it closed. */
export async function closeDueDays(gameId?: string): Promise<number> {
  const { data, error } = await admin.rpc('close_due_days', { p_game_id: gameId ?? null });

  if (error) throw error;

  return data;
}

/** "Your usual", as the owner script writes it. */
export async function setBaseline(
  gameId: string,
  userId: string,
  item: string,
  value: number,
): Promise<void> {
  const { data, error } = await admin.rpc('set_baseline', {
    p_game_id: gameId,
    p_user_id: userId,
    p_item: item,
    p_value: value,
  });

  if (error) throw error;

  if (data.status !== 'ok') throw new Error(`set_baseline said ${data.status}`);
}

/** What a struck challenge will call in slice 2. */
export async function strikeScoredItem(scoredItemId: string): Promise<void> {
  const { data, error } = await admin.rpc('strike_scored_item', {
    p_scored_item_id: scoredItemId,
    p_reason: 'the crew struck it',
  });

  if (error) throw error;

  if (data.status !== 'ok') throw new Error(`strike_scored_item said ${data.status}`);
}

export type LedgerEntry = { factor: string; points: number; reason: string };

export type ScoredDay = {
  id: string;
  total_points: number;
  base_points: number | null;
  multiplier: string;
  streak_days: number;
  on_target: boolean;
  no_data: boolean;
  closed: boolean;
  closed_at: string | null;
  recorded_at: string | null;
  struck: boolean;
  entries: LedgerEntry[];
};

const SCORED_ITEM_COLUMNS = `
  s.id::text as id, s.total_points, s.base_points, s.multiplier::text as multiplier,
  s.streak_days, s.on_target, s.no_data,
  s.closed_at is not null as closed, s.closed_at::text as closed_at,
  s.recorded_at::text as recorded_at, s.struck_at is not null as struck,
  coalesce((select jsonb_agg(jsonb_build_object('factor', e.factor, 'points', e.points,
                                                'reason', e.reason)
                   order by array_position(
                     array['base', 'consistency', 'baseline', 'miss_penalty'], e.factor))
            from public.score_entries e
            where e.scored_item_id = s.id and e.superseded_at is null), '[]'::jsonb) as entries`;

/**
 * One non-negotiable day as the ledger holds it. Read as the owner over the
 * direct connection, because no key may read these tables (B-8).
 */
export async function scoredDay(
  gameId: string,
  userId: string,
  item: string,
  localDate: string,
): Promise<ScoredDay | null> {
  const rows = await sql<ScoredDay>(
    `select ${SCORED_ITEM_COLUMNS}
     from public.scored_items s
     join public.scoring_items i on i.id = s.scoring_item_id
     where s.game_id = $1::uuid and s.user_id = $2::uuid and i.key = $3
       and s.local_date = $4::date and s.task_id is null`,
    [gameId, userId, item, localDate],
  );

  return rows[0] ?? null;
}

/** One task's own points, the same way. */
export async function scoredTask(taskId: string): Promise<ScoredDay | null> {
  const rows = await sql<ScoredDay>(
    `select ${SCORED_ITEM_COLUMNS}
     from public.scored_items s
     where s.task_id = $1::uuid`,
    [taskId],
  );

  return rows[0] ?? null;
}

/** The board's own sum: live ledger rows under parents that are not struck. */
export async function boardTotal(gameId: string, userId: string): Promise<number> {
  const [row] = await sql<{ total: number }>(
    `select coalesce(sum(e.points), 0)::int as total
     from public.scored_items s
     join public.score_entries e on e.scored_item_id = s.id
     where s.game_id = $1::uuid and s.user_id = $2::uuid
       and s.struck_at is null and e.superseded_at is null`,
    [gameId, userId],
  );

  return row!.total;
}

// ---------------------------------------------------------------------------
// Challenges, data requests, the pot (home slice 2)
// ---------------------------------------------------------------------------

/**
 * The buy-in, as the setup script sets it. No app path may write it (P-4), and
 * a game with a buy-in of zero has no pot at all, so a test that wants one
 * says so here.
 */
export async function setBuyIn(gameId: string, cents: number, currency = 'USD'): Promise<void> {
  await sql('update public.games set buy_in_cents = $2, currency = $3 where id = $1::uuid', [
    gameId,
    cents,
    currency,
  ]);
}

/** "Games run back to back" (DM step 2), as setup sets it. */
export async function setRepeats(gameId: string, repeats = true): Promise<void> {
  await sql('update public.games set repeats = $2 where id = $1::uuid', [gameId, repeats]);
}

/**
 * The game ends now. The database clock cannot be moved, so the game moves:
 * this is how a test reaches "the game ended while a challenge was open"
 * (C-16) without waiting for one.
 */
export async function endGameNow(gameId: string): Promise<void> {
  await sql('update public.games set ends_at = now() where id = $1::uuid', [gameId]);
}

/**
 * This challenge's open stage ran out of time. The same trick: the deadline
 * moves into the past instead of the clock moving forward, which is what
 * `game-end.test.ts` does with the data deadline.
 */
export async function expireChallengeStage(challengeId: string): Promise<void> {
  await sql(
    "update public.challenges set stage_ends_at = now() - interval '1 minute' where id = $1::uuid",
    [challengeId],
  );
}

/** The same, for a data request's answer window (R-4). */
export async function expireDataRequest(requestId: string): Promise<void> {
  await sql(
    "update public.data_requests set answer_deadline = now() - interval '1 minute' where id = $1::uuid",
    [requestId],
  );
}

/** The stage lengths and the answer window, as a test project would set them (SC-11). */
export async function setSlice2Settings(values: {
  askingHours?: number;
  proofHours?: number;
  votingHours?: number;
  requestHours?: number;
  potWindow?: 'first_day_end' | 'game_start' | 'game_end';
}): Promise<void> {
  await sql(
    `update public.scoring_settings
        set challenge_asking_hours = coalesce($1::int, challenge_asking_hours),
            challenge_proof_hours  = coalesce($2::int, challenge_proof_hours),
            challenge_voting_hours = coalesce($3::int, challenge_voting_hours),
            data_request_hours     = coalesce($4::int, data_request_hours),
            pot_window             = coalesce($5::text, pot_window)
      where scoring_version = 1`,
    [
      values.askingHours ?? null,
      values.proofHours ?? null,
      values.votingHours ?? null,
      values.requestHours ?? null,
      values.potWindow ?? null,
    ],
  );
}

/** Back to the samples the migration seeded (SPEC 5.1). */
export async function resetSlice2Settings(): Promise<void> {
  await setSlice2Settings({
    askingHours: 24,
    proofHours: 24,
    votingHours: 24,
    requestHours: 24,
    potWindow: 'first_day_end',
  });
}

export type ChallengeRow = {
  id: string;
  stage: string;
  outcome: string | null;
  stage_ends_at: string;
  closed_at: string | null;
  scored_item_id: string;
  challenged_user_id: string;
  asked_by_user_id: string;
};

/** One challenge as the table holds it. Read as the owner: no key may read it. */
export async function challengeRow(challengeId: string): Promise<ChallengeRow | null> {
  const rows = await sql<ChallengeRow>(
    `select id::text as id, stage, outcome, stage_ends_at::text as stage_ends_at,
            closed_at::text as closed_at, scored_item_id::text as scored_item_id,
            challenged_user_id::text as challenged_user_id,
            asked_by_user_id::text as asked_by_user_id
     from public.challenges where id = $1::uuid`,
    [challengeId],
  );

  return rows[0] ?? null;
}

export type ResultRow = {
  user_id: string;
  final_points: number;
  place: number;
  outcome: string;
  seen_at: string | null;
};

/** The frozen results of a game, best place first (E-1, E-2). */
export async function gameResults(gameId: string): Promise<ResultRow[]> {
  return sql<ResultRow>(
    `select user_id::text as user_id, final_points, place, outcome, seen_at::text as seen_at
     from public.game_results where game_id = $1::uuid order by place, user_id`,
    [gameId],
  );
}

export type DebtRow = {
  id: string;
  payer_user_id: string;
  payee_user_id: string;
  amount_cents: number;
  currency: string;
  marked_paid_at: string | null;
  confirmed_at: string | null;
};

/** The debts of a game (P-1, P-2). */
export async function debtsOf(gameId: string): Promise<DebtRow[]> {
  return sql<DebtRow>(
    `select id::text as id, payer_user_id::text as payer_user_id,
            payee_user_id::text as payee_user_id, amount_cents, currency,
            marked_paid_at::text as marked_paid_at, confirmed_at::text as confirmed_at
     from public.debts where game_id = $1::uuid
     order by payer_user_id, payee_user_id`,
    [gameId],
  );
}

/** The game the close started when this one ended and repeated (E-3). */
export async function nextGameOf(gameId: string): Promise<
  { id: string; starts_at: string; ends_at: string; buy_in_cents: number; first_day: string;
    last_day: string } | null
> {
  const rows = await sql<{
    id: string;
    starts_at: string;
    ends_at: string;
    buy_in_cents: number;
    first_day: string;
    last_day: string;
  }>(
    `select id::text as id, starts_at::text as starts_at, ends_at::text as ends_at,
            buy_in_cents, to_char(first_day, 'YYYY-MM-DD') as first_day,
            to_char(last_day, 'YYYY-MM-DD') as last_day
     from public.games where previous_game_id = $1::uuid`,
    [gameId],
  );

  return rows[0] ?? null;
}

/** A player's own pot choice, or null when they never made one (N-1). */
export async function potChoiceOf(gameId: string, userId: string): Promise<boolean | null> {
  const rows = await sql<{ in_pot: boolean }>(
    'select in_pot from public.pot_choices where game_id = $1::uuid and user_id = $2::uuid',
    [gameId, userId],
  );

  return rows[0]?.in_pot ?? null;
}

/** A tiny real JPEG, for the proof buckets. */
export const JPEG_BYTES = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x03, 0xff, 0xd9,
]);
