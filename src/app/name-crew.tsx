import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, router } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { Footnote } from '@/components/Card';
import { BackHeader, ErrorText, Title } from '@/components/Header';
import { Field } from '@/components/Field';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { createCrew } from '@/lib/crew-setup';
import { MESSAGES, failureKind, saveFailureMessage } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { readPendingChoice, writePendingChoice } from '@/lib/store';
import { SETUP_IDS } from '@/lib/test-ids';
import { space } from '@/theme/tokens';

/** C-1: a crew name is 1 to 40 characters. */
const MAX_CREW_NAME = 40;

/**
 * Frame screen 6, "Name your crew". One field, then Continue.
 *
 * C-2: somebody whose answers are already saved creates the crew here and
 * now; anybody else answers the same four questions a joiner does first, and
 * `q/goal.tsx` makes the crew with the answers in one call. That is the same
 * shape as screen 2's Join, so the phone remembers the choice the same way.
 */
export default function NameCrew() {
  const { refresh } = useFirstRun();

  // Back from birth year lands here again, so the name they typed is still
  // in the pending choice and the field opens on it.
  const [value, setValue] = useState(() => {
    const pending = readPendingChoice();

    return pending?.kind === 'create' ? pending.name : '';
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = value.trim();
  const canContinue = trimmed.length >= 1 && trimmed.length <= MAX_CREW_NAME;

  const onContinue = useCallback(async () => {
    setBusy(true);
    setError(null);

    try {
      const complete = await backend.hasCompleteProfile();

      if (!complete) {
        // C-2: nothing is saved on the server yet. The phone keeps the name
        // and the question they are on, and the last question saves both
        // the crew and the answers, as `invitations.tsx` does for a join.
        writePendingChoice({ kind: 'create', name: trimmed, step: 'birth-year' });
        await refresh();
        router.push('/q/birth-year');

        return;
      }

      const result = await createCrew(trimmed, null);

      if (result.status === 'invalid_name') {
        // S6-style: the message shows under the field and the name stays so
        // it can be edited.
        setError(MESSAGES.invalidCrewName);

        return;
      }

      // `ok` and `already_in_crew` end the same way: they are in a crew, and
      // the launch table is the one place that knows which screen that means
      // (SPEC section 6, "Home opens on that crew").
      await refresh();
      router.replace('/');
    } catch (caught) {
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [refresh, trimmed]);

  return (
    <Screen
      avoidKeyboard
      footer={
        <View style={styles.footer}>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <PrimaryButton
            label="Continue"
            testID={SETUP_IDS.crewNameContinue}
            onPress={() => void onContinue()}
            disabled={!canContinue}
            busy={busy}
          />
        </View>
      }>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/no-crew" />

      <Title title="Name your crew" subtitle="Your friends see this on their invite." />

      <View style={styles.field}>
        <Field
          testID={SETUP_IDS.crewNameField}
          value={value}
          onChangeText={setValue}
          placeholder="Crew name"
          autoFocus
          autoCapitalize="words"
          autoCorrect={false}
          maxLength={MAX_CREW_NAME}
          returnKeyType="done"
          accessibilityLabel="Crew name"
          onSubmitEditing={() => {
            if (canContinue && !busy) void onContinue();
          }}
        />
        <Footnote>
          You&apos;ll be the crew&apos;s owner: you can remove a member and replace the
          invite. Everything else, anyone in the crew can do.
        </Footnote>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  field: {
    marginTop: space.x6,
  },
  footer: {
    gap: space.x1,
  },
});
