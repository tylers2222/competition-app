import { useCallback, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { PrimaryButton } from '@/components/Buttons';
import { Card, Footnote, SectionLabel } from '@/components/Card';
import { Choice } from '@/components/Choice';
import { Field } from '@/components/Field';
import { BackHeader, ErrorText, Title } from '@/components/Header';
import { ItemRow } from '@/components/ItemRow';
import { Screen } from '@/components/Screen';
import { ValueRow } from '@/components/ValueRow';
import * as backend from '@/lib/backend';
import {
  askVoteCaption,
  askVoteCountLine,
  askVoteSubtitle,
  askVoteTitle,
  challengeRowTitle,
  challengedByLine,
  countsLine,
  doesNotCountLine,
  evidenceSubtitle,
  keepsItsPointsLine,
  mustShowProofLine,
  pointsText,
  proofCaption,
  proofSubtitle,
  proofVoteCountLine,
  proofVoteSubtitle,
  proofVoteTitle,
  resultLine,
  resultPrivacyFootnote,
  resultTitle,
  sourceSubtitle,
  waitingStageLine,
  wroteLabel,
} from '@/lib/copy';
import {
  MESSAGES,
  failureKind,
  proofRefusalMessage,
  saveFailureMessage,
  voteRefusalMessage,
} from '@/lib/errors';
import { useLoad } from '@/lib/load';
import { useNow } from '@/lib/now';
import { chooseProofPhoto, takeProofPhoto, toProofJpeg, type PickOutcome } from '@/lib/photo';
import type {
  ChallengePreview,
  ChallengeVote,
  ChallengeView,
  ItemStatus,
  ScoringItem,
} from '@/lib/scoring';
import { itemOf } from '@/lib/scoring';
import { LINE_BODY, MIN_TAP, color, radius, space, text } from '@/theme/tokens';

/** C-10: the proof text, as the database limits it. */
const MAX_PROOF_WORDS = 500;

const FACE = 88;

/** No photo to sign, so no URL to look up. */
const NO_URLS: Record<string, string> = {};

/**
 * J2.3 to J2.7, one challenge at whichever stage it is.
 *
 * `challenge_view` returns one object for all five drawn screens and says
 * which moment it is, so this route is that state machine and nothing else:
 * the stage, and whether this caller is the challenged person, pick the
 * view. Five routes reading the same call would be five places for the
 * stages to drift apart.
 *
 * C-13: the number, the words and the proof are in `evidence`, which the
 * database sends only inside the window where they may be read. The screen
 * draws what it is given and asks for a signed photo URL only then.
 */
export default function Challenge() {
  const { challengeId } = useLocalSearchParams<{ challengeId?: string }>();

  const load = useCallback(async () => {
    if (!challengeId) throw new Error('no challenge');

    const view = await backend.challengeView(challengeId);
    const config = await backend.scoringConfig(view.game_id);

    // J2.7 is shown once per player, and opening it is what takes its row
    // off Home (6.6). The call is idempotent.
    if (view.stage === 'closed' && !view.seen) {
      await backend.markChallengeResultSeen(view.challenge_id);
    }

    // The stage lengths, the score's status and when it happened live with
    // the score, not with the challenge: `challenge_view` carries none of
    // the three. A score that cannot be read leaves the hours out of J2.3's
    // sentence rather than giving it an invented number (X-14).
    const score = await previewFor(view.scored_item_id);

    const [faces, proofUrls, taskProofUrls] = await Promise.all([
      view.challenged.photo_path ? backend.signedPhotoUrls([view.challenged.photo_path]) : NO_URLS,
      view.evidence?.proof?.photo_path
        ? backend.signedChallengeProofUrls([view.evidence.proof.photo_path])
        : NO_URLS,
      view.evidence
        ? backend.signedProofUrls(
            view.evidence.task_proofs.flatMap(proof => (proof.path ? [proof.path] : [])),
          )
        : NO_URLS,
    ]);

    return { view, config, score, faces, proofUrls, taskProofUrls };
  }, [challengeId]);

  const { data, failure, loading, refreshing, refresh } = useLoad(challengeId ? load : null, true);

  const view = data?.view ?? null;
  const now = useNow();

  const scoringItem = data && view ? itemOf(data.config, view.item) : null;

  return (
    <Screen>
      {/* X-4's shape: a screen with a back button has the swipe back too. */}
      <Stack.Screen options={{ gestureEnabled: true }} />
      {view?.stage === 'closed' ? null : <BackHeader fallback="/" />}

      {loading && !view ? (
        <ActivityIndicator color={color.label2} style={styles.waiting} />
      ) : null}

      {view && data && scoringItem ? (
        <StageView
          view={view}
          scoringItem={scoringItem}
          timeZone={data.config.time_zone}
          proofHours={data.score?.steps.proof_hours ?? null}
          status={data.score?.status ?? 'final'}
          at={data.score?.at ?? null}
          faceUrl={view.challenged.photo_path ? data.faces[view.challenged.photo_path] : null}
          proofUrls={data.proofUrls}
          taskProofUrls={data.taskProofUrls}
          now={now}
          refreshing={refreshing}
          refresh={refresh}
        />
      ) : null}

      {failure && !view ? (
        <ScrollView contentContainerStyle={styles.body}>
          <Footnote>{saveFailureMessage(failure)}</Footnote>
        </ScrollView>
      ) : null}
    </Screen>
  );
}

/** What the score itself says, or nothing when it can no longer be read. */
async function previewFor(scoredItemId: string): Promise<ChallengePreview | null> {
  try {
    return await backend.challengePreview(scoredItemId);
  } catch {
    return null;
  }
}

type StageProps = {
  view: ChallengeView;
  scoringItem: ScoringItem;
  timeZone: string;
  proofHours: number | null;
  status: ItemStatus;
  at: string | null;
  faceUrl?: string | null;
  proofUrls: Record<string, string>;
  taskProofUrls: Record<string, string>;
  now: Date;
  refreshing: boolean;
  refresh: () => void;
};

function StageView(props: StageProps) {
  const { view } = props;

  if (view.stage === 'closed') return <Result {...props} />;

  if (view.stage === 'proof' && view.i_am_challenged) return <SendProof {...props} />;

  const waiting = waitingStageLine(
    view.stage,
    view.i_am_challenged,
    view.challenged.first_name,
    view.stage_ends_at,
    props.now,
  );

  if (waiting) return <Waiting {...props} line={waiting} />;

  return view.stage === 'asking' ? <AskVote {...props} /> : <ProofVote {...props} />;
}

/**
 * X-3: the main button in the same place on every screen. `Screen`'s own
 * footer cannot be used here, because which button there is depends on the
 * stage this route resolved to.
 */
function Footer({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.footer, { paddingBottom: insets.bottom + space.x3 }]}>{children}</View>
  );
}

