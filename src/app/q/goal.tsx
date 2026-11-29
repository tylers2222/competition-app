import { useCallback, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { Choice } from '@/components/Choice';
import { ErrorText, StepHeader, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import {
  crewFullMessage,
  deadInviteMessage,
  failureKind,
  saveFailureMessage,
} from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { hrefFor, isProfileComplete, type Goal } from '@/lib/model';
import { clearAnswers, clearPendingJoin, patchAnswers, readAnswers, readPendingJoin } from '@/lib/store';
import { space } from '@/theme/tokens';

/**
 * Screen 6. The last question, and the one step that writes.
 *
 * S6-3: Continue saves the profile and the membership together, in one
 * database function, so nobody is a crew member without the inputs their
 * targets need.
 */
export default function GoalQuestion() {
  const { refresh } = useFirstRun();
  const [goal, setGoal] = useState<Goal | null>(() => readAnswers().goal ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onContinue = useCallback(async () => {
    if (!goal) return;

    const answers = patchAnswers({ goal });
    const pending = readPendingJoin();

    if (!pending) {
      // Nothing to join. Back through the launch table, which is the one
      // place that knows where this person belongs.
      router.replace('/');

      return;
    }

    if (!isProfileComplete(answers)) {
      // An answer went missing, so there is nothing to save. The launch
      // table would answer with this screen again and the tap would look
      // dead, so this goes to the first question; the answers that survived
      // still show on theirs.
      router.replace(hrefFor({ screen: 'question', step: 'birth-year' }));

      return;
    }

    setBusy(true);
    setError(null);

    try {
      const result = await backend.joinCrew(pending.openingId, answers);

      if (result.status === 'ok') {
        // The answers now live on the server, so the phone's copies go.
        clearPendingJoin();
        clearAnswers();
        await refresh();
        router.replace('/');

        return;
      }

      // S6-5: the invite stopped working or the crew filled up since Join.
      // The profile answers were still saved by the same call, so they are
      // cleared here too and only the crew choice is dropped.
      const message =
        result.status === 'crew_full'
          ? crewFullMessage(pending.crewName)
          : deadInviteMessage(pending.inviterFirstName);

      clearPendingJoin();
      clearAnswers();
      await refresh();
      Alert.alert(message);
      // Back to screen 2, or 2b when no invitations are left, which is
      // exactly what the launch table answers.
      router.replace('/');
    } catch (caught) {
      // S6-4: the screen stays, every answer is kept, and Continue retries.
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [goal, refresh]);

  return (
    <Screen
      footer={
        <>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <PrimaryButton
            label="Continue"
            onPress={() => void onContinue()}
            disabled={!goal}
            busy={busy}
          />
        </>
      }>
      <StepHeader step="goal" />
      <Title title="What's your goal?" />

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
});
