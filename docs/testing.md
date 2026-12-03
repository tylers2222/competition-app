# Testing

## Policy

Every test runs real code. A test is one of five kinds: integration, end to end, runtime verification, property based, or fuzzing.

There are no mocked unit tests. Do not replace a dependency with a mock, a spy, a stub, or a fake module. When a dependency is hard to reach, put it behind its own interface and write a faithful implementation of that interface, or run the real one.

A property based test of a single function is allowed. It drives the real function over many inputs, so it proves behavior rather than wiring.

`npm run lint` runs oxlint. It fails on a banned call, a banned import, or a test file in the wrong folder.

## Allowed folders

One folder per kind of test. The path states what evidence the test gives, so every test picks a kind.

- `tests/integration/` holds tests that run several real units together across a module boundary. This is the default home for a test.
- `tests/e2e/` holds tests that drive the whole app. Maestro flows (`.maestro/`, run in CI by maestro-runner, pinned in `package.json`) are YAML, which oxlint never reads, so this folder also holds the JavaScript harness and helpers for those flows.
- `tests/property/` holds property based tests. This is the only place a single function is tested on its own, and the path marks that choice.
- `tests/fuzz/` holds fuzzing harnesses and the code that feeds them a corpus. A fuzz run takes longer than the other kinds and fails differently, so it stays separate.
- `tests/runtime/` holds runtime verification, which asserts against a running app or device. A startup check and a smoke test against a live build belong here.

A test file at the root of `tests/` is an error. Pick the folder that names the evidence.

A `__mocks__` folder is an error anywhere in the repo, whatever its files are named. The folder only serves mocked tests.

## Banned calls

The rule is `test-policy/no-mock-functions`. These helpers are banned on `vi`, on `jest`, and on the `mock` namespace of `node:test` and `bun:test`.

- Mock and spy factories: `createMockFromModule`, `fn`, `genMockFromModule`, `hoisted`, `importActual`, `importMock`, `isMockFunction`, `mockObject`, `mocked`, `replaceProperty`, `requireActual`, `requireMock`, `setMock`, `spyOn`.
- Global and environment stubs: `stubEnv`, `stubGlobal`, `unstubAllEnvs`, `unstubAllGlobals`.
- Bookkeeping that exists only to serve mocks: `clearAllMocks`, `mockClear`, `mockReset`, `mockRestore`, `resetAllMocks`, `resetModules`, `restoreAllMocks`.
- The `mock` namespace of `node:test` and `bun:test`: `getter`, `method`, `module`, `reset`, `restoreAll`, `setter`.

The rule also reports these forms.

- A bare call to a helper imported from `vitest`, `@jest/globals`, `bun:test`, or `node:test`, such as `mock(fn)` and `spyOn(target, "run")` from `bun:test`.
- A helper reached through an alias, such as `import { vi as v } from "vitest"`, or through a namespace import, such as `import * as vitest from "vitest"`.
- Computed access, such as `vi["fn"]()`.
- The node:test context namespace, such as `t.mock.method(target, "run")`.
- A binding from `require()` of one of those modules: the whole module (`const t = require("node:test")`), a destructured export (`const { mock: nodeMock } = require("node:test")`), or one member (`const m = require("node:test").mock`).

### Test code and app code

The rule reads a namespace two ways, depending on the file.

- In test code, `vi` and `jest` count even when the file does not import them, because test runners inject them as globals. Any `<x>.mock` counts too, which is how the rule catches the node:test context argument `t.mock`. Test code is any file under `tests/`, any file named `*.test.*` or `*.spec.*`, and any file in a `__tests__` folder.
- In app code, only a name bound by a top-level import or `require()` from `vitest`, `@jest/globals`, `bun:test`, or `node:test` counts. App code such as `settings.mock.reset()`, `settings.mock.method`, or a local `const vi = { fn }` is not reported.

A test runner setup file outside `tests/` that uses the global `vi` without importing it is not reported. Import `vi` from `vitest` there, or keep the file under `tests/`.

`vi.mock`, `jest.mock`, `vi.doMock`, and `jest.unstable_mockModule` are absent from the list on purpose. `anti-slop/no-module-mocking` already reports those, and listing them again would report one call twice.

Fake timers are allowed. Freezing the clock leaves the code under test real. For the same reason, the clock libraries `mockdate` and `timekeeper` are not banned. `@sinonjs/fake-timers` stays banned with the rest of the `@sinonjs` scope; use the test runner's fake timers instead.

## Banned imports

The rule is `test-policy/no-mocking-libraries`. These packages exist to stand in for a real dependency.

`@mswjs`, `@sinonjs`, `axios-mock-adapter`, `fetch-mock`, `jest-fetch-mock`, `jest-mock`, `jest-mock-extended`, `mock-fs`, `msw`, `nock`, `proxyquire`, `sinon`, `testdouble`, `ts-mockito`, `vitest-fetch-mock`, `vitest-mock-extended`.

An entry matches a module id that equals it or starts with it plus a slash. That covers a subpath such as `msw/node` and every package in the `@mswjs` and `@sinonjs` scopes. The rule checks static imports, `export ... from` re-exports, dynamic `import()`, and `require()`.

## How the rules work

The three rules live in [`tools/oxlint/test-policy/`](../tools/oxlint/test-policy/) and are registered in `oxlint.config.ts` under `jsPlugins` at `"error"`. Each rule holds its policy in one list and checks that list in one place, so you change the policy by editing the list.

- `no-mock-functions` reads the file's top-level imports and `require()` calls once on the `Program` node and records which local names bind a framework module, a mocking namespace, or a helper. It then reports each read of a banned helper on such a namespace, and each bare call to a bound helper. It decides test code from the path, as `test-file-location` does.
- `no-mocking-libraries` reports a banned module id wherever the file requests one.
- `test-file-location` reports once per file, on the first line. A file is a test when its name contains `.test.` or `.spec.`, or when a `__tests__` folder holds it. The rule reads the path from `context.physicalFilename` relative to `context.cwd`, so it needs oxlint to run at the app root. `npm run lint` does.

oxlint finds files in `__mocks__`, `__tests__`, and `*.test.*` with no extra configuration, and `oxlint.config.ts` does not ignore them.

Rule sources are linted by the `anti-slop` plugin like the rest of the app.

## What a pull request runs

A pull request runs only the tests its changes reach. `tools/test-impact/impact.mjs` picks them, and each job's summary lists what ran, why, and what was left out.

- Vitest (the Tests job): the test files that import a changed file, through Vitest's own import graph. The job starts the local Supabase when a chosen test reaches a test helper (`tests/**/helpers/`), in any folder.
- Maestro (the maestro-ios job): the flows whose screens are a changed file or import it. `tools/test-impact/flow-map.json` lists the screens of each flow. Add a new flow there, and add a new screen to the flows that go through it. A flow missing from the map, or a changed file that no mapped screen reaches, runs every flow.

A change to a shared input runs everything: dependencies, `app.json`, the Vitest, TypeScript, Babel or Metro config, test helpers, Maestro subflows, `src/lib/backend.ts`, the theme, `src/app/_layout.tsx`, the workflows and the impact script or map. A change under `supabase/` runs every Vitest file. If the list cannot be computed, everything runs. A push to master, the nightly run and a manual run always run everything.

<!-- scratch: do all five checks report on a docs-only PR? -->
