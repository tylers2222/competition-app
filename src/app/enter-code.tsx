import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { ErrorText, Title } from '@/components/Header';
import { Field } from '@/components/Field';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { MESSAGES, codeStatusMessage, failureKind } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { CODE_LENGTH, displayCode, isCompleteCode, normalizeCode } from '@/lib/invite-code';
import { MIN_TAP, color, radius, space } from '@/theme/tokens';

/**
 * Screen 2b. It is both the "No invitations yet" screen the launch table
 * sends a crewless person to, and the code entry that screen 2's "Enter a
 * code" pushes (S2-7). The only difference is the back button, which shows
 * when there is somewhere to go back to.
 */
export default function EnterCode() {
  const { refresh } = useFirstRun();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canGoBack = router.canGoBack();

  const onChange = useCallback((raw: string) => {
    // S2b-2: capitals, spaces and hyphens ignored, shown as two groups of four.
    setCode(normalizeCode(raw));
    setError(null);
  }, []);

  const onFind = useCallback(async () => {
    setBusy(true);
    setError(null);

    try {
      const result = await backend.openInvite(code);

      if (result.status === 'ok') {
        // S2b-4: the invitation is on the account, and screen 2 shows it first.
        await refresh();
        router.replace('/invitations');

        return;
      }

      if (result.status === 'already_member') {
        // S2-8: a crew they are already in opens screen 8 for that crew.
        router.replace(`/crew?crewId=${encodeURIComponent(result.crewId)}`);

        return;
      }

      // S2b-5 and S2b-6: the message shows under the field and the code
      // stays so it can be edited.
      setError(codeStatusMessage(result.status, result.inviterFirstName, result.crewName));
    } catch (caught) {
      // S2b-7: with no connection the code stays too.
      setError(failureKind(caught) === 'offline' ? MESSAGES.offline : MESSAGES.somethingWentWrong);
    } finally {
      setBusy(false);
    }
  }, [code, refresh]);

  return (
    <Screen
      footer={
        <PrimaryButton
          label="Find crew"
          onPress={() => void onFind()}
          // S2b-3: disabled until 8 characters are entered.
          disabled={!isCompleteCode(code)}
          busy={busy}
        />
      }>
      <KeyboardAvoidingView behavior="padding" style={styles.body}>
        {canGoBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => router.back()}
            hitSlop={8}
            style={styles.back}>
            <SymbolView
              name="chevron.left"
              size={18}
              weight="semibold"
              tintColor={color.label}
              fallback={<Text style={styles.backFallback}>‹</Text>}
            />
          </Pressable>
        ) : null}

        <Title
          title="No invitations yet"
          subtitle="Tap your invite link again, or enter its code."
        />

        <View style={styles.field}>
          <Field
            variant="code"
            value={displayCode(code)}
            onChangeText={onChange}
            placeholder="Invite code"
            autoFocus
            autoCapitalize="characters"
            // S2b-2: the keyboard does not autocorrect.
            autoCorrect={false}
            spellCheck={false}
            autoComplete="off"
            // One extra for the hyphen the display adds.
            maxLength={CODE_LENGTH + 1}
            returnKeyType="go"
            accessibilityLabel="Invite code"
            onSubmitEditing={() => {
              if (isCompleteCode(code) && !busy) void onFind();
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
  back: {
    width: MIN_TAP,
    height: MIN_TAP,
    borderRadius: radius.capsule,
    backgroundColor: color.cell,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.x2,
  },
  backFallback: {
    color: color.label,
    fontSize: 24,
    lineHeight: 26,
  },
  field: {
    marginTop: space.x8,
  },
});
