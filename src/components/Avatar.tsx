import { Image, StyleSheet, Text, View } from 'react-native';

import { initialsOf } from '@/lib/display';
import { color, radius } from '@/theme/tokens';

type Props = {
  firstName: string | null;
  lastInitial?: string | null;
  /** A signed URL for the selfie, or null when there is none. */
  photoUrl?: string | null;
  size: number;
  /** Screens 8 and P draw the large circle with the yellow ring. */
  ring?: boolean;
  /** On a raised row, where the usual grey circle would not show. */
  onRaised?: boolean;
};

/**
 * X-8: a member's selfie cut to a circle, or their initials in white on the
 * raised grey when they have none.
 */
export function Avatar({ firstName, lastInitial, photoUrl, size, ring, onRaised }: Props) {
  const initials = initialsOf(firstName, lastInitial);

  const circle = {
    width: size,
    height: size,
    borderRadius: radius.capsule,
  };

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={firstName ? `${firstName}'s photo` : 'Photo'}
      style={[
        circle,
        styles.base,
        onRaised && styles.onRaised,
        ring && { borderWidth: Math.max(3, size * 0.035), borderColor: color.tint },
      ]}>
      {photoUrl ? (
        <Image source={{ uri: photoUrl }} style={[circle, styles.image]} resizeMode="cover" />
      ) : (
        <Text style={[styles.initials, { fontSize: Math.round(size * 0.38) }]}>
          {initials}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    backgroundColor: color.raised,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  onRaised: {
    backgroundColor: color.cell,
  },
  image: {
    position: 'absolute',
  },
  initials: {
    color: color.label,
    fontWeight: '600',
  },
});

/** Screen 2's overlapping row of up to four faces. */
export function FaceRow({
  faces,
  size = 34,
}: {
  faces: {
    userId: string;
    firstName: string | null;
    lastInitial: string | null;
    photoUrl?: string | null;
  }[];
  size?: number;
}) {
  return (
    <View style={stackStyles.row}>
      {faces.map((face, index) => (
        <View
          key={face.userId}
          style={[
            stackStyles.slot,
            index > 0 && { marginLeft: -size * 0.3 },
            { zIndex: faces.length - index },
          ]}>
          <View style={stackStyles.ring}>
            <Avatar
              firstName={face.firstName}
              lastInitial={face.lastInitial}
              photoUrl={face.photoUrl}
              size={size}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

const stackStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  slot: {
    // The frame separates the overlapping faces with a ring of the card's
    // own colour, so each stays a distinct circle.
    borderRadius: radius.capsule,
  },
  ring: {
    borderWidth: 2,
    borderColor: color.cell,
    borderRadius: radius.capsule,
  },
});
