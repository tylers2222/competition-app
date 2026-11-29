import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { Screen } from '@/components/Screen';
import { color, space, text } from '@/theme/tokens';

/**
 * A link that does not match a route. In this build that is a malformed
 * invite link: `/join` with no code, or a typo in one shared from a chat.
 * It is a plausible first impression of the app, so it says what to do
 * rather than showing a developer's not-found page.
 */
export default function NotFound() {
  return (
    <Screen footer={<PrimaryButton label="Enter a code" onPress={() => router.replace('/')} />}>
      <View style={styles.middle}>
        <Text style={styles.title} accessibilityRole="header">
          That link didn&apos;t work
        </Text>
        <Text style={styles.line}>Ask for a new link, or enter the invite code instead.</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: {
    flex: 1,
    justifyContent: 'center',
    gap: space.x2,
  },
  title: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  line: {
    color: color.label2,
    fontSize: text.body,
  },
});
