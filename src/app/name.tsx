import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { ErrorText, Title } from '@/components/Header';
import { Field } from '@/components/Field';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { failureKind, saveFailureMessage } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { space } from '@/theme/tokens';

const MAX_NAME = 30;

/**
 * Screen N, not drawn. SN-1: it shows only when Apple gave no name and the
 * account has none, which happens when the person removed their name in
 * Apple's sheet. Built from screen 2b's parts: a title, one field, one
 * button.
 */
export default function Name() {
  const { refresh } = useFirstRun();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = value.trim();
  // SN-2: 1 to 30 characters once the spaces at the ends are removed.
  const canContinue = trimmed.length >= 1 && trimmed.length <= MAX_NAME;

  const onContinue = useCallback(async () => {
    setBusy(true);
    setError(null);

    try {
      await backend.saveName(trimmed);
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
      footer={
        <PrimaryButton
          label="Continue"
          onPress={() => void onContinue()}
          disabled={!canContinue}
          busy={busy}
        />
      }>
      <KeyboardAvoidingView behavior="padding" style={styles.body}>
        <Title title="What should your crew call you?" />
        <View style={styles.field}>
          <Field
            value={value}
            onChangeText={setValue}
            placeholder="First name"
            autoFocus
            autoCapitalize="words"
            autoCorrect={false}
            maxLength={MAX_NAME}
            returnKeyType="done"
            accessibilityLabel="Your first name"
            onSubmitEditing={() => {
              if (canContinue && !busy) void onContinue();
            }}
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
  },
  field: {
    marginTop: space.x8,
  },
});
