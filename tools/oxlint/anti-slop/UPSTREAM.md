# Upstream

- Repository: https://github.com/dmmulroy/anti-slop
- Commit: `63dbb09f73438e550a6991dc6d778f979ffbf183` (20 Nov 2026, package version 0.1.2)
- Copied: 29 Nov 2026
- Source path: `skills/install-anti-slop/assets/anti-slop/` (the same as `src/` without the `*.test.ts` files)
- Copied: `index.ts`, `rules/`, `shared/`, `vendor/eslint-stylistic/` (with its own LICENSE and UPSTREAM.md). `LICENSE` here is the repository's root MIT license.
- Left out: `effect/` (the app does not use Effect) and all test files.
- Tested upstream with `oxlint` and `@oxlint/plugins` 1.78.0.

The files are unchanged. To update, copy the same paths from a newer commit, diff against this directory, and change the commit above.
