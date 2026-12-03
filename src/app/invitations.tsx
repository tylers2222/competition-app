import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { FaceRow } from '@/components/Avatar';
import { PrimaryButton, TextButton } from '@/components/Buttons';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import type { Face, InvitationCard } from '@/lib/backend';
import { crewFullMessage, deadInviteMessage, failureKind, saveFailureMessage } from '@/lib/errors';
import { friendCount, gameLine } from '@/lib/display';
import { useFirstRun } from '@/lib/first-run-state';
import { clearPendingChoice, readPendingChoice, writePendingChoice } from '@/lib/store';
import { CARD_PADDING, CARD_RADIUS, color, space, text } from '@/theme/tokens';

/** S2-1: the card shows up to 4 faces. */
const MAX_FACES = 4;

/**
 * X-6: one call is out at a time, and the card that started it says so. Which
 * action is waiting decides where the spinner goes, so both are held.
 */
type Waiting = {
  openingId: string;
  action: 'join' | 'decline';
};

/**
 * Screen 2. The invitations on the account, newest first.
 *
 * S2-10: no back button and no swipe back, which the root navigator already
 * gives every screen that does not opt in.
 */
export default function Invitations() {
  const { invitations, refresh } = useFirstRun();
  const [faces, setFaces] = useState<Record<string, Face[]>>({});
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [waiting, setWaiting] = useState<Waiting | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadFaces = async () => {
      try {
        const perCrew = await Promise.all(
          invitations.map(async card => [card.crewId, await backend.crewFaces(card.crewId)] as const),
        );

        if (cancelled) return;

        const next = Object.fromEntries(perCrew);
        setFaces(next);

        const paths = perCrew.flatMap(([, list]) =>
          list.map(face => face.photoPath).filter((path): path is string => Boolean(path)),
        );

        const urls = await backend.signedPhotoUrls(paths);

        if (!cancelled) setPhotoUrls(urls);
      } catch {
        // A face that will not load shows as initials (X-8), which is a
        // complete state on its own, so there is nothing to report here.
      }
    };

    void loadFaces();

    return () => {
      cancelled = true;
    };
  }, [invitations]);

  const onJoin = useCallback(
    async (card: InvitationCard) => {
      setWaiting({ openingId: card.openingId, action: 'join' });

      try {
        const complete = await backend.hasCompleteProfile();

        if (!complete) {
          // S2-4: nothing is saved on the server yet. The phone remembers
          // the choice, and the answers are saved with the membership on
          // screen 6. Writing it here is also what makes S2-4's "the last
          // crew chosen is the one joined" true, because it overwrites.
          writePendingChoice({
            kind: 'join',
            openingId: card.openingId,
            crewId: card.crewId,
            crewName: card.crewName ?? '',
            inviterFirstName: card.inviterFirstName,
            step: 'birth-year',
          });
          await refresh();
          router.push('/q/birth-year');

          return;
        }

        // S2-5: a complete profile joins at once.
        const result = await backend.joinCrew(card.openingId, null);

        if (result.status === 'crew_full') {
          Alert.alert(crewFullMessage(card.crewName));

          return;
        }

        if (result.status === 'expired' || result.status === 'revoked') {
          Alert.alert(deadInviteMessage(card.inviterFirstName));
          await refresh();

          return;
        }

        await refresh();
        router.replace('/');
      } catch (caught) {
        Alert.alert(saveFailureMessage(failureKind(caught)));
      } finally {
        setWaiting(null);
      }
    },
    [refresh],
  );

  const onDecline = useCallback(
    async (card: InvitationCard) => {
      setWaiting({ openingId: card.openingId, action: 'decline' });

      try {
        // S2-6: the card goes at once, without asking to confirm.
        await backend.declineInvitation(card.openingId);

        // Join was tapped on this card before: the choice goes with it, or
        // the launch table would reopen the questions for the crew they
        // just declined, on this launch and every later one. A pending
        // create is about no card, so it stays.
        const pending = readPendingChoice();

        if (pending?.kind === 'join' && pending.openingId === card.openingId) {
          clearPendingChoice();
        }

        await refresh();

        // S2-6: when no cards are left, the "No crew yet" screen shows. The
        // launch table already says that, so this goes back through it.
        if (invitations.length <= 1) router.replace('/');
      } catch (caught) {
        Alert.alert(saveFailureMessage(failureKind(caught)));
      } finally {
        setWaiting(null);
      }
    },
    [invitations.length, refresh],
  );

  return (
    <Screen
      footer={
        // S2-7: opens the code entry of screen 2b, which has a back button
        // because it was pushed rather than replaced.
        <TextButton
          label="Enter a code"
          onPress={() => router.push('/enter-code')}
          disabled={waiting !== null}
        />
      }>
      <Text style={styles.heading} accessibilityRole="header">
        Invitations
      </Text>

      <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        {invitations.map(card => {
          const joining = waiting?.action === 'join' && waiting.openingId === card.openingId;
          const declining = waiting?.action === 'decline' && waiting.openingId === card.openingId;
          // Another card's call is out: this one waits its turn rather than
          // starting a second join.
          const elsewhere = waiting !== null && waiting.openingId !== card.openingId;

          const crewFaces = (faces[card.crewId] ?? []).slice(0, MAX_FACES).map(face => ({
            userId: face.userId,
            firstName: face.firstName,
            lastInitial: face.lastInitial,
            photoUrl: face.photoPath ? photoUrls[face.photoPath] : null,
          }));

          return (
            <View key={card.openingId} style={styles.card}>
              <View style={styles.cardHead}>
                {crewFaces.length > 0 ? <FaceRow faces={crewFaces} /> : null}
                <Text style={styles.friends}>{friendCount(card.memberCount ?? 0)}</Text>
              </View>

              <Text style={styles.crew}>{card.crewName}</Text>
              <Text style={styles.line}>
                {card.inviterFirstName ? `${card.inviterFirstName} invited you. ` : ''}
                {gameLine(
                  { startsAt: card.gameStartsAt, endsAt: card.gameEndsAt },
                  'short',
                )}
              </Text>

              <View style={styles.actions}>
                <PrimaryButton
                  label="Join"
                  onPress={() => void onJoin(card)}
                  busy={joining}
                  disabled={declining || elsewhere}
                />
                <TextButton
                  label="Decline"
                  onPress={() => void onDecline(card)}
                  busy={declining}
                  disabled={joining || elsewhere}
                />
              </View>
            </View>
          );
        })}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginTop: space.x6,
    marginBottom: space.x4,
  },
  list: {
    gap: space.x4,
    paddingBottom: space.x8,
  },
  card: {
    backgroundColor: color.cell,
    borderRadius: CARD_RADIUS,
    padding: CARD_PADDING,
    gap: space.x2,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    marginBottom: space.x2,
  },
  friends: {
    color: color.label2,
    fontSize: text.subhead,
  },
  crew: {
    color: color.label,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  line: {
    color: color.label2,
    fontSize: text.body,
    marginBottom: space.x3,
  },
  actions: {
    gap: space.x1,
  },
});
