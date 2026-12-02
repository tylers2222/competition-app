# Sourced by start-local.sh and seed-test-user.sh. Not run on its own.
#
# Picks the Supabase CLI and reads the local stack's address and keys into
# API_URL, ANON_KEY and SERVICE_ROLE_KEY. These are the well-known local
# development values: they reach only the stack on this machine.

# The CLI version the CI runner proved with the native runtime
# (docs/local-sign-in.md). The native runtime needs 2.119.0 or later.
SUPABASE_CLI_VERSION="${SUPABASE_CLI_VERSION:-3.5.0}"

# The native runtime (no Docker) ships behind the experimental stack flag.
# Set SUPABASE_EXPERIMENTAL_STACK=0 to use the Docker stack instead.
export SUPABASE_EXPERIMENTAL_STACK="${SUPABASE_EXPERIMENTAL_STACK:-1}"
export SUPABASE_TELEMETRY_DISABLED=1
export SUPABASE_NO_UPDATE_NOTIFIER=1

# An installed `supabase` (CI installs the pinned one); otherwise the pinned
# version through npx, which downloads it once.
if [ -z "${SUPABASE_BIN:-}" ]; then
  if command -v supabase > /dev/null 2>&1; then
    SUPABASE_BIN="supabase"
  else
    SUPABASE_BIN="npx --yes supabase@$SUPABASE_CLI_VERSION"
  fi
fi

supabase_cli() {
  # shellcheck disable=SC2086 # SUPABASE_BIN may be "npx --yes supabase@x".
  $SUPABASE_BIN "$@"
}

# Stack mode refuses the legacy `status -o env` and wants `status --env`;
# the Docker stack takes `-o env`. Try both.
read_local_env() {
  local out
  out=$(supabase_cli status --env 2> /dev/null) \
    || out=$(supabase_cli status -o env 2> /dev/null) \
    || { echo "Local Supabase is not running. Start it with: npm run backend:local" >&2; return 1; }
  API_URL=$(printf '%s\n' "$out" | sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')
  ANON_KEY=$(printf '%s\n' "$out" | sed -n 's/^ANON_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')
  SERVICE_ROLE_KEY=$(printf '%s\n' "$out" | sed -n 's/^SERVICE_ROLE_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')
  if [ -z "$API_URL" ] || [ -z "$ANON_KEY" ] || [ -z "$SERVICE_ROLE_KEY" ]; then
    echo "supabase status gave no API_URL, ANON_KEY or SERVICE_ROLE_KEY" >&2
    return 1
  fi
  export API_URL ANON_KEY SERVICE_ROLE_KEY
}
