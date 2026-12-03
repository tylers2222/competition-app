import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';

import { BarChart } from '@/components/BarChart';
import type { Bar } from '@/components/BarChart';
import { TextButton } from '@/components/Buttons';
import { Card, Footnote } from '@/components/Card';
import { BackHeader, Title } from '@/components/Header';
import { tintFor } from '@/components/ItemIcon';
import { Screen } from '@/components/Screen';
import { Segmented } from '@/components/Segmented';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import { valueText, weekdayShort } from '@/lib/copy';
import { MESSAGES, saveFailureMessage } from '@/lib/errors';
import { useHealthHistory } from '@/lib/health-history';
import type { HealthDay, HealthItem, HealthWindow } from '@/lib/health-history';
import { SPANS, asHealthItem, itemHistory } from '@/lib/item-history';
import type { ItemHistory, Span } from '@/lib/item-history';
import { gameFacts, playsGame } from '@/lib/game-facts';
import { useLoad } from '@/lib/load';
import { onTarget } from '@/lib/on-target';
import {
  AVERAGE_LABEL,
  BY_WEEKDAY_LABEL,
  NO_TARGET_YET,
  TODAY_LABEL,
  axisDay,
  chartHeading,
  chartValue,
  emptyDayNote,
  itemFactRows,
  itemNote,
  spanLabel,
  targetLineLabel,
  targetSubtitle,
  weekdayInitial,
} from '@/lib/pre-game-copy';
import { dayWordOf, itemOf, targetOf } from '@/lib/scoring';
import type { ScoringConfig } from '@/lib/scoring';
import { color, space, text } from '@/theme/tokens';

/**
 * One item over the last 7 or 30 days (`?crewId=&item=`), frame screens 2, 3
 * and 10.
 *
 * Every day on this screen is read from Apple Health on the phone and none of
 * it is sent anywhere (N-1). The server is asked only for the game's dates,
 * its Health settings and the member's own target.
 *
 * N-3: the target comes from `scoring_config` for this member and game, and
 * is never written into the app. With no game there is no target, and the
 * screen is plain numbers (N-5).
 */
