# Stack notes

Verified facts about the libraries and tools in this app. One heading per library: the fact, the source and the date.

## Oxlint

- 1.78.0 applies `ignorePatterns` from `oxlint.config.ts` to paths passed on the command line. When every passed path is ignored it prints "No files found to lint" and exits 1; `--no-error-on-unmatched-pattern` makes that exit 0. The pre-commit hook relies on this. Source: measured locally with oxlint 1.78.0; flag in https://oxc.rs/docs/guide/usage/linter/cli.html. Checked 29 Nov 2026.

## Expo (SDK 58)

- A Release build for the iOS Simulator, with the JS bundle embedded and no signing: `npx expo run:ios --configuration Release --device generic --output ./build`. `--device generic` builds for `generic/platform=iOS Simulator` without a booted simulator; `--output` copies the `.app` there. Prebuild runs first when `ios/` is absent. Source: https://docs.expo.dev/more/expo-cli.md (29 Nov 2026).
- `CI=1` makes Expo CLI skip optional prompts and fail on required ones. Source: same page (29 Nov 2026).
- `npx expo export --platform ios` bundles the JavaScript and the assets with no native toolchain, so it runs on `ubuntu-latest` and takes about a minute. It writes `dist/`. `EXPO_PUBLIC_*` values are inlined into the bundle but no module is executed, so placeholders are enough to bundle. Source: the Bundle job of competition-app PR #6 (run 46212864562), and https://docs.expo.dev/more/expo-cli.md. Checked 29 Nov 2026.
- `app.json` has no `ios.bundleIdentifier` yet. The Maestro workflow sets `dev.competition.app.ci` on the runner only, until Tyler picks the real one.

## expo-clipboard (58.0.4, with SDK 58)

- `Clipboard.setStringAsync(text, options?)` returns `Promise<boolean>`, not void: "On web, this returns a promise that fulfills to a boolean value indicating whether or not the string was saved to the user's clipboard. On iOS and Android, the promise always resolves to `true`." So on a phone the boolean says nothing and the "Copied" state hangs off the call not throwing. Read back with `getStringAsync(options?)`. There is no `isAvailableAsync`; the only availability flag is `isPasteButtonAvailable`, which is about `ClipboardPasteButton` (iOS 16+) alone. Source: https://docs.expo.dev/versions/v58.0.0/sdk/clipboard/ and `node_modules/expo-clipboard/build/Clipboard.d.ts` of 58.0.4, which agree. Checked 3 Dec 2026.
- It is a native module, so a development or TestFlight build made before it was added needs a rebuild. React Native's own `Clipboard` is deprecated. Same page, 3 Dec 2026.

## React Native Share (0.88.1)

- `Share.share(content, options?)` resolves, it does not reject, when the person closes the sheet: the result is `{ action: 'dismissedAction' }` on iOS, and on Android it always resolves with `sharedAction`. So a dismissed share sheet is not an error and `src/components/CrewInvite.tsx` reports nothing for it; only a thrown error is a failure. `ShareContent` needs at least one of `url` and `message`. Source: `react-native@0.88.1` `types_generated/Libraries/Share/Share.d.ts`, read in this repo. Checked 3 Dec 2026.

## expo-router (SDK 58)

- `router.canGoBack()` can return a stale value during render. To show or hide something, use the `useCanGoBack()` hook; call `router.canGoBack()` only in an effect or event handler. Source: the warning text in `node_modules/expo-router/build/global-state/router.js`, and Maestro run 47077848730, where the pushed screen had no back button. Checked 3 Dec 2026.

## react-native-nitro-modules

- 0.37.2 builds for the iOS Simulator on React Native 0.88.1 on a `macos-26` runner: `pod install` sets up ReactNativeCore from the prebuilt 0.88.1 artifacts, and `xcodebuild` compiles `RawPropsCompat.cpp`, copies the generated compatibility header and packages `libNitroModules.a` with no error, as do `@kingstinct/react-native-healthkit`'s generated `Hybrid*Spec.cpp` files. So margelo/nitro #2052 did not reproduce there. Measured in the Maestro job of competition-app PR #6 (run 46212864566, 01:49 to 02:14), whose build was cancelled 20 minutes later while compiling the expo pods, so this covers the nitro pod and not yet the whole app. Checked 29 Nov 2026.

