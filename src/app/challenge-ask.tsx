import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { PrimaryButton, TextButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { ErrorText, Title } from '@/components/Header';
import { ItemRow } from '@/components/ItemRow';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import {
  challengeRowTitle,
  challengeStepList,
  challengeTitle,
  pointsText,
  sourceSubtitle,
} from '@/lib/copy';
import { challengeRefusalMessage, failureKind, saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { itemOf } from '@/lib/scoring';
import { MIN_TAP, color, radius, space, text } from '@/theme/tokens';

/**
 * J2.2, Ask to challenge: one person cannot strike a score, so this asks the
 * crew and says what happens next.
 *
 * C-1: the three step lengths in the words come from
 * `challenge_preview.steps`, which reads the settings. Nothing here writes a
 * number of hours.
 *
 * C-2 and C-3: the database decides whether this score can be challenged at
 * all. The screen asks first (`challengeable`), says the reason in words
 * when it cannot, and draws no button to try anyway.
 */
export default function AskToChallenge() {
  const { scoredItemId } = useLocalSearchParams<{ scoredItemId?: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!scoredItemId) throw new Error('no score');

    const preview = await backend.challengePreview(scoredItemId);
    const config = await backend.scoringConfig(preview.game_id);

    return { preview, config };
  }, [scoredItemId]);

  const { data, failure, loading } = useLoad(scoredItemId ? load : null);

  const preview = data?.preview ?? null;

  /**
   * "Ask the crew" opens the challenge and writes the asker's yes with it
   * (C-4), then goes straight to the vote, where that yes already shows.
   *
   * X-17: a call that does not get through saves nothing and says so.
   */
  const onAsk = useCallback(async () => {
    if (!scoredItemId) return;
    setBusy(true);
    setError(null);

    try {
      const result = await backend.askChallenge(scoredItemId);

      if (result.status !== 'ok' || !result.challenge_id) {
        setError(challengeRefusalMessage(result.status));

        return;
      }

      // Replace: Back from the vote returns to the member's game, not to a
      // screen asking to open a challenge that is already open.
      router.replace(`/challenge?challengeId=${encodeURIComponent(result.challenge_id)}`);
    } catch (caught) {
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [scoredItemId]);

  const scoringItem = data && preview ? itemOf(data.config, preview.item) : null;

  return (
    <Screen
      footer={
        preview?.challengeable ? (
          <View style={styles.footer}>
            {error ? <ErrorText>{error}</ErrorText> : null}
            <PrimaryButton label="Ask the crew" busy={busy} onPress={() => void onAsk()} />
          </View>
        ) : null
      }>
      <View style={styles.nav}>
        <TextButton label="Cancel" onPress={() => router.back()} disabled={busy} />
        <Text style={styles.navTitle} accessibilityRole="header">
          Challenge
        </Text>
        <View style={styles.navSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading && !preview ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {preview && data && scoringItem ? (
          <>
            <Title
              title={challengeTitle(preview.challenged.first_name, preview.item_name)}
              subtitle="The crew decides together."
            />

            <View style={styles.gap} />

            <Card inset>
              <ItemRow
                item={preview.item}
                title={challengeRowTitle(preview.item_name, preview.local_date)}
                subtitle={sourceSubtitle(
                  scoringItem,
                  preview.status,
                  preview.at,
                  new Date(),
                  data.config.time_zone,
                )}
                boost={
                  preview.multiplier === null
                    ? null
                    : { multiplier: preview.multiplier, applied: true }
                }
                trailing={{
                  kind: 'points',
                  text: pointsText(preview.points),
                  struck: preview.struck,
                }}
              />
            </Card>

            {preview.challengeable ? (
              <>
                <SectionLabel>What happens next</SectionLabel>
                <Card>
                  {challengeStepList(preview.challenged.first_name, preview.steps).map(
                    (step, index) => (
                      <View key={step.title} style={styles.step}>
                        <View style={styles.number}>
                          <Text style={styles.numberText}>{index + 1}</Text>
                        </View>
                        <View style={styles.stepText}>
                          <Text style={styles.stepTitle}>{step.title}</Text>
                          <Text style={styles.stepBody}>{step.body}</Text>
                        </View>
                      </View>
                    ),
                  )}
                </Card>
              </>
            ) : (
              <Footnote>{challengeRefusalMessage(preview.refusal ?? 'not_allowed')}</Footnote>
            )}
          </>
        ) : null}

        {failure && !preview ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TAP,
    marginTop: space.x2,
  },
  navTitle: {
    flex: 1,
    color: color.label,
    fontSize: text.body,
    fontWeight: '700',
    textAlign: 'center',
  },
  navSpacer: {
    width: 72,
  },
  body: {
    paddingBottom: space.x8,
  },
  waiting: {
    marginTop: space.x8,
  },
  gap: {
    height: space.x4,
  },
  footer: {
    gap: space.x1,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.x3,
    paddingHorizontal: space.x4,
    paddingVertical: space.x3,
  },
  number: {
    width: 24,
    height: 24,
    borderRadius: radius.capsule,
    backgroundColor: color.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberText: {
    color: color.label,
    fontSize: text.footnote,
    fontWeight: '700',
  },
  stepText: {
    flex: 1,
    gap: 2,
  },
  stepTitle: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  stepBody: {
    color: color.label2,
    fontSize: text.subhead,
  },
});
