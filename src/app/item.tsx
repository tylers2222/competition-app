import { useCallback } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Card, Footnote, SectionLabel } from '@/components/Card';
import { DayChart } from '@/components/DayChart';
import { BackHeader, Title } from '@/components/Header';
import { tintFor } from '@/components/ItemIcon';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import {
  baselineReason,
  detailSubtitle,
  detailTitle,
  entryValue,
  localDateOf,
  nextStepFootnote,
  pointsText,
  privacyFootnote,
  totalRowLabel,
  whyLabel,
} from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { deviceTimeZone } from '@/lib/health-sync';
import { useLoad } from '@/lib/load';
import { type ItemKey, type Target, isItemKey, itemOf, targetOf } from '@/lib/scoring';
import { color, space } from '@/theme/tokens';

/**
 * J5.2, Item detail: the parts of one item's score, in words, with the
 * owner's own values. J1.3 is this screen (I-0): on a day that is not on
 * target there is no multiplier line and the title has no multiplier, which
 * falls out of the server sending no consistency row and no multiplier.
 *
 * I-4: nobody else can open this. The call it reads is caller-only.
 */
export default function ItemDetail() {
  const { gameId, item, date } = useLocalSearchParams<{
    gameId?: string;
    item?: string;
    date?: string;
  }>();

  const key: ItemKey | null = item && isItemKey(item) ? item : null;
  const localDate = date ?? localDateOf(new Date(), deviceTimeZone());

  const load = useCallback(async () => {
    if (!gameId || !key) throw new Error('no item');

    const [config, detail] = await Promise.all([
      backend.scoringConfig(gameId),
      backend.myItemDetail(gameId, key, localDate),
    ]);

    return { config, detail };
  }, [gameId, key, localDate]);

  const { data, failure, loading, refreshing, refresh } = useLoad(
    gameId && key ? load : null,
    true,
  );

  const detail = data?.detail ?? null;
  const config = data?.config ?? null;
  const scoringItem = config && key ? itemOf(config, key) : null;
  const today = localDateOf(new Date(), deviceTimeZone());

  /**
   * The detail call sends the target it scored against. `scoring_config` is
   * the fallback for an item the call has no target for, so the chart and
   * the footnotes still read against a number rather than dropping them.
   */
  const target: Target | null =
    detail && detail.target !== null
      ? { target: detail.target, target_max: detail.target_max }
      : config && key
        ? targetOf(config, key)
        : null;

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
        {loading && !detail ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {detail && key && scoringItem ? (
          <>
            <Title
              title={detailTitle(scoringItem.name, detail.multiplier)}
              subtitle={detailSubtitle(
                {
                  item: key,
                  dayWord: scoringItem.day_word,
                  status: detail.status,
                  streak: detail.streak,
                  value: detail.days.at(-1)?.value ?? null,
                  target,
                  deadlineAt: detail.deadline_at,
                  missPenalty: scoringItem.miss_penalty,
                  isToday: localDate === today,
                },
                new Date(),
                deviceTimeZone(),
              )}
            />

            <DayChart
              item={key}
              tint={tintFor(key)}
              days={detail.days}
              target={target}
              current={localDate}
            />

            <SectionLabel>{whyLabel(detail.total)}</SectionLabel>
            <Card>
              {[
                ...detail.entries.map(entry => (
                  <ValueRow
                    key={entry.factor}
                    label={
                      entry.factor === 'baseline' && detail.baseline_value !== null && !entry.reason
                        ? baselineReason(key, detail.baseline_value)
                        : entry.reason
                    }
                    value={entryValue(entry.factor, entry.points, detail.multiplier)}
                    // Tapping the multiplier line opens Multipliers.
                    onPress={
                      entry.factor === 'consistency' && gameId
                        ? () => router.push(`/multipliers?gameId=${encodeURIComponent(gameId)}`)
                        : undefined
                    }
                  />
                )),
                <ValueRow
                  key="total"
                  label={totalRowLabel(key, detail.status, localDate, today)}
                  value={pointsText(detail.total)}
                  strong
                />,
              ]}
            </Card>

            {nextStepFootnote(key, scoringItem.day_word, detail.next_step, target) ? (
              <Footnote>
                {nextStepFootnote(key, scoringItem.day_word, detail.next_step, target)}
              </Footnote>
            ) : null}
            <Footnote>{privacyFootnote(key, detail.total)}</Footnote>
          </>
        ) : null}

        {failure && !detail ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: space.x8,
    gap: space.x3,
  },
  waiting: {
    marginTop: space.x8,
  },
});
