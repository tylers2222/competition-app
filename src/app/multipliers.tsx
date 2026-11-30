import { useCallback } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader, Title } from '@/components/Header';
import { type Boost, ItemRow } from '@/components/ItemRow';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import { localDateOf, multiplierRowSubtitle, multiplierText, stepLabel } from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { type MultiplierRow, dayWordOf, itemOf } from '@/lib/scoring';
import { color, space } from '@/theme/tokens';

/**
 * J5.3, Multipliers: how a multiplier grows, where each of your streaks
 * stands, and the one that ended.
 *
 * M-1: "How one grows" is the steps in the settings, listed as they come.
 * Nothing on this screen is a literal.
 */
export default function Multipliers() {
  const { gameId } = useLocalSearchParams<{ gameId?: string }>();

  const load = useCallback(async () => {
    if (!gameId) throw new Error('no game');

    const [config, mine] = await Promise.all([
      backend.scoringConfig(gameId),
      backend.myMultipliers(gameId),
    ]);

    return { config, mine };
  }, [gameId]);

  const { data, failure, loading, refreshing, refresh } = useLoad(gameId ? load : null, true);

  // The caller's pinned zone for this game, as every screen reads it.
  const today = data ? localDateOf(new Date(), data.config.time_zone) : '';

  return (
    <Screen>
      {/* X-4's shape: a screen with a back button has the swipe back too.
          The root navigator turns gestures off by default, so a screen
          added later cannot grow a way back by accident. */}
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={color.label2} />
        }>
        <Title title="Multipliers" subtitle="Days in a row on target." />

        {loading && !data ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {data ? (
          <>
            <SectionLabel>How one grows</SectionLabel>
            <Card>
              {data.mine.steps.map(step => (
                <ValueRow
                  key={step.days}
                  label={stepLabel(step)}
                  value={multiplierText(step.multiplier)}
                />
              ))}
            </Card>

            {data.mine.items.length > 0 ? (
              <>
                <View style={styles.gap} />
                <SectionLabel>Yours now</SectionLabel>
                <Card inset>
                  {data.mine.items.map(row => (
                    <ItemRow
                      key={row.item}
                      item={row.item}
                      title={itemOf(data.config, row.item)?.name ?? row.item}
                      subtitle={multiplierRowSubtitle(row, dayWordOf(data.config, row.item))}
                      // J5.3: a live streak and one that today has not kept
                      // yet both draw their multiplier in white, the ended
                      // one draws ×1 in grey, and a streak below the first
                      // step has no multiplier to draw at all.
                      boost={chipForStreak(row)}
                      onPress={() =>
                        gameId &&
                        router.push(
                          `/item?gameId=${encodeURIComponent(gameId)}&item=${encodeURIComponent(row.item)}&date=${today}`,
                        )
                      }
                    />
                  ))}
                </Card>
              </>
            ) : null}

            <Footnote>A miss takes it back to ×1. So does a day your crew strikes.</Footnote>
          </>
        ) : null}

        {failure && !data ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

/**
 * The chip on a row of "Yours now" (J5.3). An ended streak is the only one
 * drawn grey, and the only one that shows ×1: a streak of one day carries
 * no multiplier yet, and a white "×1" would say it does.
 */
function chipForStreak(row: MultiplierRow): Boost | null {
  if (row.state === 'ended') return { multiplier: row.multiplier, applied: false };

  return row.multiplier > 1 ? { multiplier: row.multiplier, applied: true } : null;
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
