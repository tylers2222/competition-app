import { Pressable, StyleSheet, Text, View } from 'react-native';

import { color, space, text } from '@/theme/tokens';

/**
 * X-13: the canvas's `IosValueRow`. A line of text with a value on the
 * right: the parts of a score ("8 h 10 of 8 h", 8), the steps on
 * Multipliers ("2 days in a row", ×1.25), and the bold total that closes a
 * "Why" group.
 */
type Props = {
  label: string;
  value: string;
  /** The last row of a "Why" group is bold on both sides. */
  strong?: boolean;
  onPress?: () => void;
};

export function ValueRow({ label, value, strong, onPress }: Props) {
  const body = (
    <>
      <Text style={[styles.label, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.value, strong && styles.strong]}>{value}</Text>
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
    minHeight: 48,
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
});
