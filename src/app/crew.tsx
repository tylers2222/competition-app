import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { PrimaryButton } from '@/components/Buttons';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import type { Face } from '@/lib/backend';
import { gameLine } from '@/lib/display';
import { useFirstRun } from '@/lib/first-run-state';
import { hrefFor } from '@/lib/model';
import { CARD_PADDING, CARD_RADIUS, color, space, text } from '@/theme/tokens';

const CIRCLE = 96;

/**
 * Screen 8, the last screen of this build. It ends on the people.
 *
 * S8-4: no back button and no swipe back.
 */
export default function Crew() {
  const { crewId } = useLocalSearchParams<{ crewId?: string }>();
  const { account, crews } = useFirstRun();
  const [faces, setFaces] = useState<Face[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});

  // L-2 and L-3: the crew in the link, or failing that the one joined last.
  const crew = useMemo(
    () => crews.find(entry => entry.crewId === crewId) ?? crews[0] ?? null,
    [crewId, crews],
  );

  useEffect(() => {
    if (!crew) return;
    let cancelled = false;

    const load = async () => {
      try {
        const list = await backend.crewFaces(crew.crewId);

        if (cancelled) return;
        setFaces(list);

        const urls = await backend.signedPhotoUrls(
          list.map(face => face.photoPath).filter((path): path is string => Boolean(path)),
        );

        if (!cancelled) setPhotoUrls(urls);
      } catch {
        // X-8: a face with no photo is its initials, which is a complete
        // state, so a failed load degrades rather than blocks.
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [crew]);

  // S8-3: every OTHER current member, once each.
  const others = faces.filter(face => face.userId !== account?.userId);

  return (
    <Screen
      footer={
        /*
         * H-1: it opens Home for this crew, and it replaces rather than
         * pushes, so Back does not return to screen 8. H-2 then opens Home
         * on every later launch, which leaves this screen with exactly one
         * way in: the end of first-run.
         */
        <PrimaryButton
          label="Go to the board"
          disabled={!crew}
          onPress={() => {
            if (crew) router.replace(hrefFor({ screen: 'home', crewId: crew.crewId }));
          }}
        />
      }>
      <View style={styles.middle}>
        <Avatar
          firstName={account?.firstName ?? null}
          lastInitial={account?.lastName ?? null}
          photoUrl={account?.photoPath ? photoUrls[account.photoPath] : null}
          size={CIRCLE}
          ring
        />

        <View style={styles.headings}>
          <Text style={styles.title} accessibilityRole="header">
            You&apos;re in{account?.firstName ? `, ${account.firstName}` : ''}
          </Text>
          <Text style={styles.line}>
            {gameLine(
              { startsAt: crew?.gameStartsAt ?? null, endsAt: crew?.gameEndsAt ?? null },
              'long',
            )}
          </Text>
        </View>

        {crew ? (
          <View style={styles.card}>
            <Text style={styles.crewName}>{crew.crewName}</Text>
            <View style={styles.members}>
              {others.map(face => (
                <View key={face.userId} style={styles.member}>
                  <Avatar
                    firstName={face.firstName}
                    lastInitial={face.lastInitial}
                    photoUrl={face.photoPath ? photoUrls[face.photoPath] : null}
                    size={56}
                  />
                  <Text style={styles.memberName}>{face.firstName}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.x6,
  },
  headings: {
    alignItems: 'center',
    gap: space.x2,
  },
  title: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  line: {
    color: color.label2,
    fontSize: text.body,
  },
  card: {
    alignSelf: 'stretch',
    backgroundColor: color.cell,
    borderRadius: CARD_RADIUS,
    padding: CARD_PADDING,
    gap: space.x3,
  },
  crewName: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '700',
  },
  // S8-3: every other member shows, so with 7 of them the faces wrap to a
  // second row rather than sitting off the edge of the card.
  members: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.x4,
  },
  member: {
    alignItems: 'center',
    gap: space.x2,
    minWidth: 64,
  },
  memberName: {
    color: color.label2,
    fontSize: text.footnote,
  },
});
