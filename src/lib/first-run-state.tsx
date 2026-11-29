import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import * as backend from './backend';
import type { Account, CrewSummary, InvitationCard } from './backend';
import { readPendingJoin } from './store';
import { routeForLaunch, type Destination, type LaunchFacts } from './model';

type State = {
  /** False until the first load finishes, so nothing routes on a guess. */
  ready: boolean;
  signedIn: boolean;
  account: Account | null;
  crews: CrewSummary[];
  invitations: InvitationCard[];
  refresh: () => Promise<void>;
  /** Where SPEC section 3's launch table sends this person right now. */
  destination: Destination;
};

const FirstRunContext = createContext<State | null>(null);

export function FirstRunProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [crews, setCrews] = useState<CrewSummary[]>([]);
  const [invitations, setInvitations] = useState<InvitationCard[]>([]);
  // Read from the phone, and bumped by refresh so a Join choice made on
  // screen 2 moves the launch table on the next render.
  const [pendingJoinTick, setPendingJoinTick] = useState(0);

  const refresh = useCallback(async () => {
    const userId = await backend.getSignedInUserId();

    if (!userId) {
      setSignedIn(false);
      setAccount(null);
      setCrews([]);
      setInvitations([]);
      setPendingJoinTick(tick => tick + 1);

      return;
    }

    // S1-11: a revoked Sign in with Apple signs the person out, so this runs
    // before anything is loaded for an account that is no longer theirs.
    if (await backend.isAppleCredentialRevoked()) {
      await backend.signOut();
      setSignedIn(false);
      setAccount(null);
      setCrews([]);
      setInvitations([]);

      return;
    }

    setSignedIn(true);

    const [nextAccount, nextCrews, nextInvitations] = await Promise.all([
      backend.loadAccount(),
      backend.myCrews(),
      backend.myInvitations(),
    ]);

    setAccount(nextAccount);
    setCrews(nextCrews);
    setInvitations(nextInvitations);
    setPendingJoinTick(tick => tick + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        await refresh();
      } catch {
        // A failed load must still let the app render. Signed out is the
        // safe answer: screen 1 is the only screen a signed-out person
        // sees, and signing in again costs one tap.
      } finally {
        if (!cancelled) setReady(true);
      }
    };

    void load();

    const unsubscribe = backend.onAuthChange(() => {
      void load();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [refresh]);

  const value = useMemo<State>(() => {
    const pendingJoin = readPendingJoin();
    void pendingJoinTick;

    const facts: LaunchFacts = {
      signedIn,
      hasName: Boolean(account?.firstName?.trim()),
      inCrew: crews.length > 0,
      lastCrewId: crews[0]?.crewId ?? null,
      invitationCount: invitations.length,
      pendingJoin,
      photoStepDone: Boolean(account?.photoStepDoneAt),
      healthAsked: Boolean(account?.healthkitConnectedAt),
    };

    return {
      ready,
      signedIn,
      account,
      crews,
      invitations,
      refresh,
      destination: routeForLaunch(facts),
    };
  }, [ready, signedIn, account, crews, invitations, refresh, pendingJoinTick]);

  return <FirstRunContext.Provider value={value}>{children}</FirstRunContext.Provider>;
}

export function useFirstRun(): State {
  const value = useContext(FirstRunContext);

  if (!value) throw new Error('useFirstRun must be used inside FirstRunProvider');

  return value;
}