/** The challenged score, drawn the same way on every screen of journey 2. */
function ScoreRow({
  view,
  scoringItem,
  status,
  at,
  timeZone,
  now,
  subtitle,
}: {
  view: ChallengeView;
  scoringItem: ScoringItem;
  status: ItemStatus;
  at: string | null;
  timeZone: string;
  now: Date;
  subtitle?: string;
}) {
  return (
    <Card inset>
      <ItemRow
        item={view.item}
        title={challengeRowTitle(view.item_name, view.local_date)}
        subtitle={subtitle ?? sourceSubtitle(scoringItem, status, at, now, timeZone)}
        boost={view.multiplier === null ? null : { multiplier: view.multiplier, applied: true }}
        trailing={{ kind: 'points', text: pointsText(view.points), struck: view.struck }}
      />
    </Card>
  );
}

// ------------------------------------------------- J2.3 Vote to challenge

function AskVote(props: StageProps) {
  const { view, now } = props;
  const [picked, setPicked] = useState<ChallengeVote | null>(view.my_asking_vote);

  const cast = useCastVote(view.challenge_id, props.refresh);
  const done = view.my_asking_vote !== null || !view.can_vote;

  return (
    <VoteScreen
      {...props}
      title={askVoteTitle(view.challenged.first_name, view.item_name)}
      subtitle={askVoteSubtitle(view.asker.first_name, view.stage_ends_at, now)}
      caption={askVoteCaption(view.challenged.first_name, props.proofHours)}
      count={askVoteCountLine(
        view.voted,
        view.eligible,
        view.asker.first_name,
        view.challenged.first_name,
      )}
      choices={[
        {
          value: 'yes',
          label: 'Yes, challenge it',
          caption: mustShowProofLine(view.challenged.first_name),
        },
        {
          value: 'no',
          label: 'No, leave it',
          caption: keepsItsPointsLine(view.item_name),
        },
      ]}
      picked={picked}
      onPick={setPicked}
      done={done}
      busy={cast.busy}
      error={cast.error}
      onCast={() => picked && void cast.send(picked)}
    />
  );
}

// ------------------------------------------------- J2.6 Vote on the proof

