/**
 * QA round 3, R1. A member whose stored access token has expired opens the
 * app. Online, the token is refreshed and they are signed in. With no
 * connection the refresh cannot run, and that must read as "no connection"
 * (the load throws, the state is `offline`), not as "signed out" (screen 1).
 * A refresh token the server refuses is signed out.
 *
 * Each test puts a real session from the local Supabase into a client's
 * storage, the way the app's SQLite storage holds it, and asks that client.
 */
import { createClient, isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { signedInUserIdFrom } from '../../src/lib/session';
import { makeAccount } from './helpers/stack';

const url = process.env.SUPABASE_URL!;
const anonKey = process.env.SUPABASE_ANON_KEY!;
const STORAGE_KEY = 'first-run-session-test';

/** Nothing listens on port 9 on a CI runner, so every request is refused at once. */
const NO_CONNECTION = 'http://127.0.0.1:9';

/** The app keeps the session in SQLite; this keeps it in memory, by the same interface. */
class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

async function storedSession(change: (session: Session) => Session = s => s) {
  const person = await makeAccount();
  const { data } = await person.client.auth.getSession();
  const storage = new MemoryStorage();

  storage.setItem(STORAGE_KEY, JSON.stringify(change(data.session!)));

  return { userId: person.userId, storage };
}

function expired(session: Session): Session {
  return { ...session, expires_at: Math.floor(Date.now() / 1000) - 3600 };
}

function clientAt(baseUrl: string, storage: MemoryStorage) {
  return createClient(baseUrl, anonKey, {
    auth: {
      storage,
      storageKey: STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

describe('who is signed in, from the stored session', () => {
  it('a fresh session is that member', async () => {
    const { userId, storage } = await storedSession();

    const result = await clientAt(url, storage).auth.getSession();

    expect(signedInUserIdFrom(result)).toBe(userId);
  });

  it('an expired session is refreshed when the server answers', async () => {
    const { userId, storage } = await storedSession(expired);

    const result = await clientAt(url, storage).auth.getSession();

    expect(signedInUserIdFrom(result)).toBe(userId);
  });

  it('an expired session with no connection throws, and stays on the phone', async () => {
    const { storage } = await storedSession(expired);

    const result = await clientAt(NO_CONNECTION, storage).auth.getSession();

    // What auth-js answers, as QA read it: no session, and a retryable error.
    expect(result.data.session).toBeNull();
    expect(isAuthRetryableFetchError(result.error)).toBe(true);

    expect(() => signedInUserIdFrom(result)).toThrow();
    expect(storage.items.has(STORAGE_KEY)).toBe(true);
  });

  it('an expired session whose refresh token is refused is signed out', async () => {
    const { storage } = await storedSession(session => ({
      ...expired(session),
      refresh_token: 'refused-refresh-token',
    }));

    const result = await clientAt(url, storage).auth.getSession();

    expect(result.error).not.toBeNull();
    expect(signedInUserIdFrom(result)).toBeNull();
  });
});
