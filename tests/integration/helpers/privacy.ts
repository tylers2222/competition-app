/**
 * Checking that a number the reads do not hand out is nowhere in a response
 * (SPEC 8, B-8).
 *
 * What these tests want is a substring search of the whole response: the
 * private step count must not be in it as a number, as a key, or inside a
 * sentence such as "6543 steps". Searching `JSON.stringify(response)` on its
 * own fails by chance, though, because the response also carries values that
 * are new in every run and can hold any four digits:
 *
 * - The uuid keys: challenge_id, game_id, scored_item_id, user_id, and the
 *   folder of a photo path. CI run 47051025867 failed twice this way: 9444
 *   matched scored_item_id 36119978-a3c9-427f-815b-8447d9444c40, and 6543
 *   matched 6d6543d1-58bb-4da7-8cd1-f442f775c71b. Nothing had leaked.
 * - The microseconds of a timestamp. Postgres writes a timestamptz into jsonb
 *   as 2026-12-03T05:44:42.994412+00:00, and those six digits are the clock:
 *   `at`, `stage_ends_at`, `closed_at`, `sent_at`, `asked_at`, `seen_at`.
 *
 * So those two are blanked before the search and nothing else is. A calendar
 * date, a points total, an item key and a time zone name read the same in
 * every run, so a match in one of those is a finding rather than a
 * coincidence. The one cost is that a private number which is also a year, a
 * month or a day of the month would match a date, and would then fail every
 * run rather than one run in a thousand.
 */

/** A response, as PostgREST parsed the read's jsonb into one. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** Each is blanked to a word with no digits, so nothing joins across one. */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const TIMESTAMP = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g;

/** A string in the response: the only place a number can be written grouped. */
const QUOTED = /"(?:[^"\\]|\\.)*"/g;
const GROUPED = /(\d)[, ](?=\d)/g;

/** How much of the response a finding shows either side of the number. */
const CONTEXT = 60;

/**
 * The response as it is searched. The two values that are new in every run go
 * first, because a rendered timestamp can hold a space of its own. Then the
 * group separators inside each string are closed up, so that "6,543 steps"
 * holds 6543. Only inside a string: `[6,543]` is two points totals.
 */
function searchable(response: JsonValue): string {
  return JSON.stringify(response)
    .replace(UUID, '[uuid]')
    .replace(TIMESTAMP, '[timestamp]')
    .replace(QUOTED, quoted => quoted.replace(GROUPED, '$1'));
}

/**
 * The piece of `response` that holds `value`, or null when nothing in it does.
 * Every key and every value is searched, at every depth, as a number and as
 * text. The piece is for reading, not for parsing: the ids and timestamps in
 * it are blanked, which is how this check tells a leak from a coincidence.
 *
 *     expect(privateNumberIn(asking, SECRET_STEPS)).toBeNull();
 *
 * It throws when there is no response to search, so that a call which failed
 * cannot pass the check by handing back nothing.
 */
export function privateNumberIn(response: JsonValue | undefined, value: number): string | null {
  if (response === null || response === undefined) {
    throw new Error(
      `no response to search for ${value}: the call returned ${String(response)}. ` +
        'Assert on the error it returned instead.',
    );
  }

  const digits = String(value);
  const text = searchable(response);
  const at = text.indexOf(digits);

  if (at < 0) return null;

  return text.slice(Math.max(0, at - CONTEXT), at + digits.length + CONTEXT);
}
