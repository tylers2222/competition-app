# Stack notes

Verified facts about the libraries and tools in this app. One heading per library: the fact, the source and the date.

## Oxlint

- 1.78.0 applies `ignorePatterns` from `oxlint.config.ts` to paths passed on the command line. When every passed path is ignored it prints "No files found to lint" and exits 1; `--no-error-on-unmatched-pattern` makes that exit 0. The pre-commit hook relies on this. Source: measured locally with oxlint 1.78.0; flag in https://oxc.rs/docs/guide/usage/linter/cli.html. Checked 29 Nov 2026.

## Expo (SDK 58)

- A Release build for the iOS Simulator, with the JS bundle embedded and no signing: `npx expo run:ios --configuration Release --device generic --output ./build`. `--device generic` builds for `generic/platform=iOS Simulator` without a booted simulator; `--output` copies the `.app` there. Prebuild runs first when `ios/` is absent. Source: https://docs.expo.dev/more/expo-cli.md (29 Nov 2026).
- `CI=1` makes Expo CLI skip optional prompts and fail on required ones. Source: same page (29 Nov 2026).
- `npx expo export --platform ios` bundles the JavaScript and the assets with no native toolchain, so it runs on `ubuntu-latest` and takes about a minute. It writes `dist/`. `EXPO_PUBLIC_*` values are inlined into the bundle but no module is executed, so placeholders are enough to bundle. Source: the Bundle job of competition-app PR #6 (run 46212864562), and https://docs.expo.dev/more/expo-cli.md. Checked 29 Nov 2026.
- `app.json` has no `ios.bundleIdentifier` yet. The Maestro workflow sets `dev.competition.app.ci` on the runner only, until Tyler picks the real one.

## react-native-nitro-modules

- 0.37.2 builds for the iOS Simulator on React Native 0.88.1 on a `macos-26` runner: `pod install` sets up ReactNativeCore from the prebuilt 0.88.1 artifacts, and `xcodebuild` compiles `RawPropsCompat.cpp`, copies the generated compatibility header and packages `libNitroModules.a` with no error, as do `@kingstinct/react-native-healthkit`'s generated `Hybrid*Spec.cpp` files. So margelo/nitro #2052 did not reproduce there. Measured in the Maestro job of competition-app PR #6 (run 46212864566, 01:49 to 02:14), whose build was cancelled 20 minutes later while compiling the expo pods, so this covers the nitro pod and not yet the whole app. Checked 29 Nov 2026.

## Maestro CLI

- Pinned to 2.12.1 in CI (`MAESTRO_VERSION=2.12.1` before the install script). 2.13.0 came out 27 Nov 2026. Source: https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli/update-the-maestro-cli.md, https://github.com/mobile-dev-inc/maestro/releases (29 Nov 2026).
- Needs Java 17+ and Xcode command line tools on macOS. Source: https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli.md (29 Nov 2026).
- `takeScreenshot: name` writes `name.png` into the flow's artifact folder under `--test-output-dir`. Source: https://docs.maestro.dev/reference/commands-available/takescreenshot.md (29 Nov 2026).
- `launchApp.permissions` and `setPermissions` have no `health` option on iOS. Apple's Health sheet must be tapped in the UI. Source: https://docs.maestro.dev/maestro-flows/flow-control-and-logic/permissions.md (29 Nov 2026).
- `launchApp` takes `clearState: true` and `clearKeychain: true` (iOS) for a fresh-install start. Source: https://docs.maestro.dev/reference/commands-available/launchapp.md (29 Nov 2026).

## GitHub Actions macOS runners

- `macos-26` is the standard arm64 runner (free on a public repo), Xcode 26.6 default, Java 21 default, iOS 26.x simulators. `-large` and `-xlarge` labels are paid larger runners. Source: https://github.com/actions/runner-images/blob/main/images/macos/macos-26-arm64-Readme.md (29 Nov 2026).

## React Native (0.88.1)

