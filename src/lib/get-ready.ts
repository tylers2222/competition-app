/**
 * The hook behind Home's button and the Get ready screen. The rules it
 * applies are in `get-ready-checks.ts`; this file only does the reading.
 */
import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';

import * as backend from './backend';
import { getReadySteps } from './get-ready-checks';
import { useLoad } from './load';
import type { GetReadyState } from './get-ready-checks';
import type { HealthHistoryState } from './health-history';

// The contract names this file as the owner of the two types, so they stay
// importable from here (docs/pre-game-contract.md).
export type { GetReadyInput, GetReadyState, GetReadyStep } from './get-ready-checks';

/**
 * `health` is the last 7 days. The profile read behind the pot, the goal and
 * the weight is made here and again whenever this screen comes back into
 * focus, because /pot, /you-goal and /you-weight all change it and the
 * member returns from them to this list.
 */
export function useGetReady(crewId: string | null, health: HealthHistoryState): GetReadyState {
  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    return backend.myProfileView(crewId);
  }, [crewId]);

  const { data, refresh } = useLoad(crewId ? load : null);
  const mounted = useRef(false);

  useFocusEffect(
    useCallback(() => {
      // The first focus is the mount, which useLoad has already read for.
      if (!mounted.current) {
        mounted.current = true;

        return;
      }

      refresh();
    }, [refresh]),
  );

  if (!data || health.status === 'loading') return { status: 'checking' };

  return {
    status: 'ready',
    steps: getReadySteps({
      // A read that failed is no days, so the two Health rows are not done.
      // The screen says the read failed rather than claiming the week is
      // empty, because the app cannot tell the two apart (N-2).
      days: health.status === 'ready' ? health.days : [],
      pot: data.pot,
      goal: data.profile.goal,
      weightKg: data.profile.weight_kg,
    }),
  };
}
