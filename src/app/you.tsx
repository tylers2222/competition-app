import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { TextButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { BackHeader, ErrorText } from '@/components/Header';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import { countText, goalLabel, potRowValue, sourceLabel, weightLabel } from '@/lib/copy';
import { MESSAGES, failureKind, saveFailureMessage } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import { useLoad } from '@/lib/load';
import { chooseSelfie, takeSelfie, toSquareJpeg, type PickOutcome } from '@/lib/photo';
import { color, space, text } from '@/theme/tokens';

const FACE = 64;

/**
 * J4.4, You: what sets your targets, where your numbers come from, the pot
 * and past games. Opened from your own face on Home.
 *
 * Y-1: a goal or weight change counts from the next game, which is the
 * server's rule and the line under the two rows.
 *
 * Y-2: "Change photo" writes `users.photo_path`, the one column the app
 * writes straight to its own row, so the new face shows everywhere at once.
 */
export default function You() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();
  const { refresh: refreshAccount } = useFirstRun();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    const profile = await backend.myProfileView(crewId);

    const urls = profile.me.photo_path
      ? await backend.signedPhotoUrls([profile.me.photo_path])
      : {};

    return { profile, urls };
  }, [crewId]);

  const { data, failure, loading, refreshing, refresh } = useLoad(crewId ? load : null, true);

  const profile = data?.profile ?? null;

  /** Screen P's two ways to a photo, on the screen that replaces one. */
  const onChangePhoto = useCallback(() => {
    if (busy) return;

    const change = async (pick: () => Promise<PickOutcome>) => {
      setError(null);

      try {
        const outcome = await pick();

        if (outcome.kind === 'camera-denied') {
          setError(MESSAGES.cameraOff);

          return;
        }

        if (outcome.kind !== 'picked') return;

        setBusy(true);
        await backend.finishPhotoStep(await backend.savePhoto(await toSquareJpeg(outcome.uri)));
        await refreshAccount();
        refresh();
      } catch (caught) {
        setError(saveFailureMessage(failureKind(caught)));
      } finally {
        setBusy(false);
      }
    };

    Alert.alert('Change photo', undefined, [
      { text: 'Take a selfie', onPress: () => void change(takeSelfie) },
      { text: 'Choose a photo', onPress: () => void change(chooseSelfie) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [busy, refresh, refreshAccount]);

  return (
    <Screen>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback="/" />

      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={color.label2} />
        }>
        {loading && !profile ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {profile ? (
          <>
            <View style={styles.head}>
              <Avatar
                firstName={profile.me.first_name}
                lastInitial={profile.me.last_name}
                photoUrl={profile.me.photo_path ? data?.urls[profile.me.photo_path] : null}
                size={FACE}
              />
              <View style={styles.headText}>
                <Text style={styles.name} accessibilityRole="header">
                  {profile.me.first_name ?? 'You'}
                </Text>
                <TextButton label="Change photo" busy={busy} onPress={onChangePhoto} />
              </View>
            </View>

            {error ? <ErrorText>{error}</ErrorText> : null}

            <SectionLabel>Your targets come from</SectionLabel>
            <Card>
              <ValueRow
                label="Goal"
                value={goalLabel(profile.profile.goal)}
                chevron
                onPress={() =>
                  router.push(
                    `/you-goal?goal=${encodeURIComponent(profile.profile.goal ?? '')}`,
                  )
                }
              />
              <ValueRow
                label="Weight"
                value={weightLabel(profile.profile.weight_kg)}
                chevron
                onPress={() =>
                  router.push(`/you-weight?kg=${profile.profile.weight_kg ?? ''}`)
                }
              />
            </Card>
            <Footnote>A change counts from the next game.</Footnote>

            <SectionLabel>Where your numbers come from</SectionLabel>
            <Card>
              {/* The sources are the server's, in its order. None is
                  tappable: there is no second source to pick yet (11.1). */}
              {profile.sources.map(source => (
                <ValueRow
                  key={source.item}
                  label={source.name}
                  value={sourceLabel(source.source)}
                />
              ))}
            </Card>

            <SectionLabel>{profile.crew.name}</SectionLabel>
            <Card>
              {[
                profile.pot && profile.game ? (
                  <ValueRow
                    key="pot"
                    label="The pot"
                    value={potRowValue(
                      profile.pot.in_pot,
                      profile.pot.amount_cents,
                      profile.pot.currency,
                    )}
                    // N-1: tappable only while the choice is open.
                    chevron={profile.pot.window_open}
                    onPress={
                      profile.pot.window_open && profile.game
                        ? () =>
                            router.push(
                              `/pot?gameId=${encodeURIComponent(profile.game?.id ?? '')}`,
                            )
                        : undefined
                    }
                  />
                ) : null,
                <ValueRow
                  key="past"
                  label="Past games"
                  value={countText(profile.past_games)}
                  chevron
                  onPress={() =>
                    router.push(`/past-games?crewId=${encodeURIComponent(crewId ?? '')}`)
                  }
                />,
              ].filter(Boolean)}
            </Card>
          </>
        ) : null}

        {failure && !profile ? <Footnote>{saveFailureMessage(failure)}</Footnote> : null}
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    marginTop: space.x4,
  },
  headText: {
    flex: 1,
    gap: space.x1,
    alignItems: 'flex-start',
  },
  name: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
});
