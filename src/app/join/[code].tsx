import { useEffect, useRef } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import * as backend from '@/lib/backend';
import { MESSAGES, deadInviteMessage, failureKind, saveFailureMessage } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { hrefFor } from '@/lib/model';
import { normalizeCode } from '@/lib/invite-code';
import { clearPendingInviteCode, writePendingInviteCode } from '@/lib/store';
import { color } from '@/theme/tokens';

/**
 * The invitation is on the account by now, but the app's last good load is
 * from before it. Falling through to the launch table after a failed load
 * would read that older answer and say "No invitations yet", so this says
 * what failed and loads again.
 */
async function loadUntilItWorks(refresh: () => Promise<void>): Promise<void> {
  try {
    await refresh();
  } catch (caught) {
    await new Promise<void>(resolve => {
      Alert.alert(saveFailureMessage(failureKind(caught)), undefined, [
        { text: 'Try again', onPress: () => resolve() },
      ]);
    });
    await loadUntilItWorks(refresh);
  }
}

/**
 * The invite link, `/join/{code}`, as a universal link or the app's own
 * scheme. SPEC: "the link carries the invite".
 *
 * This route sits outside every guard on purpose. Putting a first-run guard
 * in front of it would redirect a brand new person away from the invite
 * before anything had read the code, which is the one thing the link exists
 * to deliver.
 */
export default function Join() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const { ready, status, signedIn, refresh } = useFirstRun();
  // A second run would open the invite twice; the route can re-render while
  // the first call is still out.
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;

    // SN-1: with no connection the link cannot be read against an account.
    // The code is kept, and the launch route says "No connection. Try again."
    // and hands the code back here once a load works (S2-3).
    if (status === 'offline') {
      handled.current = true;

      const kept = normalizeCode(code ?? '');

      if (kept) writePendingInviteCode(kept);
      router.replace('/');

      return;
    }

    if (!ready) return;
    handled.current = true;

    const normalized = normalizeCode(code ?? '');

    if (!normalized) {
      router.replace('/');

      return;
    }

    // S2-3: a link opened before signing in shows screen 1, and the code is
    // kept on the phone until sign-in finishes.
    if (!signedIn) {
      writePendingInviteCode(normalized);
      router.replace('/sign-in');

      return;
    }

    const open = async () => {
      try {
        const result = await backend.openInvite(normalized);

        // The code is delivered: whatever the status says, this account has
        // now been told about it. A call that never answered leaves it on
        // the phone, so the next launch tries again.
        clearPendingInviteCode();

        if (result.status === 'already_member') {
          // H-2 replaces first-run L-3: the link of a crew you are in opens
          // its Home, not the "You're in" screen you have already seen.
          router.replace(hrefFor({ screen: 'home', crewId: result.crewId }));

          return;
        }

        await loadUntilItWorks(refresh);

        if (result.status === 'ok') {
          // S2-2: screen 2, with that invitation first, which is the order
          // the database returns.
          router.replace('/invitations');

          return;
        }

        // From a link, a dead or unknown code is an alert over screen 2 or
        // 2b rather than a message under a field there is none of.
        Alert.alert(
          result.status === 'not_found'
            ? MESSAGES.unknownCode
            : deadInviteMessage(result.inviterFirstName),
        );
        router.replace('/');
      } catch (caught) {
        Alert.alert(
          failureKind(caught) === 'offline' ? MESSAGES.offline : MESSAGES.somethingWentWrong,
        );
        router.replace('/');
      }
    };

    void open();
  }, [code, ready, refresh, signedIn, status]);

  return (
    <View style={styles.root}>
      <ActivityIndicator color={color.label2} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: color.ground,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
