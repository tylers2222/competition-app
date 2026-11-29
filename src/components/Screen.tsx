import type { ReactNode } from 'react';
import { KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GUTTER, color, space } from '@/theme/tokens';

type Props = {
  children: ReactNode;
  /** X-3: the main button sits at the bottom, in the same place on every screen. */
  footer?: ReactNode;
  /**
   * S2b-1, S2b-3 and SN-2: the two screens with a field and `autoFocus` open
   * with the keyboard up, so the body AND the footer move above it. The
   * footer is part of this component, so the avoidance has to live here too:
   * a KeyboardAvoidingView inside the body cannot move a sibling.
   */
  avoidKeyboard?: boolean;
};

/**
 * The frame's page: black ground, a gutter down both sides, and a footer
 * pinned above the home indicator so the main button lands in one place.
 */
export function Screen({ children, footer, avoidKeyboard }: Props) {
  const insets = useSafeAreaInsets();

  const content = (
    <>
      <View style={styles.body}>{children}</View>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + space.x3 }]}>
          {footer}
        </View>
      ) : null}
    </>
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      {avoidKeyboard ? (
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          {content}
        </KeyboardAvoidingView>
      ) : (
        content
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: color.ground,
  },
  fill: {
    flex: 1,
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
