import { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as backend from '@/lib/backend';
import { MESSAGES } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { readPendingInviteCode } from '@/lib/store';
import { GUTTER, color, space, text } from '@/theme/tokens';

/**
 * Screen 1. S1-1: the only screen a signed-out person can see.
 *
 * The photo is the frame's (Pexels 14623747), bundled rather than fetched so
 * the first screen of the app never waits on a network.
 */
export default function SignIn() {
  const insets = useSafeAreaInsets();
  const { refresh } = useFirstRun();
  const [busy, setBusy] = useState(false);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

      // S2-3: a link tapped before signing in is delivered now, so the
      // person lands on the invitation they came for.
      const pendingCode = readPendingInviteCode();

      if (pendingCode) {
        router.replace(`/join/${pendingCode}`);

        return;
      }

      // S1-10: the launch table decides the next screen, so this goes back
      // to the one route that reads it rather than guessing here.
      router.replace('/');
    } catch {
      // S1-8: one message for no connection, an Apple error or a server error.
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
          ) : (
            <Text style={styles.error}>Sign in with Apple is not available on this device.</Text>
          )}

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
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.8,
    lineHeight: 40,
  },
  strap: {
    color: color.label2,
    fontSize: text.body,
    marginBottom: space.x2,
  },
  appleButton: {
    // The native button draws nothing without an explicit size.
    width: '100%',
    height: BUTTON_HEIGHT,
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
