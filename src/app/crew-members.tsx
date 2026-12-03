import { useCallback } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader, Title } from '@/components/Header';
import { PersonRow } from '@/components/PersonRow';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import type { Face } from '@/lib/backend';
import { moneyText } from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { NO_WINS, crewWins } from '@/lib/finished-games';
import type { CrewWins } from '@/lib/finished-games';
import { gameFacts, playsGame } from '@/lib/game-facts';
import { useLoad } from '@/lib/load';
import {
  CREW_NOTE_NO_GAMES,
  MEMBERS_LABEL,
  PAST_GAMES_ROW,
  POT_ROW,
  WINS_LABEL,
  crewNote,
  crewSubtitle,
  winsLine,
  winsValue,
} from '@/lib/pre-game-copy';
import { color, space } from '@/theme/tokens';

/**
 * The crew (`?crewId=`), frame screen 4.
 *
 * C-1: names, photos and games won. No health number, target, weight or goal
 * of anyone's, including the member's own, and no read behind this screen
 * returns one.
 *
 * C-2: `past_games` lists only the games the caller played, so the wins here
 * are counted from those and the note says so. With none there is no wins
 * column and no Past games row, rather than a 0 beside a member who was
 * winning before the caller joined.
 */
export default function CrewMembers() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();

  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    const [board, faces, past] = await Promise.all([
      backend.gameBoard(crewId),
      // The crew's own membership, not the game's players: a member who
      // joined after the game was set up is in the crew and belongs here.
      backend.crewFaces(crewId),
      backend.pastGames(crewId),
    ]);

    const facts = gameFacts(board.game);

    /*
     * `pot_choice_view` refuses a caller who is not a player in the game
     * (`plays_game`), which is the member who joined after it was set up.
     * They cannot be in a pot they are not in, so the row is theirs to miss,
     * and asking is what would have failed the screen. A game that has
     * already started has no choice left to make either.
     */
    const [pot, urls] = await Promise.all([
      board.game && facts.potOpen && playsGame(board) ? potOf(board.game.id) : null,
      backend.signedPhotoUrls(
        faces.flatMap(face => (face.photoPath ? [face.photoPath] : [])),
      ),
    ]);

    return { board, facts, faces, wins: crewWins(past), pot, urls };
  }, [crewId]);

  const { data, failure, loading, refreshing, refresh } = useLoad(load, true);

  const ahead = data?.facts.ahead ?? null;
  const past = data ? data.wins : null;

  return (
    <Screen>
      {/* X-4's shape: a screen with a back button has the swipe back too. */}
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={color.label2} />
        }>
        {loading && !data ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {data && past ? (
          <>
            <Title
              title={data.board.crew.name}
              subtitle={crewSubtitle(
                // "N are in" is about the game's players, which a crew
                // member who joined after it was set up is not one of. With
                // no game ahead the sentence counts the crew instead.
                ahead ? data.board.players.length : data.faces.length,
                ahead?.firstDay ?? null,
              )}
            />

            <SectionLabel trailing={past.games > 0 ? 'Games won' : undefined}>
              {past.games > 0 ? WINS_LABEL : MEMBERS_LABEL}
            </SectionLabel>

            <Card>
              {order(data.faces, data.wins).map(face => (
                <Member
                  key={face.userId}
                  face={face}
                  me={face.userId === data.board.me}
                  photoUrl={face.photoPath ? data.urls[face.photoPath] : null}
                  wins={past}
                />
              ))}
            </Card>

            <Rows crewId={crewId} games={past.games} pot={data.pot} />

            <Footnote>{past.games > 0 ? crewNote(past.games) : CREW_NOTE_NO_GAMES}</Footnote>
          </>
        ) : null}

        {failure && !data ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

type Pot = { gameId: string; cents: number; currency: string };

/**
 * The two rows under the crew: Past games, and the pot when this game has
 * one. Neither is drawn when there is nothing behind it (C-2).
 */
function Rows({
  crewId,
  games,
  pot,
}: {
  crewId: string | undefined;
  games: number;
  pot: Pot | null;
}) {
  if (games === 0 && !pot) return null;

  return (
    <>
      <View style={styles.gap} />
      <Card>
        {[
          games > 0 && crewId ? (
            <ValueRow
              key="past"
              label={PAST_GAMES_ROW}
              value={`${games}`}
              chevron
              onPress={() => router.push(`/past-games?crewId=${encodeURIComponent(crewId)}`)}
            />
          ) : null,
          pot ? (
            <ValueRow
              key="pot"
              label={POT_ROW}
              value={`${moneyText(pot.cents, pot.currency)} each`}
              chevron
              onPress={() => router.push(`/pot?gameId=${encodeURIComponent(pot.gameId)}`)}
            />
          ) : null,
        ]}
      </Card>
    </>
  );
}

/** One member: their face, their name, and what they have won (C-1). */
function Member({
  face,
  me,
  photoUrl,
  wins,
}: {
  face: Face;
  me: boolean;
  photoUrl: string | null;
  wins: CrewWins;
}) {
  const held = wins.byMember.get(face.userId) ?? NO_WINS;

  return (
    <PersonRow
      firstName={face.firstName}
      photoUrl={photoUrl}
      name={me ? 'You' : (face.firstName ?? 'Them')}
      subtitle={wins.games > 0 ? winsLine(held) : null}
      points={wins.games > 0 ? winsValue(held) : null}
      highlight={me}
    />
  );
}

/**
 * Most wins first, then by name, as the frame draws the crew. The caller's
 * own row is raised where it falls rather than lifted to the top: the screen
 * is about who they are up against, and moving themselves up would hide
 * where they stand. With no wins to count, `crew_faces`' own order by first
 * name is what is left.
 */
function order(faces: readonly Face[], wins: CrewWins): Face[] {
  const won = (face: Face) => wins.byMember.get(face.userId)?.wins ?? 0;

  return [...faces].sort(
    (left, right) =>
      won(right) - won(left) || (left.firstName ?? '').localeCompare(right.firstName ?? ''),
  );
}

/** The pot, when this game has one. A buy-in of nothing is no pot (N-2). */
async function potOf(gameId: string): Promise<Pot | null> {
  const view = await backend.potChoiceView(gameId);

  if (view.game.buy_in_cents === 0) return null;

  return { gameId, cents: view.game.buy_in_cents, currency: view.game.currency };
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: space.x8,
  },
  waiting: {
    marginTop: space.x8,
  },
  gap: {
    height: space.x4,
  },
});
