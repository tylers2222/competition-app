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
import type { MyProfileView } from './scoring';

// The contract names this file as the owner of the two types, so they stay
// importable from here (docs/pre-game-contract.md).
export type { GetReadyInput, GetReadyState, GetReadyStep } from './get-ready-checks';

/**
 * The pot, when this member has a choice to make or has made one. The profile
 * carries it for anyone in the crew, but the server refuses the choice of a
 * member who joined after the game was set, so their row would lead nowhere.
 */
async function potToChoose(crewId: string, view: MyProfileView): Promise<MyProfileView['pot']> {
  if (view.game?.state !== 'upcoming' || !view.pot) return null;

  if (view.pot.in_pot === null && !view.pot.window_open) return null;

  const board = await backend.gameBoard(crewId);

  return board.players.some(player => player.user_id === board.me) ? view.pot : null;
}

/**
 * `health` is the last 7 days. The profile read behind the pot, the goal and
 * the weight is made here and again whenever this screen comes back into
 * focus, because /pot, /you-goal and /you-weight all change it and the
 * member returns from them to this list.
 */
export function useGetReady(crewId: string | null, health: HealthHistoryState): GetReadyState {
  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    const view = await backend.myProfileView(crewId);

    return { profile: view.profile, pot: await potToChoose(crewId, view) };
  }, [crewId]);

  const { data, failure, refresh } = useLoad(crewId ? load : null);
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

  if (!data && failure) return { status: 'failed', retry: refresh };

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
