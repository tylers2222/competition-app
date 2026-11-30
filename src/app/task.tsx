import { useCallback } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import {
  crewSeesTask,
  entryValue,
  pointsText,
  taskHeadline,
  taskNextStepFootnote,
  taskSubtitle,
  whyLabel,
} from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { itemOf } from '@/lib/scoring';
import { LINE_BODY, color, radius, space, text } from '@/theme/tokens';

/**
 * J5.4, Task scored: the points and the reason, back at once.
 *
 * J1.5 is this screen (T-0): its "2 days in a row +1" line is the
 * multiplier line, because the consistency row is now a multiplier.
 *
 * SC-15: a scorer that returned nothing leaves the task waiting. The screen
 * says so and never shows a 0.
 */
export default function TaskScored() {
  const { gameId, taskId } = useLocalSearchParams<{ gameId?: string; taskId?: string }>();

  const load = useCallback(async () => {
    if (!gameId || !taskId) throw new Error('no task');

    const [config, result] = await Promise.all([
      backend.scoringConfig(gameId),
      backend.taskResult(taskId),
    ]);

    return { config, result };
  }, [gameId, taskId]);

  const { data, failure, loading } = useLoad(gameId && taskId ? load : null);

  const result = data?.result ?? null;
  const name = data && result ? itemOf(data.config, result.item)?.name ?? result.item : '';

  return (
    <Screen
      footer={
        // "Done" returns to where Log was opened: Log replaced itself with
        // this screen, so there is nothing of it left on the stack.
        <PrimaryButton label="Done" onPress={() => router.back()} />
      }>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading && !result ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {result ? (
          <>
            <View style={styles.head}>
              <Text style={styles.headline} accessibilityRole="header">
                {taskHeadline(result.total)}
              </Text>
              <Text style={styles.line}>{taskSubtitle(name, result.local_date)}</Text>
            </View>

            {result.status === 'scored' && result.total !== null ? (
              <>
                <SectionLabel>{whyLabel(result.total)}</SectionLabel>
                <Card>
                  {[
                    ...result.entries.map(entry => (
                      <ValueRow
                        key={entry.factor}
                        label={entry.reason}
                        value={entryValue(entry.factor, entry.points, result.multiplier)}
                      />
                    )),
                    <ValueRow
                      key="total"
                      label="This task"
                      value={pointsText(result.total)}
                      strong
                    />,
                  ]}
                </Card>

                {/* T-2: described tasks only, and it is the level's stored text. */}
                {result.level ? (
                  <>
                    <SectionLabel>What Jev said</SectionLabel>
                    <View style={styles.saidCard}>
                      <Text style={styles.said}>{result.level.description}</Text>
                    </View>
                  </>
                ) : null}

                {taskNextStepFootnote(result.next_step) ? (
                  <Footnote>{taskNextStepFootnote(result.next_step)}</Footnote>
                ) : null}
                <Footnote>{crewSeesTask(name, result.multiplier, result.total)}</Footnote>
              </>
            ) : (
              <Footnote>
                Jev could not score this one yet. It stays on your day and is scored as soon as a
                retry works.
              </Footnote>
            )}
          </>
        ) : null}

        {failure && !result ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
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
  head: {
    alignItems: 'center',
    gap: space.x2,
    marginTop: space.x14,
    marginBottom: space.x4,
  },
  headline: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  line: {
    color: color.label2,
    fontSize: text.body,
    textAlign: 'center',
  },
  saidCard: {
    backgroundColor: color.cell,
    borderRadius: radius.cell,
    padding: space.x4,
  },
  said: {
    color: color.label,
    fontSize: text.body,
    lineHeight: LINE_BODY,
  },
});