function ProofVote(props: StageProps) {
  const { view, now } = props;
  const [picked, setPicked] = useState<ChallengeVote | null>(view.my_voting_vote);

  const cast = useCastVote(view.challenge_id, props.refresh);
  const done = view.my_voting_vote !== null || !view.can_vote;

  return (
    <VoteScreen
      {...props}
      title={proofVoteTitle(view.challenged.first_name, view.item_name)}
      subtitle={proofVoteSubtitle(
        view.challenged.first_name,
        view.has_proof,
        view.stage_ends_at,
        now,
      )}
      rowSubtitle={evidenceSubtitle(
        view.item,
        view.evidence?.value ?? null,
        view.evidence?.description ?? null,
      )}
      evidence
      caption={null}
      count={proofVoteCountLine(view.voted, view.eligible, view.challenged.first_name)}
      choices={[
        { value: 'keep', label: 'Keep the points', caption: countsLine(view.item_name) },
        { value: 'strike', label: 'Strike them', caption: doesNotCountLine(view.item_name) },
      ]}
      picked={picked}
      onPick={setPicked}
      done={done}
      busy={cast.busy}
      error={cast.error}
      onCast={() => picked && void cast.send(picked)}
    />
  );
}

type VoteScreenProps = StageProps & {
  title: string;
  subtitle: string;
  rowSubtitle?: string;
  evidence?: boolean;
  caption: string | null;
  count: string;
  choices: { value: ChallengeVote; label: string; caption: string }[];
  picked: ChallengeVote | null;
  onPick: (vote: ChallengeVote) => void;
  done: boolean;
  busy: boolean;
  error: string | null;
  onCast: () => void;
};

/**
 * The two votes are one screen with different words: C-7 makes both a single
 * immutable choice, and drawing them twice would let the two drift.
 */
function VoteScreen(props: VoteScreenProps) {
  const { view } = props;

  return (
    <>
      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={props.refreshing}
            onRefresh={props.refresh}
            tintColor={color.label2}
          />
        }>
        <Title title={props.title} subtitle={props.subtitle} />

        <View style={styles.gap} />

        <ScoreRow
          view={view}
          scoringItem={props.scoringItem}
          status={props.status}
          at={props.at}
          timeZone={props.timeZone}
          now={props.now}
          subtitle={props.rowSubtitle}
        />

        {props.evidence ? (
          <Evidence
            view={view}
            proofUrls={props.proofUrls}
            taskProofUrls={props.taskProofUrls}
          />
        ) : null}

        {props.caption ? <Footnote>{props.caption}</Footnote> : null}

        <View style={styles.choices}>
          {props.choices.map(choice => (
            <Choice
              key={choice.value}
              label={choice.label}
              caption={choice.caption}
              selected={props.picked === choice.value}
              onPress={() => (props.done ? undefined : props.onPick(choice.value))}
            />
          ))}
        </View>

        <Footnote>{props.count}</Footnote>
        {/* C-7: one vote per stage, and it cannot be changed. */}
        {props.done ? <Footnote>Your vote is in. It cannot be changed.</Footnote> : null}
      </ScrollView>

      {props.done ? null : (
        <Footer>
          {props.error ? <ErrorText>{props.error}</ErrorText> : null}
          <PrimaryButton
            label="Cast vote"
            disabled={props.picked === null}
            busy={props.busy}
            onPress={props.onCast}
          />
        </Footer>
      )}
    </>
  );
}

/** C-7 and X-17: one vote, and a vote that did not get through says so. */
function useCastVote(challengeId: string, refresh: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = useCallback(
    async (vote: ChallengeVote) => {
      setBusy(true);
      setError(null);

      try {
        const result = await backend.castChallengeVote(challengeId, vote);

        if (result.status !== 'ok') {
          setError(voteRefusalMessage(result.status));

          return;
        }

        // The vote can move the stage on (C-5), so the screen is read again
        // rather than guessing which moment it is now.
        refresh();
      } catch (caught) {
        setError(saveFailureMessage(failureKind(caught)));
      } finally {
        setBusy(false);
      }
    },
    [challengeId, refresh],
  );

  return { busy, error, send };
}

