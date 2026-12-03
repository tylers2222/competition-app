import { useCallback } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';

import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import { saveFailureMessage } from '@/lib/errors';
import { gameFacts } from '@/lib/game-facts';
import { useLoad } from '@/lib/load';
import {
  HOW_POINTS_WORK_TITLE,
  POINT_RULES_NOTE,
  POINT_RULE_GROUPS,
  countingStarts,
} from '@/lib/pre-game-copy';
import { color, space } from '@/theme/tokens';

/**
 * How points work (`?crewId=`), frame screen 7.
 *
 * The rules are the spec's own table (section 5), in its order and its
 * words. No point value and no multiplier size: those are still samples, so
 * the screen states the rule and nothing else. During a game `/multipliers`
 * reads the real steps from the settings.
 *
 * Only the subtitle comes from the server, so the table is the screen's
 * loading state as well as its answer: there is nothing here that waiting
 * could change.
 */
export default function HowPointsWork() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();

  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    return backend.gameBoard(crewId);
  }, [crewId]);

  const { data, failure, loading } = useLoad(load);

  return (
    <Screen>
      {/* X-4's shape: a screen with a back button has the swipe back too. */}
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Title
          title={HOW_POINTS_WORK_TITLE}
          // `game_board` sends the game that ended last when none is next,
          // and counting does not start on a day that has gone.
          subtitle={countingStarts(gameFacts(data?.game ?? null).ahead?.firstDay ?? null)}
        />

        {loading && !data ? (
          <View style={styles.waiting}>
            <ActivityIndicator color={color.label2} />
          </View>
        ) : null}

        {failure && !data ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}

        {POINT_RULE_GROUPS.map(group => (
          <View key={group.label}>
            <SectionLabel>{group.label}</SectionLabel>
            <Card>
              {group.rules.map(rule => (
                <ValueRow key={rule.line} label={rule.line} value={rule.says} />
              ))}
            </Card>
          </View>
        ))}

        <Footnote>{POINT_RULES_NOTE}</Footnote>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: space.x8,
  },
  waiting: {
    alignItems: 'flex-start',
    paddingTop: space.x2,
  },
});
