import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GUTTER, color, space } from '@/theme/tokens';

type Props = {
  children: ReactNode;
  /** X-3: the main button sits at the bottom, in the same place on every screen. */
  footer?: ReactNode;
};

/**
 * The frame's page: black ground, a gutter down both sides, and a footer
 * pinned above the home indicator so the main button lands in one place.
 */
export function Screen({ children, footer }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.body}>{children}</View>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + space.x3 }]}>
          {footer}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: color.ground,
  },
  body: {
    flex: 1,
    paddingHorizontal: GUTTER,
  },
  footer: {
    paddingHorizontal: GUTTER,
    paddingTop: space.x3,
  },
});
