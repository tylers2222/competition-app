import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';

import { Card, Footnote, SectionLabel } from './Card';
import { ValueRow } from './ValueRow';
import { shortDay } from '@/lib/copy';
import { useFirstRun } from '@/lib/first-run-state';
import { cancelGame, setGameRepeats, type SetupView } from '@/lib/game-setup';
import { hrefFor } from '@/lib/model';
import { failureKind, saveFailureMessage } from '@/lib/errors';
import {
  cancelRefusalMessage,
  gameDatesText,
  potText,
  repeatLine,
  repeatRefusalMessage,
  setByText,
} from '@/lib/setup-copy';
import { addDays } from '@/lib/setup-rules';
import { SETUP_IDS } from '@/lib/test-ids';
import { color, space, text } from '@/theme/tokens';

/**
 * "The game" on the crew screen: when it runs, whether it goes again, the
 * pot, and the cancel.
 *
 * The crew slice owns that screen and mounts this, so neither slice edits
 * the other's file (docs/game-setup.md). `onChanged` is how it asks for a
 * fresh `setup_view` after a write.
 */
export function GameFacts({ view, onChanged }: { view: SetupView; onChanged: () => void }) {
  const firstRun = useFirstRun();
  const game = view.game;
  const [repeats, setRepeats] = useState<boolean | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // The switch shows a move until the next view arrives, so it never snaps
  // back for a round trip. Then it follows the server again.
  const [seen, setSeen] = useState(view);

  if (seen !== view) {
    setSeen(view);
    setRepeats(null);
  }

  const on = repeats ?? game?.repeats ?? false;

  const toggle = useCallback(
    (next: boolean) => {
      if (!game || busy) return;

      setRepeats(next);
      setMessage(null);
      setBusy(true);

      const run = async () => {
        try {
          const result = await setGameRepeats(game.id, next);

          if (result.status === 'ok') {
            onChanged();
          } else {
            // Refused: the switch goes back to where it was, with the reason.
            setRepeats(null);
            setMessage(repeatRefusalMessage(result.status));
          }
        } catch (caught) {
          setRepeats(null);
          setMessage(saveFailureMessage(failureKind(caught)));
        }

        setBusy(false);
      };

      void run();
    },
    [busy, game, onChanged],
  );

  const cancel = useCallback(() => {
    if (!game || !view.crew || busy) return;

    const crewId = view.crew.id;

    setBusy(true);
    setMessage(null);

    const run = async () => {
      try {
        const result = await cancelGame(game.id);

        if (result.status === 'ok') {
          setConfirming(false);
          // The cancel stands even when this reload cannot reach the server.
          firstRun.refresh().catch(() => {});
          // Back to the Home under this screen, or in place of this screen
          // when there is none (the end of first-run).
          router.dismissTo(hrefFor({ screen: 'home', crewId }));
        } else {
          setMessage(cancelRefusalMessage(result.status));
          setConfirming(false);
          onChanged();
        }
      } catch (caught) {
        setMessage(saveFailureMessage(failureKind(caught)));
      }

      setBusy(false);
    };

    void run();
  }, [busy, firstRun, game, onChanged, view.crew]);

  if (!game) return null;

  return (
    <>
      <SectionLabel trailing={setByText(game.created_by_first_name)}>The game</SectionLabel>

      <Card>
        <ValueRow
          label={gameDatesText(game.first_day, game.last_day)}
          value={
            game.state === 'upcoming' ? `Starts ${shortDay(game.first_day)}` : 'Running'
          }
        />

        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.label}>Go again</Text>
            <Text style={styles.subtitle}>{repeatLine(on, addDays(game.last_day, 1))}</Text>
          </View>
          <Switch
            testID={SETUP_IDS.gameRepeatToggle}
            accessibilityLabel="Go again"
            value={on}
            disabled={!game.i_may_set_repeats}
            onValueChange={toggle}
            trackColor={{ false: color.raised, true: color.tint }}
            thumbColor={color.label}
          />
        </View>

        {game.buy_in_cents === 0 ? (
          <ValueRow label="The pot" value={potText(0, game.currency)} />
        ) : (
          <ValueRow
            label="The pot"
            value={potText(game.buy_in_cents, game.currency)}
            chevron
            onPress={() => router.push(`/pot?gameId=${encodeURIComponent(game.id)}`)}
          />
        )}

        {game.i_may_cancel ? (
          <CancelRow
            confirming={confirming}
            busy={busy}
            onAsk={() => setConfirming(true)}
            onBackOut={() => setConfirming(false)}
            onConfirm={cancel}
          />
        ) : null}
      </Card>

      {message ? <Footnote>{message}</Footnote> : null}
    </>
  );
}

/**
 * G-7 makes cancel the only undo, so it asks first. The confirm is a row in
 * the card rather than an Alert, because a Maestro flow taps it by testID
 * and an Alert button cannot carry one.
 */
function CancelRow({
  confirming,
  busy,
  onAsk,
  onBackOut,
  onConfirm,
}: {
  confirming: boolean;
  busy: boolean;
  onAsk: () => void;
  onBackOut: () => void;
  onConfirm: () => void;
}) {
  if (!confirming) {
    return (
      <Pressable
        testID={SETUP_IDS.cancelGame}
        accessibilityRole="button"
        accessibilityLabel="Cancel this game"
        onPress={onAsk}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <Text style={styles.danger}>Cancel this game</Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.confirm}>
      <Text style={styles.subtitle}>
        Cancelling ends the setup. The crew can set a new game straight after.
      </Text>
      <View style={styles.confirmRow}>
        <Pressable
          testID={SETUP_IDS.cancelConfirm}
          accessibilityRole="button"
          accessibilityLabel="Yes, cancel this game"
          accessibilityState={{ busy }}
          disabled={busy}
          onPress={onConfirm}
          style={({ pressed }) => [styles.confirmButton, pressed && styles.pressed]}>
          <Text style={styles.danger}>Yes, cancel it</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Keep this game"
          disabled={busy}
          onPress={onBackOut}
          style={({ pressed }) => [styles.confirmButton, pressed && styles.pressed]}>
          <Text style={styles.keep}>Keep it</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x2,
    minHeight: 48,
    paddingHorizontal: space.x4,
    paddingVertical: space.x2,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  label: {
    color: color.label,
    fontSize: text.body,
  },
  subtitle: {
    color: color.label2,
    fontSize: text.footnote,
  },
  danger: {
    color: color.alert,
    fontSize: text.body,
  },
  keep: {
    color: color.label,
    fontSize: text.body,
  },
  confirm: {
    gap: space.x2,
    paddingHorizontal: space.x4,
    paddingVertical: space.x3,
  },
  confirmRow: {
    flexDirection: 'row',
    gap: space.x4,
  },
  confirmButton: {
    minHeight: 44,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
});
