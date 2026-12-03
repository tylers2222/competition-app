/**
 * The member's own past Apple Health days, read on the phone.
 *
 * Never upload these days: outside a running game the server keeps the first
 * value it gets for a day and never updates it.
 *
 * Stub with PROPOSED names: the `pre-game-health` task builds this file
 * (docs/pre-game-contract.md).
 */
import type { DailyTotal, HealthReadSettings } from './scoring';

export type HealthItem = DailyTotal['item'];

/** An item with no data has no key. It is never 0. */
export type HealthDay = {
  local_date: string;
  values: Partial<Record<HealthItem, number>>;
};

/** The game's time zone and Health settings. */
export type HealthWindow = {
  timeZone: string;
  settings: HealthReadSettings;
};

/** Refused and empty look the same to the app: both are `ready` with empty days. */
export type HealthHistoryState =
  | { status: 'loading' }
  | { status: 'ready'; days: HealthDay[] }
  | { status: 'failed' };

export type HealthHistory = {
  state: HealthHistoryState;
  /** For "Try again" and pull to refresh. */
  refresh: () => void;
};

/**
 * The last `days` days up to today, oldest first, one entry per day. With no
 * game, `window` is null: the device's time zone and default settings apply.
 */
export async function readHealthHistory(
  days: number,
  window: HealthWindow | null,
): Promise<HealthDay[]> {
  void days;
  void window;

  throw new Error('readHealthHistory is not built yet');
}

/** `days` null holds the read until the screen knows the game. */
export function useHealthHistory(days: number | null, window: HealthWindow | null): HealthHistory {
  void days;
  void window;

  return { state: { status: 'loading' }, refresh: () => {} };
}
