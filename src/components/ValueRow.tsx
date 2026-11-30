import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';

import { MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * X-13: the canvas's `IosValueRow`. A line of text with a value on the
 * right: the parts of a score ("8 h 10 of 8 h", 8), the steps on
 * Multipliers ("2 days in a row", ×1.25), and the bold total that closes a
 * "Why" group.
 *
 * With `chevron` it is also the settings row of J4.4 and the debt row of
 * J4.1: label, value, and the chevron that says it opens something.
 */
type Props = {
  label: string;
  value: string;
  /** The last row of a "Why" group is bold on both sides. */
  strong?: boolean;
  /** Draws the chevron that says this row opens a screen. */
  chevron?: boolean;
  onPress?: () => void;
};

export function ValueRow({ label, value, strong, chevron, onPress }: Props) {
  const body = (
    <>
      <Text style={[styles.label, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.value, strong && styles.strong]}>{value}</Text>
      {chevron ? (
        <SymbolView
          name="chevron.right"
          size={14}
          weight="semibold"
          tintColor={color.label2}
          fallback={<Text style={styles.chevronFallback}>›</Text>}
        />
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View accessible accessibilityLabel={`${label}, ${value}`} style={styles.row}>
        {body}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.x3,
    minHeight: MIN_TAP + 4,
    paddingHorizontal: space.x4,
    paddingVertical: space.x2,
  },
  pressed: {
    opacity: 0.6,
  },
  label: {
    flex: 1,
    color: color.label,
    fontSize: text.body,
  },
  value: {
    color: color.label2,
    fontSize: text.body,
  },
  strong: {
    color: color.label,
    fontWeight: '700',
  },
  chevronFallback: {
    color: color.label2,
    fontSize: text.body,
  },
});
