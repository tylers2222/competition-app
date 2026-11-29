import { useEffect } from 'react';
import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Offline } from '@/components/Offline';
import { useFirstRun } from '@/lib/first-run-state';
import { hrefFor } from '@/lib/model';
import { readPendingInviteCode } from '@/lib/store';
import { color } from '@/theme/tokens';

/**
 * Whether this run of the app has already handed a kept invite code to
 * `/join/{code}`. S2-3 keeps the code until the call that opens it answers,
 * and that call can fail, so without this the failure would come back here
 * and be handed over again, alerting in a circle. One try a run, and the
 * next launch tries again.
 */
let delivered = false;

/**
 * The launch table of SPEC section 3, applied. This route holds no UI of its
 * own: it waits for the first load and then sends the person to the screen
 * the table names (S1-10, X-5). Until a load works it shows the wait, or
 * "No connection. Try again." when the loads so far have failed (SN-1).
 */
export default function Index() {
  const { ready, status, destination } = useFirstRun();

  // S2-3 with SN-1: the table answers screen 1 and screen N before any
  // invitation, so a code kept from a link tapped before signing in waits
  // until the account has a name, and is delivered here after that.
  const waitingOnAccount = destination.screen === 'sign-in' || destination.screen === 'name';

  const pendingCode =
    ready && !delivered && !waitingOnAccount ? readPendingInviteCode() : null;

  useEffect(() => {
    if (pendingCode) delivered = true;
  }, [pendingCode]);

  if (status === 'offline') return <Offline />;

  if (!ready) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={color.label2} />
      </View>
    );
  }

  if (pendingCode) {
    return <Redirect href={`/join/${pendingCode}`} />;
  }

  return <Redirect href={hrefFor(destination)} />;
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    backgroundColor: color.ground,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
