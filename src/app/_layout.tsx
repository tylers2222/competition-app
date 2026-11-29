import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FirstRunProvider } from '@/lib/first-run-state';
import { color } from '@/theme/tokens';

/**
 * X-1: every screen is dark whatever the phone is set to, and the status bar
 * text is light. `userInterfaceStyle: "dark"` in app.json settles it for the
 * system; this settles it for the navigator and the bar.
 *
 * X-4: screens 1, 2, P, 7 and 8 have no back button and no swipe back, so
 * gestures are off by default and only the four question screens turn them
 * on. A default of "off" means a screen added later cannot grow a way back
 * by accident.
 */
export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <FirstRunProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            gestureEnabled: false,
            contentStyle: { backgroundColor: color.ground },
            animation: 'slide_from_right',
          }}
        />
      </FirstRunProvider>
    </SafeAreaProvider>
  );
}
