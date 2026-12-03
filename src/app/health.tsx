import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { SFSymbol } from 'expo-symbols';
import { router } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { ErrorText, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { MESSAGES, failureKind, saveFailureMessage } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { requestHealthAccess } from '@/lib/health';
import { crewWelcomeHref } from '@/lib/model';
import { color, radius, space, text } from '@/theme/tokens';

/**
 * S7-1: the four rows, each saying what it counts rather than showing a
 * number. The frame's numbers were samples: before Apple's sheet the app
 * has no data, and after it the app still reads none (S7-8).
 */
const ROWS: { label: string; counts: string; icon: SFSymbol; tint: string }[] = [
  { label: 'Sleep', counts: 'Time asleep', icon: 'bed.double.fill', tint: color.sleep },
  { label: 'Steps', counts: 'Daily steps', icon: 'figure.walk', tint: color.steps },
  { label: 'Workout', counts: 'Gym and runs', icon: 'dumbbell.fill', tint: color.workout },
  { label: 'Food', counts: 'From your food app', icon: 'fork.knife', tint: color.food },
];

/**
 * Whether anyone else is in this crew yet. A person who created the crew is
 * its only member, so screen 8 would greet them with an empty card.
 *
 * A failed read answers "yes": the Health step is finished either way, and
 * screen 8 already degrades to initials or nothing when the faces do not
 * load (X-8). Turning a finished step into an error would be worse.
 */
async function hasCrewMates(crewId: string): Promise<boolean> {
  try {
    return (await backend.crewFaces(crewId)).length > 1;
  } catch {
    return true;
  }
}

/**
 * Screen 7. S7-7: no back button and no swipe back.
 */
export default function Health() {
  const { crews, refresh } = useFirstRun();
  // L-2: the crew joined last is the first row `my_crews` returns.
  const crewId = crews[0]?.crewId ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onContinue = useCallback(async () => {
    setBusy(true);
    setError(null);

    try {
      // S7-2 and S7-6. The request answers without a sheet when the phone
      // cannot use Health, and S7-4 means it never reports a refusal.
      const outcome = await requestHealthAccess();

      // The sheet never opened, so this account has not been asked. Marking
      // it would mean never asking again, so the screen stays and Continue
      // tries again (S7-5).
      if (outcome === 'failed') {
        setError(MESSAGES.somethingWentWrong);

        return;
      }

      await backend.markHealthAsked();
      await refresh();

      // Screen 8 is the last step of first-run, not a launch destination:
      // H-2 opens Home on every launch after this one, so this screen names
      // where it goes instead of asking the launch table.
      //
      // Someone who just created a crew is alone in it, and screen 8 is
      // about the people who are already there, so they go to Home instead.
      router.replace(crewId && (await hasCrewMates(crewId)) ? crewWelcomeHref(crewId) : '/');
    } catch (caught) {
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [crewId, refresh]);

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <PrimaryButton label="Continue" onPress={() => void onContinue()} busy={busy} />
        </View>
      }>
      <View style={styles.rows}>
        {ROWS.map(row => (
          <View key={row.label} style={styles.row} accessible accessibilityRole="text">
            <View style={[styles.icon, { backgroundColor: row.tint }]}>
              <SymbolView name={row.icon} size={18} tintColor={color.label} fallback={<View />} />
            </View>
            <Text style={styles.label}>{row.label}</Text>
            <Text style={styles.counts}>{row.counts}</Text>
            <View style={styles.tick}>
              <SymbolView
                name="checkmark"
                size={13}
                weight="bold"
                tintColor={color.onTint}
                fallback={<Text style={styles.tickFallback}>✓</Text>}
              />
            </View>
          </View>
        ))}
      </View>

      <Title
        title="Skip the logging"
        subtitle="Sleep, steps, workouts and food count on their own."
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  rows: {
    flex: 1,
    justifyContent: 'center',
    gap: space.x3,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    minHeight: 64,
    paddingHorizontal: space.x3,
    borderRadius: radius.cell,
    backgroundColor: color.cell,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  counts: {
    flex: 1,
    color: color.label2,
    fontSize: text.body,
    textAlign: 'right',
  },
  tick: {
    width: 24,
    height: 24,
    borderRadius: radius.capsule,
    backgroundColor: color.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickFallback: {
    color: color.onTint,
    fontSize: 13,
    fontWeight: '700',
  },
  footer: {
    gap: space.x1,
  },
});