## maestro-runner (1.1.31), runs the Maestro flows in CI

- CI runs the `.maestro/` YAML flows with maestro-runner (Go binary, Apache-2.0, no JVM), pinned exactly in devDependencies and run as `npx maestro-runner`. It replaced the Maestro CLI (2.12.1, a JVM download) on 2 Dec 2026. The npm package has no postinstall and downloads nothing; the platform binary is the optional dependency `@devicelab/maestro-runner-darwin-arm64`. Source: https://github.com/devicelab-dev/maestro-runner, the package README (2 Dec 2026).
- Driver: `devicelab` (the iOS default since 1.1.28). Its iOS agent ships prebuilt in the npm package and is closed-source freeware, free for CI use (`drivers/LICENSE-BINARIES.md` in the darwin package). The open-source `wda` driver builds WebDriverAgent with xcodebuild on a fresh runner (4-6 min) and, in 1.1.31, fails selectors with an apostrophe: it puts the text into an NSPredicate unescaped ("Unable to parse the format string ... 'You're in.*'"). Source: maestro-bench runs 46856069469, 46863217661, 46867454515 (2 Dec 2026).
- Benchmark on macos-26, iPhone 16e / iOS 26.2, 10 flows, one simulator: Maestro 2.12.1 wall 524-582 s; maestro-runner devicelab 319-415 s, same 10/10 result. Same runs.
- Flags (trust `npx maestro-runner --help` over the docs site, which lags): global flags (`--platform`, `--device`, `--driver`, `--app-file`) go before `test`; `--format junit --output <file> --test-output-dir <dir>` work as in Maestro, but the test output dir gets a timestamp subfolder. Driver start timeout is `MAESTRO_DRIVER_START_TIMEOUT` in seconds (Maestro's was `MAESTRO_DRIVER_STARTUP_TIMEOUT` in ms). Source: `--help` of 1.1.31 (2 Dec 2026).
- On devicelab iOS, `launchApp clearState` reinstalls the app from a copy staged from `--app-file`, so pass `--app-file`. Text and id selectors match the whole value, case-insensitively (since 1.1.28). Source: https://devicelab.dev/open-source/maestro-runner/docs/flow-commands (2 Dec 2026).
- Two simulators with `--parallel 2` on the 3-CPU macos-26 runner: boot took 11m17s and the second install timed out (run 46856381892), so CI uses one.
- Keep the `simctl install` before maestro-runner, though maestro-runner installs the app again. Without it 3 of 4 runs failed just after the simulator boot: two got a 504 from the local Supabase sign-in, one had the driver's agent install killed. Source: competition-app runs 47064787502, 47064857209, 47064832751 (3 Dec 2026).
- `maestro-runner lint <flow files>` checks flow files for syntax errors with no device, and runs on Linux, so a typo does not cost a macOS run. Source: `--help` of 1.1.31 and a run of it (3 Dec 2026).
- The devicelab iOS driver does not support `from:` on `scrollUntilVisible`. With `centerElement: true` a row near the bottom edge is scrolled clear of a fixed footer before the tap. Source: `pkg/driver/devicelab_ios/actions.go` at v1.1.31 (3 Dec 2026).

## Maestro flow format

- `takeScreenshot: name` under maestro-runner 1.1.31 writes `<test-output-dir>/<timestamp>/assets/flow-NNN/cmd-NNN-name.png`, not `name.png` in the flow's folder (Maestro's layout). The same PNGs are copied into `allure-results/`. Source: artifacts of maestro-ios run 46873232307 (2 Dec 2026).
- `launchApp.permissions` and `setPermissions` have no `health` option on iOS. Apple's Health sheet must be tapped in the UI. Source: https://docs.maestro.dev/maestro-flows/flow-control-and-logic/permissions.md (29 Nov 2026).
- Refusing Apple's Health sheet takes two taps on iOS 26.2: "Don’t Allow" (curly apostrophe, so match `Don.t Allow`), then "OK" on an alert over the sheet. maestro-runner's devicelab driver can tap both the sheet and the alert. Source: screenshots of maestro-ios run 47077279722 (3 Dec 2026).
- `launchApp` takes `clearState: true` and `clearKeychain: true` (iOS) for a fresh-install start. Source: https://docs.maestro.dev/reference/commands-available/launchapp.md (29 Nov 2026).

