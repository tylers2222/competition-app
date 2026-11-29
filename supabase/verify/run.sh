#!/usr/bin/env bash
# ###########################################################################
# #  LOCAL TEST HARNESS. It never touches a Supabase project.               #
# #                                                                         #
# #  It makes a throwaway PostgreSQL cluster, applies shim.sql (the fake     #
# #  Supabase) and then the migration, runs checks.sql, drives the B-4 race  #
# #  with two concurrent sessions, prints one PASS or FAIL line per check,   #
# #  and deletes the cluster again, also when something fails.               #
# #                                                                         #
# #  Usage: supabase/verify/run.sh                                          #
# ###########################################################################
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATION="$HERE/../migrations/20261129120000_first_run.sql"
BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"

# Never /tmp: it is RAM on this machine and counts against the memory cap.
ROOT="${PGVERIFY_ROOT:-$HOME/scratch/pgverify}"
PGDATA="$ROOT/data"
SOCK="$ROOT/sock"
PORT="${PGVERIFY_PORT:-55432}"
DB=firstrun
SUPERUSER=postgres   # the role name a Supabase project applies migrations as

export PGPASSWORD=
PSQL=("$BIN/psql" -h "$SOCK" -p "$PORT" -U "$SUPERUSER" -d "$DB" -v ON_ERROR_STOP=1 -q)

cleanup() {
  local code=$?
  if [ -d "$PGDATA" ]; then
    "$BIN/pg_ctl" -D "$PGDATA" -s -m immediate stop >/dev/null 2>&1
  fi
  rm -rf "$ROOT"
  exit "$code"
}
trap cleanup EXIT INT TERM

say() { printf '\n== %s\n' "$1"; }

for f in "$MIGRATION" "$HERE/shim.sql" "$HERE/checks.sql"; do
  [ -f "$f" ] || { echo "missing $f"; exit 1; }
done

say "throwaway cluster in $ROOT"
rm -rf "$ROOT"
mkdir -p "$PGDATA" "$SOCK"
"$BIN/initdb" -D "$PGDATA" -U "$SUPERUSER" -A trust --locale=C -E UTF8 --no-sync >/dev/null

"$BIN/pg_ctl" -D "$PGDATA" -l "$ROOT/server.log" -w -o "\
 -c listen_addresses='' \
 -c unix_socket_directories=$SOCK \
 -c port=$PORT \
 -c shared_buffers=16MB \
 -c max_connections=20 \
 -c fsync=off \
 -c full_page_writes=off \
 -c synchronous_commit=off \
 -c lc_messages=C" start >/dev/null || { cat "$ROOT/server.log"; exit 1; }

"$BIN/createdb" -h "$SOCK" -p "$PORT" -U "$SUPERUSER" "$DB"

say "shim.sql (the fake Supabase: auth, storage and the three roles)"
"${PSQL[@]}" -f "$HERE/shim.sql" || { echo "FAIL  the shim did not apply"; exit 1; }

say "the migration, top to bottom, on an empty database"
if "${PSQL[@]}" -f "$MIGRATION"; then
  echo "PASS  MIGRATE      the migration applies with psql on an empty project"
else
  echo "FAIL  MIGRATE      the migration did not apply"
  exit 1
fi

say "checks.sql"
"${PSQL[@]}" -f "$HERE/checks.sql" 2>&1 | grep -E '^(NOTICE|ERROR|FATAL)' \
  | sed -e 's/^NOTICE:  //' -e 's/^/  /'
# The exit status of psql, not of the pipe.
if [ "${PIPESTATUS[0]}" -ne 0 ]; then
  echo "FAIL  CHECKS       checks.sql stopped on an error, see above"
  exit 1
fi

# ---------------------------------------------------------------------------
# B-4: two accounts race for the last free place of Westside (7 of 8 used).
# Session A joins and holds its transaction open for two seconds. Session B
# starts half a second later. The row lock join_crew takes on the crew makes B
# wait for A, and B then counts 8 and answers crew_full.
# ---------------------------------------------------------------------------
race_session() {   # $1 label, $2 uid, $3 the call under test, $4 seconds to hold the transaction
  "$BIN/psql" -h "$SOCK" -p "$PORT" -U "$SUPERUSER" -d "$DB" -tAq <<SQL
select verify.claims('$2');
set role authenticated;
begin;
select '$1=' || ($3);
select pg_sleep($4);
commit;
SQL
}

