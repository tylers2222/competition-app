# Supabase

The database layer of the first-run flow. The app talks to Supabase directly, so
there is no API server, and every rule the app relies on lives in here
(`SPEC.md` section 7).

```
supabase/
  migrations/20261129120000_first_run.sql   the whole layer, plain SQL
  verify/                                   a local test harness, never applied
```

## Apply the migration

The migration is plain SQL. It runs top to bottom with `psql` on an empty
project and needs no Supabase CLI. It is one transaction, so it either applies
whole or changes nothing.

1. In the Supabase dashboard, open Project Settings, then Database, and copy a
   connection string. Take the session pooler one, not `db.<project-ref>`
   directly: the direct host is IPv6 only on projects made since early 2024
   unless the IPv4 add-on is bought.
2. Run it:

```sh
psql "postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres" \
  -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261129120000_first_run.sql
```

The connection string and the database password are secrets. They never go into
this repo, into an app build or into a message. This repo is public. Keep them in
your password manager, and keep the service key in GitHub Actions secrets.
Nothing in `supabase/` holds a key, a password or a real connection string, and
nothing should.

What the migration expects of the project:

- It is empty. The migration creates its tables with plain `create table`.
- Supabase Auth, Storage and the `anon`, `authenticated` and `service_role`
  roles exist, which they do on every project.
- You are connected as `postgres`. Section 4 adds a trigger to `auth.users` and
  section 9 adds a bucket and three rules to `storage.objects`, which is the
  documented way to do both. Those are the statements most likely to be refused
  on a project whose roles are set up differently. A refusal rolls the whole
  migration back and leaves the project as it was, which is the point of the
  transaction: the alternative is a schema with tables and no rules on them.
  If section 9 is refused, comment out its bucket insert and its three
  `create policy` statements, apply the file again, and then make the bucket and
  those three rules in the dashboard under Storage with the same expressions.

After it runs, the app needs only the project URL and the public anon key.

### What a later migration has to do

- Attach the write log trigger to each table it adds. The first migration does it
  in a loop over the schema, which cannot reach a table that does not exist yet.
  The harness check `AU-1` reads the triggers out of the catalog and fails when
  one is missing. A logged table needs a uuid column named `id`, because the log
  records which row changed.
- End with `revoke all on all functions in schema public from public, anon,
  authenticated, service_role;` and then grant back only what the app calls.
  PostgreSQL gives EXECUTE on every new function to PUBLIC, and default
  privileges cannot take that back, so there is no way to make this automatic.
  The harness check `DEF-2` fails when a function in the schema is callable by
  the app and is not one of the ten it needs.
- Tables and sequences are already closed by default, because the first
  migration turns Supabase's default privileges for them off.

## What the app may write

The app writes its own account row straight to the table, and only these
columns of it, through a column grant plus a rule for its own row:
`first_name`, `last_name`, `timezone`, `photo_path`, `photo_step_done_at`,
`healthkit_connected_at`.

Everything else goes through one of six functions, which check the caller and
run with raised rights: `open_invite`, `decline_invitation`, `join_crew`,
`my_invitations`, `my_crews`, `crew_faces`. The app has no other way to add a
membership, read an invite code or see another person's row.

`photo_path` is the object's name inside the `selfies` bucket, which starts with
the account's own id, as in `<account uuid>/selfie.jpg`. A check constraint
holds it to that account's own folder, so a face cannot be shown under somebody
else's name.

Crews, invites and games are made by the owner script with the service key. No
rule lets the app make them.

One thing the database cannot hold on its own: a signed URL for a selfie keeps
working for its whole lifetime, because the storage rules are checked when the
URL is signed and not when it is used. The app has to ask for short lifetimes
and never store the URL it gets back.

## The write log

`public.write_log` holds one row for every insert, update and delete on every
other table in the schema: when, which table, which row, the action, who made it
and the row before and after. Without an API layer in front of the database,
this is the only record of each write (`SPEC.md` section 7.3).

- Who made it is the account's id, or the literal `server` when there is no
  session, which is the owner script, Supabase Auth creating an account, and
  later server jobs.
- The log row is written in the same transaction as the write. A write that
  fails leaves no log row, and a log row that cannot be written fails the write.
- Nobody reads it from the app. It holds copies of private rows, the profile
  answers among them, so only the project's owners read it, in the dashboard.
  No client role holds any privilege on it.
- It is append-only. A trigger refuses update, delete and truncate, the service
  key and the dashboard included, because a client with the service key ignores
  row rules. Account deletion will need the one exception the spec names, and
  the migration that adds in-app account deletion adds it to that trigger.

Every table in the schema gets the log trigger from a loop over the schema, so a
later migration that adds a table has to attach the trigger itself. The harness
check `AU-1` reads the triggers out of the catalog and fails when one is
missing.

## verify/ is a local harness

`supabase/verify/` is a test fixture. It must never be applied to a Supabase
project. `shim.sql` creates fake `auth` and `storage` schemas, a fake
`auth.users` and the three roles. On a real project those objects already exist
and belong to Supabase's own roles, so applying the shim would break Auth and
Storage.

It needs PostgreSQL 16 server binaries and nothing else. No Docker, no Supabase
CLI, no network.

```sh
supabase/verify/run.sh
```

It makes a throwaway cluster under `~/scratch/pgverify`, applies the shim and
then the migration, runs the checks, drives the two concurrent sessions that
race for the last place in a crew, prints one PASS or FAIL line per check, and
deletes the cluster again, also when a check fails. It exits non-zero if
anything failed, so CI can run it as it is. Set `PG_BIN` if the binaries are not
in `/usr/lib/postgresql/16/bin`.

One shape to know when reading the log: `row_id` for a `user_profiles` row is
that profile row's own id, not the account's. The migration that adds in-app
account deletion has to find a person's rows through `row_before` and
`row_after`.

The checks cover the acceptance criteria of `SPEC.md` sections 7.2 and 7.3
(B-1, B-2, B-3, B-4, B-5, B-6, AU-1 to AU-5), the invite code alphabet, and the
signature of each of the six functions, so a change that would break the app's
client module fails here first.
