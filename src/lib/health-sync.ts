/**
 * Reading Health and sending the day's totals, joined.
 *
 * `health.ts` knows HealthKit and nothing about the server; `backend.ts`
 * knows the server and nothing about HealthKit. This is the one line
 * between them, so neither has to import the other.
 *
 * Section 3: the phone writes its own daily totals when the app opens,
 * comes to the front, or is pulled to refresh (H-8, D-6), and from Your
 * day's "Fix" (D-3).
 */
import * as backend from './backend';
import { failureKind } from './errors';
import { readGameTotals } from './health';
import type { Game } from './scoring';

/**
 * What came of one push.
 *
 * `failed` is apart from `unchanged` because "Fix" has to tell them apart:
 * a read that never got through must not be reported as "still no food in
 * Apple Health" (X-17).
 *
 * `offline` is apart from `failed` for the same reason one step on: the
 * error is caught here, so without this the screen could not tell a Health
 * read that failed from a write with no connection, and said the first.
 */
export type PushResult = 'scored' | 'unchanged' | 'failed' | 'offline';

/**
 * Sends every Health day of a running game and answers whether the server
 * scored anything, so a screen reads again only when there is something new
 * to read.
 *
 * The days are counted in the zone this game pinned for this player, which
 * is the zone the server scores them in. Reading the device's instead is
 * how a day a traveller logged landed on a day Your day does not show
 * (SC-16).
 *
 * A game that is not running is skipped. SC-14: an ended game is never
 * rescored, and an upcoming one has no days yet.
 */
export async function pushHealth(game: Game | null, now: Date = new Date()): Promise<PushResult> {
  if (!game || game.state !== 'running') return 'unchanged';

  try {
    const rows = await readGameTotals(
      game.first_day,
      game.last_day,
      game.time_zone,
      game.health,
      now,
    );

    const result = await backend.submitDailyTotals(rows);

    return (result.scored ?? 0) > 0 ? 'scored' : 'unchanged';
  } catch (caught) {
    // A Health read or a write that does not get through must not stop the
    // screen from showing what the server already has, and the missing day
    // keeps saying it is missing (X-15).
    return failureKind(caught) === 'offline' ? 'offline' : 'failed';
  }
}