- `StyleSheet.absoluteFillObject` is gone from the public types; `StyleSheet.absoluteFill` is a plain style object (`AbsoluteFillStyle`), so it composes in a style array: `style={[StyleSheet.absoluteFill, styles.cover]}`. Spreading `absoluteFillObject` into a `StyleSheet.create` entry fails to typecheck. Source: `react-native@0.88.1`'s `types_generated/Libraries/StyleSheet/StyleSheetExports.d.ts`, measured with `tsc --noEmit`. Checked 29 Nov 2026.

## Supabase CLI

- The CLI that `supabase/setup-cli@v1` installs with `version: latest` (29 Nov 2026) refuses a `[inbucket]` section in `supabase/config.toml` ("inbucket in supabase/config.toml is no longer supported. Use local_smtp instead."), for `start`, `stop` and `db push --remote` alike. The section is now `[local_smtp]`. Source: the CI logs of competition-app PR #6. Checked 29 Nov 2026.

## @expo/fingerprint (0.22.0, with SDK 58)

- `npx @expo/fingerprint fingerprint:generate --platform ios` prints JSON; `.hash` is the fingerprint. On this app its sources are `.gitignore`, the files the Expo config names (icon), the iOS autolinking config, the Expo config, `package.json` scripts and every autolinked native package's `package.json`. No file under `src/` is a source, so a JS-only change keeps the hash. Source: measured in this repo; options in https://docs.expo.dev/versions/v58.0.0/sdk/fingerprint/ (29 Nov 2026).

## Expo CLI `export:embed` (SDK 58, @expo/cli 58.1.22)

- The command the Xcode build phase runs to embed the JS bundle. Flags include `--entry-file`, `--platform`, `--dev`, `--minify`, `--bytecode` (Hermes bytecode, Release only), `--reset-cache`, `--bundle-output`, `--assets-dest`. The iOS Release bundle is `<app>/main.jsbundle`, assets at the app root. The entry file comes from `node -e "require('expo/scripts/resolveAppEntry')" <root> ios absolute`. Source: `npx expo export:embed --help`, `node_modules/react-native/scripts/react-native-xcode.sh` (29 Nov 2026). The Maestro job uses this to put a fresh bundle into a cached `.app`, then re-signs it ad hoc (`codesign --force --sign - --preserve-metadata=identifier,entitlements,flags`).

## actions/cache

- `actions/cache/restore` outputs `cache-hit` (exact key match). A PR can restore caches saved on the default branch, not caches from other PRs, so the Maestro workflow also runs on push to master. Source: https://github.com/actions/cache and restore/README.md (29 Nov 2026).

## Maestro CLI (continued)

- On a fresh `macos-26` runner the iOS driver once failed to start in the default time ("iOS driver not ready in time"); CI sets `MAESTRO_DRIVER_STARTUP_TIMEOUT=180000` (ms) on the flows step. Source: run 46228974559 (29 Nov 2026).

## Xcode 26 build caching (macos-26 runner, Xcode 26.6)

- ccache does not engage: with React Native's ccache wrapper on, clang never goes through it (0 hits / 0 misses, empty cache saved). Xcode also does not pass the shell's `CCACHE_DIR` to compile tasks. Source: Maestro runs 46239368818 and 46310602349 (30 Nov 2026).
- Xcode's own compilation cache works: set `COMPILATION_CACHE_ENABLE_CACHING = YES`, `CLANG_ENABLE_COMPILE_CACHE = YES`, `SWIFT_ENABLE_COMPILE_CACHE = YES` in a file named by `XCODE_XCCONFIG_FILE`. The store is `~/Library/Developer/Xcode/DerivedData/CompilationCache.noindex` (about 2.5 GB for this app). Restoring the store from an older fingerprint cut a one-module native build from 34m21s to 9m35s. Source: runs 46322594244, 46326526614 (30 Nov 2026).
- Swift compile caching stays off for ReactNativeHealthkit, ReactNativeHealthkitCore and NitroModules ("swift compiler caching requires explicit module build"); setting `SWIFT_ENABLE_EXPLICIT_MODULES = YES` in the same xcconfig builds fine but does not change that. Source: runs 46339606840, 46341871435 (30 Nov 2026).
- Caching `~/Library/Caches/CocoaPods` cuts pod downloads 77 s to 27 s, but restore + save cost about the same, so the Maestro job does not use it. Source: run 46341871435 (30 Nov 2026).
