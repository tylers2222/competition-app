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
  subtitle: string;
  points: string | null;
  onPress?: () => void;
};

const FACE = 40;

export function PersonRow({ firstName, photoUrl, name, subtitle, points, onPress }: Props) {
  const label = [name, subtitle, points].filter(Boolean).join('. ');

  const body = (
    <>
      <Avatar firstName={firstName} photoUrl={photoUrl} size={FACE} />
      <View style={styles.labels}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>
      {points ? <Text style={styles.points}>{points}</Text> : null}
    </>
  );

  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label} style={styles.row}>
        {body}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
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
