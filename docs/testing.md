# Testing

## Policy

Every test runs real code. A test is one of five kinds: integration, end to end, runtime verification, property based, or fuzzing.

There are no mocked unit tests. Do not replace a dependency with a mock, a spy, a stub, or a fake module. When a dependency is hard to reach, put it behind its own interface and write a faithful implementation of that interface, or run the real one.

A property based test of a single function is allowed. It drives the real function over many inputs, so it proves behavior rather than wiring.

`npm run lint` runs oxlint. It fails on a banned call, a banned import, or a test file in the wrong folder.

## Allowed folders

One folder per kind of test. The path states what evidence the test gives, so every test picks a kind.

- `tests/integration/` holds tests that run several real units together across a module boundary. This is the default home for a test.
- `tests/e2e/` holds tests that drive the whole app. Maestro flows are YAML, which oxlint never reads, so this folder also holds the JavaScript harness and helpers for those flows.
- `tests/property/` holds property based tests. This is the only place a single function is tested on its own, and the path marks that choice.
- `tests/fuzz/` holds fuzzing harnesses and the code that feeds them a corpus. A fuzz run takes longer than the other kinds and fails differently, so it stays separate.
- `tests/runtime/` holds runtime verification, which asserts against a running app or device. A startup check and a smoke test against a live build belong here.

A test file at the root of `tests/` is an error. Pick the folder that names the evidence.

A `__mocks__` folder is an error anywhere in the repo, whatever its files are named. The folder only serves mocked tests.

## Banned calls

The rule is `test-policy/no-mock-functions`. These helpers are banned on `vi`, on `jest`, and on the `mock` namespace of `node:test`.

- Mock and spy factories: `createMockFromModule`, `fn`, `genMockFromModule`, `hoisted`, `importActual`, `importMock`, `isMockFunction`, `mockObject`, `mocked`, `replaceProperty`, `requireActual`, `requireMock`, `setMock`, `spyOn`.
- Global and environment stubs: `stubEnv`, `stubGlobal`, `unstubAllEnvs`, `unstubAllGlobals`.
- Bookkeeping that exists only to serve mocks: `clearAllMocks`, `mockClear`, `mockReset`, `mockRestore`, `resetAllMocks`, `resetModules`, `restoreAllMocks`.
- The `mock` namespace of `node:test`: `getter`, `method`, `reset`, `restoreAll`, `setter`.

The rule also reports these forms.

- A bare call to a helper imported from `vitest`, `@jest/globals`, `bun:test`, or `node:test`, such as `mock(fn)` and `spyOn(target, "run")` from `bun:test`.
- A helper reached through an alias, such as `import { vi as v } from "vitest"`, or through a namespace import, such as `import * as vitest from "vitest"`.
- Computed access, such as `vi["fn"]()`.
- The node:test context namespace, such as `t.mock.method(target, "run")`.

`vi.mock`, `jest.mock`, `vi.doMock`, and `jest.unstable_mockModule` are absent from the list on purpose. `anti-slop/no-module-mocking` already reports those, and listing them again would report one call twice.

Fake timers are allowed. Freezing the clock leaves the code under test real.

## Banned imports

The rule is `test-policy/no-mocking-libraries`. These packages exist to stand in for a real dependency.

`@mswjs`, `@sinonjs`, `axios-mock-adapter`, `fetch-mock`, `jest-fetch-mock`, `jest-mock`, `jest-mock-extended`, `mock-fs`, `mockdate`, `msw`, `nock`, `proxyquire`, `sinon`, `testdouble`, `timekeeper`, `ts-mockito`, `vitest-fetch-mock`, `vitest-mock-extended`.

An entry matches a module id that equals it or starts with it plus a slash. That covers a subpath such as `msw/node` and every package in the `@mswjs` and `@sinonjs` scopes. The rule checks static imports, `export ... from` re-exports, dynamic `import()`, and `require()`.

## How the rules work

The three rules live in [`tools/oxlint/test-policy/`](../tools/oxlint/test-policy/) and are registered in `oxlint.config.ts` under `jsPlugins` at `"error"`. Each rule holds its policy in one list and checks that list in one place, so you change the policy by editing the list.

- `no-mock-functions` reads the file's imports once on the `Program` node and records which local names bind a mocking namespace or helper. It then reports each read of a banned helper on such a namespace, and each bare call to an imported helper.
- `no-mocking-libraries` reports a banned module id wherever the file requests one.
- `test-file-location` reports once per file, on the first line. A file is a test when its name contains `.test.` or `.spec.`, or when a `__tests__` folder holds it. The rule reads the path from `context.physicalFilename` relative to `context.cwd`, so it needs oxlint to run at the app root. `npm run lint` does.

oxlint finds files in `__mocks__`, `__tests__`, and `*.test.*` with no extra configuration, and `oxlint.config.ts` does not ignore them.

Rule sources are linted by the `anti-slop` plugin like the rest of the app.
