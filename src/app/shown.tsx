import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { SecondaryButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader, Title } from '@/components/Header';
import { tintFor } from '@/components/ItemIcon';
import { Screen } from '@/components/Screen';
import { ShownChart } from '@/components/ShownChart';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import {
  dayWord,
  shortDay,
  shownCaption,
  shownSubtitle,
  shownTitle,
  valueText,
} from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { dayWordOf } from '@/lib/scoring';
import { color, space } from '@/theme/tokens';

/**
 * J3.3, Shown: the days somebody showed you, for good.
 *
 * R-5: only the requester can read these values, and the owner's target is
 * not in the answer at all, so there is nothing here to draw it from.
 * Reading `shown_data` is also what marks the answer seen and takes its row
 * off Home.
 *
 * R-6: "Challenge a night" opens the list of the days that were shown; each
 * one goes to Ask to challenge, where the rules C-2 and C-3 decide.
 */
export default function Shown() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  const [choosing, setChoosing] = useState(false);

  const load = useCallback(async () => {
    if (!requestId) throw new Error('no request');

    const shown = await backend.shownData(requestId);
    const config = await backend.scoringConfig(shown.game_id);

    return { shown, config };
  }, [requestId]);

  const { data, failure, loading } = useLoad(requestId ? load : null);

  const shown = data?.shown ?? null;

  // A day with no score behind it has nothing to challenge (G-5).
  const challengeable = shown?.rows.filter(row => row.scored_item_id !== null) ?? [];
  const nightWord = data && shown ? dayWord(dayWordOf(data.config, shown.item), 1) : 'day';

  return (
    <Screen
      footer={
        shown && challengeable.length > 0 && !choosing ? (
          <SecondaryButton
            label={`Challenge a ${nightWord}`}
            onPress={() => setChoosing(true)}
          />
        ) : null
      }>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading && !shown ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {shown ? (
          <>
            <Title
              title={shownTitle(shown.owner.first_name, shown.item_name)}
              subtitle={shownSubtitle(shown.owner.first_name)}
            />

            <View style={styles.gap} />

            <ShownChart
              item={shown.item}
              tint={tintFor(shown.item)}
              rows={shown.rows}
              ownerFirstName={shown.owner.first_name}
            />

            <Footnote>{shownCaption(shown.owner.first_name, shown.item)}</Footnote>

            {choosing ? (
              <>
                <SectionLabel>{`Which ${nightWord}?`}</SectionLabel>
                <Card>
                  {challengeable.map(row => (
                    <ValueRow
                      key={row.local_date}
                      label={shortDay(row.local_date)}
                      value={
                        row.value === null ? 'No data' : valueText(shown.item, row.value)
                      }
                      chevron
                      onPress={() =>
                        row.scored_item_id &&
                        router.push(
                          `/challenge-ask?scoredItemId=${encodeURIComponent(row.scored_item_id)}`,
                        )
                      }
                    />
                  ))}
                </Card>
                <Footnote>
                  {`The points under each ${nightWord} are what the crew already sees.`}
                </Footnote>
              </>
            ) : null}
          </>
        ) : null}

        {failure && !shown ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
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
