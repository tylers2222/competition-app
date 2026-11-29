import { Redirect } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useFirstRun } from '@/lib/first-run-state';
import { hrefFor } from '@/lib/model';
import { readPendingInviteCode } from '@/lib/store';
import { color } from '@/theme/tokens';

/**
 * The launch table of SPEC section 3, applied. This route holds no UI of its
 * own: it waits for the first load and then sends the person to the screen
 * the table names (S1-10, X-5).
 */
export default function Index() {
  const { ready, destination } = useFirstRun();

  if (!ready) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={color.label2} />
      </View>
    );
  }

  // S2-3 with SN-1: a link tapped before signing in is delivered here, once
  // the person is signed in and has a name, so screen N still comes before
  // the invitation. `/join/{code}` consumes the code and comes back.
  const pendingCode = readPendingInviteCode();
  const waitingOnAccount = destination.screen === 'sign-in' || destination.screen === 'name';

  if (pendingCode && !waitingOnAccount) {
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
