# Local sign-in (test only)

A "Sign in as test user" button on screen 1 that signs in a seeded user on a
**local** Supabase by email and password. It exists so Maestro (in CI) and
Tyler (on an unsigned simulator build) can get past screen 1, where Sign in
with Apple cannot work. It is never in a store or production build.

This file is the contract the app, ci and flows parts build against. Change a
name here first, then in code.

Sign in with Apple does not change: `signInWithApple` in `src/lib/backend.ts`
and the Apple button stay byte for byte.

## Names

| What | Name |
|---|---|
| Build flag | `EXPO_PUBLIC_TEST_SIGN_IN`, on only when exactly `1` |
| The module with all test sign-in values | `src/lib/test-sign-in.ts`: `TEST_SIGN_IN_ENABLED: boolean`, `TEST_SIGN_IN: TestSignIn \| null` |
| Backend function | `signInAsTestUser(): Promise<void>` in `src/lib/backend.ts` (throws on failure, like `signInWithApple`) |
| Button label | `Sign in as test user` (`TEST_SIGN_IN.label`) |
| Button testID | `test-sign-in-button` (`TEST_SIGN_IN.testID`) |
| Test user email | `test-user@local-sign-in.test` (`TEST_SIGN_IN.email`) |
| Test user password | `local-sign-in-test-password` (`TEST_SIGN_IN.password`) |
| The one file that holds the credentials | `src/lib/test-sign-in.ts`. The seed script repeats them and must match. |
| Sentinel | `TEST_SIGN_IN_SENTINEL_7f3c9a1e` (`TEST_SIGN_IN.sentinel`) |
| Start the local backend | `npm run backend:local` → `supabase/scripts/start-local.sh` |
| Seed the test user | `npm run backend:seed-test-user` → `supabase/scripts/seed-test-user.sh` |
| Maestro subflow | `.maestro/subflows/sign-in-test-user.yaml` |
| Production-bundle check | `tools/bundle-check/no-test-sign-in.mjs <dist dir>`, run in the `bundle` job of `.github/workflows/ci.yml` |

The credentials are public on purpose: the user exists only on a local
Supabase started on the runner or on Tyler's Mac, and reaches nothing else.

## How the flag compiles the code out

Metro (babel-preset-expo) replaces `process.env.EXPO_PUBLIC_*` with its value
at bundle time. A store or production build does not set
`EXPO_PUBLIC_TEST_SIGN_IN`, so `process.env.EXPO_PUBLIC_TEST_SIGN_IN === '1'`
becomes `undefined === '1'`, the minifier folds it to `false`, and the branch
behind it is dropped.

Rules for the code:

- Read the flag only as the literal `process.env.EXPO_PUBLIC_TEST_SIGN_IN`.
  A destructured or computed read is not inlined.
- Keep every test sign-in string (credentials, label, testID, sentinel) inside
  the flag check, as `TEST_SIGN_IN` does. Metro does not tree-shake, so a
  plain exported constant would ship even if nothing used it.
- The body of `signInAsTestUser` sits behind the same check.
- Screen 1 renders the button only when `TEST_SIGN_IN` is not null.

The check proves it both ways: a bundle made without the flag must not contain
the sentinel, and a bundle made with `EXPO_PUBLIC_TEST_SIGN_IN=1` must contain
it (so the check cannot pass by searching the wrong place).

## Env the CI simulator bundle gets (maestro-ios job)

| Variable | Value |
|---|---|
| `EXPO_PUBLIC_TEST_SIGN_IN` | `1` |
| `EXPO_PUBLIC_SUPABASE_URL` | `API_URL` from `supabase status -o env` (expected `http://127.0.0.1:54321`; the simulator shares the host's loopback) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | `ANON_KEY` from `supabase status -o env`, masked like the Tests job does |

These replace the `simulator-check.invalid` placeholders. The native `.app`
stays cached; only the JS bundle changes. Tyler's local build uses the same
three values from his own `supabase status`.

## Who owns which paths

Each part edits only its paths. Anything else goes back to the lead first.

| Part | Branch | Paths |
|---|---|---|
| app | `local-sign-in-app` | `src/` (the button on screen 1, `src/lib/test-sign-in.ts`, `signInAsTestUser`), `tests/`, `tools/bundle-check/`, the bundle check steps in `.github/workflows/ci.yml` |
| ci | `local-sign-in-ci` | `.github/workflows/maestro.yml`, `supabase/scripts/start-local.sh`, `supabase/scripts/seed-test-user.sh`, `supabase/` |
| flows | `local-sign-in-flows` | `.maestro/`, `tools/test-impact/flow-map.json` |

`package.json` already has both npm scripts from this contract; no part needs
to edit it.
