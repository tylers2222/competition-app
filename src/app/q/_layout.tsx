import { Stack } from 'expo-router';

import { color } from '@/theme/tokens';

/**
 * X-4: screens 3 to 6 are the only ones with a back button and the swipe
 * back, so the gesture is turned on here rather than for the whole app.
 */
export default function QuestionsLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        gestureEnabled: true,
        contentStyle: { backgroundColor: color.ground },
      }}
    />
  );
}
