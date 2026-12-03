/**
 * The state behind Home's setup rows: what the crew is allowed to do, the
 * four choices, and the one call that sets the game.
 *
 * It is a hook rather than state inside `SetupRows` because Home owns the
 * footer the button sits in (X-3), so the rows and the button have to read
 * one thing. Home passes it to both.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { getCalendars, getLocales } from 'expo-localization';
import { router } from 'expo-router';

import { localDateOf } from './copy';
import { failureKind, saveFailureMessage, type FailureKind } from './errors';
import { useFirstRun } from './first-run-state';
import { setUpGame, setupView, type SetupView } from './game-setup';
import { useLoad } from './load';
import { crewHref } from './model';
import { MINUTE_MS, useNow } from './now';
import { GAME_EXISTS_MESSAGE, START_PASSED_MESSAGE } from './setup-copy';
import {
  OPENING_DRAFT,
  buyInDown,
  buyInUp,
  datesOf,
  withFirstDay,
  withLastDay,
  type LocalDate,
  type SetupDates,
  type SetupDraft,
} from './setup-rules';

/** Which date row has its calendar open, if any. */
export type OpenRow = 'starts' | 'ends' | null;

export type Setup = {
  /** True once the server says this person may set a game up (3a). */
  show: boolean;
  /** The view is still on its way. The rest of Home does not wait for it. */
  loading: boolean;
  /** The view did not arrive. `retry` asks again; Home is unaffected. */
  failure: FailureKind | null;
  retry: () => void;
  view: SetupView | null;
  draft: SetupDraft;
  dates: SetupDates;
  today: LocalDate;
  currency: string;
  open: OpenRow;
  /** The row's own calendar. Opening one closes the other. */
  toggle: (row: Exclude<OpenRow, null>) => void;
  pickDay: (day: LocalDate) => void;
  stepBuyIn: (direction: 'up' | 'down') => void;
  setRepeats: (repeats: boolean) => void;
  /** X-6: the button spins and a second tap does nothing. */
  busy: boolean;
  /** The refusal under the rows, which keeps every choice (SPEC 6). */
  message: string | null;
  setTheGame: () => void;
};

/**
 * `enabled` is the caller's promise that the board has no game or its game
 * has ended. A running game must never depend on this call, so the view is
 * not even asked for then.
 */
export function useSetup(
  crewId: string | null,
  enabled: boolean,
  onSet: () => void,
): Setup {
  const firstRun = useFirstRun();
  const [draft, setDraft] = useState<SetupDraft>(OPENING_DRAFT);
  const [open, setOpen] = useState<OpenRow>(null);
  const [busy, setBusy] = useState(false);
  // `busy` is a render late, so two quick taps would both send.
  const sending = useRef(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => setupView(crewId ?? ''), [crewId]);
  const view = useLoad(enabled && crewId ? load : null);

  // The default dates follow the current day, so a screen left open over
  // midnight offers tomorrow rather than a day the server refuses (G-3).
  const now = useNow(MINUTE_MS);
  const today = localDateOf(now, phoneTimeZone());
  const dates = useMemo(() => datesOf(draft, today), [draft, today]);

  const currency = getLocales()[0].currencyCode ?? 'USD';

  const toggle = useCallback((row: Exclude<OpenRow, null>) => {
    setOpen(current => (current === row ? null : row));
  }, []);

  const pickDay = useCallback(
    (day: LocalDate) => {
      setDraft(current =>
        open === 'ends' ? withLastDay(current, day, today) : withFirstDay(current, day, today),
      );
      setOpen(null);
      setMessage(null);
    },
    [open, today],
  );

  const stepBuyIn = useCallback((direction: 'up' | 'down') => {
    setDraft(current => ({
      ...current,
      buyInCents:
        direction === 'up' ? buyInUp(current.buyInCents) : buyInDown(current.buyInCents),
    }));
  }, []);

  const setRepeats = useCallback((repeats: boolean) => {
    setDraft(current => ({ ...current, repeats }));
  }, []);

  const refreshAll = useCallback(() => {
    onSet();
    view.refresh();
    // Housekeeping: a failure here must not read as a failed set.
    firstRun.refresh().catch(() => {});
  }, [onSet, view, firstRun]);

  const setTheGame = useCallback(() => {
    if (sending.current || !crewId) return;

    sending.current = true;
    setBusy(true);
    setMessage(null);
    setOpen(null);

    const run = async () => {
      try {
        const result = await setUpGame({
          crewId,
          firstDay: dates.firstDay,
          lastDay: dates.lastDay,
          buyInCents: draft.buyInCents,
          currency,
          // 3d: the phone's zone as it is at the press, not at the mount.
          timeZone: phoneTimeZone(),
          repeats: draft.repeats,
        });

        if (result.status === 'ok') {
          sending.current = false;
          setBusy(false);
          refreshAll();
          router.push(crewHref(crewId));

          return;
        }

        if (result.status === 'game_exists') {
          // G-1. An alert, because the rows are about to be replaced by the
          // game that won and a line under them would go with them.
          Alert.alert(GAME_EXISTS_MESSAGE);
          refreshAll();
        } else if (result.status === 'start_passed') {
          setMessage(START_PASSED_MESSAGE);
        } else {
          setMessage(saveFailureMessage('other'));
        }
      } catch (caught) {
        setMessage(saveFailureMessage(failureKind(caught)));
      }

      sending.current = false;
      setBusy(false);
    };

    void run();
  }, [crewId, currency, dates, draft, refreshAll]);

  return {
    show: enabled && Boolean(view.data?.i_may_set_up),
    loading: enabled && view.loading,
    failure: enabled && !view.data ? view.failure : null,
    retry: view.refresh,
    view: view.data,
    draft,
    dates,
    today,
    currency,
    open,
    toggle,
    pickDay,
    stepBuyIn,
    setRepeats,
    busy,
    message,
    setTheGame,
  };
}

/**
 * 3d: the creator's phone zone. `getCalendars()[0].timeZone` is null only on
 * web, where Intl has the browser's zone, so there is no case where this
 * has nothing to send and the server's `unknown_time_zone` stays a real
 * answer rather than a shrug.
 */
export function phoneTimeZone(): string {
  return getCalendars()[0].timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}
