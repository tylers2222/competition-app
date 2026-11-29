import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import type { SFSymbol } from 'expo-symbols';

import { color, radius, space, text } from '@/theme/tokens';

type Props = {
  label: string;
  /** Screen 6's cards carry a second line; screen 4's rows do not. */
  caption?: string;
  icon?: SFSymbol;
  selected: boolean;
  onPress: () => void;
};

/**
 * The big tappable answer on screens 4 and 6. S4-3: choosing gives a yellow
 * outline, a tinted fill and a tick, and tapping the other answer moves the
 * choice.
 *
 * X-9 asks that a chosen answer be read as selected, so these are radios to
 * VoiceOver rather than buttons that happen to look chosen.
 */
export function Choice({ label, caption, icon, selected, onPress }: Props) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={caption ? `${label}. ${caption}` : label}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        icon ? styles.rowWithIcon : null,
        selected ? styles.rowSelected : styles.rowPlain,
        pressed && styles.pressed,
      ]}>
      {icon ? (
        <View style={[styles.icon, selected && styles.iconSelected]}>
          <SymbolView
            name={icon}
            size={22}
            tintColor={selected ? color.onTint : color.label}
            fallback={<View />}
          />
        </View>
      ) : null}

      <View style={styles.labels}>
        <Text style={styles.label}>{label}</Text>
        {caption ? <Text style={styles.caption}>{caption}</Text> : null}
      </View>

      <View style={[styles.tick, selected ? styles.tickOn : styles.tickOff]}>
        {selected ? (
          <SymbolView
            name="checkmark"
            size={13}
            weight="bold"
            tintColor={color.onTint}
            fallback={<Text style={styles.tickFallback}>✓</Text>}
          />
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    // The frame's rows, and the taller row an icon sits in.
    minHeight: 72,
    paddingHorizontal: space.x4,
    paddingVertical: space.x3,
    borderRadius: radius.cell,
    borderWidth: 1.5,
  },
  rowWithIcon: {
    minHeight: 88,
  },
  rowPlain: {
    backgroundColor: color.cell,
    borderColor: 'transparent',
  },
  rowSelected: {
    // The tinted fill the frame draws: the one yellow at low opacity over
    // the cell, with the full yellow kept for the outline and the tick.
    backgroundColor: 'rgba(255, 214, 10, 0.12)',
    borderColor: color.tint,
  },
  pressed: {
    opacity: 0.8,
  },
  icon: {
    // The frame's 48 pt circle, which turns solid yellow when chosen.
    width: 48,
    height: 48,
    borderRadius: radius.capsule,
    backgroundColor: color.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSelected: {
    backgroundColor: color.tint,
  },
  labels: {
    flex: 1,
    gap: 2,
  },
  label: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  caption: {
    color: color.label2,
    fontSize: text.subhead,
  },
  tick: {
    width: 24,
    height: 24,
    borderRadius: radius.capsule,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickOn: {
    backgroundColor: color.tint,
  },
  tickOff: {
    borderWidth: 1.5,
    borderColor: color.separator,
  },
  tickFallback: {
    color: color.onTint,
    fontSize: 13,
    fontWeight: '700',
  },
});
