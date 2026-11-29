import { useEffect, useRef } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import * as backend from '@/lib/backend';
import { MESSAGES, deadInviteMessage, failureKind } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { normalizeCode } from '@/lib/invite-code';
import { clearPendingInviteCode, writePendingInviteCode } from '@/lib/store';
import { color } from '@/theme/tokens';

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
  const { ready, signedIn, refresh } = useFirstRun();
  // A second run would open the invite twice; the route can re-render while
  // the first call is still out.
  const handled = useRef(false);

  useEffect(() => {
    if (!ready || handled.current) return;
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
      // One delivery, whatever happens next: the launch route sends a kept
      // code here, so leaving it behind on a failure would send it here
      // again, and again. A link that failed is tapped again.
      clearPendingInviteCode();

      try {
        const result = await backend.openInvite(normalized);

        if (result.status === 'already_member') {
          // S2-8 and L-3.
          router.replace(`/crew?crewId=${encodeURIComponent(result.crewId)}`);

          return;
        }

        await refresh();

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
  }, [code, ready, refresh, signedIn]);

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
