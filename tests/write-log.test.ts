/**
 * AU-1 to AU-5. There is no API layer, so the write log is the only record
 * of who changed what (SPEC 7.3).
 */
import { describe, expect, it } from 'vitest';

import {
  ANSWERS,
  admin,
  logRowsFor,
  makeAccount,
  makeCrew,
  openInviteAs,
  sql,
} from './helpers/stack';

describe('the write log', () => {
  it('AU-1: every table except the log itself has the trigger', async () => {
    // Read from the catalog rather than compared against a list written
    // here, so a table added by a later migration without its trigger
    // fails this test instead of passing unnoticed.
    const missing = await sql<{ table_name: string }>(`
      select c.relname as table_name
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind = 'r'
        and c.relname <> 'write_log'
        and not exists (
          select 1
          from pg_trigger t
          join pg_proc p on p.oid = t.tgfoid
          where t.tgrelid = c.oid
            and not t.tgisinternal
            and p.proname = 'log_write'
        )
      order by c.relname
    `);
    expect(missing.map(row => row.table_name)).toEqual([]);
  });

  it('AU-1: the log itself carries no log trigger, so writing one cannot recurse', async () => {
    const onLog = await sql<{ count: string }>(`
      select count(*)::text as count
      from pg_trigger t
      join pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = 'public.write_log'::regclass
        and p.proname = 'log_write'
    `);
    expect(onLog[0]!.count).toBe('0');
  });

  it('AU-2: an account\'s own writes are logged once each, as that account', async () => {
    const person = await makeAccount();

    await person.client
      .from('users')
      .update({ healthkit_connected_at: new Date().toISOString() })
      .eq('id', person.userId);

    const rows = await logRowsFor('users', person.userId);
    const byThisAccount = rows.filter(row => row.actor === person.userId);
    expect(byThisAccount.length).toBeGreaterThanOrEqual(1);

    const last = rows[rows.length - 1]!;
    expect(last.action).toBe('update');
    expect(last.actor).toBe(person.userId);
    expect(last.row_before).not.toBeNull();
    expect(last.row_after).not.toBeNull();
    expect((last.row_after as Record<string, unknown>).healthkit_connected_at).not.toBeNull();
  });

  it('AU-2: a join logs the membership and the invitation, one row each', async () => {
    const person = await makeAccount();
    const { crewId, code } = await makeCrew();
    const opening = await openInviteAs(person, code);

    await person.client.rpc('join_crew', { p_opening_id: opening.opening_id, ...ANSWERS });

    const { data: membership } = await admin
      .from('crew_members')
      .select('id')
      .eq('crew_id', crewId)
      .eq('user_id', person.userId)
      .single();

    const membershipRows = await logRowsFor('crew_members', membership!.id);
    expect(membershipRows.filter(row => row.action === 'insert')).toHaveLength(1);
    expect(membershipRows[0]!.actor).toBe(person.userId);

    const openingRows = await logRowsFor('invite_openings', opening.opening_id);
    expect(openingRows.filter(row => row.action === 'insert')).toHaveLength(1);
    expect(openingRows.filter(row => row.action === 'update').length).toBeGreaterThanOrEqual(1);
  });

  it('AU-3: a write with the service key is logged as "server"', async () => {
    const { crewId } = await makeCrew();

    const rows = await logRowsFor('crews', crewId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.actor).toBe('server');
    expect(rows[0]!.action).toBe('insert');
  });

  it('AU-4: a refused write leaves no log row', async () => {
    const person = await makeAccount();
    const { crewId } = await makeCrew();

    const before = (await adminLogCount('crew_members')) ?? 0;
    await person.client
      .from('crew_members')
      .insert({ crew_id: crewId, user_id: person.userId, role: 'owner' });
    const after = (await adminLogCount('crew_members')) ?? 0;

    expect(after).toBe(before);
  });

  it('AU-5: a signed-in account cannot read the log', async () => {
    const person = await makeAccount();
    const { data, error } = await person.client.from('write_log').select('id');
    expect(error !== null || (data ?? []).length === 0).toBe(true);
  });

  it('AU-5: the log cannot be changed or deleted, even with the service key', async () => {
    const { crewId } = await makeCrew();
    const rows = await logRowsFor('crews', crewId);
    const logId = rows[0]!.id;

    const { error: updateError } = await admin
      .from('write_log')
      .update({ actor: 'someone else' })
      .eq('id', logId);
    expect(updateError).not.toBeNull();

    const { error: deleteError } = await admin.from('write_log').delete().eq('id', logId);
    expect(deleteError).not.toBeNull();

    // Still there, and still saying what it said.
    const after = await logRowsFor('crews', crewId);
    expect(after[0]!.actor).toBe('server');
  });
});

async function adminLogCount(table: string): Promise<number | null> {
  const { count, error } = await admin
    .from('write_log')
    .select('id', { count: 'exact', head: true })
    .eq('table_name', table);
  if (error) throw error;
  return count;
}