/** C-13: the photo, the words, and a task's own proof, while they may be read. */
function Evidence({
  view,
  proofUrls,
  taskProofUrls,
}: {
  view: ChallengeView;
  proofUrls: Record<string, string>;
  taskProofUrls: Record<string, string>;
}) {
  const evidence = view.evidence;

  if (!evidence) return null;

  const photoUrl = evidence.proof?.photo_path ? proofUrls[evidence.proof.photo_path] : null;
  const words = evidence.proof?.body?.trim();
  const links = evidence.task_proofs.flatMap(proof => (proof.url ? [proof.url] : []));
  const shots = evidence.task_proofs.flatMap(proof => (proof.path ? [proof.path] : []));

  if (!photoUrl && !words && links.length === 0 && shots.length === 0) return null;

  return (
    <View style={styles.evidence}>
      {photoUrl ? (
        <Image
          source={{ uri: photoUrl }}
          style={styles.proofPhoto}
          resizeMode="cover"
          accessibilityLabel={`The photo ${view.challenged.first_name ?? 'they'} sent`}
        />
      ) : null}

      {words ? (
        <View style={styles.wrote}>
          <Text style={styles.wroteLabel}>{wroteLabel(view.challenged.first_name)}</Text>
          <Text style={styles.wroteBody}>{words}</Text>
        </View>
      ) : null}

      {shots.map(path =>
        taskProofUrls[path] ? (
          <Image
            key={path}
            source={{ uri: taskProofUrls[path] }}
            style={styles.proofPhoto}
            resizeMode="cover"
            accessibilityLabel="The proof the task was logged with"
          />
        ) : null,
      )}

      {links.map(url => (
        <Text key={url} style={styles.link} numberOfLines={1}>
          {url}
        </Text>
      ))}
    </View>
  );
}

// ------------------------------------------------------- J2.4, J2.5 Proof

