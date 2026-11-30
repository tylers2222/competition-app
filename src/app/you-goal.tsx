import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { Choice } from '@/components/Choice';
import { BackHeader, ErrorText, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { MESSAGES, failureKind, saveFailureMessage } from '@/lib/errors';
import type { Goal } from '@/lib/model';
import { space } from '@/theme/tokens';

/**
 * J4.4 > Goal. Screen 6's question again, saved on its own this time.
 *
 * Y-1: this game's targets were frozen when it started, so the change
 * counts from the next game. That is the database's rule; the line under
 * the answers says it.
 */
export default function YourGoal() {
  const { goal: current } = useLocalSearchParams<{ goal?: string }>();

  const [goal, setGoal] = useState<Goal | null>(
    current === 'cut' || current === 'bulk' ? current : null,
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSave = useCallback(async () => {
    if (!goal) return;
    setBusy(true);
    setError(null);

    try {
      // Null leaves the weight alone: this screen asks one question.
      const result = await backend.setMyProfile(goal, null);

      if (result.status !== 'ok') {
        setError(MESSAGES.somethingWentWrong);

        return;
      }

      router.back();
    } catch (caught) {
      // X-17: nothing is saved, and the answer on screen is kept.
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [goal]);

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <PrimaryButton
            label="Save"
            disabled={!goal}
            busy={busy}
            onPress={() => void onSave()}
          />
        </View>
      }>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <Title title="What's your goal?" subtitle="A change counts from the next game." />

      <View style={styles.answers}>
        <Choice
          label="Cutting"
          caption="Lose fat"
          icon="chart.line.downtrend.xyaxis"
          selected={goal === 'cut'}
          onPress={() => setGoal('cut')}
        />
        <Choice
          label="Bulking"
          caption="Gain muscle"
          icon="chart.line.uptrend.xyaxis"
          selected={goal === 'bulk'}
          onPress={() => setGoal('bulk')}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  answers: {
    flex: 1,
    justifyContent: 'center',
    gap: space.x3,
    paddingBottom: space.x14,
  },
  footer: {
    gap: space.x1,
  },
});
