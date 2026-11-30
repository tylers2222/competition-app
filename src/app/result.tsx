import { useCallback } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { PrimaryButton } from '@/components/Buttons';
import { Card, Footnote } from '@/components/Card';
import { BackHeader } from '@/components/Header';
import { PersonRow } from '@/components/PersonRow';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import {
  countText,
  crewAndDates,
  moneyText,
  outcomeLabel,
  owedCaption,
  owedRowLabel,
  owingCaption,
  owingRowLabel,
  winnerHeadline,
} from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { color, space, text } from '@/theme/tokens';

const FACE = 88;

/**
 * J4.1, Game result: who won, the final places, and what you owe.
 *
 * Shown on the first open after a game ends, once per player: Home opens it
 * on `what_waits.result_unseen`, and reading it here marks it seen. The
 * same screen opens from You > Past games, with `past=1`, which drops the
 * button on to the next game.
 *
 * E-1: the places and the points are the server's frozen result. Until it
 * has frozen, `players` is empty and the screen says so rather than drawing
 * a board that is about to change.
 */
export default function GameResult() {
  const { gameId, past } = useLocalSearchParams<{ gameId?: string; past?: string }>();

  const load = useCallback(async () => {
    if (!gameId) throw new Error('no game');

    const result = await backend.gameResult(gameId);

    if (!result.seen_at) await backend.markGameResultSeen(gameId);

    const urls = await backend.signedPhotoUrls(
      result.players.flatMap(player => (player.photo_path ? [player.photo_path] : [])),
    );

    return { result, urls };
  }, [gameId]);

  const { data, failure, loading } = useLoad(gameId ? load : null);

  const result = data?.result ?? null;
  const winners = result?.players.filter(player => player.outcome === 'winner') ?? [];
  const nextGame = result?.next_game ?? null;
  const fromPast = past === '1';

  const onNext = useCallback(() => {
    if (!nextGame) return;

    // N-1: the pot while its window is open, and Home once it has closed.
    if (nextGame.pot_window_open) {
      router.replace(`/pot?gameId=${encodeURIComponent(nextGame.id)}`);

      return;
    }

    router.replace('/');
  }, [nextGame]);

  return (
    <Screen
      footer={
        nextGame && !fromPast ? (
          <PrimaryButton label="Go to the new game" onPress={onNext} />
        ) : null
      }>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading && !result ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {result ? (
          <>
            <View style={styles.head}>
              <Avatar
                firstName={winners[0]?.first_name ?? null}
                photoUrl={winners[0]?.photo_path ? data?.urls[winners[0].photo_path] : null}
                size={FACE}
                ring
              />
              <Text style={styles.headline} accessibilityRole="header">
                {winnerHeadline(
                  winners.map(player =>
                    player.user_id === result.me ? 'You' : player.first_name?.trim() || 'Someone',
                  ),
                )}
              </Text>
              <Text style={styles.line}>
                {crewAndDates(result.crew.name, result.game.first_day, result.game.last_day)}
              </Text>
            </View>

            {result.players.length > 0 ? (
              <Card>
                {result.players.map(player => (
                  <PersonRow
                    key={player.user_id}
                    firstName={player.first_name}
                    photoUrl={player.photo_path ? data?.urls[player.photo_path] : null}
                    name={player.user_id === result.me ? 'You' : player.first_name ?? 'Them'}
                    subtitle={outcomeLabel(player.outcome)}
                    points={countText(player.final_points)}
                    place={{
                      // The frame numbers the places plainly; the ordinal is
                      // for a sentence, not for a column of five.
                      text: String(player.place),
                      winner: player.outcome === 'winner',
                    }}
                    highlight={player.user_id === result.me}
                  />
                ))}
              </Card>
            ) : (
              <Footnote>The final points are still being worked out.</Footnote>
            )}

            {/* P-3: the payer marks, the payee confirms, and each side opens
                the same screen from its own row. */}
            {result.my_debts.owing.length > 0 || result.my_debts.owed.length > 0 ? (
              <>
                <View style={styles.gap} />
                <Card>
                  {[
                    ...result.my_debts.owing.map(debt => (
                      <ValueRow
                        key={debt.debt_id}
                        label={owedRowLabel(debt.payee_first_name)}
                        value={moneyText(debt.amount_cents, debt.currency)}
                        strong
                        chevron
                        onPress={() =>
                          router.push(`/debt?debtId=${encodeURIComponent(debt.debt_id)}`)
                        }
                      />
                    )),
                    ...result.my_debts.owed.map(debt => (
                      <ValueRow
                        key={debt.debt_id}
                        label={owingRowLabel(debt.payer_first_name)}
                        value={moneyText(debt.amount_cents, debt.currency)}
                        strong
                        chevron
                        onPress={() =>
                          router.push(`/debt?debtId=${encodeURIComponent(debt.debt_id)}`)
                        }
                      />
                    )),
                  ]}
                </Card>

                {result.my_debts.owing[0] ? (
                  <Footnote>{owedCaption(result.my_debts.owing[0].payee_first_name)}</Footnote>
                ) : null}
                {result.my_debts.owed[0] ? (
                  <Footnote>{owingCaption(result.my_debts.owed[0].payer_first_name)}</Footnote>
                ) : null}
              </>
            ) : null}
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
  gap: {
    height: space.x4,
  },
  head: {
    alignItems: 'center',
    gap: space.x2,
    marginTop: space.x6,
    marginBottom: space.x6,
  },
  headline: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
    textAlign: 'center',
    marginTop: space.x3,
  },
  line: {
    color: color.label2,
    fontSize: text.body,
    textAlign: 'center',
  },
});
