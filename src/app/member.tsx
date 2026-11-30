import { useCallback } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { SecondaryButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader } from '@/components/Header';
import { ItemRow } from '@/components/ItemRow';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import {
  askToSeeDataLabel,
  canSeeLine,
  declineCardLine,
  declineCardTitle,
  localDateOf,
  memberDayLabel,
  memberFootnote,
  memberHeadline,
  memberSubtitle,
  periodLabel,
  pointsText,
} from '@/lib/copy';
import { saveFailureMessage } from '@/lib/errors';
import { useLoad } from '@/lib/load';
import {
  type MemberDay,
  type MemberGame,
  type ScoringConfig,
  firstStep,
  itemOf,
  itemsInBucket,
} from '@/lib/scoring';
import { color, radius, space, text } from '@/theme/tokens';

const FACE = 64;

/**
 * J5.5 and J2.1, a member's game: their points per item, with their
 * multipliers, and in slice 2 the two ways to question them.
 *
 * G-1: the screen shows points, chips and streak lengths and nothing else,
 * and `member_game` carries nothing else either, so there is no raw value,
 * target, reason or task word to leak here.
 *
 * G-5: tapping a scored row opens Ask to challenge. Whether a row can be
 * tapped is the server's `challengeable`, which already holds C-2 and C-3:
 * no points yet, no data, already challenged, struck, or an ended game.
 *
 * R-7: a decline, or an unanswered request, is a card every player sees on
 * this screen until the game ends.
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
  const shown = member?.my_requests.filter(request => request.answer === 'shown') ?? [];

  return (
    <Screen
      footer={
        member?.can_ask_data ? (
          <SecondaryButton
            label={askToSeeDataLabel(member.first_name)}
            onPress={() =>
              gameId &&
              userId &&
              router.push(
                `/ask-data?gameId=${encodeURIComponent(gameId)}&userId=${encodeURIComponent(userId)}`,
              )
            }
          />
        ) : null
      }>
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

            {/* J3.4: the decline is public for the rest of the game. */}
            {member.declines.map(card => (
              <View key={card.request_id} style={styles.declineCard}>
                <Text style={styles.declineTitle}>
                  {declineCardTitle(card.item_name, card.answer, card.requester_first_name)}
                </Text>
                <Text style={styles.declineLine}>
                  {declineCardLine(
                    card.requester_first_name,
                    card.asked_at,
                    card.period,
                    new Date(),
                    data.config.time_zone,
                  )}
                </Text>
              </View>
            ))}

            {/* R-5: what they showed you stays open to you from here. */}
            {shown.length > 0 ? (
              <>
                <View style={styles.gap} />
                <Card>
                  {shown.map(request => (
                    <ValueRow
                      key={request.request_id}
                      label={canSeeLine(
                        member.first_name,
                        itemOf(data.config, request.item)?.name ?? request.item,
                      )}
                      value={periodLabel(request.period)}
                      chevron
                      onPress={() =>
                        router.push(
                          `/shown?requestId=${encodeURIComponent(request.request_id)}`,
                        )
                      }
                    />
                  ))}
                </Card>
              </>
            ) : null}

            {/* G-3: earlier days of this game, newest first. */}
            {member.days.map(day => (
              <MemberDayCard key={day.local_date} day={day} config={data.config} today={today} />
            ))}

            <Footnote>{memberFootnote(member.first_name, anyChallengeable(member))}</Footnote>
          </>
        ) : null}

        {failure && !member ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
      </ScrollView>
    </Screen>
  );
}

/** G-5: whether the footnote's "Tap a score to challenge it." is true here. */
function anyChallengeable(member: MemberGame): boolean {
  return member.days.some(
    day =>
      day.items.some(row => row.challengeable) || day.tasks.some(task => task.challengeable),
  );
}

function openChallenge(scoredItemId: string | null) {
  if (!scoredItemId) return;

  router.push(`/challenge-ask?scoredItemId=${encodeURIComponent(scoredItemId)}`);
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
                      // C-17 and X-16: struck points are crossed out, and
                      // VoiceOver says so.
                      struck: row.struck,
                    }
              }
              // G-5: a row that cannot be challenged is not a control at
              // all, so nothing happens and VoiceOver does not offer a tap.
              onPress={
                row.challengeable ? () => openChallenge(row.scored_item_id) : undefined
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
              onPress={
                task.challengeable ? () => openChallenge(task.scored_item_id) : undefined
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
  gap: {
    height: space.x4,
  },
  declineCard: {
    backgroundColor: color.cell,
    borderRadius: radius.cell,
    padding: space.x4,
    marginTop: space.x4,
    gap: space.x1,
  },
  declineTitle: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '600',
  },
  declineLine: {
    color: color.label2,
    fontSize: text.subhead,
  },
});
