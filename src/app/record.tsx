import { useCallback } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Card, Footnote } from '@/components/Card';
import { BackHeader, Title } from '@/components/Header';
import { tintFor } from '@/components/ItemIcon';
import { EmptyRecordChart, RecordChart } from '@/components/RecordChart';
import type { GameBars } from '@/components/RecordChart';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import { ordinalText, shortDay } from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { itemShares, recordFigures } from '@/lib/finished-games';
import { gameFacts } from '@/lib/game-facts';
import type { ItemShare, RecordFigures } from '@/lib/finished-games';
import { useLoad } from '@/lib/load';
import {
  BY_ITEM_LABEL,
  FIRST_GAME_ROW,
  HOW_POINTS_WORK_ROW,
  NO_GAMES_YET,
  PAST_GAMES_ROW,
  POINTS_BY_DAY_LABEL,
  RECORD_FIGURES,
  RECORD_TITLE,
  axisDay,
  bestDayRow,
  firstGameValue,
  gameCaption,
  perDayFigure,
  pointsFigure,
  recordEmptyNote,
  recordSubtitle,
  sharePoints,
} from '@/lib/pre-game-copy';
import { itemOf } from '@/lib/scoring';
import type { MyRecord, ScoringConfig } from '@/lib/scoring';
import { CARD_RADIUS, color, radius, space, text } from '@/theme/tokens';

/**
 * Your record (`?crewId=`), frame screens 6 and 11.
 *
 * R-1: the total is the sum of the member's frozen final points, so it is a
 * dash until a game's results are frozen and never a 0.
 *
 * R-2: a day can be below zero, because a miss takes points off. Those bars
 * hang below the line, and an item at zero or less keeps its points and
 * takes no part of the share bar.
 *
 * The record is this crew's finished games that the member played, the same
 * games `past_games` lists, so the count here and on Past games agree.
 */
export default function Record() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();

  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    const [record, board] = await Promise.all([
      backend.myRecord(crewId),
      backend.gameBoard(crewId),
    ]);

    /*
     * Item names are settings, not words this screen holds, and they come
     * from the newest game of the record rather than from whatever
     * `game_board` sent. The caller played every game in their own record,
     * so `scoring_config` answers for it, where the crew's current game
     * refuses a member who joined after it was set up. With no finished game
     * there is nothing to name.
     */
    const newest = record.games.at(-1);
    const config = newest ? await backend.scoringConfig(newest.game_id) : null;

    return { record, board, facts: gameFacts(board.game), config };
  }, [crewId]);

  const { data, failure, loading, refreshing, refresh } = useLoad(load, true);

  // `game_board` sends the game that ended last when none is next, so only
  // a game still ahead gives this screen a date to promise.
  const ahead = data?.facts.ahead ?? null;
  const figures = data ? recordFigures(data.record) : null;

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

        {data && figures ? (
          <>
            <Title
              title={RECORD_TITLE}
              subtitle={recordSubtitle(data.board.crew.name, figures.games, ahead?.firstDay ?? null)}
            />

            {figures.games === 0 ? (
              <Empty
                crewName={data.board.crew.name}
                firstDay={ahead?.firstDay ?? null}
                lastDay={ahead?.lastDay ?? null}
                crewId={crewId}
              />
            ) : (
              <Played record={data.record} figures={figures} config={data.config} crewId={crewId} />
            )}
          </>
        ) : null}

        {failure && !data ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

/** Screen 6: the three figures, the two charts and the two rows. */
function Played({
  record,
  figures,
  config,
  crewId,
}: {
  record: MyRecord;
  figures: RecordFigures;
  config: ScoringConfig | null;
  crewId: string | undefined;
}) {
  const shares = itemShares(record);

  return (
    <>
      <View style={styles.figures}>
        <Figure value={`${figures.wins}`} label={RECORD_FIGURES.wins} />
        <Figure value={pointsFigure(figures.totalPoints)} label={RECORD_FIGURES.total} />
        <Figure value={perDayFigure(figures.pointsADay)} label={RECORD_FIGURES.perDay} />
      </View>

      <View style={styles.chartCard}>
        <View style={styles.chartHead}>
          <Text style={styles.chartHeading}>{POINTS_BY_DAY_LABEL}</Text>
          <Text style={styles.chartTrailing}>All games</Text>
        </View>

        <RecordChart games={gameBars(record)} description={describe(record)} />
      </View>

      {shares.length > 0 ? (
        <View style={styles.chartCard}>
          <Text style={styles.chartHeading}>{BY_ITEM_LABEL}</Text>
          <ShareBar shares={shares} config={config} />
        </View>
      ) : null}

      <Card>
        {[
          <ValueRow
            key="best"
            label={bestDayRow(figures.bestDay).label}
            value={bestDayRow(figures.bestDay).value}
          />,
          <ValueRow
            key="past"
            label={PAST_GAMES_ROW}
            value={`${figures.games}`}
            chevron
            onPress={() =>
              crewId && router.push(`/past-games?crewId=${encodeURIComponent(crewId)}`)
            }
          />,
        ]}
      </Card>
    </>
  );
}

/**
 * Screen 11: no finished game yet. The chart keeps its place and says when
 * the first one starts, so the screen is never blank (check 22).
 */
function Empty({
  crewName,
  firstDay,
  lastDay,
  crewId,
}: {
  crewName: string;
  firstDay: string | null;
  lastDay: string | null;
  crewId: string | undefined;
}) {
  return (
    <>
      <View style={styles.chartCard}>
        <View style={styles.chartHead}>
          <Text style={styles.chartHeading}>{POINTS_BY_DAY_LABEL}</Text>
          <Text style={styles.chartTrailing}>All games</Text>
        </View>

        <EmptyRecordChart
          message={NO_GAMES_YET}
          from={firstDay === null ? null : shortDay(firstDay)}
          to={lastDay === null ? null : shortDay(lastDay)}
        />
      </View>

      <Card>
        {[
          <ValueRow
            key="first"
            label={FIRST_GAME_ROW}
            value={firstGameValue(crewName, firstDay)}
          />,
          <ValueRow
            key="rules"
            label={HOW_POINTS_WORK_ROW}
            value=""
            chevron
            onPress={() =>
              crewId && router.push(`/how-points-work?crewId=${encodeURIComponent(crewId)}`)
            }
          />,
        ]}
      </Card>

      <Footnote>{recordEmptyNote(firstDay)}</Footnote>
    </>
  );
}

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <View accessible accessibilityLabel={`${label}, ${value}`} style={styles.figure}>
      <Text style={styles.figureValue}>{value}</Text>
      <Text style={styles.figureLabel}>{label}</Text>
    </View>
  );
}

