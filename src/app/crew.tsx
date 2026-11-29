import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { PrimaryButton } from '@/components/Buttons';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import type { Face } from '@/lib/backend';
import { gameLine } from '@/lib/display';
import { useFirstRun } from '@/lib/first-run-state';
import { color, radius, space, text } from '@/theme/tokens';

const CIRCLE = 120;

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
        // L-1 and S8-5: it shows as drawn, and tapping it does nothing. No
        // screen, no message, no error, until the board is built.
        <PrimaryButton label="Go to the board" onPress={() => {}} />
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
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.members}>
              {others.map(face => (
                <View key={face.userId} style={styles.member}>
                  <Avatar
                    firstName={face.firstName}
                    lastInitial={face.lastInitial}
                    photoUrl={face.photoPath ? photoUrls[face.photoPath] : null}
                    size={56}
                  />
                  {/* S8-3: with 7 other members every first name shows in
                      full, so the row scrolls rather than truncating. */}
                  <Text style={styles.memberName}>{face.firstName}</Text>
                </View>
              ))}
            </ScrollView>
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
    borderRadius: radius.cell,
    padding: space.x4,
    gap: space.x3,
  },
  crewName: {
    color: color.label,
    fontSize: text.body,
    fontWeight: '700',
  },
  members: {
    gap: space.x4,
    paddingRight: space.x2,
  },
  member: {
    alignItems: 'center',
    gap: space.x2,
    minWidth: 64,
  },
  memberName: {
    color: color.label2,
    fontSize: text.subhead,
  },
});
