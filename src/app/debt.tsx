import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';

import { PrimaryButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader, ErrorText, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import {
  confirmedLabel,
  crewAndDates,
  debtCaption,
  debtTitle,
  markedLabel,
  moneyText,
  playedForThePot,
  stakeLabel,
  stepWhen,
  takesLabel,
} from '@/lib/copy';
import { debtMessage, failureKind, saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { color, space } from '@/theme/tokens';

/**
 * J4.2, Settle the pot: what is owed, what the pot holds, and the two
 * steps that close it.
 *
 * P-4: no screen or call here moves money, holds a payment detail or links
 * to a payment app. The two buttons write a time and nothing else.
 *
 * P-3: only the payer marks it paid and only the payee confirms, and only
 * after it is marked. Both buttons are drawn from `i_am`, and the database
 * refuses either way round.
 */
export default function Debt() {
  const { debtId } = useLocalSearchParams<{ debtId?: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!debtId) throw new Error('no debt');

    return backend.debtView(debtId);
  }, [debtId]);

  const { data: debt, failure, loading, refresh } = useLoad(debtId ? load : null);

  const settle = useCallback(
    async (step: 'mark' | 'confirm') => {
      if (!debtId) return;
      setBusy(true);
      setError(null);

      try {
        const result =
          step === 'mark'
            ? await backend.markDebtPaid(debtId)
            : await backend.confirmDebt(debtId);

        if (result.status !== 'ok') {
          setError(debtMessage(result.status, debt?.payer.first_name ?? null));

          return;
        }

        refresh();
      } catch (caught) {
        setError(saveFailureMessage(failureKind(caught)));
      } finally {
        setBusy(false);
      }
    },
    [debt?.payer.first_name, debtId, refresh],
  );

  const now = new Date();
  const canMark = debt?.i_am === 'payer' && debt.marked_paid_at === null;

  const canConfirm =
    debt?.i_am === 'payee' && debt.marked_paid_at !== null && debt.confirmed_at === null;

  return (
    <Screen
      footer={
        canMark || canConfirm ? (
          <View style={styles.footer}>
            {error ? <ErrorText>{error}</ErrorText> : null}
            <PrimaryButton
              label={canMark ? 'Mark as paid' : 'I got it'}
              busy={busy}
              onPress={() => void settle(canMark ? 'mark' : 'confirm')}
            />
          </View>
        ) : null
      }>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading && !debt ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {debt ? (
          <>
            <Title
              title={debtTitle(
                debt.i_am,
                debt.payer.first_name,
                debt.payee.first_name,
                debt.amount_cents,
                debt.currency,
              )}
              subtitle={crewAndDates(debt.crew.name, debt.game.first_day, debt.game.last_day)}
            />

            <SectionLabel>The pot</SectionLabel>
            <Card>
              <ValueRow
                label="Buy-in"
                value={moneyText(debt.pot.buy_in_cents, debt.pot.currency)}
              />
              <ValueRow
                label="Played for the pot"
                value={playedForThePot(debt.pot.players_in_pot, debt.pot.players)}
              />
              <ValueRow
                label={takesLabel(debt.payee.first_name)}
                value={moneyText(debt.pot.payee_takes_cents, debt.pot.currency)}
                strong
              />
            </Card>

            <SectionLabel>
              {stakeLabel(debt.i_am, debt.payer.first_name, debt.amount_cents, debt.currency)}
            </SectionLabel>
            <Card>
              <ValueRow
                label={markedLabel(debt.i_am, debt.payer.first_name)}
                value={stepWhen(debt.marked_paid_at, now)}
              />
              <ValueRow
                label={confirmedLabel(debt.i_am, debt.payee.first_name)}
                value={stepWhen(debt.confirmed_at, now)}
              />
            </Card>

            <Footnote>
              {debtCaption(debt.i_am, debt.payer.first_name, debt.payee.first_name)}
            </Footnote>
          </>
        ) : null}

        {failure && !debt ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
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