/**
 * Where the points came from: one band per item in the item's own colour,
 * then the list. R-2: an item at zero or less is listed with its points and
 * widens no band.
 */
function ShareBar({ shares, config }: { shares: ItemShare[]; config: ScoringConfig | null }) {
  const earning = shares.filter(share => share.share > 0);

  return (
    <>
      {earning.length > 0 ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.bands}>
          {earning.map(share => (
            <View
              key={share.item}
              style={[
                styles.band,
                { flexGrow: share.share, backgroundColor: tintFor(share.item) },
              ]}
            />
          ))}
        </View>
      ) : null}

      <View style={styles.shares}>
        {shares.map(share => (
          <View
            key={share.item}
            accessible
            accessibilityLabel={`${name(config, share)}, ${sharePoints(share.points)}`}
            style={styles.share}>
            <View style={[styles.dot, { backgroundColor: tintFor(share.item) }]} />
            <Text style={styles.shareName}>{name(config, share)}</Text>
            <Text style={styles.sharePoints}>{sharePoints(share.points)}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

/** The item's name as the settings hold it, never a word this screen picks. */
function name(config: ScoringConfig | null, share: ItemShare): string {
  return (config && itemOf(config, share.item)?.name) || share.item;
}

/** One group of bars per game, oldest first, the won one in yellow. */
function gameBars(record: MyRecord): GameBars[] {
  return record.games.map(game => ({
    key: game.game_id,
    days: [...game.by_day],
    won: game.outcome === 'winner',
    place: game.place === null ? '—' : ordinalText(game.place),
    when: axisDay(game.first_day),
  }));
}

function describe(record: MyRecord): string {
  const games = record.games
    .map(game => `${gameCaption(game.place, game.first_day)}, ${pointsFigure(game.final_points)}`)
    .join('. ');

  return `Your points by day, one group per game. ${games}.`;
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: space.x8,
    gap: space.x3,
  },
  waiting: {
    marginTop: space.x8,
  },
  figures: {
    flexDirection: 'row',
    backgroundColor: color.cell,
    borderRadius: CARD_RADIUS,
    paddingVertical: space.x4,
  },
  figure: {
    flex: 1,
    alignItems: 'center',
    gap: space.x1,
  },
  figureValue: {
    color: color.label,
    fontSize: text.title2,
    fontWeight: '700',
  },
  figureLabel: {
    color: color.label2,
    fontSize: text.footnote,
  },
  chartCard: {
    backgroundColor: color.cell,
    borderRadius: CARD_RADIUS,
    padding: space.x4,
    gap: space.x3,
  },
  chartHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.x3,
  },
  chartHeading: {
    color: color.label,
    fontSize: text.subhead,
    fontWeight: '700',
  },
  chartTrailing: {
    color: color.label2,
    fontSize: text.subhead,
  },
  bands: {
    flexDirection: 'row',
    gap: 3,
    height: 10,
  },
  band: {
    flexBasis: 0,
    borderRadius: radius.sm,
  },
  shares: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.x3,
  },
  share: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x1,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radius.capsule,
  },
  shareName: {
    color: color.label2,
    fontSize: text.footnote,
  },
  sharePoints: {
    color: color.label,
    fontSize: text.footnote,
    fontWeight: '600',
  },
});