say "B-4: two sessions race for the last place in Westside"
race_session A "00000000-0000-4000-8000-0000000000a1" \
  "select status from public.join_crew('00000000-0000-4000-8003-0000000000a1', null, null, null, null)" 2 \
  > "$ROOT/race-a.out" 2>&1 &
race_a_pid=$!
sleep 0.6
b_start=$(date +%s.%N)
race_session B "00000000-0000-4000-8000-0000000000a2" \
  "select status from public.join_crew('00000000-0000-4000-8003-0000000000a2', null, null, null, null)" 0 \
  > "$ROOT/race-b.out" 2>&1
b_waited=$(awk -v a="$b_start" -v b="$(date +%s.%N)" 'BEGIN { printf "%.1f", b - a }')
wait "$race_a_pid"

a_status=$(grep -oE '^A=[a-z_]+' "$ROOT/race-a.out" | head -1 | cut -d= -f2)
b_status=$(grep -oE '^B=[a-z_]+' "$ROOT/race-b.out" | head -1 | cut -d= -f2)
west_members=$("${PSQL[@]}" -tAc \
  "select public.crew_member_count('00000000-0000-4000-8001-000000000003')")

"${PSQL[@]}" -tAc "select verify.record('B-4',
  'two accounts racing for the last place: one joins, the other gets crew_full',
  '$a_status' = 'ok' and '$b_status' = 'crew_full' and $west_members = 8,
  'A=$a_status B=$b_status members=$west_members, B waited ${b_waited}s for A''s lock')" >/dev/null
echo "  A=${a_status:-none} B=${b_status:-none} members=$west_members B waited ${b_waited}s"

# ---------------------------------------------------------------------------
# The same race against Southside with the lock taken out, so the check above
# is shown to be about the lock. Without it both sessions count 7 and both
# insert, and the crew ends up with 9 members.
# ---------------------------------------------------------------------------
say "B-4 control: the same race without the row lock"
race_session A "00000000-0000-4000-8000-0000000000b1" \
  "select verify.join_crew_nolock('00000000-0000-4000-8003-0000000000b1')" 0 \
  > "$ROOT/ctrl-a.out" 2>&1 &
ctrl_a_pid=$!
sleep 0.3
race_session B "00000000-0000-4000-8000-0000000000b2" \
  "select verify.join_crew_nolock('00000000-0000-4000-8003-0000000000b2')" 0 \
  > "$ROOT/ctrl-b.out" 2>&1
wait "$ctrl_a_pid"

ca_status=$(grep -oE '^A=[a-z_]+' "$ROOT/ctrl-a.out" | head -1 | cut -d= -f2)
cb_status=$(grep -oE '^B=[a-z_]+' "$ROOT/ctrl-b.out" | head -1 | cut -d= -f2)
south_members=$("${PSQL[@]}" -tAc \
  "select public.crew_member_count('00000000-0000-4000-8001-000000000004')")

"${PSQL[@]}" -tAc "select verify.record('B-4-control',
  'without the lock the same race overfills the crew, so B-4 is about the lock',
  '$ca_status' = 'ok' and '$cb_status' = 'ok' and $south_members = 9,
  'A=$ca_status B=$cb_status members=$south_members of at most 8')" >/dev/null
echo "  A=${ca_status:-none} B=${cb_status:-none} members=$south_members (8 is the limit)"

# ---------------------------------------------------------------------------
# One transaction is what keeps a refusal in the three statements that reach
# into Supabase's own schemas from leaving the tables behind with no rules.
if [ "$(head -40 "$MIGRATION" | grep -c '^begin;$')" -eq 1 ] \
   && [ "$(tail -3 "$MIGRATION" | grep -c '^commit;$')" -eq 1 ]; then
  tx=true
else
  tx=false
fi
"${PSQL[@]}" -tAc "select verify.record('MIG-TX',
  'the migration is one transaction, so a refusal part way leaves nothing behind',
  $tx, 'begin; at the top and commit; at the end')" >/dev/null

say "results"
"${PSQL[@]}" -tAc "select case when ok then 'PASS' else 'FAIL' end || '  ' || rpad(id, 14)
  || '  ' || name || coalesce('  [' || detail || ']', '') from verify.results order by ord" \
  | sed 's/^/  /'

total=$("${PSQL[@]}" -tAc "select count(*) from verify.results")
fails=$("${PSQL[@]}" -tAc "select count(*) from verify.results where not ok")

printf '\n%s of %s checks passed, %s failed\n' "$((total - fails))" "$total" "$fails"
[ "$fails" -eq 0 ] || exit 1