## GitHub Actions macOS runners

- `macos-26` is the standard arm64 runner (free on a public repo), Xcode 26.6 default, Java 21 default, iOS 26.x simulators. `-large` and `-xlarge` labels are paid larger runners. Source: https://github.com/actions/runner-images/blob/main/images/macos/macos-26-arm64-Readme.md (29 Nov 2026).

## React Native (0.88.1)

- `StyleSheet.absoluteFillObject` is gone from the public types; `StyleSheet.absoluteFill` is a plain style object (`AbsoluteFillStyle`), so it composes in a style array: `style={[StyleSheet.absoluteFill, styles.cover]}`. Spreading `absoluteFillObject` into a `StyleSheet.create` entry fails to typecheck. Source: `react-native@0.88.1`'s `types_generated/Libraries/StyleSheet/StyleSheetExports.d.ts`, measured with `tsc --noEmit`. Checked 29 Nov 2026.

## Supabase CLI

- The CLI that `supabase/setup-cli@v1` installs with `version: latest` (29 Nov 2026) refuses a `[inbucket]` section in `supabase/config.toml` ("inbucket in supabase/config.toml is no longer supported. Use local_smtp instead."), for `start`, `stop` and `db push --remote` alike. The section is now `[local_smtp]`. Source: the CI logs of competition-app PR #6. Checked 29 Nov 2026.
- `supabase/setup-cli@v1` with `version: latest` resolves the release through the GitHub API unauthenticated, and on a busy runner that can fail with "Failed to resolve latest Supabase CLI release: rate limit exceeded". The job then fails at the setup step, and the `supabase stop` cleanup fails after it with "supabase: command not found". It is not the code under test: rerun the job, or pin a `version:`. Seen in the Tests job of competition-app PR #10 (run 46335219711, 30 Nov 2026).
- The native runtime (`supabase start --runtime native`, CLI 3.5.0) starts services on their first request and stops them again after 60 s idle; the next request then waits for a cold start. On the macos-26 runner auth took 32 s to answer the app's first password sign-in after an idle gap (competition-app run 46835575370). `--eager` starts every enabled service up front and turns off idle stops; there is no config.toml key or env var for the idle timeout. A stack that is already running keeps its start settings. Sources: https://supabase.com/docs/guides/local-development/docker-and-native-runtimes and https://supabase.com/docs/guides/local-development/running-multiple-local-projects (2 Dec 2026).
- The native runtime also runs on `ubuntu-latest`: `supabase start --runtime native --eager` took 13 and 15 s with nothing cached, against 30 to 37 s for the Docker stack on master. In stack mode `supabase stop` refuses `--no-backup`, and `status` wants `--env`, not `-o env`. Source: competition-app runs 47044191991 and 47044222405 (3 Dec 2026).
- The native runtime keeps its downloads in `~/.supabase/cache/stack` (769 MB on disk, 231 MB as an Actions cache, CLI 3.5.0). On macos-26, restoring the cache and starting took a median 22.5 s (18-34), against 29.5 s (24-37) with nothing cached, 10 runs each. Source: competition-app run 47043615554, both attempts (3 Dec 2026).

## GitHub Actions background steps

- `background: true` on a step (`run` or `uses`, not inside a composite action) lets the job go on; `wait: <id>` blocks on it and takes no `if`. A failed background step fails the job at its `wait`, unless it has `continue-on-error: true`. Its outputs and environment changes are readable only after the `wait`. Source: https://docs.github.com/actions/using-workflows/workflow-syntax-for-github-actions (3 Dec 2026).

