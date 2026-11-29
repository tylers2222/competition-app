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
