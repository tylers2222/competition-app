import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ItemIcon, tintFor } from './ItemIcon';
import type { HealthItem } from '@/lib/health-history';
import type { DayMark, DaySquare } from '@/lib/pre-game-days';
import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

/**
 * X-13: the canvas's `IosWeekRow`. One item on Home before the game starts:
 * its tile, its name, what the latest day or the week came to, and one small
 * square per day, oldest first with today last.
 *
 * A square is filled when the day was on target and an outline in the item's
 * colour when it was not. A grey outline is today, not settled yet. A short
 * grey tick is a day with no data (N-2, never a zero).
 *
 * With no target there are no squares: there is nothing a square could mean
 * (N-5). The row is then the plain-number row of the same shape.
 */
type Props = {
  item: HealthItem;
  name: string;
  detail: string;
  /** One per day, oldest first. Empty when the member has no target. */
  marks: DaySquare[];
  /** With no target, the plain number on the right (N-5). */
  value?: string | null;
  /** X-15: a line about missing data is red, and offers its fix. */
  alert?: boolean;
  onPress: () => void;
  /** The red "Fix". It opens the item, never the Health screen (G-2). */
  fix?: { label: string; onPress: () => void };
};

export function PreGameItemRow({ item, name, detail, marks, value, alert, onPress, fix }: Props) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={rowLabel(name, detail, marks, value)}
        onPress={onPress}
        style={({ pressed }) => [styles.tap, pressed && styles.pressed]}>
        <ItemIcon item={item} />

        <View style={styles.labels}>
          <Text style={styles.title}>{name}</Text>
          <Text style={[styles.detail, alert && styles.detailAlert]}>{detail}</Text>
        </View>

        {marks.length > 0 ? (
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.week}>
            {marks.map(square => (
              <Mark key={square.local_date} item={item} mark={square.mark} />
            ))}
          </View>
        ) : null}

        {value ? <Text style={styles.value}>{value}</Text> : null}
      </Pressable>

      {fix ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${fix.label} ${name}`}
          onPress={fix.onPress}
          hitSlop={8}
          style={({ pressed }) => [styles.fixTap, pressed && styles.pressed]}>
          <Text style={styles.fix}>{fix.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Mark({ item, mark }: { item: HealthItem; mark: DayMark }) {
  if (mark === 'none') return <View style={styles.tick} />;

  if (mark === 'hit') {
    return <View style={[styles.square, { backgroundColor: tintFor(item) }]} />;
  }

  const outline = mark === 'soon' ? color.label2 : tintFor(item);

  return <View style={[styles.square, styles.open, { borderColor: outline }]} />;
}

/**
 * X-16: the squares are a picture, so the row's label says in words how the
 * week went. "4 of 6" counts only the settled days that have data (check 7).
 */
function rowLabel(
  name: string,
  detail: string,
  marks: DaySquare[],
  value: string | null | undefined,
): string {
  const parts = [name, detail, value].filter(Boolean);
  const counted = marks.filter(square => square.mark === 'hit' || square.mark === 'miss');

  if (counted.length > 0) {
    const hits = counted.filter(square => square.mark === 'hit').length;

    parts.push(`${hits} of ${counted.length} on target`);
  }

  return parts.join('. ');
}

const MARK = 10;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    paddingRight: space.x4,
  },
  tap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    minHeight: 60,
    paddingVertical: space.x2,
    paddingLeft: space.x4,
  },
  pressed: {
    opacity: 0.6,
  },
  labels: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  detail: {
    color: color.label2,
    fontSize: text.subhead,
  },
  detailAlert: {
    color: color.alert,
  },
  value: {
    color: color.label2,
    fontSize: text.body,
  },
  week: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  square: {
    width: MARK,
    height: MARK,
    borderRadius: 3,
  },
  open: {
    borderWidth: 1.5,
  },
  tick: {
    width: MARK,
    height: 2,
    borderRadius: radius.capsule,
    backgroundColor: color.separator,
  },
  fixTap: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
    paddingLeft: space.x3,
  },
  fix: {
    color: color.alert,
    fontSize: text.body,
    fontWeight: '600',
  },
});
