import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';

import { Avatar } from '@/components/Avatar';
import { PrimaryButton, TextButton } from '@/components/Buttons';
import { SectionLabel } from '@/components/Card';
import { CrewInvite } from '@/components/CrewInvite';
import { BackHeader, Title } from '@/components/Header';
import { PersonRow } from '@/components/PersonRow';
import { Screen } from '@/components/Screen';
import * as backend from '@/lib/backend';
import type { Face } from '@/lib/backend';
import { fullDay } from '@/lib/copy';
import { gameLine } from '@/lib/display';
import { saveFailureMessage } from '@/lib/errors';
import { useFirstRun } from '@/lib/first-run-state';
import type { SetupView } from '@/lib/game-setup';
import { setupView } from '@/lib/game-setup';
import { useLoad } from '@/lib/load';
import { hrefFor } from '@/lib/model';
import { CARD_PADDING, CARD_RADIUS, color, space, text } from '@/theme/tokens';

const CIRCLE = 96;

/**
 * One route, two ways in.
 *
 * `?welcome=1` is the end of first-run: screen 8's "You're in", pushed by
 * the Health screen, with no back button. Without it this is frame screen
 * 3, the crew screen the game screens open: the invite, who is in and the
 * game's facts, with a Back.
 *
 * They share a route because they are the same crew, and the param rather
 * than two files because only the first-run entry is special.
 */
export default function Crew() {
  const { crewId, welcome } = useLocalSearchParams<{ crewId?: string; welcome?: string }>();

  return welcome ? <YoureIn crewId={crewId ?? null} /> : <CrewBoard crewId={crewId ?? null} />;
}

/**
 * Screen 8, the last screen of first-run. It ends on the people.
 *
 * S8-4: no back button and no swipe back.
 */
function YoureIn({ crewId }: { crewId: string | null }) {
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

/** "Game set. 3 are in for Monday 7 Dec." */
function crewSubtitle(view: SetupView): string {
  const count = view.crew?.member_count ?? 0;
  const who = count === 1 ? 'You are the only one in' : `${count} are in`;

  if (!view.game) return `${who}. No game set yet.`;

  if (view.game.state === 'running') return `${who}.`;

  return `Game set. ${who} for ${fullDay(view.game.first_day)}.`;
}

/**
 * Frame screen 3. The crew, its invite and the game set on it.
 *
 * `setupView` answers for both this screen and Home's setup rows, so the
 * invite, the member count and what this caller may do arrive in one round
 * trip and "may I cancel this" has one definition.
 */
function CrewBoard({ crewId: asked }: { crewId: string | null }) {
  const { account, crews } = useFirstRun();
  const [faces, setFaces] = useState<Face[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});

  // L-2 and L-3: the crew in the link, or failing that the one joined last,
  // so a scheme link with no param opens a screen rather than a spinner.
  const crewId = asked ?? crews[0]?.crewId ?? null;

  const load = useCallback(async () => {
    if (!crewId) throw new Error('no crew');

    return setupView(crewId);
  }, [crewId]);

  const { data: view, failure, loading, refresh } = useLoad(crewId ? load : null);

  useEffect(() => {
    if (!crewId) return;
    let cancelled = false;

    const loadFaces = async () => {
      try {
        const list = await backend.crewFaces(crewId);

        if (cancelled) return;
        setFaces(list);

        const urls = await backend.signedPhotoUrls(
          list.map(face => face.photoPath).filter((path): path is string => Boolean(path)),
        );

        if (!cancelled) setPhotoUrls(urls);
      } catch {
        // X-8: initials are a complete state, so this degrades.
      }
    };

    void loadFaces();

    return () => {
      cancelled = true;
    };
  }, [crewId]);

  const crew = view?.crew ?? null;

  return (
    <Screen>
      <Stack.Screen options={{ gestureEnabled: true }} />
      <BackHeader fallback={crewId ? hrefFor({ screen: 'home', crewId }) : '/'} />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {loading && !view ? (
          <ActivityIndicator color={color.label2} style={styles.waiting} />
        ) : null}

        {failure && !view ? (
          <View style={styles.plain}>
            <Text style={styles.plainText}>{saveFailureMessage(failure)}</Text>
            <TextButton label="Try again" onPress={refresh} />
          </View>
        ) : null}

        {view && !crew ? (
          <View style={styles.plain}>
            <Text style={styles.plainText}>You are not in this crew.</Text>
          </View>
        ) : null}

        {view && crew ? (
          <>
            <Title title={crew.name} subtitle={crewSubtitle(view)} />

            <View style={styles.section}>
              <CrewInvite
                invite={view.invite}
                iAmOwner={crew.i_am_owner}
                crewId={crew.id}
                onChanged={refresh}
              />
            </View>

            <View style={styles.section}>
              <SectionLabel>Who&apos;s in</SectionLabel>
              <View style={styles.people}>
                {faces.map(face => (
                  <PersonRow
                    key={face.userId}
                    firstName={face.firstName}
                    photoUrl={face.photoPath ? photoUrls[face.photoPath] : null}
                    name={face.userId === account?.userId ? 'You' : (face.firstName ?? '')}
                    points={null}
                    highlight={face.userId === account?.userId}
                  />
                ))}
              </View>
            </View>

            {/* The game's facts belong to the game slice and live in their
                own file, so neither slice edits the other's. Mount it here:
                  <GameFacts view={view} onChanged={refresh} /> */}
          </>
        ) : null}
      </ScrollView>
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
  body: {
    paddingBottom: space.x8,
  },
  waiting: {
    marginTop: space.x8,
  },
  plain: {
    alignItems: 'center',
    gap: space.x3,
    marginTop: space.x8,
  },
  plainText: {
    color: color.label2,
    fontSize: text.body,
    textAlign: 'center',
  },
  section: {
    marginTop: space.x4,
  },
  people: {
    backgroundColor: color.cell,
    borderRadius: CARD_RADIUS,
    overflow: 'hidden',
    paddingVertical: space.x1,
  },
});
