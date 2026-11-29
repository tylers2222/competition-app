/**
 * What a stored session says about who is signed in. Kept apart from
 * `backend.ts`, which builds the app's client at import, so the tests can run
 * this against a real client of their own.
 */
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import type { AuthError, Session } from '@supabase/supabase-js';

export type SessionResult = {
  data: { session: Session | null };
  error: AuthError | null;
};

/**
 * QA round 3, R1. When the stored access token has expired, `getSession`
 * refreshes it first. With no connection that refresh fails with a retryable
 * fetch error and `getSession` answers no session, though the session is
 * still on the phone. That is "no connection", not "signed out", so it
 * throws: the load fails and the state is `offline`.
 *
 * Any other error (a refresh token the server refused) has already removed
 * the session, and that person is signed out.
 */
export function signedInUserIdFrom({ data, error }: SessionResult): string | null {
  if (error && isAuthRetryableFetchError(error)) throw error;

  return data.session?.user.id ?? null;
}
