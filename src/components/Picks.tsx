import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

/**
 * The frame's two small pickers: a row of capsule chips ("What was it?" on
 * J1.4, "What" on J3.1) and the iOS segmented control ("How should it
 * score?" on J1.4, "For" on J3.1).
 *
 * X-9 asks that a chosen answer be read as selected, so both are radios to
 * VoiceOver rather than buttons that happen to look chosen.
 */
type PickProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
};

export function Chip({ label, selected, onPress }: PickProps) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipOn : styles.chipOff,
        pressed && styles.pressed,
      ]}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

/** The row the chips sit in, which wraps onto a second line. */
export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={styles.chips}>{children}</View>;
}

export function Segment({ label, selected, onPress }: PickProps) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.segment,
        selected && styles.segmentOn,
        pressed && styles.pressed,
      ]}>
      <Text style={[styles.segmentText, selected && styles.segmentTextOn]}>{label}</Text>
    </Pressable>
  );
}

/** The track the segments sit in. */
export function SegmentedRow({ children }: { children: ReactNode }) {
  return <View style={styles.segmented}>{children}</View>;
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.x2,
  },
  chip: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
    paddingHorizontal: space.x4,
    borderRadius: radius.capsule,
  },
  chipOn: {
    backgroundColor: color.tint,
  },
  chipOff: {
    backgroundColor: color.cell,
  },
  chipText: {
    color: color.label,
    fontSize: text.subhead,
    fontWeight: '600',
  },
  chipTextOn: {
    color: color.onTint,
  },
  segmented: {
    flexDirection: 'row',
    gap: space.x1,
    backgroundColor: color.cell,
    borderRadius: radius.md,
    padding: 3,
  },
  segment: {
    flex: 1,
    minHeight: MIN_TAP,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
  },
  segmentOn: {
    backgroundColor: color.raised,
  },
  segmentText: {
    color: color.label2,
    fontSize: text.subhead,
    fontWeight: '600',
  },
  segmentTextOn: {
    color: color.label,
  },
  pressed: {
    opacity: 0.7,
  },
});
