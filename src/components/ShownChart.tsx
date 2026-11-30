import { StyleSheet, Text, View } from 'react-native';

import { chartValueText, pointsText, valueText, weekdayShort } from '@/lib/copy';
import type { ItemKey, RequestRow } from '@/lib/scoring';
import { color, radius, space, text } from '@/theme/tokens';

/**
 * J3.3: the days somebody showed you, their value on top of each bar and the
 * points they earned underneath.
 *
 * Not `DayChart`. That one is the owner's own screen: it draws the target as
 * a dashed line, fades a day that missed it, and puts the multiplier under
 * each bar. R-5 forbids all three here — the owner's target is theirs, is
 * never sent, and nothing may be inferred from a faded bar — so this chart
 * has no target, no fading and points where the multiplier was.
 *
 * A day with no value has no bar (X-15): a zero-height bar would read as a 0.
 */
type Props = {
  item: ItemKey;
  tint: string;
  /** Oldest first, as `shown_data.rows` sends them. */
  rows: readonly RequestRow[];
  /** Whose numbers these are, for the one label VoiceOver reads. */
  ownerFirstName: string | null;
};

const HEIGHT = 110;

export function ShownChart({ item, tint, rows, ownerFirstName }: Props) {
  const values = rows.map(row => row.value).filter((value): value is number => value !== null);
  const ceiling = Math.max(1, ...values) * 1.15;

  return (
    <View
      style={styles.card}
      accessible
      accessibilityRole="image"
      accessibilityLabel={describe(item, rows, ownerFirstName)}>
      <View style={styles.bars}>
        {rows.map(row => (
          <View key={row.local_date} style={styles.slot}>
            <Text style={styles.value}>
              {row.value === null ? '—' : chartValueText(item, row.value)}
            </Text>
            {row.value === null ? null : (
              <View
                style={[
                  styles.bar,
                  { height: Math.max(2, (row.value / ceiling) * HEIGHT), backgroundColor: tint },
                ]}
              />
            )}
          </View>
        ))}
      </View>

      <View style={styles.legend}>
        {rows.map(row => (
          <View key={row.local_date} style={styles.slot}>
            <Text style={styles.caption}>{weekdayShort(row.local_date)}</Text>
            <Text style={styles.caption}>
              {row.points === null ? '—' : pointsText(row.points)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function describe(
  item: ItemKey,
  rows: readonly RequestRow[],
  ownerFirstName: string | null,
): string {
  const whose = ownerFirstName?.trim() ? `${ownerFirstName.trim()}'s` : 'Their';

  const listed = rows
    .map(
      row =>
        `${weekdayShort(row.local_date)} ${row.value === null ? 'no data' : valueText(item, row.value)}`,
    )
    .join(', ');

  return `${whose} ${item} on each day they showed you. ${listed}.`;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: color.cell,
    borderRadius: radius.cell,
    padding: space.x4,
    gap: space.x3,
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.x2,
    minHeight: HEIGHT,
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
  value: {
    color: color.label,
    fontSize: text.caption,
    fontWeight: '600',
  },
  legend: {
    flexDirection: 'row',
    gap: space.x2,
  },
  caption: {
    color: color.label2,
    fontSize: text.caption,
  },
});
