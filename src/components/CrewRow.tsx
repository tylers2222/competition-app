import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { router } from 'expo-router';

import { Avatar } from './Avatar';
import { crewHref } from '@/lib/model';
import type { BoardPlayer, GameBoard } from '@/lib/scoring';
import { crewCountText, namesLine } from '@/lib/setup-copy';
import { SETUP_IDS } from '@/lib/test-ids';
import { CARD_RADIUS, MIN_TAP, color, space, text } from '@/theme/tokens';

type Props = {
  board: GameBoard;
  /** How many are in the crew now, when known. An ended game's players can be fewer. */
  memberCount?: number;
  /** The signed selfie URLs Home already has, by photo path. */
  photoUrls: Record<string, string>;
};

const FACE = 32;
const SHOWN = 3;

/**
 * The one way to the crew screen from Home: the faces, how many are in, and
 * their names.
 *
 * Home shows it in every state, because the crew screen is where the invite,
 * "Go again" and the cancel live.
 */
export function CrewRow({ board, memberCount, photoUrls }: Props) {
  // W-1: everyone in the crew is a player, so the board's own list is the
  // crew. The caller comes first, as the frame writes "You, Priya, Tyler".
  const people = meFirst(board);
  const title = crewCountText(memberCount ?? people.length, board.crew.name);

  const subtitle = namesLine(
    people.map(player => (player.user_id === board.me ? 'You' : player.first_name ?? 'Them')),
  );

  return (
    <Pressable
      testID={SETUP_IDS.crewRow}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      onPress={() => router.push(crewHref(board.crew.id))}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.faces}>
        {people.slice(0, SHOWN).map((player, index) => (
          <View key={player.user_id} style={index > 0 && styles.overlap}>
            <Avatar
              firstName={player.first_name}
              photoUrl={player.photo_path ? photoUrls[player.photo_path] : null}
              size={FACE}
            />
          </View>
        ))}
      </View>

      <View style={styles.labels}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>

      <SymbolView
        name="chevron.right"
        size={14}
        weight="semibold"
        tintColor={color.label2}
        fallback={<Text style={styles.subtitle}>›</Text>}
      />
    </Pressable>
  );
}

function meFirst(board: GameBoard): BoardPlayer[] {
  const me: BoardPlayer[] = [];
  const rest: BoardPlayer[] = [];

  for (const player of board.players) {
    (player.user_id === board.me ? me : rest).push(player);
  }

  return [...me, ...rest];
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    minHeight: MIN_TAP + 16,
    paddingHorizontal: space.x4,
    paddingVertical: space.x2,
    borderRadius: CARD_RADIUS,
    backgroundColor: color.cell,
  },
  faces: {
    flexDirection: 'row',
  },
  // The frame stacks the faces, so three fit where one row of names does.
  overlap: {
    marginLeft: -space.x3,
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
  pressed: {
    opacity: 0.6,
  },
});
