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
 * A square is the item's own colour when the day was on target, grey when it
 * was not, a short grey tick when the day has no data at all (N-2, never a
 * zero), and an outline for today, which is not settled yet.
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
  /** X-15: a line about missing data is red, and offers its fix. */
  alert?: boolean;
  onPress: () => void;
  /** The red "Fix". It opens the item, never the Health screen (G-2). */
  fix?: { label: string; onPress: () => void };
};

export function PreGameItemRow({ item, name, detail, marks, alert, onPress, fix }: Props) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={rowLabel(name, detail, marks)}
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

  if (mark === 'soon') {
    return <View style={[styles.square, styles.open, { borderColor: tintFor(item) }]} />;
  }

  return <View style={[styles.square, styles.missed]} />;
}

/**
 * X-16: the squares are a picture, so the row's label says in words how the
 * week went. "4 of 6" counts only the days that have data (check 7).
 */
function rowLabel(name: string, detail: string, marks: DaySquare[]): string {
  const parts = [name, detail];
  const counted = marks.filter(square => square.mark !== 'none');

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
  missed: {
    backgroundColor: color.separator,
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
