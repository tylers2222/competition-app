import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { router, useLocalSearchParams } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { PrimaryButton, SecondaryButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { PersonRow } from '@/components/PersonRow';
import { PreGameHome } from '@/components/PreGameHome';
import { RaceChart } from '@/components/RaceChart';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import {
  latestLine,
  localDateOf,
  pointsText,
  standingLine,
  waitingSubtitle,
  waitingTitle,
} from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { useGetReady } from '@/lib/get-ready';
import type { GetReadyState } from '@/lib/get-ready';
import { useHealthHistory } from '@/lib/health-history';
import { pushHealth } from '@/lib/health-sync';
import { useLoad } from '@/lib/load';
import { useNow } from '@/lib/now';
import { WINDOW_DAYS } from '@/lib/pre-game-days';
import { getReadyButton, homeSubtitle, homeTitle, thingsLeft } from '@/lib/pre-game-home-copy';
import type { BoardPlayer, Game, GameBoard, WaitingRow, WhatWaits } from '@/lib/scoring';
import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

/**
 * A read Home can do without. A failed secondary read leaves its own rows
 * short and the rest of the screen alone, because the title and the crew
 * come from `game_board` and must show whatever else fails (check 17).
 */
function orNull<T>(reading: Promise<T>): Promise<T | null> {
  return reading.catch(() => null);
}

/**
 * J1.1, Home: the crew's race on one screen. No tabs; everything else opens
 * from here.
 *
 * Slice 2 adds the three things 6.6 asks of this screen: the rows of what
 * waits, each opening its own screen; your face opening You; and the two
 * screens that open themselves, the game's result and the pot choice.
 *
 * There is one Home, not two (H-2). While no game is running the title is
 * the countdown, the body is `PreGameHome`, and the button opens Get ready
 * instead of sitting dead (H-1). A game that has ended keeps today's body
 * and only changes the button (H-4). The rows of what waits and the screens
 * that open themselves work in every state (H-3).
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

    // The body before the start needs the member's own targets and the games
    // they have played. Neither may blank Home, so each answers null on a
    // failure and its rows fall back to plain numbers (check 17).
    const upcoming = board.game?.state === 'upcoming' ? board.game.id : null;
    const beforeTheStart = !board.game || board.game.state === 'upcoming';

    const [waits, urls, config, past] = await Promise.all([
      board.game ? backend.whatWaits(board.game.id) : null,
      backend.signedPhotoUrls(
        board.players.flatMap(player => (player.photo_path ? [player.photo_path] : [])),
      ),
      upcoming ? orNull(backend.scoringConfig(upcoming)) : null,
      beforeTheStart ? orNull(backend.pastGames(key)) : null,
    ]);

    return { board, waits, urls, config, past };
  }, [key]);

  const { data, failure, loading, refreshing, refresh } = useLoad(key ? load : null, true);

  const board = data?.board ?? null;
  const game = board?.game ?? null;
  // The game's own zone for this player, never the device's: the server
  // scores days in it, so "today" has to be read in it too (SC-16).
  const zone = game?.time_zone;
  const today = localDateOf(new Date(), zone);
  const now = useNow();

  // H-1 and H-4: upcoming or no game at all gives the pre-game body; a game
  // that has ended keeps the race and only changes the button.
  const beforeTheStart = game === null || game.state === 'upcoming';
  const running = game?.state === 'running';

  // N-1: the phone reads its own past days for the body and the checks. They
  // are never sent, which is `pushHealth`'s own rule above. The read waits
  // for the board, so it reads the days in the game's zone and not the
  // device's (SC-16).
  const healthWindow = useMemo(
    () => (game ? { timeZone: game.time_zone, settings: game.health } : null),
    [game],
  );

  const health = useHealthHistory(board && !running ? WINDOW_DAYS : null, healthWindow);
  const getReady = useGetReady(board && !running ? key : null, health.state);

  useOpensItself(data?.waits ?? null, game?.id ?? null);

  const openDay = useCallback(() => {
    if (key) router.push(`/your-day?crewId=${encodeURIComponent(key)}`);
  }, [key]);

  return (
    <Screen
      footer={
        <HomeButton
          crewId={key}
          game={board ? game : undefined}
          // With no Health answer there is nothing true to count.
          getReady={health.state.status === 'failed' ? { status: 'checking' } : getReady}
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
                  {beforeTheStart ? homeTitle(game?.first_day ?? null, today) : board.crew.name}
                </Text>
                {beforeTheStart ? (
                  <Text style={styles.subtitle}>
                    {homeSubtitle(board.crew.name, game?.first_day ?? null)}
                  </Text>
                ) : (
                  <Standing board={board} onPress={openDay} />
                )}
              </View>

              {/* J4.4 opens from your own face. */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="You"
                hitSlop={8}
                style={beforeTheStart && styles.you}
                onPress={() => key && router.push(`/you?crewId=${encodeURIComponent(key)}`)}>
                <Avatar
                  firstName={account?.firstName ?? null}
                  lastInitial={account?.lastName ?? null}
                  photoUrl={account?.photoPath ? data?.urls[account.photoPath] : null}
                  size={beforeTheStart ? 32 : 40}
                />
                {beforeTheStart ? <Text style={styles.youText}>You</Text> : null}
              </Pressable>
            </View>

            {game && !beforeTheStart ? (
              <RaceChart game={game} players={board.players} me={board.me} today={today} />
            ) : null}

            {/* 6.6: soonest deadline first, as the server sorts them. W-1:
                a row is here exactly while its condition holds. */}
            {data?.waits && data.waits.rows.length > 0 ? (
              <Card>
                {data.waits.rows.map(row => (
                  <WaitingRowView key={rowKey(row)} row={row} now={now} gameId={game?.id ?? null} />
                ))}
              </Card>
            ) : null}

            {beforeTheStart ? (
              <PreGameHome
                board={board}
                photoUrls={data?.urls ?? {}}
                config={data?.config ?? null}
                health={health.state}
                onRetryHealth={health.refresh}
                past={data?.past ?? null}
                today={today}
              />
            ) : (
              <>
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
            )}
          </>
        ) : null}

        {failure && !board ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

/**
 * The one button, in the one place (X-3).
 *
 * `game` is undefined until the board arrives, and null when the crew has no
 * game at all. H-1: in every state but a running game it is enabled and
 * opens Get ready. H-2: game-setup takes this slot for a member who may
 * start a game, which is why the choice is one function.
 */
function HomeButton({
  crewId,
  game,
  getReady,
}: {
  crewId: string | null;
  game: Game | null | undefined;
  getReady: GetReadyState;
}) {
  if (game === undefined || game?.state === 'running') {
    return (
      <PrimaryButton
        label="Log a task"
        // L-5: a task counts for a day of a running game, so until the board
        // says there is one there is nothing to log.
        disabled={game?.state !== 'running'}
        // H-7: Log opens with no item chosen.
        onPress={() => game && router.push(`/log?gameId=${encodeURIComponent(game.id)}`)}
      />
    );
  }

  const steps = getReady.status === 'ready' ? getReady.steps : null;
  // Yellow while something is left to do, grey once the list is done.
  const Button = steps && thingsLeft(steps) === 0 ? SecondaryButton : PrimaryButton;

  return (
    <Button
      label={getReadyButton(steps)}
      onPress={() => crewId && router.push(`/get-ready?crewId=${encodeURIComponent(crewId)}`)}
    />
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

/** One row of what waits: what it is, when it closes, and a chevron. */
function WaitingRowView({
  row,
  now,
  gameId,
}: {
  row: WaitingRow;
  now: Date;
  gameId: string | null;
}) {
  const title = waitingTitle(row);
  const subtitle = waitingSubtitle(row, now);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle].filter(Boolean).join('. ')}
      onPress={() => router.push(waitingHref(row, gameId))}
      style={({ pressed }) => [styles.waitRow, pressed && styles.pressed]}>
      <View style={styles.waitText}>
        <Text style={styles.waitTitle}>{title}</Text>
        {subtitle ? <Text style={styles.waitSubtitle}>{subtitle}</Text> : null}
      </View>
      <SymbolView
        name="chevron.right"
        size={14}
        weight="semibold"
        tintColor={color.label2}
        fallback={<Text style={styles.waitSubtitle}>›</Text>}
      />
    </Pressable>
  );
}

