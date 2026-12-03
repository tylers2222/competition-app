import { StyleSheet, Text, View } from 'react-native';

import { color, radius, space, text } from '@/theme/tokens';

/**
 * The item screen's chart: one bar per day in the item's colour, the target
 * as a dashed line, and a faded bar for a day that missed it.
 *
 * N-2: a day with no data draws a short grey tick on the baseline, never a
 * bar of height zero. A zero-height bar and a bar of 0 look the same, and
 * the member did not sleep for no hours: the app does not know.
 *
 * N-5: with no target there is no dashed line and no faded bar, so an item
 * the member has no target for is plain numbers and nothing more.
 *
 * Plain Views, as in `RaceChart` and `DayChart`: bars are rectangles, and
 * react-native-svg is not a dependency (docs/stack-notes.md).
 */
export type Bar = {
  key: string;
  /** Null is a day with no data. */
  value: number | null;
  /** Null for a day with no data, and for an item with no target. */
  onTarget: boolean | null;
  /** Under the bar, on the 7-day chart: the weekday, then the value. */
  label?: string;
  caption?: string;
  /** Today, which the frame draws bold. */
  strong?: boolean;
};

/** Instead of a label per bar, which 30 bars have no room for. */
export type AxisLabel = { text: string; strong?: boolean };

type Props = {
  /** "Hours asleep", "Steps a day". */
  heading: string;
  /** "Target 7 h", or "No target yet". */
  trailing: string;
  tint: string;
  /** Oldest first. */
  bars: readonly Bar[];
  /** Where the dashed line goes, in the bars' own unit. Null draws none. */
  target: number | null;
  axis?: readonly AxisLabel[];
  /** One sentence for VoiceOver, which cannot read a row of rectangles. */
  description: string;
};

const PLOT = 140;

/** The grey tick a day with no data leaves on the baseline. */
const TICK = 3;

/** Past this many bars a label under each one has no room. */
const CROWDED = 10;

export function BarChart({ heading, trailing, tint, bars, target, axis, description }: Props) {
  const values = bars.flatMap(bar => (bar.value === null ? [] : [bar.value]));
  // Headroom above the tallest bar, so a day that beats the target does not
  // touch the top of the card.
  const ceiling = Math.max(1, ...values, target ?? 0) * 1.15;
  const crowded = bars.length > CROWDED;

  const targetTop = target === null ? null : PLOT - (target / ceiling) * PLOT;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.heading}>{heading}</Text>
        <Text style={styles.trailing}>{trailing}</Text>
      </View>

      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={description}
        style={styles.plot}>
        {targetTop === null ? null : (
          <View style={[styles.targetLine, { top: targetTop }]}>
            {Array.from({ length: 30 }, (_, index) => (
              <View key={index} style={styles.dash} />
            ))}
          </View>
        )}

        <View style={[styles.bars, crowded ? styles.barsCrowded : styles.barsRoomy]}>
          {bars.map(bar => (
            <View key={bar.key} style={styles.slot}>
              {bar.value === null ? (
                <View style={styles.tick} />
              ) : (
                <View
                  style={[
                    styles.bar,
                    {
                      height: Math.max(2, (bar.value / ceiling) * PLOT),
                      backgroundColor: tint,
                      // A day that missed the target is faded. With no
                      // target there is nothing to miss, so nothing fades.
                      opacity: bar.onTarget === false ? 0.4 : 1,
                    },
                  ]}
                />
              )}
            </View>
          ))}
        </View>
      </View>

      {axis ? (
        <View style={styles.axis}>
          {axis.map(entry => (
            <Text key={entry.text} style={[styles.caption, entry.strong && styles.strong]}>
              {entry.text}
            </Text>
          ))}
        </View>
      ) : (
        <View style={[styles.legend, crowded ? styles.barsCrowded : styles.barsRoomy]}>
          {bars.map(bar => (
            <View key={bar.key} style={styles.slot}>
              <Text style={[styles.caption, bar.strong && styles.strong]} numberOfLines={1}>
                {bar.label ?? ''}
              </Text>
              <Text style={[styles.caption, bar.strong && styles.strong]} numberOfLines={1}>
                {bar.caption ?? ''}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.cell,
    borderRadius: radius.cell,
    padding: space.x4,
    gap: space.x3,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.x3,
  },
  heading: {
    color: color.label,
    fontSize: text.subhead,
    fontWeight: '700',
  },
  trailing: {
    color: color.label2,
    fontSize: text.subhead,
  },
  plot: {
    height: PLOT,
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: PLOT,
  },
  barsRoomy: {
    gap: space.x2,
  },
  barsCrowded: {
    gap: 2,
  },
  slot: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  bar: {
    width: '76%',
    borderTopLeftRadius: radius.sm,
    borderTopRightRadius: radius.sm,
  },
  tick: {
    width: '76%',
    height: TICK,
    borderRadius: TICK,
    backgroundColor: color.separator,
  },
  targetLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dash: {
    width: 4,
    height: 1,
    backgroundColor: color.label2,
  },
  legend: {
    flexDirection: 'row',
  },
  axis: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  caption: {
    color: color.label2,
    fontSize: text.caption,
  },
  strong: {
    color: color.label,
    fontWeight: '700',
  },
});
