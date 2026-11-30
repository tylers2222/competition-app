import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { PrimaryButton, TextButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader, ErrorText, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import {
  periodLine,
  shortDay,
  showDeclineCaption,
  showOrDeclineTitle,
  showPersonLabel,
  valueText,
  wouldSeeLabel,
} from '@/lib/copy';
import { answerRequestMessage, failureKind, saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { dayWordOf } from '@/lib/scoring';
import { color, space } from '@/theme/tokens';

/**
 * J3.2, Show or decline: the owner sees exactly what the requester would
 * see, and that showing it cannot be taken back.
 *
 * R-2: the rows are `request_preview`'s, which is the same list
 * `shown_data` hands the requester afterwards. The screen computes none of
 * it.
 *
 * R-3: there is no path here or anywhere else that takes a shown answer
 * back, which is why the caption says so before either button.
 *
 * The frame draws no back button. This has one: R-4 makes no answer a
 * legitimate ending, so leaving without choosing has to be possible.
 */
export default function ShowOrDecline() {
  const { requestId } = useLocalSearchParams<{ requestId?: string }>();
  const [busy, setBusy] = useState<'shown' | 'declined' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!requestId) throw new Error('no request');

    const request = await backend.requestPreview(requestId);
    const config = await backend.scoringConfig(request.game_id);

    return { request, config };
  }, [requestId]);

  const { data, failure, loading } = useLoad(requestId ? load : null);

  const request = data?.request ?? null;

  const onAnswer = useCallback(
    async (answer: 'shown' | 'declined') => {
      if (!requestId) return;
      setBusy(answer);
      setError(null);

      try {
        const result = await backend.answerDataRequest(requestId, answer);

        if (result.status !== 'ok') {
          setError(answerRequestMessage(result.status));

          return;
        }

        router.back();
      } catch (caught) {
        setError(saveFailureMessage(failureKind(caught)));
      } finally {
        setBusy(null);
      }
    },
    [requestId],
  );

  const answered = request !== null && request.answer !== null;

  return (
    <Screen
      footer={
        request && !answered ? (
          <View style={styles.footer}>
            {error ? <ErrorText>{error}</ErrorText> : null}
            <PrimaryButton
              label={showPersonLabel(request.requester.first_name)}
              busy={busy === 'shown'}
              disabled={busy === 'declined'}
              onPress={() => void onAnswer('shown')}
            />
            <TextButton
              label="Decline"
              busy={busy === 'declined'}
              disabled={busy === 'shown'}
              onPress={() => void onAnswer('declined')}
            />
          </View>
        ) : null
      }>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading && !request ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {request && data ? (
          <>
            <Title
              title={showOrDeclineTitle(request.requester.first_name, request.item_name)}
              subtitle={periodLine(request.period, request.first_day, request.last_day)}
            />

            <SectionLabel>{wouldSeeLabel(request.requester.first_name)}</SectionLabel>
            <Card>
              {request.rows.map(row => (
                <ValueRow
                  key={row.local_date}
                  label={shortDay(row.local_date)}
                  // X-15: a day with nothing in it says so, never a 0.
                  value={row.value === null ? 'No data' : valueText(request.item, row.value)}
                />
              ))}
            </Card>

            <Footnote>
              {showDeclineCaption(
                request.requester.first_name,
                dayWordOf(data.config, request.item),
              )}
            </Footnote>

            {answered ? <Footnote>You already answered this.</Footnote> : null}
          </>
        ) : null}

        {failure && !request ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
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
  footer: {
    gap: space.x1,
  },
});