/** 6.6's "Opens" column. */
function waitingHref(row: WaitingRow, gameId: string | null): string {
  switch (row.kind) {
    case 'challenge_vote':
    case 'challenge_proof':
    case 'challenge_proof_vote':
    case 'challenge_result':
      return `/challenge?challengeId=${encodeURIComponent(row.challenge_id)}`;
    case 'data_request':
      return `/show-data?requestId=${encodeURIComponent(row.request_id)}`;
    case 'data_request_answered':
      // A decline is read on the owner's own game, where the card is (J3.4).
      return row.answer === 'shown'
        ? `/shown?requestId=${encodeURIComponent(row.request_id)}`
        : `/member?gameId=${encodeURIComponent(gameId ?? '')}&userId=${encodeURIComponent(row.owner_user_id)}`;
    case 'debt_owed':
    case 'debt_confirm':
      return `/debt?debtId=${encodeURIComponent(row.debt_id)}`;
    case 'pot_choice':
      return `/pot?gameId=${encodeURIComponent(row.game_id)}`;
  }
}

function rowKey(row: WaitingRow): string {
  switch (row.kind) {
    case 'challenge_vote':
    case 'challenge_proof':
    case 'challenge_proof_vote':
    case 'challenge_result':
      return `${row.kind}-${row.challenge_id}`;
    case 'data_request':
    case 'data_request_answered':
      return `${row.kind}-${row.request_id}`;
    case 'debt_owed':
    case 'debt_confirm':
      return `${row.kind}-${row.debt_id}`;
    case 'pot_choice':
      return `${row.kind}-${row.game_id}`;
  }
}

