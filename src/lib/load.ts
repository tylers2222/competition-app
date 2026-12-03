/**
 * One loader for the home screens.
 *
 * H-8 and D-6 ask the same thing of every screen: points update when the app
 * opens, comes to the front, or is pulled down to refresh. Writing that
 * seven times would be seven chances to forget the foreground listener, so
 * it is written once and each screen passes what to load.
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { failureKind } from './errors';
import type { FailureKind } from './errors';

export type Loaded<T> = {
  /** The last good answer, kept while a refresh is out or has failed. */
  data: T | null;
  /** Why the last attempt did not answer, for the error line (X-17). */
  failure: FailureKind | null;
  /** True until the first attempt finishes, so the screen can wait. */
  loading: boolean;
  refreshing: boolean;
  refresh: () => void;
  /**
   * The same load with no spinner, for a reload the person did not ask for:
   * coming back to a screen that is still mounted underneath another one.
   */
  reload: () => void;
};

/**
 * `load` must be stable (a `useCallback`): it is the dependency the reload
 * hangs off. Passing null holds the loader until the screen knows what to
 * ask for, which is how a route waits for its parameters.
 */
export function useLoad<T>(
  load: (() => Promise<T>) | null,
  refreshOnForeground = false,
): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; failure: FailureKind | null; loading: boolean }>(
    { data: null, failure: null, loading: true },
  );

  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setAttempt(count => count + 1);
  }, []);

  const reload = useCallback(() => setAttempt(count => count + 1), []);

  useEffect(() => {
    if (!load) return;

    let cancelled = false;

    const run = async () => {
      try {
        const next = await load();

        if (!cancelled) setState({ data: next, failure: null, loading: false });
      } catch (caught) {
        // The last good answer stays on screen. A refresh that cannot reach
        // the server is a message, not an empty screen.
        if (!cancelled) {
          setState(previous => ({ ...previous, failure: failureKind(caught), loading: false }));
        }
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [load, attempt]);

  useEffect(() => {
    if (!refreshOnForeground) return;

    const subscription = AppState.addEventListener('change', status => {
      if (status === 'active') setAttempt(count => count + 1);
    });

    return () => subscription.remove();
  }, [refreshOnForeground]);

  return { ...state, refreshing, refresh, reload };
}
