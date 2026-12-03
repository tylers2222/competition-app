import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SecondaryButton } from '@/components/Buttons';
import * as backend from '@/lib/backend';
import { MESSAGES } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { TEST_SIGN_IN } from '@/lib/test-sign-in';
import { GUTTER, MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * Screen 1. S1-1: the only screen a signed-out person can see.
 *
 * The photo is the frame's (Pexels 14623747), bundled rather than fetched so
 * the first screen of the app never waits on a network.
 */
export default function SignIn() {
  const insets = useSafeAreaInsets();
  const { refresh, status, signedIn } = useFirstRun();
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // QA round 3, R1: screen 1 is outside the guard, so a member who reached it
  // while the load could not tell (no connection) is sent on once a load says
  // they are signed in. Not while their own tap is running: that routes itself.
  useEffect(() => {
    if (!busy && status === 'ready' && signedIn) router.replace('/');
  }, [busy, status, signedIn]);

  useEffect(() => {
    void AppleAuthentication.isAvailableAsync().then(setAvailable).catch(() => setAvailable(false));
  }, []);

  const onPress = useCallback(async () => {
    setBusy(true);
    setError(null);

    try {
      const { cancelled } = await backend.signInWithApple();

      // S1-7: closing Apple's sheet returns here with no message.
      if (cancelled) return;

      await refresh();

      // S1-10 and SN-1: the launch table decides the next screen, including
      // screen N, and it is also what delivers a link tapped before signing
      // in (S2-3). So this goes back to the one route that reads it.
      router.replace('/');
    } catch {
      // S1-8: one message for no connection, an Apple error or a server error.
      setError(MESSAGES.signInFailed);
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  // Test builds only (docs/local-sign-in.md): the seeded local user, then the
  // same way on as Apple's, with the same one message on failure.
  const onTestPress = useCallback(async (email?: string) => {
    setBusy(true);
    setError(null);

    try {
      await backend.signInAsTestUser(email);
      await refresh();
      router.replace('/');
    } catch {
      setError(MESSAGES.signInFailed);
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  return (
    <View style={styles.root}>
      <Image
        source={require('../../assets/welcome.jpg')}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
      />

      {/* The frame fades the photo into the ground so the copy stays legible. */}
      <LinearGradient
        colors={['rgba(0,0,0,0.55)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.85)', color.ground]}
        locations={[0, 0.28, 0.62, 0.84]}
        style={StyleSheet.absoluteFill}
      />

      <View style={[styles.content, { paddingTop: insets.top + space.x2 }]}>
        <Text style={styles.wordmark}>Compete on Anything</Text>

        <View style={styles.bottom}>
          <Text style={styles.headline} accessibilityRole="header">
            Get better.{'\n'}Beat your crew.
          </Text>
          <Text style={styles.strap}>Sleep, training, food. One board.</Text>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          {available ? (
            <View style={styles.appleSlot}>
              <AppleAuthentication.AppleAuthenticationButton
                // S1-3: Apple's own button, white, labelled "Continue with Apple".
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                cornerRadius={BUTTON_HEIGHT / 2}
                style={[styles.appleButton, busy && styles.appleButtonBusy]}
                onPress={() => {
                  if (!busy) void onPress();
                }}
              />
              {/* X-6: Apple draws the button, so the wait is drawn over it. */}
              {busy ? (
                <View style={[StyleSheet.absoluteFill, styles.appleBusyOverlay]}>
                  <ActivityIndicator color={color.ground} />
                </View>
              ) : null}
            </View>
          ) : (
            <Text style={styles.error}>Sign in with Apple is not available on this device.</Text>
          )}

          {TEST_SIGN_IN ? (
            <SecondaryButton
              label={TEST_SIGN_IN.label}
              testID={TEST_SIGN_IN.testID}
              busy={busy}
              onPress={() => void onTestPress()}
            />
          ) : null}

          {TEST_SIGN_IN ? (
            <View style={styles.testPeople}>
              {TEST_SIGN_IN.people.map(person => (
                <Pressable
                  key={person.testID}
                  testID={person.testID}
                  accessibilityRole="button"
                  accessibilityLabel={person.label}
                  disabled={busy}
                  style={styles.testPerson}
                  onPress={() => void onTestPress(person.email)}>
                  <Text style={styles.testPersonLabel}>{person.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <View style={{ height: insets.bottom + space.x3 }} />
        </View>
      </View>
    </View>
  );
}

const BUTTON_HEIGHT = 52;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: color.ground,
  },
  content: {
    flex: 1,
    paddingHorizontal: GUTTER,
    justifyContent: 'space-between',
  },
  wordmark: {
    color: color.label,
    fontSize: text.subhead,
    fontWeight: '700',
  },
  bottom: {
    gap: space.x3,
  },
  headline: {
    color: color.label,
    // The frame's own size and weight, bigger than a question's title.
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: -0.8,
    lineHeight: 46,
  },
  testPeople: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  testPerson: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
  },
  testPersonLabel: {
    color: color.label2,
    fontSize: text.subhead,
  },
  strap: {
    // White at 80%, which the frame uses over the photo.
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: text.body,
    marginBottom: space.x2,
  },
  appleSlot: {
    height: BUTTON_HEIGHT,
  },
  appleButton: {
    // The native button draws nothing without an explicit size.
    width: '100%',
    height: BUTTON_HEIGHT,
  },
  appleBusyOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  appleButtonBusy: {
    // X-6: the button that started the wait cannot be tapped again.
    opacity: 0.6,
  },
  error: {
    color: color.label,
    fontSize: text.subhead,
  },
});
