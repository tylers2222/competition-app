# Stack notes

Verified facts about the libraries and tools in this app. One heading per library: the fact, the source and the date.

## Oxlint

- 1.78.0 applies `ignorePatterns` from `oxlint.config.ts` to paths passed on the command line. When every passed path is ignored it prints "No files found to lint" and exits 1; `--no-error-on-unmatched-pattern` makes that exit 0. The pre-commit hook relies on this. Source: measured locally with oxlint 1.78.0; flag in https://oxc.rs/docs/guide/usage/linter/cli.html. Checked 29 Nov 2026.

## Supabase CLI

- The CLI that `supabase/setup-cli@v1` installs with `version: latest` (29 Nov 2026) refuses a `[inbucket]` section in `supabase/config.toml` ("inbucket in supabase/config.toml is no longer supported. Use local_smtp instead."), for `start`, `stop` and `db push --remote` alike. The section is now `[local_smtp]`. Source: the CI logs of competition-app PR #6. Checked 29 Nov 2026.
