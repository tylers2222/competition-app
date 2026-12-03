import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from './Avatar';
import { color, space, text } from '@/theme/tokens';

/**
 * X-13: the canvas's `IosPersonRow`. Home's "Latest" row: a member's face,
 * their name ("You" for you), what they last scored and when, and the
 * points. H-5: never a task's words and never a raw number.
 */
type Props = {
  firstName: string | null;
  photoUrl?: string | null;
  /** "You" on your own row. */
  name: string;
  /** J4.1's rows have no second line unless the place has a word (E-2). */
  subtitle?: string | null;
  points: string | null;
  /** J4.1: the place, in front of the face. Yellow on the winner's row. */
  place?: { text: string; winner: boolean } | null;
  /** J4.1 highlights the caller's own row. */
  highlight?: boolean;
  onPress?: () => void;
};

const FACE = 40;

export function PersonRow({
  firstName,
  photoUrl,
  name,
  subtitle,
  points,
  place,
  highlight,
  onPress,
}: Props) {
  const label = [place?.text, name, subtitle, points].filter(Boolean).join('. ');

  const body = (
    <>
      {place ? (
        <Text style={[styles.place, place.winner && styles.placeWinner]}>{place.text}</Text>
      ) : null}
      <Avatar firstName={firstName} photoUrl={photoUrl} size={FACE} onRaised={highlight} />
      <View style={styles.labels}>
        <Text style={styles.name}>{name}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {points ? <Text style={styles.points}>{points}</Text> : null}
    </>
  );

  if (!onPress) {
    return (
      <View
        accessible
        accessibilityLabel={label}
        style={[styles.row, highlight && styles.highlight]}>
        {body}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        highlight && styles.highlight,
        pressed && styles.pressed,
      ]}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    minHeight: 64,
    paddingHorizontal: space.x4,
    paddingVertical: space.x2,
  },
  highlight: {
    backgroundColor: color.raised,
  },
  place: {
    minWidth: 18,
    color: color.label2,
    fontSize: text.subhead,
    fontWeight: '600',
  },
  placeWinner: {
    color: color.tint,
  },
  pressed: {
    opacity: 0.6,
  },
  labels: {
    flex: 1,
    gap: 2,
  },
  name: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  subtitle: {
    color: color.label2,
    fontSize: text.subhead,
  },
  points: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '700',
  },
});
