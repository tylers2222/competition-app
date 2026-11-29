import { useCallback, useMemo, useRef } from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
  type StyleProp,
  Text,
  View,
  type ViewStyle,
  useWindowDimensions,
} from 'react-native';
import * as Haptics from 'expo-haptics';

import { color, radius, space, text } from '@/theme/tokens';

/** One whole unit of the scale. */
const UNIT_PX = 100;
const TICKS_PER_UNIT = 10;
const TICK_PX = UNIT_PX / TICKS_PER_UNIT;
const STEP = 0.1;

/** Android's haptic waveforms run 43 to 60 ms, so ticks closer than this merge. */
const HAPTIC_INTERVAL_MS = 55;

type Props = {
  /** The value in the unit on screen. */
  value: number;
  min: number;
  max: number;
  unit: string;
  onChange: (value: number) => void;
};

/**
 * The weight ruler. Design round 4 left this as a custom control, because
 * neither Expo UI nor React Native ships a ruler (see eng-notes.md).
 *
 * It is a horizontal list that snaps every 0.1, with a fixed pointer in the
 * middle, so the value is whatever is under the pointer. Built on a list
 * rather than a plain scroll view because the kilogram scale is 2,200 steps
 * wide and drawing every tick at once would put thousands of views on the
 * screen; the list keeps only the visible units mounted.
 *
 * X-9: VoiceOver reads it as an adjustable control and a swipe up or down
 * moves it one step and reads the new value out.
 */
export function Ruler({ value, min, max, unit, onChange }: Props) {
  const { width } = useWindowDimensions();
  const sidePadding = width / 2;

  const firstUnit = Math.floor(min);
  const lastUnit = Math.ceil(max);

  const units = useMemo(
    () => Array.from({ length: lastUnit - firstUnit + 1 }, (_, index) => firstUnit + index),
    [firstUnit, lastUnit],
  );

  const listRef = useRef<FlatList<number>>(null);
  const lastHapticAt = useRef(0);
  const lastValue = useRef(value);

  /**
   * Set once, on mount. A scroll offset fed back from the value fights the
   * finger: it reads the offset, derives a value, and pushes the offset back
   * mid-drag. Screen 5 remounts this on a unit change, which is the only
   * other moment the position comes from the value.
   */
  const initialOffset = useRef({ x: (value - firstUnit) * UNIT_PX, y: 0 }).current;

  const clamp = useCallback(
    (next: number) => Math.min(max, Math.max(min, Math.round(next * 10) / 10)),
    [min, max],
  );

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offset = event.nativeEvent.contentOffset.x;
      const next = clamp(firstUnit + offset / UNIT_PX);

      if (next === lastValue.current) return;
      lastValue.current = next;

      // Fire on a change of value, never on movement: a drag reports far
      // more often than the Taptic Engine can answer, and the ticks turn to
      // mush. The ruler never depends on the haptic landing.
      const now = Date.now();

      if (now - lastHapticAt.current >= HAPTIC_INTERVAL_MS) {
        lastHapticAt.current = now;
        void Haptics.selectionAsync().catch(() => {});
      }

      onChange(next);
    },
    [clamp, firstUnit, onChange],
  );

  /**
   * S5-3: the value stops at each end of the range, and the scale is built
   * in whole units, so the last block leaves up to a unit of travel past the
   * last value. The scroll is pulled back to the value when it settles, so
   * the pointer cannot sit where the number is not. A slow drag let go with
   * no momentum fires no momentum event, so the end of a drag settles too.
   */
  const settle = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const raw = firstUnit + event.nativeEvent.contentOffset.x / UNIT_PX;

      if (raw >= min && raw <= max) return;

      listRef.current?.scrollToOffset({
        offset: (clamp(raw) - firstUnit) * UNIT_PX,
        animated: true,
      });
    },
    [clamp, firstUnit, max, min],
  );

  /** X-9: VoiceOver's swipe up and down, which has to move the ruler too. */
  const nudge = useCallback(
    (direction: 1 | -1) => {
      const next = clamp(value + direction * STEP);
      lastValue.current = next;
      listRef.current?.scrollToOffset({ offset: (next - firstUnit) * UNIT_PX, animated: true });
      onChange(next);
    },
    [clamp, firstUnit, onChange, value],
  );

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Weight"
      accessibilityValue={{ text: `${value.toFixed(1)} ${unit}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={event => {
        if (event.nativeEvent.actionName === 'increment') nudge(1);

        if (event.nativeEvent.actionName === 'decrement') nudge(-1);
      }}
      style={styles.root}>
      <FlatList
        ref={listRef}
        data={units}
        horizontal
        keyExtractor={item => String(item)}
        renderItem={({ item }) => <UnitBlock label={item} />}
        getItemLayout={(_, index) => ({
          length: UNIT_PX,
          offset: UNIT_PX * index,
          index,
        })}
        contentOffset={initialOffset}
        contentContainerStyle={{ paddingHorizontal: sidePadding }}
        snapToInterval={TICK_PX}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        onScrollEndDrag={settle}
        onMomentumScrollEnd={settle}
        scrollEventThrottle={16}
        // The control is read as one adjustable element, so the list itself
        // must not also be a VoiceOver stop.
        importantForAccessibility="no-hide-descendants"
      />

      <View pointerEvents="none" style={styles.pointer} />
    </View>
  );
}

function UnitBlock({ label }: { label: number }) {
  return (
    <View style={styles.unit}>
      <View style={styles.ticks}>
        {Array.from({ length: TICKS_PER_UNIT }, (_, index) => (
          <View key={index} style={[styles.tick, tickStyle(index)]} />
        ))}
      </View>
      <Text style={styles.unitLabel}>{label}</Text>
    </View>
  );
}

const RULER_HEIGHT = 44;

const styles = StyleSheet.create({
  root: {
    height: RULER_HEIGHT + 24,
    justifyContent: 'flex-start',
  },
  unit: {
    width: UNIT_PX,
  },
  ticks: {
    flexDirection: 'row',
    height: RULER_HEIGHT,
    alignItems: 'flex-start',
  },
  tick: {
    width: TICK_PX,
    borderLeftWidth: 1,
  },
  tickMajor: {
    height: RULER_HEIGHT,
    borderLeftColor: color.label,
  },
  tickMid: {
    height: RULER_HEIGHT * 0.7,
    borderLeftColor: color.separator,
  },
  tickMinor: {
    height: RULER_HEIGHT * 0.45,
    borderLeftColor: color.separator,
  },
  unitLabel: {
    color: color.label2,
    fontSize: text.footnote,
    marginTop: space.x1,
    // The label belongs under its own major tick, which sits on the block's
    // left edge, so it is shifted half its own box to centre on it.
    marginLeft: -UNIT_PX / 2,
    width: UNIT_PX,
    textAlign: 'center',
  },
  pointer: {
    position: 'absolute',
    left: '50%',
    top: 0,
    width: 3,
    height: RULER_HEIGHT + 6,
    marginLeft: -1.5,
    borderRadius: radius.capsule,
    backgroundColor: color.tint,
  },
});

/** The frame draws a tall tick on each whole unit and a middle one at .5. */
function tickStyle(index: number): StyleProp<ViewStyle> {
  if (index === 0) return styles.tickMajor;

  return index === TICKS_PER_UNIT / 2 ? styles.tickMid : styles.tickMinor;
}
