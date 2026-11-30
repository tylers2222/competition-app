import { useCallback } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { PrimaryButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { PersonRow } from '@/components/PersonRow';
import { RaceChart } from '@/components/RaceChart';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { latestLine, localDateOf, pointsText, standingLine } from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { pushHealth } from '@/lib/health-sync';
import { useLoad } from '@/lib/load';
import type { BoardPlayer, GameBoard } from '@/lib/scoring';
import { MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * J1.1, Home: the crew's race on one screen. No tabs; everything else opens
 * from here.
 *
 * Slice 1 draws no "what waits" rows (6.6 is slice 2) and the face top right
 * is not tappable, because You is slice 2 as well.
 */
export default function Home() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();
  const { account, crews } = useFirstRun();

  // H-9: with more than one crew, Home shows the crew joined last, which is
  // the first row `my_crews` returns. There is no switcher.
  const crew = crews.find(entry => entry.crewId === crewId) ?? crews[0] ?? null;
  const key = crew?.crewId ?? null;

  const load = useCallback(async () => {
    if (!key) throw new Error('no crew');

    let board = await backend.gameBoard(key);

    // H-8: opening the app and bringing it to the front send the phone's
    // Health days first, so the board below is read after they are scored.
    if ((await pushHealth(board.game)) === 'scored') board = await backend.gameBoard(key);

    const urls = await backend.signedPhotoUrls(
      board.players.map(player => player.photo_path).filter((path): path is string => Boolean(path)),
    );

    return { board, urls };
  }, [key]);

  const { data, failure, loading, refreshing, refresh } = useLoad(key ? load : null, true);

  const board = data?.board ?? null;
  const game = board?.game ?? null;
  // The game's own zone for this player, never the device's: the server
  // scores days in it, so "today" has to be read in it too (SC-16).
  const zone = game?.time_zone;
  const today = localDateOf(new Date(), zone);

  const openDay = useCallback(() => {
    if (key) router.push(`/your-day?crewId=${encodeURIComponent(key)}`);
  }, [key]);

  return (
    <Screen
      footer={
        <PrimaryButton
          label="Log a task"
          // L-5: a task counts for a day of a running game, so before the
          // start and after the end there is nothing to log.
          disabled={game?.state !== 'running'}
          // H-7: Log opens with no item chosen.
          onPress={() => game && router.push(`/log?gameId=${encodeURIComponent(game.id)}`)}
        />
      }>
      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={color.label2}
          />
        }>
        {loading && !board ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {board ? (
          <>
            <View style={styles.head}>
              <View style={styles.headText}>
                <Text style={styles.title} accessibilityRole="header">
                  {board.crew.name}
                </Text>
                <Standing board={board} onPress={openDay} />
              </View>

              {/* Slice 2 opens You from here; in slice 1 it is a picture. */}
              <Avatar
                firstName={account?.firstName ?? null}
                lastInitial={account?.lastName ?? null}
                photoUrl={account?.photoPath ? data?.urls[account.photoPath] : null}
                size={40}
              />
            </View>

            {game ? (
              <RaceChart game={game} players={board.players} me={board.me} today={today} />
            ) : null}

            <SectionLabel>Latest</SectionLabel>
            <Card>
              {latestOrder(board).map(player => (
                <PersonRow
                  key={player.user_id}
                  firstName={player.first_name}
                  photoUrl={player.photo_path ? data?.urls[player.photo_path] : null}
                  name={player.user_id === board.me ? 'You' : player.first_name ?? 'Them'}
                  subtitle={latestLine(player.latest, new Date(), zone)}
                  points={player.latest ? pointsText(player.latest.points) : null}
                  // H-6: your row opens Your day, anyone else's their game.
                  onPress={() =>
                    player.user_id === board.me
                      ? openDay()
                      : game &&
                        router.push(
                          `/member?gameId=${encodeURIComponent(game.id)}&userId=${encodeURIComponent(player.user_id)}`,
                        )
                  }
                />
              ))}
            </Card>
          </>
        ) : null}

        {failure && !board ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

function Standing({ board, onPress }: { board: GameBoard; onPress: () => void }) {
  const line = standingLine(board);

  if (!line) return null;

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={line} onPress={onPress} hitSlop={6}>
      <Text style={styles.standing}>{line}</Text>
    </Pressable>
  );
}

/**
 * H-5: one row per member, newest first, and a member with no points yet is
 * last. The board already sorts by place, so this only moves the rows that
 * have a score to the front, newest first.
 */
function latestOrder(board: GameBoard): BoardPlayer[] {
  const scored: BoardPlayer[] = [];
  const rest: BoardPlayer[] = [];

  for (const player of board.players) {
    (player.latest ? scored : rest).push(player);
  }

  // A score the server has not stamped yet sorts last among the scored,
  // which keeps the order total rather than comparing against undefined.
  const when = (player: BoardPlayer) => player.latest?.at ?? '';

  scored.sort((a, b) => when(b).localeCompare(when(a)));

  return [...scored, ...rest];
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: space.x6,
    // The screen's own gutter is on the body; the scroll view adds the top.
    paddingTop: space.x6,
    gap: space.x2,
  },
  waiting: {
    marginTop: space.x14,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.x3,
  },
  headText: {
    flex: 1,
    gap: space.x1,
  },
  title: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  standing: {
    color: color.label2,
    fontSize: text.body,
    // X-10: the line opens Your day, so it is a control and gets the full
    // 44 pt, which the padding reaches without a box round it.
    paddingVertical: space.x3,
    minHeight: MIN_TAP,
  },
});
