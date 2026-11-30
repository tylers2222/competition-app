import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ItemIcon } from './ItemIcon';
import { multiplierText } from '@/lib/copy';
import type { ItemKey } from '@/lib/scoring';
import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

/**
 * X-13: the canvas's `IosItemRow` with its `boost` chip. One row of Your day,
 * Multipliers or a member's game: the item's tile, its name, a line saying
 * what it counted, the multiplier chip, and a trailing value or action.
 *
 * The chip sits before the trailing value and is grey while the streak only
 * holds the multiplier, white once today's points use it (D-4).
 */
export type Boost = {
  multiplier: number;
  /** True when today's points already use it. */
  applied: boolean;
};

export type Trailing =
  /** C-17 and X-16: a struck score is drawn crossed out and read as struck. */
  | { kind: 'points'; text: string; soFar?: boolean; struck?: boolean }
  /** The yellow "Log". */
  | { kind: 'action'; label: string; onPress: () => void }
  /** The red "Fix" on a day with no data. */
  | { kind: 'alert'; label: string; onPress: () => void };

type Props = {
  item: ItemKey;
  title: string;
  subtitle: string;
  /** X-15: a missing day's line is red. */
  alert?: boolean;
  boost?: Boost | null;
  trailing?: Trailing | null;
  onPress?: () => void;
};

export function ItemRow({ item, title, subtitle, alert, boost, trailing, onPress }: Props) {
  const body = (
    <>
      <ItemIcon item={item} />

      <View style={styles.labels}>
        <Text style={styles.title}>{title}</Text>
        <Text style={[styles.subtitle, alert && styles.subtitleAlert]}>{subtitle}</Text>
      </View>

      {boost ? <BoostChip {...boost} /> : null}

      {trailing && trailing.kind === 'points' ? (
        <Text
          style={[
            styles.points,
            trailing.soFar && styles.pointsSoFar,
            trailing.struck && styles.pointsStruck,
          ]}>
          {trailing.text}
        </Text>
      ) : null}
    </>
  );

  return (
    <View style={styles.row}>
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={rowLabel(title, subtitle, boost, trailing)}
          onPress={onPress}
          style={({ pressed }) => [styles.tap, pressed && styles.pressed]}>
          {body}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={rowLabel(title, subtitle, boost, trailing)} style={styles.tap}>
          {body}
        </View>
      )}

      {trailing && trailing.kind !== 'points' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${trailing.label} ${title}`}
          onPress={trailing.onPress}
          hitSlop={8}
          style={({ pressed }) => [styles.actionTap, pressed && styles.pressed]}>
          <Text style={trailing.kind === 'alert' ? styles.alertAction : styles.action}>
            {trailing.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** X-16: VoiceOver reads a chip as "multiplier 1.5", not "times 1.5". */
export function BoostChip({ multiplier, applied }: Boost) {
  return (
    <View
      accessible
      accessibilityLabel={`multiplier ${multiplier}`}
      style={[styles.chip, applied && styles.chipApplied]}>
      <Text style={[styles.chipText, applied && styles.chipTextApplied]}>
        {multiplierText(multiplier)}
      </Text>
    </View>
  );
}

function rowLabel(
  title: string,
  subtitle: string,
  boost: Boost | null | undefined,
  trailing: Trailing | null | undefined,
): string {
  const parts = [title, subtitle];

  if (boost) parts.push(`multiplier ${boost.multiplier}`);

  if (trailing?.kind === 'points') {
    // X-16: the crossing-out is a picture, so the word goes in the label.
    parts.push(trailing.struck ? `${trailing.text}, struck` : trailing.text);
  }

  return parts.join('. ');
}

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
  subtitle: {
    color: color.label2,
    fontSize: text.subhead,
  },
  subtitleAlert: {
    color: color.alert,
  },
  points: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '700',
  },
  pointsSoFar: {
    color: color.label2,
    fontWeight: '400',
  },
  pointsStruck: {
    color: color.label2,
    textDecorationLine: 'line-through',
  },
  actionTap: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
    paddingLeft: space.x3,
  },
  action: {
    color: color.tint,
    fontSize: text.body,
    fontWeight: '600',
  },
  alertAction: {
    color: color.alert,
    fontSize: text.body,
    fontWeight: '600',
  },
  chip: {
    backgroundColor: color.raised,
    borderRadius: radius.capsule,
    paddingHorizontal: space.x2,
    paddingVertical: 3,
  },
  chipApplied: {
    backgroundColor: color.separator,
  },
  chipText: {
    color: color.label2,
    fontSize: text.footnote,
    fontWeight: '600',
  },
  chipTextApplied: {
    color: color.label,
    fontWeight: '700',
  },
});
