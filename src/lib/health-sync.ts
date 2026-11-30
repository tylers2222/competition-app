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
import { readGameTotals } from './health';
import type { Game } from './scoring';

/** The zone the person's days are counted in, as first-run saved it. */
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/**
 * Sends every Health day of a running game and answers whether the server
 * scored anything, so a screen reads again only when there is something new
 * to read.
 *
 * It never throws: a Health read or a write that does not get through must
 * not stop the screen from showing what the server already has, and the
 * missing day keeps saying it is missing (X-15).
 *
 * A game that is not running is skipped. SC-14: an ended game is never
 * rescored, and an upcoming one has no days yet.
 */
export async function pushHealth(game: Game | null, now: Date = new Date()): Promise<boolean> {
  if (!game || game.state !== 'running') return false;

  try {
    const rows = await readGameTotals(game.first_day, game.last_day, deviceTimeZone(), now);
    const result = await backend.submitDailyTotals(rows);

    return (result.scored ?? 0) > 0;
  } catch {
    return false;
  }
}
