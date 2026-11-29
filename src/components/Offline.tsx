import { StyleSheet, Text, View } from 'react-native';

import { MESSAGES } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { GUTTER, color, text } from '@/theme/tokens';

import { TextButton } from './Buttons';

/**
 * SN-1, X-5: what shows while every load so far has failed. The app knows
 * nothing about this person yet, so it routes nowhere and offers the load
 * again. A retry shows the wait again, and a load that works routes.
 */
export function Offline() {
  const { retry } = useFirstRun();

  return (
    <View style={styles.root}>
      <Text style={styles.message} accessibilityRole="alert">
        {MESSAGES.offline}
      </Text>
      <TextButton label="Try again" onPress={retry} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: color.ground,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: GUTTER,
  },
  message: {
    color: color.label,
    fontSize: text.subhead,
    textAlign: 'center',
  },
});
