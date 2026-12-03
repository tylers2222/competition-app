/**
 * The body of Home with an upcoming game or no game. Home keeps the button.
 * Stub: `screens-1` builds it and may change its props (docs/pre-game-contract.md).
 */
import type { GetReadyState } from '@/lib/get-ready';
import type { HealthHistoryState } from '@/lib/health-history';
import type { GameBoard, MyRecord, WhatWaits } from '@/lib/scoring';

export type PreGameHomeProps = {
  board: GameBoard;
  /** Null with no game. Home keeps these rows before the start (H-3). */
  waits: WhatWaits | null;
  photoUrls: Record<string, string>;
  health: HealthHistoryState;
  onRetryHealth: () => void;
  record: MyRecord | null;
  getReady: GetReadyState;
};

export function PreGameHome(props: PreGameHomeProps) {
  void props;

  return null;
}
