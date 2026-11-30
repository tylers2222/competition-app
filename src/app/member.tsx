import { useCallback } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader } from '@/components/Header';
import { ItemRow } from '@/components/ItemRow';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import {
  localDateOf,
  memberDayLabel,
  memberFootnote,
  memberHeadline,
  memberSubtitle,
  pointsText,
} from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { type MemberDay, type ScoringConfig, firstStep, itemOf, itemsInBucket } from '@/lib/scoring';
import { color, space, text } from '@/theme/tokens';

const FACE = 64;

/**
 * J5.5, a member's game: their points per item, with their multipliers.
 *
 * G-1: the screen shows points, chips and streak lengths and nothing else,
 * and `member_game` carries nothing else either, so there is no raw value,
 * target, reason or task word to leak here.
 *
 * G-4: slice 1 has no challenge tap and no "Ask to see" button, so the rows
 * are not pressable.
 */
export default function Member() {
  const { gameId, userId } = useLocalSearchParams<{ gameId?: string; userId?: string }>();

  const load = useCallback(async () => {
    if (!gameId || !userId) throw new Error('no member');

    const [config, member] = await Promise.all([
      backend.scoringConfig(gameId),
      backend.memberGame(gameId, userId),
    ]);

    const urls = member.photo_path ? await backend.signedPhotoUrls([member.photo_path]) : {};

    return { config, member, urls };
  }, [gameId, userId]);

  const { data, failure, loading, refreshing, refresh } = useLoad(
    gameId && userId ? load : null,
    true,
  );

  const member = data?.member ?? null;
  // The caller's pinned zone for this game, as every screen reads it.
  const today = data ? localDateOf(new Date(), data.config.time_zone) : '';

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
        {loading && !member ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {member && data ? (
          <>
            <View style={styles.head}>
              <Avatar
                firstName={member.first_name}
                photoUrl={member.photo_path ? data.urls[member.photo_path] : null}
                size={FACE}
              />
              <View style={styles.headText}>
                <Text style={styles.name} accessibilityRole="header">
                  {member.first_name ?? 'Them'}
                </Text>
                <Text style={styles.line}>
                  {memberHeadline(member.place, member.joint, member.total, member.today)}
                </Text>
              </View>
            </View>

            {/* G-3: earlier days of this game, newest first. */}
            {member.days.map(day => (
              <MemberDayCard key={day.local_date} day={day} config={data.config} today={today} />
            ))}

            <Footnote>{memberFootnote(member.first_name)}</Footnote>
          </>
        ) : null}

        {failure && !member ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

function MemberDayCard({
  day,
  config,
  today,
}: {
  day: MemberDay;
  config: ScoringConfig;
  today: string;
}) {
  const now = new Date();
  const zone = config.time_zone;
  const stepDays = firstStep(config)?.days ?? null;

  const ordered = itemsInBucket(config, 'non_negotiable').flatMap(item => {
    const row = day.items.find(entry => entry.item === item.key);

    return row ? [{ item, row }] : [];
  });

  return (
    <>
      <SectionLabel>{memberDayLabel(day.local_date, today)}</SectionLabel>
      <Card inset>
        {[
          ...ordered.map(({ item, row }) => (
            <ItemRow
              key={item.key}
              item={item.key}
              title={item.name}
              subtitle={memberSubtitle(row, item, stepDays, now, zone)}
              boost={row.multiplier === null ? null : { multiplier: row.multiplier, applied: true }}
              trailing={
                row.points === null
                  ? null
                  : {
                      kind: 'points',
                      text:
                        row.status === 'so_far'
                          ? `${pointsText(row.points)} so far`
                          : pointsText(row.points),
                      soFar: row.status === 'so_far',
                    }
              }
            />
          )),
          ...day.tasks.map((task, index) => (
            <ItemRow
              key={`task-${index}`}
              item={task.item}
              title={itemOf(config, task.item)?.name ?? task.item}
              subtitle="Logged"
              boost={task.multiplier === null ? null : { multiplier: task.multiplier, applied: true }}
              trailing={
                task.points === null ? null : { kind: 'points', text: pointsText(task.points) }
              }
            />
          )),
        ]}
      </Card>
    </>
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    marginTop: space.x4,
  },
  headText: {
    flex: 1,
    gap: space.x1,
  },
  name: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  line: {
    color: color.label2,
    fontSize: text.body,
  },
});
