import { StyleSheet, Text, View } from 'react-native';

import { chartValueText, multiplierText, targetText, valueText, weekdayShort } from '@/lib/copy';
import type { DetailDay, ItemKey, Target } from '@/lib/scoring';
import { color, radius, space, text } from '@/theme/tokens';

/**
 * I-2: the item's own values for up to the last five days of this game, the
 * target as a dashed line, and the multiplier each day earned underneath.
 * Only the owner sees it (I-4), which is why it lives on Item detail alone.
 *
 * A day with no data has no bar (I-5): X-15 says missing data is words, and
 * a zero-height bar would read as a zero.
 *
 * Plain Views again, as in `RaceChart`: bars are rectangles.
 */
type Props = {
  item: ItemKey;
  tint: string;
  /** Oldest first. */
  days: readonly DetailDay[];
  target: Target | null;
  /** The day the screen is about, drawn bold. */
  current: string;
};

const HEIGHT = 110;

export function DayChart({ item, tint, days, target, current }: Props) {
  const values = days.map(day => day.value).filter((value): value is number => value !== null);
  const ceiling = Math.max(1, ...values, target?.target_max ?? target?.target ?? 0) * 1.15;

  const height = (value: number) => Math.max(2, (value / ceiling) * HEIGHT);
  const targetTop = target ? HEIGHT - (target.target / ceiling) * HEIGHT : null;

  return (
    <View style={styles.card} accessible accessibilityRole="image" accessibilityLabel={describe(item, days, target)}>
      <View style={styles.plot}>
        {targetTop !== null && target ? (
          <>
            <Text style={[styles.targetLabel, { top: Math.max(0, targetTop - 16) }]}>
              Target {targetText(item, target)}
            </Text>
            <View style={[styles.targetLine, { top: targetTop }]}>
              {Array.from({ length: 28 }, (_, index) => (
                <View key={index} style={styles.dash} />
              ))}
            </View>
          </>
        ) : null}

        <View style={styles.bars}>
          {days.map(day => (
            <View key={day.local_date} style={styles.slot}>
              {day.value === null ? null : (
                <View
                  style={[
                    styles.bar,
                    {
                      height: height(day.value),
                      backgroundColor: tint,
                      opacity: onTarget(day, target) ? 1 : 0.4,
                    },
                  ]}
                />
              )}
            </View>
          ))}
        </View>
      </View>

      <View style={styles.legend}>
        {days.map(day => {
          const strong = day.local_date === current;

          return (
            <View key={day.local_date} style={styles.slot}>
              <Text style={[styles.caption, strong && styles.strong]}>
                {weekdayShort(day.local_date)}
              </Text>
              <Text style={[styles.caption, strong && styles.strong]}>
                {day.value === null ? '—' : chartValueText(item, day.value)}
              </Text>
              <Text style={[styles.caption, day.multiplier > 1 && styles.strong]}>
                {multiplierText(day.multiplier)}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Whether a day reached the target, which decides whether its bar is faded
 * (J5.2: "the Sat bar is faded (missed), the other four are full colour").
 *
 * The server's own flag wins when it sends one. Without it this reads the
 * value against the target, which is 5.4's rule minus the safe floor and
 * ceiling the app never sees. It only changes an opacity, never a number.
 */
function onTarget(day: DetailDay, target: Target | null): boolean {
  if (day.on_target !== undefined) return day.on_target;

  if (day.value === null || !target) return false;

  if (target.target_max !== null) {
    return day.value >= target.target && day.value <= target.target_max;
  }

  return day.value >= target.target;
}

function describe(item: ItemKey, days: readonly DetailDay[], target: Target | null): string {
  const against = target ? ` against the ${targetText(item, target)} target` : '';

  const listed = days
    .map(day => `${weekdayShort(day.local_date)} ${day.value === null ? 'no data' : valueText(item, day.value)}`)
    .join(', ');

  return `Your ${item} on each day of this game${against}. ${listed}.`;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.cell,
    borderRadius: radius.cell,
    padding: space.x4,
    gap: space.x3,
  },
  plot: {
    height: HEIGHT,
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: HEIGHT,
    gap: space.x2,
  },
  slot: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  bar: {
    width: '70%',
    borderTopLeftRadius: radius.sm,
    borderTopRightRadius: radius.sm,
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
  targetLabel: {
    position: 'absolute',
    left: 0,
    color: color.label2,
    fontSize: text.footnote,
  },
  legend: {
    flexDirection: 'row',
    gap: space.x2,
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