function SendProof(props: StageProps) {
  const { refresh, view, now } = props;
  const [preview, setPreview] = useState<string | null>(null);
  const [path, setPath] = useState<string | null>(null);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onAddPhoto = useCallback(() => {
    if (busy) return;

    const add = async (pick: () => Promise<PickOutcome>) => {
      setError(null);

      try {
        const outcome = await pick();

        if (outcome.kind === 'camera-denied') {
          setError(MESSAGES.cameraOff);

          return;
        }

        if (outcome.kind !== 'picked') return;

        setBusy(true);
        setPreview(outcome.uri);
        setPath(await backend.saveChallengeProofPhoto(await toProofJpeg(outcome.uri)));
      } catch (caught) {
        setPreview(null);
        setError(saveFailureMessage(failureKind(caught)));
      } finally {
        setBusy(false);
      }
    };

    Alert.alert('Add a photo', undefined, [
      { text: 'Take a photo', onPress: () => void add(takeProofPhoto) },
      { text: 'Choose a photo', onPress: () => void add(chooseProofPhoto) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [busy]);

  /**
   * C-11 and C-12: a photo, words, or both; sending ends the proof stage at
   * once and opens the vote, so the screen is read again rather than
   * deciding for itself which moment it is now.
   */
  const onSend = useCallback(async () => {
    setBusy(true);
    setError(null);

    try {
      const result = await backend.sendChallengeProof(
        view.challenge_id,
        path,
        words.trim() || null,
      );

      if (result.status !== 'ok') {
        setError(proofRefusalMessage(result.status));

        return;
      }

      refresh();
    } catch (caught) {
      setError(saveFailureMessage(failureKind(caught)));
    } finally {
      setBusy(false);
    }
  }, [path, refresh, view.challenge_id, words]);

  // C-10: grey until a photo or words are added.
  const ready = (path !== null || words.trim().length > 0) && !busy;

  return (
    <>
      <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled">
        <Title
          title="Show your proof"
          subtitle={proofSubtitle(view.item_name, view.stage_ends_at, now)}
        />

        <View style={styles.gap} />

        <ScoreRow
          view={view}
          scoringItem={props.scoringItem}
          status={props.status}
          at={props.at}
          timeZone={props.timeZone}
          now={now}
          subtitle={evidenceSubtitle(
            view.item,
            view.evidence?.value ?? null,
            view.evidence?.description ?? null,
          )}
        />

        <SectionLabel>Your proof</SectionLabel>

        {preview ? (
          <Image
            source={{ uri: preview }}
            style={styles.proofPhoto}
            resizeMode="cover"
            accessibilityLabel="The photo you added"
          />
        ) : (
          <Card>
            <Text
              accessibilityRole="button"
              accessibilityLabel="Add a photo"
              onPress={onAddPhoto}
              style={styles.addPhoto}>
              Add a photo
            </Text>
          </Card>
        )}

        <View style={styles.gap} />

        <Field
          value={words}
          onChangeText={setWords}
          multiline
          maxLength={MAX_PROOF_WORDS}
          style={styles.multiline}
          placeholder="Or write what happened"
        />

        <Footnote>{proofCaption(view.item, view.evidence?.value ?? null)}</Footnote>
      </ScrollView>

      <Footer>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <PrimaryButton
          label="Send proof"
          disabled={!ready}
          busy={busy}
          onPress={() => void onSend()}
        />
      </Footer>
    </>
  );
}

// ------------------------------------------------------------ J2.7 Result

function Result(props: StageProps) {
  const { view } = props;
  const outcome = view.outcome ?? 'kept';
  const counts = view.result;

  return (
    <>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.head}>
          <Avatar
            firstName={view.challenged.first_name}
            photoUrl={props.faceUrl}
            size={FACE}
          />
          <Text style={styles.headline} accessibilityRole="header">
            {resultTitle(view.item_name, outcome)}
          </Text>
          <Text style={styles.headLine}>
            {resultLine(view.challenged.first_name, view.item_name, outcome)}
          </Text>
        </View>

        <ScoreRow
          view={view}
          scoringItem={props.scoringItem}
          status={props.status}
          at={props.at}
          timeZone={props.timeZone}
          now={props.now}
          subtitle={challengedByLine(view.asker.first_name)}
        />

        {counts ? (
          <>
            <SectionLabel>The vote</SectionLabel>
            <Card>
              {outcome === 'not_challenged'
                ? [
                    <ValueRow
                      key="yes"
                      label="Yes, challenge it"
                      value={String(counts.yes)}
                      strong={counts.yes > counts.no}
                    />,
                    <ValueRow
                      key="no"
                      label="No, leave it"
                      value={String(counts.no)}
                      strong={counts.no >= counts.yes}
                    />,
                  ]
                : [
                    <ValueRow
                      key="keep"
                      label="Keep the points"
                      value={String(counts.keep)}
                      strong={counts.keep >= counts.strike}
                    />,
                    <ValueRow
                      key="strike"
                      label="Strike them"
                      value={String(counts.strike)}
                      strong={counts.strike > counts.keep}
                    />,
                  ]}
            </Card>
          </>
        ) : null}

        <Footnote>{resultPrivacyFootnote(view.challenged.first_name)}</Footnote>
      </ScrollView>

      <Footer>
        <PrimaryButton
          label="Back to the game"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      </Footer>
    </>
  );
}

/** A stage this caller waits through: the score, and one line saying why. */
function Waiting(props: StageProps & { line: string }) {
  const { view } = props;

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={props.refreshing}
          onRefresh={props.refresh}
          tintColor={color.label2}
        />
      }>
      <Title
        title={askVoteTitle(view.challenged.first_name, view.item_name)}
        subtitle={props.line}
      />

      <View style={styles.gap} />

      <ScoreRow
        view={view}
        scoringItem={props.scoringItem}
        status={props.status}
        at={props.at}
        timeZone={props.timeZone}
        now={props.now}
      />
    </ScrollView>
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
  footer: {
    gap: space.x1,
    paddingTop: space.x3,
  },
  choices: {
    gap: space.x3,
    marginTop: space.x4,
  },
  evidence: {
    marginTop: space.x3,
    gap: space.x3,
  },
  proofPhoto: {
    width: '100%',
    height: 200,
    borderRadius: radius.cell,
    backgroundColor: color.cell,
  },
  wrote: {
    backgroundColor: color.cell,
    borderRadius: radius.cell,
    padding: space.x4,
    gap: space.x1,
  },
  wroteLabel: {
    color: color.label2,
    fontSize: text.footnote,
    fontWeight: '700',
  },
  wroteBody: {
    color: color.label,
    fontSize: text.body,
    lineHeight: LINE_BODY,
  },
  link: {
    color: color.label2,
    fontSize: text.subhead,
    paddingHorizontal: space.x1,
  },
  addPhoto: {
    color: color.tint,
    fontSize: text.body,
    fontWeight: '600',
    minHeight: MIN_TAP,
    paddingHorizontal: space.x4,
    paddingVertical: space.x3,
  },
  multiline: {
    minHeight: 112,
    paddingTop: space.x3,
    fontSize: text.body,
    textAlignVertical: 'top',
  },
  head: {
    alignItems: 'center',
    gap: space.x2,
    marginTop: space.x8,
    marginBottom: space.x4,
  },
  headline: {
    color: color.label,
    fontSize: text.large,
    fontWeight: '700',
    letterSpacing: -0.5,
    textAlign: 'center',
    marginTop: space.x3,
  },
  headLine: {
    color: color.label2,
    fontSize: text.body,
    textAlign: 'center',
  },
});
