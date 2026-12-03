import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

/**
 * The frame's two-way switch above the item chart: "7 days" / "30 days".
 *
 * Drawn here rather than with @expo/ui's picker, for the reason
 * `Buttons.tsx` gives about the yellow capsule: the frame fixes the colours
 * and the metrics, and a native control picks its own.
 *
 * X-9: a chosen option is read as selected, so these are radios to VoiceOver
 * rather than buttons that happen to look chosen.
 */
type Props<T extends string | number> = {
  options: readonly T[];
  selected: T;
  label: (option: T) => string;
  onSelect: (option: T) => void;
};

export function Segmented<T extends string | number>({
  options,
  selected,
  label,
  onSelect,
}: Props<T>) {
  return (
    <View accessibilityRole="radiogroup" style={styles.track}>
      {options.map(option => {
        const on = option === selected;

        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityLabel={label(option)}
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(option)}
            style={({ pressed }) => [
              styles.option,
              on && styles.optionOn,
              pressed && !on && styles.pressed,
            ]}>
            <Text style={[styles.label, on && styles.labelOn]}>{label(option)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: color.cell,
    borderRadius: radius.capsule,
    padding: space.x1,
  },
  option: {
    flex: 1,
    minHeight: MIN_TAP - space.x2,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionOn: {
    backgroundColor: color.raised,
  },
  pressed: {
    opacity: 0.6,
  },
  label: {
    color: color.label2,
    fontSize: text.subhead,
    fontWeight: '600',
  },
  labelOn: {
    color: color.label,
    fontWeight: '700',
  },
});