## @expo/fingerprint (0.22.0, with SDK 58)

- `npx @expo/fingerprint fingerprint:generate --platform ios` prints JSON; `.hash` is the fingerprint. On this app its sources are `.gitignore`, the files the Expo config names (icon), the iOS autolinking config, the Expo config, `package.json` scripts and every autolinked native package's `package.json`. No file under `src/` is a source, so a JS-only change keeps the hash. Source: measured in this repo; options in https://docs.expo.dev/versions/v58.0.0/sdk/fingerprint/ (29 Nov 2026).

## Expo CLI `export:embed` (SDK 58, @expo/cli 58.1.22)

- The command the Xcode build phase runs to embed the JS bundle. Flags include `--entry-file`, `--platform`, `--dev`, `--minify`, `--bytecode` (Hermes bytecode, Release only), `--reset-cache`, `--bundle-output`, `--assets-dest`. The iOS Release bundle is `<app>/main.jsbundle`, assets at the app root. The entry file comes from `node -e "require('expo/scripts/resolveAppEntry')" <root> ios absolute`. Source: `npx expo export:embed --help`, `node_modules/react-native/scripts/react-native-xcode.sh` (29 Nov 2026). The Maestro job uses this to put a fresh bundle into a cached `.app`, then re-signs it ad hoc (`codesign --force --sign - --preserve-metadata=identifier,entitlements,flags`).

## actions/cache

- `actions/cache/restore` outputs `cache-hit` (exact key match). A PR can restore caches saved on the default branch, not caches from other PRs, so the Maestro workflow also runs on push to master. Source: https://github.com/actions/cache and restore/README.md (29 Nov 2026).
- `actions/cache/restore@v5` has `lookup-only: true`: it sets `cache-hit` for the exact key without downloading the cache. `actions/cache/save` with a key that already exists only warns; check `cache-hit` first to skip it. Source: https://github.com/actions/cache/blob/v5/restore/action.yml and save/README.md (30 Nov 2026).

## @kingstinct/react-native-healthkit (16.2.0)

