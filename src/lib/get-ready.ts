/**
 * The Get ready checks, used by Home's button and the Get ready screen.
 * Stub: `screens-1` builds it (docs/pre-game-contract.md).
 */
import type { HealthHistoryState } from './health-history';

/** The thing that is missing also says which screen its "Fix" opens. */
export type GetReadyStep =
  | { row: 'sleep_and_steps'; missing: ('sleep' | 'walk')[] }
  | { row: 'food'; missing: 'eat'[] }
  | { row: 'pot'; missing: 'pot'[] }
  | { row: 'goal_and_weight'; missing: ('goal' | 'weight')[] };

/** A step is done when `missing` is empty. A row that does not apply is left out. */
export type GetReadyState =
  | { status: 'checking' }
  | { status: 'ready'; steps: GetReadyStep[] };

/** `health` is the last 7 days. */
export function useGetReady(crewId: string | null, health: HealthHistoryState): GetReadyState {
  void crewId;
  void health;

  return { status: 'checking' };
}
