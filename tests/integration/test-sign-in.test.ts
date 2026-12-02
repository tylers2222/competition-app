/**
 * local-sign-in (docs/local-sign-in.md): the test-only sign-in signs the
 * contract's user in on the local Supabase by email and password, and a wrong
 * password fails the way the screen expects (it throws).
 *
 * The module reads EXPO_PUBLIC_TEST_SIGN_IN when it loads, as a test build's
 * bundle would have it inlined, so the flag is set before the import.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';

import { admin } from './helpers/stack';

process.env.EXPO_PUBLIC_TEST_SIGN_IN = '1';

const { TEST_SIGN_IN, TEST_SIGN_IN_ENABLED, signInWithTestUser } = await import(
  '../../src/lib/test-sign-in'
);

const url = process.env.SUPABASE_URL!;
const anonKey = process.env.SUPABASE_ANON_KEY!;

function freshClient() {
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

describe('test sign-in', () => {
  beforeAll(async () => {
    // The seed script makes this user in CI and on Tyler's Mac; the test makes
    // it itself when it is missing, so it does not depend on the seed's order.
    const { error } = await admin.auth.admin.createUser({
      email: TEST_SIGN_IN!.email,
      password: TEST_SIGN_IN!.password,
      email_confirm: true,
    });

    if (error && error.code !== 'email_exists') throw error;
  });

  it('is on with the flag, with the contract names', () => {
    expect(TEST_SIGN_IN_ENABLED).toBe(true);
    expect(TEST_SIGN_IN).toMatchObject({
      email: 'test-user@local-sign-in.test',
      label: 'Sign in as test user',
      testID: 'test-sign-in-button',
    });
  });

  it('signs the seeded user in', async () => {
    const client = freshClient();

    await signInWithTestUser(client.auth, TEST_SIGN_IN!);

    const { data } = await client.auth.getSession();
    expect(data.session?.user.email).toBe(TEST_SIGN_IN!.email);

    // The trigger on auth.users gives the account its own row, which the app reads next.
    const { data: row, error } = await client
      .from('users')
      .select('id')
      .eq('id', data.session!.user.id)
      .single();

    expect(error).toBeNull();
    expect(row?.id).toBe(data.session!.user.id);
  });

  it('throws on a wrong password and leaves no session', async () => {
    const client = freshClient();

    await expect(
      signInWithTestUser(client.auth, { ...TEST_SIGN_IN!, password: 'not-the-password' }),
    ).rejects.toThrow();

    const { data } = await client.auth.getSession();
    expect(data.session).toBeNull();
  });
});
