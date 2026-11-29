import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, router, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FirstRunProvider, useFirstRun } from '@/lib/first-run-state';
import { allowsRoute, hrefFor, routeFromPath } from '@/lib/model';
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
        <Guard>
          <Stack
            screenOptions={{
              headerShown: false,
              gestureEnabled: false,
              contentStyle: { backgroundColor: color.ground },
              animation: 'slide_from_right',
            }}
          />
        </Guard>
      </FirstRunProvider>
    </SafeAreaProvider>
  );
}

/**
 * S1-1: the one gate on every route. The app registers the scheme
 * `competeonanything`, so a link can open any screen directly, and the
 * launch table on its own cannot stop that: it only says where a launch
 * starts. This asks the same table whether the screen now showing is one
 * this person's state allows, and sends them where it says if not.
 *
 * Screen 1 and the invite link are never gated. The link has to be read
 * before anything can route on it (S2-3), and screen 1 is what changes the
 * state everything else is judged against.
 */
function Guard({ children }: { children: ReactNode }) {
  const { ready, destination } = useFirstRun();
  const route = routeFromPath(usePathname());
  const blocked = ready && !allowsRoute(destination, route);

  useEffect(() => {
    if (!blocked) return;

    router.replace(hrefFor(destination));
  }, [blocked, destination]);

  return (
    <>
      {children}
      {/* The navigator has to stay mounted for that replace to run, so a
          screen this person may not see is covered, not unmounted. */}
      {blocked ? <View style={[StyleSheet.absoluteFill, styles.cover]} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  cover: {
    backgroundColor: color.ground,
  },
});
