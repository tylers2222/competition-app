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
import { readPendingChoice } from './store';
import {
  loadStatusAfter,
  loadStatusOnRetry,
  routeForLaunch,
  type Destination,
  type LaunchFacts,
  type LoadStatus,
} from './model';

type State = {
  /** False until a load succeeds, so nothing routes on a guess. */
  ready: boolean;
  /** SN-1, X-5: `offline` when every load so far has failed. */
  status: LoadStatus;
  /** Runs the load again, for the launch route's "Try again". */
  retry: () => void;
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
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [signedIn, setSignedIn] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [crews, setCrews] = useState<CrewSummary[]>([]);
  const [invitations, setInvitations] = useState<InvitationCard[]>([]);
  // Read from the phone, and bumped by refresh so a choice made on screen
  // 2 or Name your crew moves the launch table on the next render.
  const [pendingChoiceTick, setPendingChoiceTick] = useState(0);

  const refresh = useCallback(async () => {
    const userId = await backend.getSignedInUserId();

    if (!userId) {
      setSignedIn(false);
      setAccount(null);
      setCrews([]);
      setInvitations([]);
      setPendingChoiceTick(tick => tick + 1);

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

    // Nothing is set until all of it is in, so a load that throws leaves the
    // last good state whole, not "signed in with no account", which the
    // launch table would read as "has no name" (SN-1).
    const [nextAccount, nextCrews, nextInvitations] = await Promise.all([
      backend.loadAccount(),
      backend.myCrews(),
      backend.myInvitations(),
    ]);

    setSignedIn(true);
    setAccount(nextAccount);
    setCrews(nextCrews);
    setInvitations(nextInvitations);
    setPendingChoiceTick(tick => tick + 1);
  }, []);

  // Bumped by retry to run the load below again.
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setStatus(loadStatusOnRetry);
    setAttempt(n => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      let outcome: 'loaded' | 'failed' = 'loaded';

      try {
        await refresh();
      } catch {
        // SN-1, X-5: a failed load is its own state. Neither signed out nor
        // "signed in, no account" is true of a member with no connection, so
        // the launch route says "No connection. Try again." until a load works.
        outcome = 'failed';
      }

      if (!cancelled) setStatus(previous => loadStatusAfter(previous, outcome));
    };

    void load();

    const unsubscribe = backend.onAuthChange(() => {
      void load();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [refresh, attempt]);

  const value = useMemo<State>(() => {
    const pendingChoice = readPendingChoice();
    void pendingChoiceTick;

    const facts: LaunchFacts = {
      signedIn,
      hasName: Boolean(account?.firstName?.trim()),
      inCrew: crews.length > 0,
      lastCrewId: crews[0]?.crewId ?? null,
      invitationCount: invitations.length,
      pendingChoice,
      photoStepDone: Boolean(account?.photoStepDoneAt),
      healthAsked: Boolean(account?.healthkitConnectedAt),
    };

    return {
      ready: status === 'ready',
      status,
      retry,
      signedIn,
      account,
      crews,
      invitations,
      refresh,
      destination: routeForLaunch(facts),
    };
  }, [status, retry, signedIn, account, crews, invitations, refresh, pendingChoiceTick]);

  return <FirstRunContext.Provider value={value}>{children}</FirstRunContext.Provider>;
}

export function useFirstRun(): State {
  const value = useContext(FirstRunContext);

  if (!value) throw new Error('useFirstRun must be used inside FirstRunProvider');

  return value;
}
