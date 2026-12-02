#!/usr/bin/env bash
# Starts the local Supabase for the test sign-in and seeds the test user
# (docs/local-sign-in.md). `npm run backend:local`. Safe to run again: a
# running stack is left running and the user is made new again.
#
# The native runtime needs macOS 14+ on Apple silicon and no Docker. With
# SUPABASE_EXPERIMENTAL_STACK=0 it starts the Docker stack instead.
set -euo pipefail
cd "$(dirname "$0")/../.."
# shellcheck source=supabase/scripts/local-env.sh
. supabase/scripts/local-env.sh

if read_local_env 2> /dev/null; then
  echo "Local Supabase is already running at $API_URL"
else
  # Only the database, auth, the REST API and storage: the app and the
  # migrations need nothing else (storage holds the selfies bucket rules).
  EXCLUDE=studio,mail,realtime,functions,analytics,pooler
  start=$(date +%s)
  if [ "$SUPABASE_EXPERIMENTAL_STACK" = 1 ]; then
    # --eager starts every service now and turns off idle stops. Without it
    # a service idle for 60 s stops, and the next request waits for it to
    # start again: the app's first sign-in waited 32 s for auth (run
    # 46835575370), longer than the flow waits.
    supabase_cli start --runtime native --eager --exclude "$EXCLUDE"
  else
    supabase_cli start --exclude "$EXCLUDE"
  fi
  echo "Local Supabase started in $(($(date +%s) - start)) s"
fi

bash supabase/scripts/seed-test-user.sh

read_local_env
cat << MSG

Bundle the simulator app with:
  EXPO_PUBLIC_TEST_SIGN_IN=1
  EXPO_PUBLIC_SUPABASE_URL=$API_URL
  EXPO_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
(see supabase/README.md, "Sign in as the test user on the simulator")
MSG
