import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { PrimaryButton, SecondaryButton } from '@/components/Buttons';
import { Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import { SETUP_IDS } from '@/lib/test-ids';
import { space } from '@/theme/tokens';

/**
 * Frame screen 5, "No crew yet": where a person with no invitation lands
 * after sign-in. It replaces screen 2b as that landing, so the launch table
 * answers `no-crew` and `/enter-code` becomes one of two ways on rather than
 * the only one.
 *
 * No back button: it is a launch destination, so there is nothing behind it.
 */
export default function NoCrew() {
  return (
    <Screen
      footer={
        <View style={styles.actions}>
          <PrimaryButton
            label="Start a crew"
            testID={SETUP_IDS.startACrew}
            onPress={() => router.push('/name-crew')}
          />
          <SecondaryButton
            label="Enter a code"
            testID={SETUP_IDS.enterACode}
            onPress={() => router.push('/enter-code')}
          />
        </View>
      }>
      <Title
        title="No crew yet"
        subtitle="Start one and invite your friends, or join theirs with a code."
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: {
    gap: space.x2,
  },
});