export default function History() {
  const { crewId, item } = useLocalSearchParams<{ crewId?: string; item?: string }>();
  const [span, setSpan] = useState<Span>(SPANS[0]);

  const key = asHealthItem(item);

  const load = useCallback(async () => {
    if (!crewId || !key) throw new Error('no item');

    const board = await backend.gameBoard(crewId);
    const facts = gameFacts(board.game);

    /*
     * `scoring_config` refuses a caller who is not a player in the game
     * (`plays_game`), and `game_board` sends the game that ended last when
     * none is next. Reading either would turn this screen into an error for
     * the member who joined after the game was set up, or draw a finished
     * game's target line. Neither has targets, and no targets is a state
     * this screen already draws (N-5).
     */
    const config =
      board.game && facts.hasTargets && playsGame(board)
        ? await backend.scoringConfig(board.game.id)
        : null;

    const named = config && itemOf(config, key);

    const name = named
      ? named.name
      : (await backend.myProfileView(crewId)).sources.find(source => source.item === key)?.name;

    // An item the settings do not name is not an item this screen can draw,
    // so the screen says so rather than opening with no title.
    if (!name) throw new Error('unknown item');

    return { board, facts, config, name };
  }, [crewId, key]);

  const { data, failure, loading, refreshing, refresh } = useLoad(load, true);

  /**
   * What the phone reads Health with. The zone and the settings of a game
   * that has ended are still the right ones to read days with, so this does
   * not ask what state it is in. It has to keep its identity between
   * renders, or the read would start again on every one of them.
   */
  const window: HealthWindow | null = useMemo(() => data?.facts.window ?? null, [data]);

  // Null holds the read until the screen knows whether there is a game, so
  // the days are never read in the wrong zone (the contract, SC-16).
  const health = useHealthHistory(data ? span : null, window);

  return (
    <Screen>
      {/* X-4's shape: a screen with a back button has the swipe back too. */}
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            // Pulling down re-reads the phone's Health days as well as the
            // game. The days are most of this screen, and nothing else on it
            // asks for them again.
            onRefresh={() => {
              refresh();
              health.refresh();
            }}
            tintColor={color.label2}
          />
        }>
        {loading && !data ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {data && key ? (
          <>
            <Title
              title={data.name}
              subtitle={targetSubtitle(
                key,
                data.config ? targetOf(data.config, key) : null,
                data.config ? dayWordOf(data.config, key) : 'days',
              )}
            />

            <Segmented
              options={SPANS}
              selected={span}
              label={option => spanLabel(option)}
              onSelect={setSpan}
            />

            {health.state.status === 'loading' ? (
              <View style={styles.placeholder}>
                <ActivityIndicator color={color.label2} />
                <Text style={styles.waitingLine}>Reading Apple Health</Text>
              </View>
            ) : null}

            {health.state.status === 'failed' ? (
              <View style={styles.placeholder}>
                <Text style={styles.waitingLine} accessibilityRole="alert">
                  {MESSAGES.healthReadFailed}
                </Text>
                <TextButton label="Try again" onPress={health.refresh} />
              </View>
            ) : null}

            {health.state.status === 'ready' ? (
              <Days
                item={key}
                span={span}
                days={health.state.days}
                config={data.config}
                firstDay={data.facts.ahead?.firstDay ?? null}
              />
            ) : null}
          </>
        ) : null}

        {failure && !data ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

/**
 * The chart, the figures and the note, once the phone has read its days.
 *
 * A window with nothing in it is not an error and says nothing about
 * permission: refused and empty look the same to the app (N-2). It draws its
 * ticks, keeps the one figure that counts days, and the note says how to
 * share the data and what a missing day will cost.
 */
function Days({
  item,
  span,
  days,
  config,
  firstDay,
}: {
  item: HealthItem;
  span: Span;
  days: readonly HealthDay[];
  config: ScoringConfig | null;
  firstDay: string | null;
}) {
  const history = itemHistory(config, item, days);
  const tint = tintFor(item);
  const empty = history.facts.withData === 0;

  return (
    <>
      <BarChart
        heading={chartHeading(item)}
        trailing={history.target ? targetLineLabel(item, history.target) : NO_TARGET_YET}
        tint={tint}
        bars={dayBars(item, history, span)}
        target={history.target?.target ?? null}
        axis={span === 30 ? axisOf(history) : undefined}
        description={describe(item, history)}
      />

      <Card>
        {itemFactRows(item, history.facts, config ? dayWordOf(config, item) : 'days').map(fact => (
          <ValueRow key={fact.label} label={fact.label} value={fact.value} />
        ))}
      </Card>

      {history.byWeekday ? (
        <BarChart
          heading={BY_WEEKDAY_LABEL}
          trailing={AVERAGE_LABEL}
          tint={tint}
          bars={history.byWeekday.map(day => ({
            key: day.local_date,
            value: day.average,
            onTarget:
              config === null || day.average === null ? null : onTarget(config, item, day.average),
            label: weekdayInitial(day.local_date),
          }))}
          target={history.target?.target ?? null}
          description={weekdayDescription(item, history)}
        />
      ) : null}

      <Footnote>{empty ? emptyDayNote(item) : itemNote(firstDay)}</Footnote>
    </>
  );
}

/**
 * The bars. On 7 days each one carries its weekday and its value, with today
 * bold; 30 of those would not fit, so the 30-day chart labels its axis
 * instead.
 */
function dayBars(item: HealthItem, history: ItemHistory, span: Span): Bar[] {
  const last = history.bars.length - 1;

  return history.bars.map((bar, index) => ({
    key: bar.local_date,
    value: bar.value,
    onTarget: bar.onTarget,
    label: span === 7 ? weekdayShort(bar.local_date) : undefined,
    caption: span === 7 ? chartValue(item, bar.value) : undefined,
    strong: index === last,
  }));
}

/** The 30-day chart's three labels: the first day, the middle, and today. */
function axisOf(history: ItemHistory) {
  const first = history.bars[0];
  const middle = history.bars[Math.floor(history.bars.length / 2)];

  if (!first || !middle) return undefined;

  return [
    { text: axisDay(first.local_date) },
    { text: axisDay(middle.local_date) },
    { text: TODAY_LABEL, strong: true },
  ];
}

/** VoiceOver cannot read a row of rectangles, so the chart says it in words. */
function describe(item: HealthItem, history: ItemHistory): string {
  const listed = history.bars
    .map(
      bar =>
        `${weekdayShort(bar.local_date)} ${bar.value === null ? 'no data' : valueText(item, bar.value)}`,
    )
    .join(', ');

  return `Your last ${history.bars.length} days. ${listed}.`;
}

function weekdayDescription(item: HealthItem, history: ItemHistory): string {
  const listed = (history.byWeekday ?? [])
    .map(
      day =>
        `${weekdayShort(day.local_date)} ${day.average === null ? 'no data' : valueText(item, day.average)}`,
    )
    .join(', ');

  return `Your average by day of the week. ${listed}.`;
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: space.x8,
    gap: space.x3,
  },
  waiting: {
    marginTop: space.x8,
  },
  placeholder: {
    minHeight: 180,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.x3,
  },
  waitingLine: {
    color: color.label2,
    fontSize: text.subhead,
    textAlign: 'center',
  },
});
