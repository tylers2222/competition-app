/**
 * Every piece of the test-only sign-in, in one module. docs/local-sign-in.md
 * is the contract.
 *
 * Only a build that sets EXPO_PUBLIC_TEST_SIGN_IN=1 gets any of it. Metro
 * inlines EXPO_PUBLIC_* at bundle time, so in a store or production build
 * `process.env.EXPO_PUBLIC_TEST_SIGN_IN === '1'` is `undefined === '1'`, the
 * minifier folds it to `false`, and everything behind it is dropped. Read the
 * variable exactly as written here: a destructured or computed read is not
 * inlined. Every string below stays behind that check, so none of them, and
 * above all the sentinel, can reach a production bundle.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/** True only in a build made with EXPO_PUBLIC_TEST_SIGN_IN=1. */
export const TEST_SIGN_IN_ENABLED: boolean = process.env.EXPO_PUBLIC_TEST_SIGN_IN === '1';

/** One more person the seed makes. A Maestro flow picks them by testID. */
export type TestPerson = { label: string; testID: string; email: string };

export type TestSignIn = {
  /** The seeded user. Must match supabase/scripts/seed-test-user.sh. */
  email: string;
  password: string;
  /** The button on screen 1. */
  label: string;
  testID: string;
  /** The other seeded people, one small button each, under the button above. */
  people: TestPerson[];
  /** Exists only here; the production-bundle check fails if it finds it. */
  sentinel: string;
};

/** Null in every build without the flag, so its strings are compiled out. */
export const TEST_SIGN_IN: TestSignIn | null =
  process.env.EXPO_PUBLIC_TEST_SIGN_IN === '1'
    ? {
        email: 'test-user@local-sign-in.test',
        password: 'local-sign-in-test-password',
        label: 'Sign in as test user',
        testID: 'test-sign-in-button',
        people: [
          'home',
          'challenges',
          'ended',
          'pot',
          'no-name',
          'setup-new-crew',
          'setup-no-game',
          'setup-game-set',
          'setup-running',
          'setup-buy-in',
        ].map(key => ({
          label: key,
          testID: `test-sign-in-${key}`,
          email: `${key}@local-sign-in.test`,
        })),
        sentinel: 'TEST_SIGN_IN_SENTINEL_7f3c9a1e',
      }
    : null;

/** The one auth call the test sign-in makes, so a test can pass its own client. */
type PasswordAuth = Pick<SupabaseClient['auth'], 'signInWithPassword'>;

/**
 * Signs `user` in on `auth` by email and password, and throws what Supabase
 * returns on failure. It holds no test string itself: the credentials come in
 * as `TEST_SIGN_IN`, which is null without the flag.
 */
export async function signInWithTestUser(
  auth: PasswordAuth,
  user: Pick<TestSignIn, 'email' | 'password'>,
): Promise<void> {
  const { error } = await auth.signInWithPassword({ email: user.email, password: user.password });

  if (error) throw error;
}
