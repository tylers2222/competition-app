# Stack notes

Verified facts about the libraries and tools in this app. One heading per library: the fact, the source and the date.

## Oxlint

- 1.78.0 applies `ignorePatterns` from `oxlint.config.ts` to paths passed on the command line. When every passed path is ignored it prints "No files found to lint" and exits 1; `--no-error-on-unmatched-pattern` makes that exit 0. The pre-commit hook relies on this. Source: measured locally with oxlint 1.78.0; flag in https://oxc.rs/docs/guide/usage/linter/cli.html. Checked 29 Nov 2026.

## Expo (SDK 58)

- A Release build for the iOS Simulator, with the JS bundle embedded and no signing: `npx expo run:ios --configuration Release --device generic --output ./build`. `--device generic` builds for `generic/platform=iOS Simulator` without a booted simulator; `--output` copies the `.app` there. Prebuild runs first when `ios/` is absent. Source: https://docs.expo.dev/more/expo-cli.md (29 Nov 2026).
- `CI=1` makes Expo CLI skip optional prompts and fail on required ones. Source: same page (29 Nov 2026).
- `app.json` has no `ios.bundleIdentifier` yet. The Maestro workflow sets `dev.competition.app.ci` on the runner only, until Tyler picks the real one.

## Maestro CLI

- Pinned to 2.12.1 in CI (`MAESTRO_VERSION=2.12.1` before the install script). 2.13.0 came out 27 Nov 2026. Source: https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli/update-the-maestro-cli.md, https://github.com/mobile-dev-inc/maestro/releases (29 Nov 2026).
- Needs Java 17+ and Xcode command line tools on macOS. Source: https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli.md (29 Nov 2026).
- `takeScreenshot: name` writes `name.png` into the flow's artifact folder under `--test-output-dir`. Source: https://docs.maestro.dev/reference/commands-available/takescreenshot.md (29 Nov 2026).
- `launchApp.permissions` and `setPermissions` have no `health` option on iOS. Apple's Health sheet must be tapped in the UI. Source: https://docs.maestro.dev/maestro-flows/flow-control-and-logic/permissions.md (29 Nov 2026).
- `launchApp` takes `clearState: true` and `clearKeychain: true` (iOS) for a fresh-install start. Source: https://docs.maestro.dev/reference/commands-available/launchapp.md (29 Nov 2026).

## GitHub Actions macOS runners

- `macos-26` is the standard arm64 runner (free on a public repo), Xcode 26.6 default, Java 21 default, iOS 26.x simulators. `-large` and `-xlarge` labels are paid larger runners. Source: https://github.com/actions/runner-images/blob/main/images/macos/macos-26-arm64-Readme.md (29 Nov 2026).
