import { useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { TextButton } from '@/components/Buttons';
import { Card, Footnote } from '@/components/Card';
import { BackHeader, Title } from '@/components/Header';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import { saveFailureMessage } from '@/lib/errors';
import type { GetReadyState, GetReadyStep } from '@/lib/get-ready';
import { useGetReady } from '@/lib/get-ready';
import { useHealthHistory } from '@/lib/health-history';
import type { HealthHistoryState } from '@/lib/health-history';
import { useLoad } from '@/lib/load';
import { WINDOW_DAYS } from '@/lib/pre-game-days';
import {
  GET_READY_CHECKING,
  GET_READY_NOTE,
  HEALTH_FAILED,
  getReadySubtitle,
  stepAction,
  stepDetail,
  stepTitle,
} from '@/lib/pre-game-home-copy';
import { MIN_TAP, color, space, text } from '@/theme/tokens';

/**
 * Get ready, `?crewId=`. The four things that would cost points on the first
 * day or need a choice before it, and nothing else (G-1: the app sends no
 * notifications, so there is no row for them).
 *
 * A row that is not done opens the screen that fixes it. A Health row opens
 * that item, where the note says how to send it from Apple Health, and never
 * the onboarding Health screen, which cannot ask Apple twice (G-2).
 *
 * The pot, the goal and the weight are read again every time this screen
 * comes back into focus (`useGetReady`). A choice saved on /pot goes to Home
 * instead, which reads them for its button.
 */
export default function GetReady() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();

  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    return backend.gameBoard(crewId);
  }, [crewId]);

  const { data: board, failure, refreshing, refresh } = useLoad(crewId ? load : null);
  const game = board?.game ?? null;

  const healthWindow = useMemo(
    () => (game ? { timeZone: game.time_zone, settings: game.health } : null),
    [game],
  );

  const health = useHealthHistory(board ? WINDOW_DAYS : null, healthWindow);
  const state = useGetReady(crewId ?? null, health.state);
  const steps = state.status === 'ready' ? state.steps : null;

  // The pot, the goal and the weight read again on their own when the member
  // comes back from the screen that changes them (`useGetReady`). A pull
  // reaches the two reads this screen owns.
  const retryHealth = health.refresh;
  const retryProfile = state.status === 'failed' ? state.retry : null;
  const unreachable = state.status === 'failed' || (failure !== null && !board);

  const onRefresh = useCallback(() => {
    refresh();
    retryHealth();
    retryProfile?.();
  }, [refresh, retryHealth, retryProfile]);

  return (
    <Screen>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <Title
        title="Get ready"
        subtitle={subtitleFor(state, health.state, game?.first_day ?? null)}
      />

      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.label2} />
        }>
        {steps ? (
          <View style={styles.list}>
            <Card>
              {steps.map(step => (
                <StepRow
                  key={step.row}
                  step={step}
                  health={health.state}
                  crewId={crewId ?? ''}
                  gameId={game?.id ?? null}
                  onRetryHealth={retryHealth}
                />
              ))}
            </Card>
            <Footnote>{GET_READY_NOTE}</Footnote>
          </View>
        ) : null}

        {state.status === 'checking' && !unreachable ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {unreachable ? (
          <View style={styles.list}>
            <Footnote>{saveFailureMessage(failure ?? 'other')}</Footnote>
            <TextButton label="Try again" onPress={onRefresh} />
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

/** A count made without the Health read would call unread rows missing. */
function subtitleFor(
  state: GetReadyState,
  health: HealthHistoryState,
  firstDay: string | null,
): string {
  if (state.status === 'failed') return '';

  if (state.status === 'checking') return GET_READY_CHECKING;

  return health.status === 'failed' ? `${HEALTH_FAILED}.` : getReadySubtitle(state.steps, firstDay);
}

function StepRow({
  step,
  health,
  crewId,
  gameId,
  onRetryHealth,
}: {
  step: GetReadyStep;
  health: HealthHistoryState;
  crewId: string;
  gameId: string | null;
  onRetryHealth: () => void;
}) {
  const done = step.missing.length === 0;
  // A read that did not answer is not an empty week, and the app cannot tell
  // a refusal from an empty one either (N-2). The two Health rows say the
  // read failed and offer it again rather than naming what is missing.
  const failed = health.status === 'failed' && isHealthRow(step);
  const detail = failed ? HEALTH_FAILED : stepDetail(step, WINDOW_DAYS);
  const action = failed ? 'Try again' : stepAction(step);
  const fix = failed ? onRetryHealth : () => router.push(stepHref(step, crewId, gameId));

  return (
    <View style={styles.row}>
      <SymbolView
        name={done && !failed ? 'checkmark.circle.fill' : 'circle'}
        size={24}
        tintColor={done && !failed ? color.tint : color.separator}
        fallback={<Text style={styles.tickFallback}>{done && !failed ? '✓' : '○'}</Text>}
      />
      <View accessible accessibilityLabel={`${stepTitle(step)}. ${detail}${done && !failed ? '. Done' : ''}`} style={styles.labels}>
        <Text style={styles.title}>{stepTitle(step)}</Text>
        <Text style={[styles.detail, !done && isHealthRow(step) && styles.detailAlert]}>{detail}</Text>
      </View>

      {done && !failed ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${action} ${stepTitle(step)}`}
          onPress={fix}
          hitSlop={8}
          style={({ pressed }) => [styles.actionTap, pressed && styles.pressed]}>
          <Text style={styles.action}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

function isHealthRow(step: GetReadyStep): boolean {
  return step.row === 'sleep_and_steps' || step.row === 'food';
}

/** The spec's "If not" column. Every row leads somewhere (check 1). */
function stepHref(step: GetReadyStep, crewId: string, gameId: string | null): string {
  const history = (item: string) =>
    `/history?crewId=${encodeURIComponent(crewId)}&item=${encodeURIComponent(item)}`;

  switch (step.row) {
    case 'sleep_and_steps':
      // The item the row named. Both missing opens sleep, the first of them.
      return history(step.missing[0] ?? 'sleep');
    case 'food':
      return history('eat');
    case 'pot':
      return `/pot?gameId=${encodeURIComponent(gameId ?? '')}`;
    case 'goal_and_weight':
      return step.missing[0] === 'weight' ? '/you-weight' : '/you-goal';
  }
}

const styles = StyleSheet.create({
  body: {
    paddingBottom: space.x8,
  },
  list: {
    marginTop: space.x6,
  },
  waiting: {
    marginTop: space.x8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    minHeight: 60,
    paddingHorizontal: space.x4,
    paddingVertical: space.x2,
  },
  labels: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  detail: {
    color: color.label2,
    fontSize: text.subhead,
  },
  detailAlert: {
    color: color.alert,
  },
  actionTap: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
  },
  action: {
    color: color.tint,
    fontSize: text.body,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.6,
  },
  tickFallback: {
    color: color.tint,
    fontSize: text.body,
    fontWeight: '700',
  },
});
