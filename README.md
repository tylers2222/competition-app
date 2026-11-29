# app

The mobile app. React Native with Expo, written in TypeScript.

Expo SDK 58, React Native 0.88.1, React 19.3.0, TypeScript 6.0.3.

## Requirements

- Node.js and npm. This project is verified on Node.js v22.23.4 and npm 10.9.9.
- To run the app on a phone, install [Expo Go](https://expo.dev/go) from the App Store or Google Play.
- To run the app on the iOS simulator, use macOS with Xcode installed.
- To run the app on an Android emulator, install Android Studio and start an emulator.

## Install

Run this once from the `app` directory.

```bash
npm install
```

To add a package later, use `npx expo install <package>` instead of `npm install <package>`. It picks a version that matches the Expo SDK.

## Start the dev server

```bash
npx expo start
```

Metro serves the app on `http://localhost:8081` and prints a QR code. Leave the command running while you work. Press `Ctrl+C` to stop it.

## Open the app

With the dev server running, choose one target.

- **Phone.** Open Expo Go and scan the QR code from the terminal. Keep the phone and the computer on the same network.
- **iOS simulator.** Press `i` in the terminal, or run `npm run ios`.
- **Android emulator.** Press `a` in the terminal, or run `npm run android`.

The single-key shortcuts need an interactive terminal. If you set `CI=1`, Expo disables them and turns off watch mode.

### Web is not set up

The `npm run web` script exists, but the browser dependencies are not installed. To enable the web target, install them first.

```bash
npx expo install react-dom react-native-web
```

## Typecheck

```bash
npx tsc --noEmit
```

The command prints nothing and exits 0 when the code typechecks. `tsconfig.json` extends `expo/tsconfig.base` and sets `"strict": true`, so TypeScript runs in strict mode.

## Pre-commit hook

Every commit runs Oxlint on the JS and TS files you staged, and stops the commit when Oxlint reports an error. The hook lints only those files, so it takes well under a second. A commit that stages no JS or TS file skips the lint, and so does a file that `ignorePatterns` in `oxlint.config.ts` excludes.

`npm install` turns the hook on. The `prepare` script sets `core.hooksPath` to `.githooks`, so there is no hook manager to install and nothing to copy into `.git/hooks`. To set it by hand, run `git config core.hooksPath .githooks`.

The hook lints the working-tree copy of each staged file, not the staged content. If you stage part of a file, Oxlint reads the whole file from disk, so it can report an error on a line you did not stage.

To commit without the hook, pass `--no-verify`.

```bash
git commit --no-verify
```

The hook is a fast local check, not the gate. CI runs `npm run lint` over the whole repo, and that job decides whether the branch passes.

## Layout

The app uses [Expo Router](https://docs.expo.dev/router/introduction/). The entry point is `expo-router/entry`, set in the `main` field of `package.json`. Expo Router finds the routes itself, so there is no root component to register.

- `src/app/` holds the routes. Every file in it is a screen, and its path in the directory is its URL path.
- `src/app/_layout.tsx` is the root layout. It wraps every screen. `_layout.tsx` files define navigators, not screens.
- `src/app/index.tsx` is the first screen, at the path `/`. Edit it to change what the app opens on.
- Keep components, hooks, and other non-route code outside `src/app/`, elsewhere under `src/`. Import it with the `@/` alias, which `tsconfig.json` maps to `src/`.
- `app.json` holds the Expo config, including the app name, icons, the splash screen, the `expo-router` plugin, and the `app://` deep link scheme.
- `assets/` holds the icons and the splash image that `app.json` points to.