Read from the published package (`lib/typescript/**`, `ios/*.swift`) for `@kingstinct/react-native-healthkit@16.2.0` and its dependency `@react-native-healthkit/core@16.2.0`. Checked 30 Nov 2026. None of this is verified on a device yet; the Health reads need one (there is no HealthKit on the Simulator with data, and Maestro cannot drive Apple's Health sheet).

- Daily totals of a cumulative quantity: `queryStatisticsCollectionForQuantity(identifier, ['cumulativeSum'], anchorDate, { day: 1 }, { filter: { date: { startDate, endDate } }, unit })`. It maps to `HKStatisticsCollectionQuery` with those exact arguments (`ios/QuantityTypeModule.swift:127`), and returns `statistics.statistics()` serialized, so there is one entry per interval **that has data** and each carries `startDate`, `endDate` and `sumQuantity`. HealthKit de-duplicates overlapping sources for a cumulative type; summing raw samples does not, so a phone and a Watch would double-count steps.
- Units: `UnitForIdentifier<'HKQuantityTypeIdentifierStepCount'>` is `'count'`, `…DietaryEnergyConsumed` is an `EnergyUnit` (`'kcal'` is the default), `…DistanceWalkingRunning` is a `LengthUnit` (`'m'`). Source: `lib/typescript/generated/healthkit.generated.d.ts`.
- `queryWorkoutSamples({ filter: { date: … }, limit: 0, ascending: true })` returns `WorkoutProxyTyped[]`. `limit: 0` (or any non-positive number) means all. `duration` is a `Quantity` in **seconds** (`HKQuantity(unit: .second())`, `ios/WorkoutProxy.swift:282`) and `totalDistance` a `Quantity` in **metres** with the unit string `"meters"` (`ios/WorkoutProxy.swift:292`).
- `WorkoutActivityType` raw values: `crossTraining = 11`, `functionalStrengthTraining = 20`, `running = 37`, `traditionalStrengthTraining = 50`, `highIntensityIntervalTraining = 63`.
- `queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', { filter, limit: 0, ascending: true })` returns samples whose `value` is `CategoryValueSleepAnalysis`: `inBed = 0`, `asleepUnspecified = asleep = 1`, `awake = 2`, `asleepCore = 3`, `asleepDeep = 4`, `asleepREM = 5`. Counting `inBed` would score a phone on a nightstand, and two sources can report overlapping asleep spans, so the app merges the spans before summing.
- `isHealthDataAvailable()` and `authorizationStatusFor()` are synchronous; everything else is a promise. `requestAuthorization({ toRead })` resolves whether or not the person allowed anything (S7-4).
- Reading a workout's `totalDistance` needs no extra read type: `HKWorkoutTypeIdentifier` covers the workout object and its totals. The app still requests exactly the four types of first-run S7-2.

## react-native-svg

- Not a dependency of this app, and absent from `package-lock.json` (checked 30 Nov 2026). The two charts of the home slice (`src/components/RaceChart.tsx`, `src/components/DayChart.tsx`) are drawn with plain Views: bars are rectangles, and a line is a thin View rotated by `Math.atan2`. Adding it would mean a new native module, which AGENTS.md asks us to avoid.

## React Native (0.88.1), continued

- `AppState.addEventListener('change', …)` returns a subscription with `.remove()`; there is no `removeEventListener`. `src/lib/load.ts` uses it for H-8 and D-6 ("points update when the app comes to the front"). Source: `react-native@0.88.1` `types_generated/Libraries/AppState/AppState.d.ts`, and the same call already in `src/lib/backend.ts`.
- There is **no** `crypto` global: `expo-crypto` is not a dependency and React Native 0.88 polyfills neither `crypto.randomUUID` nor `crypto.getRandomValues` (searched `node_modules/react-native/Libraries`, `node_modules/expo/src/winter`, 30 Nov 2026). So `backend.saveTaskProof` names a proof object from the clock and a counter, not from a UUID. An object name in a private bucket is not a secret — a read needs a signed URL, which is why a selfie can sit at a fixed `selfie.jpg` — so uniqueness inside the account's own folder is all the name has to give.
- `Intl.DateTimeFormat` with `timeZone` and `formatToParts`, and `Intl.NumberFormat`, are already relied on by `src/lib/display.ts` in the shipped first-run flow, so the full-ICU build is what the app runs on. `src/lib/copy.ts` and `src/lib/health.ts` read local days and clock times through them rather than from the device offset.

## PostgreSQL 17 (the Supabase database)

- `round(numeric)` breaks a tie by rounding **away from zero**; `round(double precision)` is platform dependent, "round to nearest even" being the most common rule. Quote: "For `numeric`, ties are broken by rounding away from zero. For `double precision`, the tie-breaking behavior is platform dependent, but 'round to nearest even' is the most common rule." Source: https://www.postgresql.org/docs/17/functions-math.html (30 Nov 2026). This is why SPEC 5.5's "a half rounds up" needs no code of its own: `multiplier_steps.multiplier` is `numeric`, so `round(base * multiplier)` is half-up, and 7 × 1.25 = 8.75 rounds to 9 (SC-3). A `double precision` multiplier would have rounded 7.5 to 8 and 8.5 to 8.
- Revoking a privilege on a table also revokes the column privileges on every column of it: "When revoking privileges on a table, the corresponding column privileges (if any) are automatically revoked on each column of the table, as well." Source: https://www.postgresql.org/docs/17/sql-revoke.html (30 Nov 2026). So `revoke all on all tables in schema public from authenticated` in a later migration would silently take away the first migration's column grant on `public.users`, and with it the app's own name and time zone writes. `20261130120000_home_scoring.sql` names its fifteen tables instead.
- `pg_available_extensions` "lists the extensions that are available for installation", with `installed_version` NULL when it is not installed. Source: https://www.postgresql.org/docs/17/view-pg-available-extensions.html (30 Nov 2026). Available is not the same as installable: `create extension` can still fail for an extension that needs `shared_preload_libraries`, which is why the pg_cron block of the scoring migration also catches the failure.

## pg_cron

- Supabase lists pg_cron as available on a project, and the extension "creates a `cron` schema in your database and all Jobs are stored on the `cron.job` table". Sources: https://github.com/citusdata/pg_cron/blob/main/README.md (its managed-service table) and https://supabase.com/docs/guides/cron (30 Nov 2026).
- It needs the background worker: "To start the pg_cron background worker, you need to add pg_cron to `shared_preload_libraries` in postgresql.conf", and it "may only be installed to one database in a cluster", by default `postgres`. Source: the pg_cron README (30 Nov 2026).
- Whether the local Postgres container of `supabase start` preloads pg_cron is **not documented** on either page, and it is not verified here. So `close_due_days()` is scheduled inside a guarded block: the migration checks `pg_available_extensions`, catches a failed `create extension`, and raises a notice instead of failing. Every read function also closes the days of the game it reads, so a project with no pg_cron still closes days on time for anyone who opens the app; the job is what closes them for a member who does not.
- `cron.schedule(job_name, schedule, command)`'s behaviour for a name that already has a job is not documented in the README, and the README's own `cron.job` definition has no name column. The migration therefore calls `cron.unschedule(name)` first, inside its own exception block, so applying it twice leaves one job either way.

## Xcode 26 build caching (macos-26 runner, Xcode 26.6)

- ccache does not engage: with React Native's ccache wrapper on, clang never goes through it (0 hits / 0 misses, empty cache saved). Xcode also does not pass the shell's `CCACHE_DIR` to compile tasks. Source: Maestro runs 46239368818 and 46310602349 (30 Nov 2026).
- Xcode's own compilation cache works: set `COMPILATION_CACHE_ENABLE_CACHING = YES`, `CLANG_ENABLE_COMPILE_CACHE = YES`, `SWIFT_ENABLE_COMPILE_CACHE = YES` in a file named by `XCODE_XCCONFIG_FILE`. The store is `~/Library/Developer/Xcode/DerivedData/CompilationCache.noindex` (about 2.5 GB for this app). Restoring the store from an older fingerprint cut a one-module native build from 34m21s to 9m35s. Source: runs 46322594244, 46326526614 (30 Nov 2026).
- Swift compile caching stays off for ReactNativeHealthkit, ReactNativeHealthkitCore and NitroModules ("swift compiler caching requires explicit module build"); setting `SWIFT_ENABLE_EXPLICIT_MODULES = YES` in the same xcconfig builds fine but does not change that. Source: runs 46339606840, 46341871435 (30 Nov 2026).
- Caching `~/Library/Caches/CocoaPods` cuts pod downloads 77 s to 27 s, but restore + save cost about the same, so the Maestro job does not use it. Source: run 46341871435 (30 Nov 2026).

## Expo precompiled modules (SDK 58, expo-modules-autolinking 58.1.0)

- On iOS, Expo's own modules link as prebuilt XCFrameworks by default since SDK 56 (`expo-build-properties` `ios.usePrecompiledModules`, default `true`, sets `EXPO_USE_PRECOMPILED_MODULES=1` for `pod install`). Opt a package out with `expo.autolinking.ios.buildFromSource` in package.json; reanimated and worklets must be opted out together. Source: https://docs.expo.dev/guides/prebuilt-expo-modules/ (2 Dec 2026).
- Third-party pods Expo can prebuild are listed in `expo-modules-autolinking/external-configs/ios/`: react-native-screens, react-native-safe-area-context, react-native-reanimated, react-native-worklets, react-native-svg, @shopify/*, @react-native-async-storage. Not react-native-gesture-handler. Outside EAS Build they are downloaded only when `EXPO_PRECOMPILED_MODULES_BASE_URL` is set; EAS sets `https://storage.googleapis.com/eas-build-precompiled-modules/` (expo/eas-cli `packages/build-tools/src/ios/pod.ts`). Without it the pod install log says `[Expo-precompiled] RNScreens: building from source (prebuilt tarball not found)`. A 404 falls back to source. Source: `scripts/ios/precompiled_modules.rb` `resolve_prebuilt_tarball` (2 Dec 2026).
- The bucket path is `<npm package>/output/<version>/<RN version>/<hermes version>/<debug|release>/xcframeworks/<Product>.tar.gz`. For RN 0.88.1 it has only the versions in SDK 58's `expo/bundledNativeModules.json`: reanimated 4.7.1 and worklets 0.13.0 return 200, 4.8.0 and 0.14.0 return 404. npm auto-installs the newest peer, so pin them (`npx expo install react-native-reanimated react-native-worklets`). Checked with `curl -I`, 2 Dec 2026.
- Measured on a clean build (compilation cache wiped) on `macos-26`: 1007 compiled files and 35m04s for the Release simulator build step before (run 46849602725), 257 files and 9m55s with these four pods prebuilt (run 46849606326, all Maestro flows passed). Still from source: gesture-handler 56, healthkit 54 + 6, nitro-modules 44, codegen 28, Expo module stubs about 2 each.

## RNRepo (Software Mansion prebuilt artifacts)

- Not usable on RN 0.88.1 yet: `react-native-versions.json` lists 0.81.0 to 0.87.1. Libraries that use Nitro modules cannot be prebuilt, and New Architecture only. Source: https://github.com/software-mansion/rnrepo (2 Dec 2026).

## Vitest (3.2.7)

- `vitest related <files>` and `--changed <ref>` pick a test when it, or a file it reaches by static or dynamic `import` through Vite's transform, is in the list. A dependency that does not exist on disk is skipped silently, so a deleted source file selects no test; the impact script runs everything then. Source: `filterTestsBySource` and `getTestDependencies` in `vitest/dist/chunks/cli-api.*.js` of 3.2.7; https://vitest.dev/guide/cli.html#vitest-related (30 Nov 2026).
- A changed file matching `forceRerunTriggers` (default `**/package.json/**`, `**/vitest.config.*/**`, `**/vite.config.*/**`) selects every test. Source: same function, and https://vitest.dev/config/#forcereruntriggers (30 Nov 2026).
- The same selection is reachable without running tests: `createVitest('test', { related: files, run: true, watch: false })` from `vitest/node`, then `getRelevantTestSpecifications()`. `vitest list --filesOnly` also calls it, but the `list` command takes `--changed` and not a file list. Source: the 3.2.7 CLI and node API source, tried on this repo (30 Nov 2026).

## maestro-runner (test impact)

- `maestro-runner test` (like `maestro test`) takes one or more flow files or folders (`<flowFiles>...`). A folder runs the flow files at its top level, so `.maestro/subflows/` is not run on its own. Source: https://docs.maestro.dev/maestro-cli/maestro-cli-commands-and-options.md (30 Nov 2026).

## expo-localization (SDK 58, 58.0.5)

- `getCalendars()` returns a non-empty array and its first entry's `timeZone` is "the time zone identifier for the calendar", `string | null`, null only on Web. Source: https://docs.expo.dev/versions/v58.0.0/sdk/localization.md (3 Dec 2026). Game setup sends the creator's zone (SPEC 3d), so `use-setup.ts` reads `getCalendars()[0].timeZone` at the press and falls back to `Intl.DateTimeFormat().resolvedOptions().timeZone`, which is the browser's zone on the one platform that answers null.
- `getLocales()[0].currencyCode` is the ISO 4217 code, `string | null`. **On iOS it follows the Region setting under Language & Region, not the current locale in the list** — `languageCurrencyCode` is the locale's one, and the docs say to prefer `currencyCode` for internationalization. On Android the two are equal; on Web both are null. Source: same page (3 Dec 2026). G-5 asks for "the currency for the phone's region, or USD if it gives none", which is `currencyCode ?? 'USD'`.
- Both are also hooks, `useCalendars()` and `useLocales()`, which re-render when the phone's setting changes. Setup does not use them: the zone and the currency are read when the game is created and then fixed on it, so a mid-screen change must not quietly alter what a person already read on the rows.

## @supabase/supabase-js (2.119.2), a call that cannot reach the server

Measured by pointing a real client at a closed port (127.0.0.1:9), at a host name that cannot resolve, and at a socket that accepts and never answers, on Node 22.23.4. `tests/integration/no-connection.test.ts` runs all of it. Checked 3 Dec 2026.

- A failed REST or RPC fetch comes back in `error` as a **plain object**, not an `Error`: `{ message: "TypeError: fetch failed", details: "<the fetch error's stack, and its cause with the errno>", hint: "", code: "" }`. `String(it)` is therefore "[object Object]", which is what made an offline Join say "Something went wrong". postgrest-js builds it in its `then` (`node_modules/@supabase/postgrest-js/dist/index.mjs`, around line 445) and prefixes the message with the fetch error's `name`. A request given up on reads `"TimeoutError: The operation was aborted due to timeout"` instead. `code` is `""` for every one of these, and a SQLSTATE or `PGRST...` for anything the server answered.
- Auth raises a real `Error`: `AuthRetryableFetchError`, `message` the fetch error's own message ("fetch failed"), `status` 0. It also raises that class with the server's text for HTTP 500, 501, 502, 503, 504 and Cloudflare's 520-530, so a 503 is not a lost connection. Source: `auth-js/dist/module/lib/fetch.js` `handleError`.
- Storage raises `StorageUnknownError` (also a real `Error`, `message` the fetch error's message) for `upload` and `createSignedUrls` alike. A server that answered gives `StorageApiError` with a status. Source: `storage-js/dist/index.mjs` `handleError`.
- postgrest-js retries an idempotent request (GET, HEAD, OPTIONS) three times with 1s, 2s and 4s backoff when the fetch rejects, so a failed `select` takes about 7 seconds to report. A POST (every `rpc`) reports at once, and an aborted request is never retried. Source: `fetchWithRetry` in `postgrest-js/dist/index.mjs`, measured.

## fetch, as each of this app's runtimes words a failure

- Expo 58 installs its own `fetch` over React Native's on native, unless `EXPO_PUBLIC_USE_RN_FETCH` is `1` or `true` (`node_modules/expo/src/winter/runtime.native.ts`). It rejects with a `FetchError` whose message is `` `fetch failed: ${the native reason}` `` and whose `name` stays "Error" (`expo/src/winter/fetch/FetchErrors.ts`), so the phone's reasons ("Could not connect to the server.", "The Internet connection appears to be offline.", "The request timed out.") all arrive behind "fetch failed". Read from the SDK 58 source, not run on a device.
- React Native 0.88.1's own `fetch` is the `whatwg-fetch` 3.6.20 polyfill over XHR, which rejects with `new TypeError('Network request failed')` and no `cause` (`react-native/Libraries/Network/fetch.js`, `whatwg-fetch/dist/fetch.umd.js:567`). That is the wording to expect with `EXPO_PUBLIC_USE_RN_FETCH=1`.
- Node 22's `fetch` rejects with `TypeError: fetch failed`, with the real reason in `cause` (`ECONNREFUSED`, `ENOTFOUND`). `AbortSignal.timeout()` rejects with a `TimeoutError` DOMException, "The operation was aborted due to timeout". Measured.
- So "no connection" has no code to read anywhere in the stack, and `failureKind` in `src/lib/errors.ts` matches the text. The wordings that matter are "fetch failed" (Node and Expo), "Network request failed" (React Native), "Failed to fetch" and "network error" (the web build, not measured). A bare "timeout" must not be one of them: PostgreSQL says `canceling statement due to statement timeout` (SQLSTATE 57014) for a query of its own that ran too long, and that server answered.
