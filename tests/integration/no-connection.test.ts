/**
 * X-17 and the error table in SPEC section 6: a call that never reached the
 * server reads as "No connection. Try again.", and a server that answered
 * with a refusal reads as "Something went wrong. Try again.".
 *
 * Tyler, 2026-12-03: with the local Supabase stopped, Join showed "Something
 * went wrong". Every kind of call the app makes is driven here against
 * endpoints that cannot answer, so the real failure of each one decides what
 * `failureKind` says. No database: these calls never reach one.
 *
 * What the client comes back with differs by kind, which is the whole reason
 * this test exists. A failed REST or RPC fetch arrives as a plain object
 * (`{ message, details, hint, code }`, so `String(it)` is "[object Object]"),
 * auth raises `AuthRetryableFetchError` and storage raises
 * `StorageUnknownError`. Node words the fetch failure "fetch failed"; the
 * phone's own wordings are in docs/stack-notes.md.
 */
import http from 'node:http';
import net from 'node:net';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MESSAGES, failureKind, saveFailureMessage } from '../../src/lib/errors';

/** A key of the right shape. No request here gets far enough to check it. */
const ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.no-connection.test';

/** Nothing listens on port 9, so every request is refused at once. */
const REFUSED = 'http://127.0.0.1:9';

/**
 * A name that cannot resolve, which is what a phone with no network does to
 * every request: the failure comes from the device, not from a server.
 */
const UNRESOLVABLE = 'http://offline.invalid:54321';

/** A socket that accepts and then says nothing, so a request waits for ever. */
const silent = net.createServer(socket => socket.on('data', () => {}));

/**
 * A server that answers, with two refusals a working database sends: a
 * statement timeout on an RPC, and a permission the rules refused on a
 * select. Both are PostgREST's own error body, with its SQLSTATE.
 */
const refusing = http.createServer((request, response) => {
  const timedOut = request.url?.includes('/rpc/') ?? false;

  const body = timedOut
    ? { code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null }
    : { code: '42501', message: 'permission denied for table user_profiles', details: null, hint: null };

  response.writeHead(timedOut ? 500 : 403, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
});

/** The URL of a server listening on a port the operating system picked. */
function listen(server: net.Server | http.Server): Promise<string> {
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();

      if (address instanceof Object) resolve(`http://127.0.0.1:${address.port}`);
      else reject(new Error('the server is not listening on a port'));
    });
  });
}

let SILENT = '';
let REFUSING = '';

beforeAll(async () => {
  SILENT = await listen(silent);
  REFUSING = await listen(refusing);
});

afterAll(() => {
  silent.close();
  refusing.close();
});

const AUTH_OPTIONS = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

function clientAt(url: string) {
  return createClient(url, ANON_KEY, { auth: AUTH_OPTIONS });
}

/**
 * A request to the silent server has to be given up on by something. The
 * phone's URLSession does that itself, so this stands in for it in Node.
 */
function clientGivingUpAfter(url: string, ms: number) {
  return createClient(url, ANON_KEY, {
    auth: AUTH_OPTIONS,
    global: {
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(ms) }),
    },
  });
}

/**
 * What the app would show for a call that failed, by the kind of failure.
 * A postgrest call is a thenable rather than a promise, hence `PromiseLike`.
 */
async function messageFor(run: () => PromiseLike<{ error: unknown }>): Promise<string> {
  try {
    const { error } = await run();

    if (!error) throw new Error('the call answered, so there is nothing to report');

    return saveFailureMessage(failureKind(error));
  } catch (thrown) {
    return saveFailureMessage(failureKind(thrown));
  }
}

/**
 * What every kind of call in src/lib/backend.ts would put on screen: a
 * select, an rpc, an auth call, and storage both ways.
 */
async function messagesFor(client: ReturnType<typeof clientAt>) {
  return {
    // The first call Join makes, through backend.hasCompleteProfile().
    // postgrest-js retries an idempotent request three times (1s, 2s, 4s),
    // so this is the slow one.
    select: await messageFor(() =>
      client.from('user_profiles').select('birth_year, sex, weight_kg, goal').maybeSingle(),
    ),
    rpc: await messageFor(() => client.rpc('my_invitations')),
    auth: await messageFor(() =>
      client.auth.signInWithPassword({ email: 'nobody@example.com', password: 'not-a-password' }),
    ),
    upload: await messageFor(() =>
      client.storage.from('selfies').upload('nobody/selfie.jpg', new Uint8Array([1]), {
        contentType: 'image/jpeg',
        upsert: true,
      }),
    ),
    signedUrls: await messageFor(() =>
      client.storage.from('selfies').createSignedUrls(['nobody/selfie.jpg'], 60),
    ),
  };
}

function everyKind(message: string) {
  return { select: message, rpc: message, auth: message, upload: message, signedUrls: message };
}

describe('a call that never reached the server says "No connection"', () => {
  it('when the connection is refused, as Join found it', async () => {
    expect(await messagesFor(clientAt(REFUSED))).toEqual(everyKind(MESSAGES.offline));
  });

  it('when the device has no network, so the name cannot resolve', async () => {
    expect(await messagesFor(clientAt(UNRESOLVABLE))).toEqual(everyKind(MESSAGES.offline));
  });

  it('when the server accepts the request and never answers', async () => {
    expect(await messagesFor(clientGivingUpAfter(SILENT, 700))).toEqual(
      everyKind(MESSAGES.offline),
    );
  });
});

/**
 * The other half of the table. A database that answered has said something
 * about this request, and "No connection" would be a lie about it. The
 * server here sends a refused permission to a select and a statement
 * timeout to an rpc, which is the one that used to read as offline.
 */
describe('a server that answered says "Something went wrong"', () => {
  it('whether it refused a permission or gave up on a slow statement', async () => {
    const messages = await messagesFor(clientAt(REFUSING));

    expect(messages.select).toBe(MESSAGES.somethingWentWrong);
    expect(messages.rpc).toBe(MESSAGES.somethingWentWrong);
  });
});
