import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { BUTTON_HEIGHT, MIN_TAP, color, radius, space, text } from '@/theme/tokens';

type PrimaryProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** X-6: while the app waits for the server the button spins and cannot be tapped. */
  busy?: boolean;
  /** For a Maestro flow to find the button. */
  testID?: string;
};

/**
 * The frame's yellow capsule.
 *
 * Drawn here rather than with @expo/ui's Button. Expo UI can make a capsule
 * (`buttonStyle('borderedProminent')` with `buttonBorderShape('capsule')`),
 * but it renders Apple's own metrics and picks its own label colour from the
 * tint, and the frame fixes a 52 pt full-width capsule in one exact yellow
 * with a black label. X-2 makes that yellow load-bearing, so the exact
 * control wins over the native one. See eng-notes.md.
 */
export function PrimaryButton({ label, onPress, disabled, busy, testID }: PrimaryProps) {
  const inactive = disabled || busy;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(inactive), busy: Boolean(busy) }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primary,
        inactive && styles.primaryInactive,
        pressed && !inactive && styles.pressed,
      ]}>
      {busy ? (
        <ActivityIndicator color={color.onTint} />
      ) : (
        <Text style={styles.primaryLabel}>{label}</Text>
      )}
    </Pressable>
  );
}

/**
 * The frame's grey capsule: "Ask to see Jonas's data" (J2.1) and "Challenge
 * a night" (J3.3). Same metrics as the yellow one, so the two stack without
 * a jump, and white on grey rather than the one yellow (X-2).
 */
export function SecondaryButton({ label, onPress, disabled, busy, testID }: PrimaryProps) {
  const inactive = disabled || busy;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(inactive), busy: Boolean(busy) }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.secondary,
        inactive && styles.primaryInactive,
        pressed && !inactive && styles.pressed,
      ]}>
      {busy ? (
        <ActivityIndicator color={color.label} />
      ) : (
        <Text style={styles.secondaryLabel}>{label}</Text>
      )}
    </Pressable>
  );
}

type TextProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** X-6: the text button that started the wait spins where its label was. */
  busy?: boolean;
  tone?: 'tint' | 'muted';
  /** For a Maestro flow to find the button. */
  testID?: string;
};

/** The frame's "Decline", "Enter a code", "Choose a photo", "Not now". */
export function TextButton({ label, onPress, disabled, busy, tone = 'tint', testID }: TextProps) {
  const inactive = disabled || busy;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(inactive), busy: Boolean(busy) }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [styles.text, pressed && !inactive && styles.pressed]}>
      {busy ? (
        <ActivityIndicator color={tone === 'muted' ? color.label2 : color.tint} />
      ) : (
        <Text
          style={[
            styles.textLabel,
            tone === 'muted' && styles.textLabelMuted,
            inactive && styles.textLabelDisabled,
          ]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  primary: {
    height: BUTTON_HEIGHT,
    borderRadius: radius.capsule,
    backgroundColor: color.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryInactive: {
    // Dimmed rather than greyed, so the button stays recognisably the one
    // yellow control on the screen while it is not yet usable.
    opacity: 0.35,
  },
  primaryLabel: {
    color: color.onTint,
    fontSize: text.body,
    fontWeight: '600',
  },
  secondary: {
    height: BUTTON_HEIGHT,
    borderRadius: radius.capsule,
    backgroundColor: color.cell,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryLabel: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.7,
  },
  text: {
    minHeight: MIN_TAP,
    paddingHorizontal: space.x4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textLabel: {
    color: color.tint,
    fontSize: text.body,
    fontWeight: '600',
  },
  textLabelMuted: {
    color: color.label2,
    fontWeight: '400',
  },
  textLabelDisabled: {
    opacity: 0.4,
  },
});
