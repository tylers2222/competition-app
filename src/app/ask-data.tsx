import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { PrimaryButton, TextButton } from '@/components/Buttons';
import { Footnote, SectionLabel } from '@/components/Card';
import { ErrorText, Title } from '@/components/Header';
import { Chip, ChipRow, Segment, SegmentedRow } from '@/components/Picks';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import {
  askDataCaption,
  askDataSubtitle,
  askDataTitle,
  askPersonLabel,
  periodLabel,
} from '@/lib/copy';
import { askRequestMessage, failureKind, saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import type { ItemKey, RequestPeriod } from '@/lib/scoring';
import { MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * J3.1, Ask to see: one owner, one thing, one period (DM step 5).
 *
 * R-1: one open request per owner and item, and the same item and period
 * cannot be asked twice. `request_options` says which of the two a choice
 * would hit, so the button is already off and the reason already on screen
 * before anything is sent.
 *
 * The periods are the server's: "This game so far" is fixed from the game's
 * first day to today when the ask is made, not by this screen.
 */
export default function AskToSee() {
  const { gameId, userId } = useLocalSearchParams<{ gameId?: string; userId?: string }>();
  const [picked, setPicked] = useState<ItemKey | null>(null);
  const [period, setPeriod] = useState<RequestPeriod>('game_so_far');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!gameId || !userId) throw new Error('no owner');

    return backend.requestOptions(gameId, userId);
  }, [gameId, userId]);

  const { data: options, failure, loading } = useLoad(gameId && userId ? load : null);

  // The frame opens with the first item chosen, which is `sort_order` 1.
  const item = picked ?? options?.items[0]?.item ?? null;
  const chosen = options?.items.find(entry => entry.item === item) ?? null;
  const owner = options?.owner.first_name ?? null;

  const refusal = chosen?.open_request_id
    ? 'already_open'
    : chosen?.answered_periods.includes(period)
      ? 'already_answered'
      : null;

  const onAsk = useCallback(async () => {
    if (!gameId || !userId || !item) return;
    setBusy(true);
    setError(null);

    try {
      const result = await backend.askDataRequest(gameId, userId, item, period);

      if (result.status !== 'ok') {
        setError(askRequestMessage(result.status, owner));

        return;
      }

      // Back to their game, where the ask now waits for them to answer.
      router.back();
    } catch (caught) {
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [gameId, item, owner, period, userId]);

  return (
    <Screen
      footer={
        <View style={styles.footer}>
          {error ? <ErrorText>{error}</ErrorText> : null}
          {refusal ? <ErrorText>{askRequestMessage(refusal, owner)}</ErrorText> : null}
          <PrimaryButton
            label={askPersonLabel(owner)}
            disabled={!options?.can_ask || !item || refusal !== null}
            busy={busy}
            onPress={() => void onAsk()}
          />
        </View>
      }>
      <View style={styles.nav}>
        <TextButton label="Cancel" onPress={() => router.back()} disabled={busy} />
        <Text style={styles.navTitle} accessibilityRole="header">
          {askPersonLabel(owner)}
        </Text>
        <View style={styles.navSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading && !options ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {options ? (
          <>
            <Title title={askDataTitle(owner)} subtitle={askDataSubtitle(owner)} />

            <SectionLabel>What</SectionLabel>
            <ChipRow>
              {options.items.map(entry => (
                <Chip
                  key={entry.item}
                  label={entry.name}
                  selected={item === entry.item}
                  onPress={() => setPicked(entry.item)}
                />
              ))}
            </ChipRow>

            <SectionLabel>For</SectionLabel>
            <SegmentedRow>
              {options.periods.map(entry => (
                <Segment
                  key={entry.period}
                  label={periodLabel(entry.period)}
                  selected={period === entry.period}
                  onPress={() => setPeriod(entry.period)}
                />
              ))}
            </SegmentedRow>

            <Footnote>{askDataCaption(owner)}</Footnote>
          </>
        ) : null}

        {failure && !options ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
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
  footer: {
    gap: space.x1,
  },
});
