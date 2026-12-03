import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader, Title } from '@/components/Header';
import { ItemRow, type Trailing } from '@/components/ItemRow';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import {
  chipFor,
  dayLine,
  fixAlert,
  keepWarning,
  localDateOf,
  niceToHaveNames,
  ownSubtitle,
  pointsText,
  todayTotalLabel,
} from '@/lib/copy';
import { MESSAGES, failureKind, saveFailureMessage } from '@/lib/errors';
import { pushHealth } from '@/lib/health-sync';
import { useLoad } from '@/lib/load';
import {
  type DayItem,
  type Game,
  type MyDay,
  type ScoringConfig,
  itemOf,
  itemsInBucket,
} from '@/lib/scoring';
import { color, space } from '@/theme/tokens';

/**
 * J5.1, Your day: the six non-negotiables today, what each counted, which
 * carry a multiplier, and which streak could be lost today.
 *
 * J1.2 is this screen (D-0). The "+1 in a row" lines of journey 1 are the
 * chip, because journey 5 wins where they differ.
 */
export default function YourDay() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();
  const [fixing, setFixing] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    // The game window is what Health is read for, and the board is the one
    // call that has it. D-6: the read happens on open, on foreground and on
    // pull, which is every time this runs.
    const board = await backend.gameBoard(crewId);
    const game = board.game;

    if (!game) return { game: null, config: null, day: null };

    await pushHealth(game);

    // The game's own zone for this player, which is the zone the server
    // scores their days in (SC-16).
    const localDate = localDateOf(new Date(), game.time_zone);

    const [config, day] = await Promise.all([
      backend.scoringConfig(game.id),
      backend.myDay(game.id, localDate),
    ]);

    return { game, config, day };
  }, [crewId]);

  const { data, failure, loading, refreshing, refresh } = useLoad(crewId ? load : null, true);

  const { game = null, config = null, day = null } = data ?? {};

  /**
   * D-3: "Fix" re-reads Health for the day; if there is still nothing, the
   * alert names the deadline and the penalty from the settings.
   */
  const onFix = useCallback(
    async (row: DayItem) => {
      if (!game || !config || !day) return;
      setFixing(row.item);

      try {
        // X-17: a read or a write that did not get through says so. Without
        // this, "Fixing" flipped back to "Fix" with no message, and "Still
        // no food in Apple Health" could show when nothing was ever sent.
        const pushed = await pushHealth(game);

        if (pushed === 'offline' || pushed === 'failed') {
          Alert.alert(pushed === 'offline' ? MESSAGES.offline : MESSAGES.healthReadFailed);

          return;
        }

        const again = await backend.myDay(game.id, day.local_date);
        const now = again.items.find(entry => entry.item === row.item);

        if (!now || now.value === null) {
          const penalty = itemOf(config, row.item)?.miss_penalty ?? 0;
          const words = fixAlert(row.item, row.deadline_at, penalty, new Date(), game.time_zone);

          Alert.alert(words.title, words.body);
        }
      } catch (caught) {
        Alert.alert(saveFailureMessage(failureKind(caught)));
      } finally {
        setFixing(null);
        refresh();
      }
    },
    [config, day, game, refresh],
  );

  return (
    <Screen>
      {/* X-4's shape: a screen with a back button has the swipe back too.
          The root navigator turns gestures off by default, so a screen
          added later cannot grow a way back by accident. */}
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback={crewId ? `/home?crewId=${encodeURIComponent(crewId)}` : '/'} />

      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={color.label2} />
        }>
        <Title title="Today" subtitle={day ? dayLine(day.local_date, day.days_left) : undefined} />

        {loading && !day ? <ActivityIndicator color={color.label2} style={styles.waiting} /> : null}

        {day && config && game ? (
          <Day day={day} config={config} game={game} fixing={fixing} onFix={onFix} />
        ) : null}

        {failure && !day ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

function Day({
  day,
  config,
  game,
  fixing,
  onFix,
}: {
  day: MyDay;
  config: ScoringConfig;
  game: Game;
  fixing: string | null;
  onFix: (row: DayItem) => void;
}) {
  const now = new Date();
  const zone = game.time_zone;

  const openItem = (item: string) =>
    router.push(
      `/item?gameId=${encodeURIComponent(game.id)}&item=${encodeURIComponent(item)}&date=${day.local_date}`,
    );

  const openLog = (item?: string) =>
    router.push(
      `/log?gameId=${encodeURIComponent(game.id)}${item ? `&item=${encodeURIComponent(item)}` : ''}`,
    );

  // D-1: six rows in the order `scoring_items.sort_order` gives.
  const ordered = itemsInBucket(config, 'non_negotiable').flatMap(item => {
    const row = day.items.find(entry => entry.item === item.key);

    return row ? [{ item, row }] : [];
  });

  return (
    <>
      <SectionLabel trailing={todayTotalLabel(day.non_negotiable_total)}>
        Non-negotiables
      </SectionLabel>

      <Card inset>
        {ordered.map(({ item, row }) => (
          <ItemRow
            key={item.key}
            item={item.key}
            title={item.name}
            subtitle={ownSubtitle(row, item, now, zone)}
            alert={row.status === 'no_data' || row.status === 'no_data_penalised'}
            boost={chipFor(row)}
            trailing={trailingFor(row, item.measured_by, fixing, onFix, openLog)}
            // D-7: a row or its chip opens that item's detail.
            onPress={() => openItem(item.key)}
          />
        ))}
      </Card>

      <View style={styles.gap} />

      <Card inset>
        {[
          // Every task logged today: the item, its chip and its points.
          ...day.tasks.map(task => {
            const item = itemOf(config, task.item);

            return (
              <ItemRow
                key={task.task_id}
                item={task.item}
                title={item?.name ?? task.item}
                subtitle={task.status === 'waiting' ? 'Waiting for a score' : 'Logged today'}
                boost={task.multiplier === null ? null : { multiplier: task.multiplier, applied: true }}
                trailing={
                  task.points === null ? null : { kind: 'points', text: pointsText(task.points) }
                }
                onPress={() => router.push(`/task?gameId=${encodeURIComponent(game.id)}&taskId=${task.task_id}`)}
              />
            );
          }),

          // A nice-to-have whose streak needs a task today (D-5).
          ...day.nice_to_have_warnings
            .filter(warning => !day.tasks.some(task => task.item === warning.item))
            .map(warning => {
              const item = itemOf(config, warning.item);

              return (
                <ItemRow
                  key={`warn-${warning.item}`}
                  item={warning.item}
                  title={item?.name ?? warning.item}
                  subtitle={keepWarning(warning.item, null)}
                  boost={
                    warning.multiplier_held === null
                      ? null
                      : { multiplier: warning.multiplier_held, applied: false }
                  }
                  trailing={{ kind: 'action', label: 'Log', onPress: () => openLog(warning.item) }}
                />
              );
            }),

          <ItemRow
            key="anything"
            item="side_project"
            title="Did something else?"
            subtitle={niceToHaveNames(config)}
            trailing={{ kind: 'action', label: 'Log', onPress: () => openLog() }}
          />,
        ]}
      </Card>

      {/* D-7: the footnote opens Multipliers. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="A multiplier comes from days in a row on target. Tap to see what earned it."
        onPress={() => router.push(`/multipliers?gameId=${encodeURIComponent(game.id)}`)}>
        <Footnote>
          A multiplier comes from days in a row on target. Tap one to see what earned it.
        </Footnote>
      </Pressable>
    </>
  );
}

/**
 * The right-hand end of a row (D-1): points in white when final, grey while
 * the day is open, a yellow "Log" for a person-measured item with nothing
 * in, a red "Fix" for no data, and nothing when there is nothing yet.
 */
function trailingFor(
  row: DayItem,
  measuredBy: 'health' | 'person',
  fixing: string | null,
  onFix: (row: DayItem) => void,
  openLog: (item?: string) => void,
): Trailing | null {
  if (row.status === 'no_data') {
    return {
      kind: 'alert',
      label: fixing === row.item ? 'Fixing' : 'Fix',
      onPress: () => onFix(row),
    };
  }

  if (measuredBy === 'person' && row.value === null) {
    return { kind: 'action', label: 'Log', onPress: () => openLog(row.item) };
  }

  if (row.points === null) return null;

  return {
    kind: 'points',
    text: row.status === 'so_far' ? `${pointsText(row.points)} so far` : pointsText(row.points),
    soFar: row.status === 'so_far',
  };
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