/**
 * The two screens that open themselves, each once per player and per game:
 * J4.1 on the first open after a game ends (`result_unseen`, which reading
 * the result clears), and J4.3 on the first open of a game whose pot choice
 * is open and unmade (`pot_choice_unseen`, which marking it clears).
 *
 * Both facts are rows on the server, so "first open" survives a relaunch.
 * They have to be, because each screen's own row stays on Home afterwards —
 * the pot row until the choice is made (W-1) — and a screen that opened
 * itself again at every refresh would be one the person cannot get away
 * from.
 *
 * One takeover per mount, whichever comes first. A game that has ended has no
 * open pot window, so the two never both apply to the same game anyway.
 */
function useOpensItself(waits: WhatWaits | null, gameId: string | null) {
  const opened = useRef(false);

  useEffect(() => {
    if (!gameId || !waits || opened.current) return;

    if (waits.result_unseen) {
      opened.current = true;
      router.push(`/result?gameId=${encodeURIComponent(gameId)}`);

      return;
    }

    if (waits.pot_choice_unseen) {
      opened.current = true;
      // Marked before the push, so a refresh that lands first does not open
      // it a second time. The screen itself does not need the answer.
      void backend.markPotChoiceSeen(gameId);
      router.push(`/pot?gameId=${encodeURIComponent(gameId)}`);
    }
  }, [gameId, waits]);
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
  you: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x2,
    minHeight: MIN_TAP,
    paddingLeft: space.x2,
    paddingRight: space.x4,
    borderRadius: radius.capsule,
    backgroundColor: color.cell,
  },
  youText: {
    color: color.label,
    fontSize: text.subhead,
    fontWeight: '600',
  },
  subtitle: {
    color: color.label2,
    fontSize: text.body,
    // Not a control before the start: it says when the game starts and the
    // crew row below opens the crew.
    paddingTop: space.x1,
  },
  standing: {
    color: color.label2,
    fontSize: text.body,
    // X-10: the line opens Your day, so it is a control and gets the full
    // 44 pt, which the padding reaches without a box round it.
    paddingVertical: space.x3,
    minHeight: MIN_TAP,
  },
  waitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    minHeight: 60,
    paddingHorizontal: space.x4,
    paddingVertical: space.x2,
  },
  waitText: {
    flex: 1,
    gap: 2,
  },
  waitTitle: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  waitSubtitle: {
    color: color.label2,
    fontSize: text.subhead,
  },
  pressed: {
    opacity: 0.6,
  },
});
