#!/usr/bin/env bash
# Runs impact.mjs for one suite (vitest or maestro) in a CI job, adds its
# report to the job summary and sets the step outputs:
#   mode  impacted, full or fallback
#   run   the test files or flow files to run in impacted mode, space separated
#   db    false only when no chosen test needs the local Supabase
#   zero  true when impacted mode chose nothing to run
# If the script fails or its output does not parse, mode is fallback and the
# full suite runs: an error never means zero tests.
set -uo pipefail

SUITE=$1
OUT="$RUNNER_TEMP/impact-$SUITE.json"
REPORT="$RUNNER_TEMP/impact-$SUITE.md"
rm -f "$OUT" "$REPORT"

MODE=fallback
RUN=""
DB=true

if node tools/test-impact/impact.mjs --suite "$SUITE" --event "${EVENT:-unknown}" --base "${BASE:-}" \
    --json "$OUT" --summary "$REPORT" \
  && jq -e '(.mode | IN("impacted", "full", "fallback"))
      and (.run | type == "array" and all(type == "string" and length > 0 and (test("\\s") | not)))
      and (.needsDb | type == "boolean")' "$OUT" > /dev/null; then
  MODE=$(jq -r .mode "$OUT")
  DB=$(jq -r .needsDb "$OUT")
  if [ "$MODE" = impacted ]; then RUN=$(jq -r '.run | join(" ")' "$OUT"); fi
  cat "$REPORT" >> "$GITHUB_STEP_SUMMARY"
else
  printf '## %s test impact: fallback\n\nThe impact script failed or wrote output that does not parse, so the full suite runs. The log of the step that chose the tests says why.\n' "$SUITE" >> "$GITHUB_STEP_SUMMARY"
fi

if [ "$MODE" != impacted ]; then DB=true; fi
ZERO=false
if [ "$MODE" = impacted ] && [ -z "$RUN" ]; then ZERO=true; fi

echo "Mode: $MODE"
echo "Run: ${RUN:-nothing}"
{
  echo "mode=$MODE"
  echo "run=$RUN"
  echo "db=$DB"
  echo "zero=$ZERO"
} >> "$GITHUB_OUTPUT"
