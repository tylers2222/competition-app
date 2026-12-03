/**
 * Every call to Supabase, as named calls.
 *
 * SPEC 7.5 asks for exactly this: if the app reaches Supabase through one
 * module of named calls, then putting an API server in front later means
 * writing the API and pointing this file at it. No screen changes. So no
 * screen imports `supabase` or names a table; they call the functions here.
 *
 * The app holds only the publishable (anon) key and the repo is public, so
 * nothing here is a security boundary. Every rule is enforced in the
 * database (SPEC 7.2).
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import type { Database } from './database.types';
import { parseCallStatus } from './errors';
import type { CallStatus } from './errors';
import type { ProfileAnswers } from './model';
import type {
  AnswerRequestResult,
  AskChallengeResult,
  AskRequestResult,
  CastVoteResult,
  ChallengePreview,
  ChallengeView,
  ChallengeVote,
  DailyTotal,
  DebtView,
  GameBoard,
  GameResult,
  ItemKey,
  LogTaskInput,
  LogTaskResult,
  MemberGame,
  MyDay,
  MyItemDetail,
  MyMultipliers,
  MyProfileView,
  MyRecord,
  PastGames,
  PotChoiceResult,
  PotChoiceView,
  RequestOptions,
  RequestPeriod,
  RequestPreview,
  ScoringConfig,
  ShownData,
  SubmitTotalsResult,
  TaskResult,
  WhatWaits,
  WriteStatus,
} from './scoring';
import { signedInUserIdFrom } from './session';
import { sessionStorage } from './store';
import { TEST_SIGN_IN, signInWithTestUser } from './test-sign-in';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY. See .env.example.',
  );
}

const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: sessionStorage,
    autoRefreshToken: true,
    persistSession: true,
    // There is no URL to read a session back from on a phone.
    detectSessionInUrl: false,
  },
});

/**
 * Refreshing only while the app is in front. Registered once, at module
 * scope, which is what auth-js asks for.
 */
AppState.addEventListener('change', state => {
  if (state === 'active') {
    void supabase.auth.startAutoRefresh();
  } else {
    void supabase.auth.stopAutoRefresh();
  }
});

// ---------------------------------------------------------------- types

export type Account = {
  userId: string;
  firstName: string | null;
  lastName: string | null;
  photoPath: string | null;
  photoStepDoneAt: string | null;
  healthkitConnectedAt: string | null;
};

export type InvitationCard = {
  openingId: string;
  crewId: string;
  crewName: string | null;
  inviterFirstName: string | null;
  memberCount: number | null;
  gameStartsAt: string | null;
  gameEndsAt: string | null;
};

export type CrewSummary = {
  crewId: string;
  crewName: string;
  joinedAt: string;
  gameStartsAt: string | null;
  gameEndsAt: string | null;
};

export type Face = {
  userId: string;
  firstName: string | null;
  lastInitial: string | null;
  photoPath: string | null;
};

export type OpenInviteResult = InvitationCard & { status: CallStatus };

export type JoinResult = { status: CallStatus; crewId: string | null };

// ------------------------------------------------------------- sessions

export function onAuthChange(listener: (signedIn: boolean) => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    listener(Boolean(session));
  });

  return () => data.subscription.unsubscribe();
}

export async function getSignedInUserId(): Promise<string | null> {
  // QA round 3, R1: an expired token that cannot be refreshed offline throws.
  return signedInUserIdFrom(await supabase.auth.getSession());
}

/**
 * S1-4, S1-5, S1-9. Apple sends the name only on the very first sign-in, so
 * it is written to the account in the same call rather than later.
 *
 * No nonce is passed. Supabase's own React Native recipe signs in with the
 * identity token alone; sending a nonce means hashing it for Apple and
 * sending the raw one to Supabase, and getting that pair subtly wrong fails
 * closed in a way that is hard to see.
 */
export async function signInWithApple(): Promise<{ cancelled: boolean }> {
  let credential: AppleAuthentication.AppleAuthenticationCredential;

  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
  } catch (error) {
    // S1-7: closing Apple's sheet returns to screen 1 with no message.
    if (error instanceof Error && 'code' in error && error.code === 'ERR_REQUEST_CANCELED') {
      return { cancelled: true };
    }

    throw error;
  }

  if (!credential.identityToken) throw new Error('Apple returned no identity token');

  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
  });

  if (error) throw error;

  const patch: AccountPatch = {
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };

  // Only on the first sign-in is there a name to save; later sign-ins send
  // null, and overwriting a saved name with null would lose it.
  if (credential.fullName?.givenName) patch.first_name = credential.fullName.givenName;

  if (credential.fullName?.familyName) patch.last_name = credential.fullName.familyName;

  await updateOwnRow(patch);

  return { cancelled: false };
}

/**
 * Test-only sign-in: the seeded local user, by email and password. Contract:
 * docs/local-sign-in.md. The body stays behind
 * `process.env.EXPO_PUBLIC_TEST_SIGN_IN === '1'` (and reads TEST_SIGN_IN from
 * src/lib/test-sign-in.ts), so it is dead code in a production build.
 */
export async function signInAsTestUser(): Promise<void> {
  if (process.env.EXPO_PUBLIC_TEST_SIGN_IN !== '1' || !TEST_SIGN_IN) {
    throw new Error('Test sign-in is off in this build');
  }

  await signInWithTestUser(supabase.auth, TEST_SIGN_IN);

  // As signInWithApple does, so the test user's days fall where the device's do.
  await updateOwnRow({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

/**
 * S1-11: Sign in with Apple can be revoked in iPhone Settings. Apple reports
 * that against the Apple user id, which is the subject of the Apple identity
 * on the Supabase account.
 *
 * getCredentialStateAsync throws on the Simulator, so a failure here is
 * treated as "not revoked": signing people out because a check was
 * unavailable is worse than missing one revocation.
 */
export async function isAppleCredentialRevoked(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  const { data } = await supabase.auth.getUser();
  const appleSubject = data.user?.identities?.find(i => i.provider === 'apple')?.id;

  if (!appleSubject) return false;

  try {
    const state = await AppleAuthentication.getCredentialStateAsync(appleSubject);

    return state === AppleAuthentication.AppleAuthenticationCredentialState.REVOKED;
  } catch {
    return false;
  }
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}

// -------------------------------------------------------------- account

export async function loadAccount(): Promise<Account | null> {
  const { data, error } = await supabase
    .from('users')
    .select('id, first_name, last_name, photo_path, photo_step_done_at, healthkit_connected_at')
    .maybeSingle();

  if (error) throw error;

  if (!data) return null;

  return {
    userId: data.id,
    firstName: data.first_name,
    lastName: data.last_name,
    photoPath: data.photo_path,
    photoStepDoneAt: data.photo_step_done_at,
    healthkitConnectedAt: data.healthkit_connected_at,
  };
}

/**
 * X-7: the profile answers are private, and the database returns only your
 * own row. The app reads them to decide whether screens 3 to 6 are skipped
 * (SPEC section 3), never to show them to anyone.
 */
export async function hasCompleteProfile(): Promise<boolean> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('birth_year, sex, weight_kg, goal')
    .maybeSingle();

  if (error) throw error;

  if (!data) return false;

  // Whether the four answers are there is all the app asks. It never shows
  // them, and `goal` may be a value this flow does not offer ('maintain'),
  // which still counts as answered.
  return (
    data.birth_year !== null &&
    data.sex !== null &&
    data.weight_kg !== null &&
    data.goal !== null
  );
}

/**
 * The only direct write the app makes. The database grants UPDATE on these
 * columns of your own row and nothing else, so this cannot reach another
 * account or another column (SPEC 7.2).
 */
type AccountPatch = Database['public']['Tables']['users']['Update'];

async function updateOwnRow(patch: AccountPatch): Promise<void> {
  const userId = await getSignedInUserId();

  if (!userId) throw new Error('not signed in');
  const { error } = await supabase.from('users').update(patch).eq('id', userId);

  if (error) throw error;
}

/** SN-3: the name screen, when Apple gave none. */
export async function saveName(firstName: string): Promise<void> {
  await updateOwnRow({ first_name: firstName.trim() });
}

/** SP-6 and SP-7: the photo step is done, with a photo or without one. */
export async function finishPhotoStep(photoPath: string | null): Promise<void> {
  const patch: AccountPatch = {
    photo_step_done_at: new Date().toISOString(),
  };

  if (photoPath) patch.photo_path = photoPath;
  await updateOwnRow(patch);
}

/**
 * S7-5. The column means "Health was asked", not "allowed": Apple does not
 * tell an app whether a read was refused (S7-4).
 */
export async function markHealthAsked(): Promise<void> {
  await updateOwnRow({ healthkit_connected_at: new Date().toISOString() });
}

// ---------------------------------------------------------- invitations

/** The card columns, as open_invite and my_invitations both return them. */
type CardRow = Pick<
  Database['public']['Functions']['open_invite']['Returns'][number],
  'opening_id' | 'crew_id' | 'crew_name' | 'inviter_first_name' | 'member_count' | 'game_starts_at' | 'game_ends_at'
>;

function toCard(row: CardRow): InvitationCard {
  return {
    openingId: row.opening_id ?? '',
    crewId: row.crew_id ?? '',
    crewName: row.crew_name,
    inviterFirstName: row.inviter_first_name,
    memberCount: row.member_count,
    gameStartsAt: row.game_starts_at,
    gameEndsAt: row.game_ends_at,
  };
}

/**
 * S2b-4 and S2-2: a code or a link puts the invitation on the account. The
 * app cannot read the invites table at all (B-1), so this is the only way to
 * learn anything about a code, and a wrong one tells the caller nothing
 * beyond "no crew found".
 */
export async function openInvite(code: string): Promise<OpenInviteResult> {
  const { data, error } = await supabase.rpc('open_invite', { p_code: code });

  if (error) throw error;
  const row = data?.[0];

  if (!row) return { ...emptyCard(), status: 'not_found' };

  return { ...toCard(row), status: parseCallStatus(row.status) };
}

function emptyCard(): InvitationCard {
  return {
    openingId: '',
    crewId: '',
    crewName: null,
    inviterFirstName: null,
    memberCount: null,
    gameStartsAt: null,
    gameEndsAt: null,
  };
}

/** S2-1: the cards on screen 2, newest first. */
export async function myInvitations(): Promise<InvitationCard[]> {
  const { data, error } = await supabase.rpc('my_invitations');

  if (error) throw error;

  return (data ?? []).map(toCard);
}

/** S2-6: Decline removes the card at once. */
export async function declineInvitation(openingId: string): Promise<void> {
  const { error } = await supabase.rpc('decline_invitation', { p_opening_id: openingId });

  if (error) throw error;
}

/**
 * S6-3 and S2-5: the profile answers and the membership are saved together,
 * in one database function, so nobody is a crew member without the inputs
 * their targets need.
 *
 * `answers` is null when the profile is already complete (joining a second
 * crew), which leaves the saved answers alone.
 *
 * S6-5: when the invite stopped working or the crew filled up, the function
 * still saves the answers and reports the failure as a status rather than
 * raising, so the person does not answer the four questions again.
 */
export async function joinCrew(
  openingId: string,
  answers: ProfileAnswers | null,
): Promise<JoinResult> {
  const { data, error } = await supabase.rpc('join_crew', {
    p_opening_id: openingId,
    p_birth_year: answers?.birthYear ?? null,
    p_sex: answers?.sex ?? null,
    p_weight_kg: answers?.weightKg ?? null,
    p_goal: answers?.goal ?? null,
  });

  if (error) throw error;
  const row = data?.[0];

  if (!row) return { status: 'not_found', crewId: null };

  return { status: parseCallStatus(row.status), crewId: row.crew_id };
}

// --------------------------------------------------------------- crews

/** L-2: screen 8 opens on the crew joined last, so this is in that order. */
export async function myCrews(): Promise<CrewSummary[]> {
  const { data, error } = await supabase.rpc('my_crews');

  if (error) throw error;

  return (data ?? []).map(row => ({
    crewId: row.crew_id,
    crewName: row.crew_name,
    joinedAt: row.joined_at,
    gameStartsAt: row.game_starts_at,
    gameEndsAt: row.game_ends_at,
  }));
}

/**
 * X-8: the faces of a crew, in the order they joined. The database returns a
 * first name, a last initial and a photo and nothing else, for a crew-mate or
 * an open invitee only (SPEC 7.2, B-6).
 */
export async function crewFaces(crewId: string): Promise<Face[]> {
  const { data, error } = await supabase.rpc('crew_faces', { p_crew_id: crewId });

  if (error) throw error;

  return (data ?? []).map(row => ({
    userId: row.user_id,
    firstName: row.first_name,
    lastInitial: row.last_initial,
    photoPath: row.photo_path,
  }));
}

// -------------------------------------------------------------- selfies

const SELFIE_BUCKET = 'selfies';
const SIGNED_URL_SECONDS = 60 * 60;

/**
 * SP-6. The bucket is private and a storage rule allows writing only inside
 * a folder named after your own account, which is why the path is built from
 * the signed-in id rather than passed in.
 *
 * A fixed object name means a second selfie replaces the first instead of
 * leaving the old one readable.
 */
export async function savePhoto(bytes: Uint8Array): Promise<string> {
  const userId = await getSignedInUserId();

  if (!userId) throw new Error('not signed in');

  const path = `${userId}/selfie.jpg`;

  const { error } = await supabase.storage.from(SELFIE_BUCKET).upload(path, bytes, {
    contentType: 'image/jpeg',
    upsert: true,
  });

  if (error) throw error;

  return path;
}

/** Private bucket, so a face is shown through a short-lived signed URL. */
export async function signedPhotoUrls(
  paths: string[],
): Promise<Record<string, string>> {
  return signedUrls(SELFIE_BUCKET, paths);
}

async function signedUrls(
  bucket: string,
  paths: string[],
): Promise<Record<string, string>> {
  const wanted = [...new Set(paths.filter(Boolean))];

  if (wanted.length === 0) return {};

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrls(wanted, SIGNED_URL_SECONDS);

  if (error) throw error;

  const urls: Record<string, string> = {};

  for (const entry of data ?? []) {
    if (entry.signedUrl && entry.path) urls[entry.path] = entry.signedUrl;
  }

  return urls;
}

// --------------------------------------------------------- task proof

const PROOF_BUCKET = 'task-proofs';

/**
 * L-4: a photo or screenshot on a task. The bucket is private and, as with
 * selfies, a storage rule allows writing only inside a folder named after
 * your own account, so the path is built from the signed-in id.
 *
 * Unlike a selfie the name is new each time: a task keeps the proof it was
 * logged with, and L-7 says no path edits a task after "Log it", so one
 * upload must never overwrite another.
 */
export async function saveTaskProof(bytes: Uint8Array): Promise<string> {
  const userId = await getSignedInUserId();

  if (!userId) throw new Error('not signed in');

  const path = `${userId}/${randomName()}.jpg`;

  const { error } = await supabase.storage.from(PROOF_BUCKET).upload(path, bytes, {
    contentType: 'image/jpeg',
    upsert: false,
  });

  if (error) throw error;

  return path;
}

export async function signedProofUrls(paths: string[]): Promise<Record<string, string>> {
  return signedUrls(PROOF_BUCKET, paths);
}

/**
 * A name no other object of this account has.
 *
 * Not a UUID: neither `crypto.randomUUID` nor `crypto.getRandomValues` is in
 * this app's runtime (no `expo-crypto`, and React Native 0.88 polyfills
 * neither), and reaching for one would fail only on a device, at the moment
 * a member's proof is being saved. The name is not a secret either: the
 * bucket is private and a read needs a signed URL, which is why a selfie can
 * live at a fixed `selfie.jpg`. Uniqueness is all this has to give, and the
 * clock plus a suffix gives it inside one account's own folder.
 */
let proofsThisRun = 0;

function randomName(): string {
  proofsThisRun += 1;

  const suffix = Math.floor(Math.random() * 0xffffff).toString(36);

  return `${Date.now().toString(36)}-${proofsThisRun}-${suffix}`;
}

// ------------------------------------------------------------- scoring

/**
 * The home screens, as named calls on `build/contract.md`. Each database
 * function returns one jsonb object, so there is one parse path and no row
 * unwrapping: what comes back is the shape `scoring.ts` declares.
 *
 * None of them takes or returns a scoring number the app chose. Reads of
 * another member go only through `game_board` and `member_game`, which
 * return points, multipliers and streak lengths and nothing else (B-8).
 */
export async function scoringConfig(gameId: string): Promise<ScoringConfig> {
  return callScoring('scoring_config', { p_game_id: gameId });
}

/** J1.1. The crew's race: places, per-day totals and each member's latest. */
export async function gameBoard(crewId: string): Promise<GameBoard> {
  return callScoring('game_board', { p_crew_id: crewId });
}

/** J5.1, caller only. */
export async function myDay(gameId: string, localDate: string): Promise<MyDay> {
  return callScoring('my_day', { p_game_id: gameId, p_local_date: localDate });
}

/** J5.2, caller only. */
export async function myItemDetail(
  gameId: string,
  item: ItemKey,
  localDate: string,
): Promise<MyItemDetail> {
  return callScoring('my_item_detail', {
    p_game_id: gameId,
    p_item: item,
    p_local_date: localDate,
  });
}

/** J5.3, caller only. */
export async function myMultipliers(gameId: string): Promise<MyMultipliers> {
  return callScoring('my_multipliers', { p_game_id: gameId });
}

/** J5.4, owner only. */
export async function taskResult(taskId: string): Promise<TaskResult> {
  return callScoring('task_result', { p_task_id: taskId });
}

/** J5.5, any player in the game. */
export async function memberGame(gameId: string, userId: string): Promise<MemberGame> {
  return callScoring('member_game', { p_game_id: gameId, p_user_id: userId });
}

/**
 * The phone's own Health totals (section 3, "Apple Health daily totals").
 * The server decides which rows are inside a running game and which are past
 * their deadline; the phone sends what it read and is told what was scored.
 */
export async function submitDailyTotals(rows: DailyTotal[]): Promise<SubmitTotalsResult> {
  if (rows.length === 0) return { status: 'ok', scored: 0, ignored: 0 };

  return callScoring('submit_daily_totals', { p_rows: rows });
}

/**
 * J1.4's "Log it". The day is resolved server side (L-7: nothing backdates
 * a task) and the game is the one the screen was opened from, so a task
 * logged from an older crew's Home lands in that crew's game (H-2).
 *
 * `requestId` names one press, so a press that saved and then timed out is
 * retried without logging the task twice (L-3).
 */
export async function logTask(input: LogTaskInput): Promise<LogTaskResult> {
  return callScoring('log_task', {
    p_item: input.item,
    p_kind: input.kind,
    p_description: input.description,
    p_target: input.target,
    p_actual: input.actual,
    p_unit: input.unit,
    p_minutes: input.minutes,
    p_proof: input.proof,
    p_game_id: input.gameId,
    p_request_id: input.requestId,
  });
}

type ScoringFunction = {
  [K in keyof Database['public']['Functions']]: Database['public']['Functions'][K]['Returns'] extends unknown[]
    ? never
    : K;
}[keyof Database['public']['Functions']];

/**
 * The one place a scoring call is made. Every one of them answers with a
 * single jsonb object, so an empty answer is a failure rather than a shape
 * each caller has to allow for.
 */
async function callScoring<K extends ScoringFunction>(
  name: K,
  args: Database['public']['Functions'][K]['Args'],
): Promise<Database['public']['Functions'][K]['Returns']> {
  const { data, error } = await supabase.rpc(name, args);

  if (error) throw error;

  if (!data) throw new Error(`${name} returned nothing`);

  return data;
}

// ------------------------------------------------------------- slice 2

/**
 * The challenge, the data request, the end of a game and You, as named calls
 * on `~/scratch/home/build/slice2-api.md`. Each database function returns one
 * jsonb object, so these go through the same one parse path as slice 1.
 *
 * None of them takes an amount, a length or a window: the stage lengths come
 * back from `challengePreview`, the answer window from `requestOptions` and
 * every amount from the game (C-1, N-2, SC-12).
 */

/** J1.1's "what waits" rows, and whether J4.1 is still to be shown (W-1). */
export async function whatWaits(gameId: string): Promise<WhatWaits> {
  return callScoring('what_waits', { p_game_id: gameId });
}

/** J2.2, and the answer to "can this night be challenged?" (G-5, R-6). */
export async function challengePreview(scoredItemId: string): Promise<ChallengePreview> {
  return callScoring('challenge_preview', { p_scored_item_id: scoredItemId });
}

/** J2.3 to J2.7: one challenge, at whichever stage it is. */
export async function challengeView(challengeId: string): Promise<ChallengeView> {
  return callScoring('challenge_view', { p_challenge_id: challengeId });
}

/** J2.2's "Ask the crew". The asker's yes is written with it (C-4). */
export async function askChallenge(scoredItemId: string): Promise<AskChallengeResult> {
  return callScoring('ask_challenge', { p_scored_item_id: scoredItemId });
}

/** J2.3 and J2.6's "Cast vote". One vote per stage, and it cannot change (C-7). */
export async function castChallengeVote(
  challengeId: string,
  vote: ChallengeVote,
): Promise<CastVoteResult> {
  return callScoring('cast_challenge_vote', { p_challenge_id: challengeId, p_vote: vote });
}

/**
 * J2.5's "Send proof". A photo, words, or both; neither is refused (C-11), and
 * sending ends the proof stage at once (C-12).
 */
export async function sendChallengeProof(
  challengeId: string,
  photoPath: string | null,
  body: string | null,
): Promise<CastVoteResult> {
  return callScoring('send_challenge_proof', {
    p_challenge_id: challengeId,
    p_photo_path: photoPath,
    p_body: body,
  });
}

/** J2.7's "Back to the game": the result has been seen. */
export async function markChallengeResultSeen(challengeId: string): Promise<WriteStatus> {
  return callScoring('mark_challenge_result_seen', { p_challenge_id: challengeId });
}

/** J3.1. */
export async function requestOptions(
  gameId: string,
  ownerUserId: string,
): Promise<RequestOptions> {
  return callScoring('request_options', {
    p_game_id: gameId,
    p_owner_user_id: ownerUserId,
  });
}

/** J3.1's "Ask Jonas". The period is fixed server side at this moment. */
export async function askDataRequest(
  gameId: string,
  ownerUserId: string,
  item: ItemKey,
  period: RequestPeriod,
): Promise<AskRequestResult> {
  return callScoring('ask_data_request', {
    p_game_id: gameId,
    p_owner_user_id: ownerUserId,
    p_item: item,
    p_period: period,
  });
}

/** J3.2, the owner's side: exactly what the requester would see (R-2). */
export async function requestPreview(requestId: string): Promise<RequestPreview> {
  return callScoring('request_preview', { p_request_id: requestId });
}

/** J3.2's "Show Dan" and "Decline". Showing cannot be undone (R-3). */
export async function answerDataRequest(
  requestId: string,
  answer: 'shown' | 'declined',
): Promise<AnswerRequestResult> {
  return callScoring('answer_data_request', { p_request_id: requestId, p_answer: answer });
}

/** J3.3, the requester's side, for good (R-5). Reading it marks it seen. */
export async function shownData(requestId: string): Promise<ShownData> {
  return callScoring('shown_data', { p_request_id: requestId });
}

/** J4.1, and the screen Past games opens. */
export async function gameResult(gameId: string): Promise<GameResult> {
  return callScoring('game_result', { p_game_id: gameId });
}

/** J4.1 is shown once per player. */
export async function markGameResultSeen(gameId: string): Promise<WriteStatus> {
  return callScoring('mark_game_result_seen', { p_game_id: gameId });
}

/** J4.2, from either side. */
export async function debtView(debtId: string): Promise<DebtView> {
  return callScoring('debt_view', { p_debt_id: debtId });
}

/** J4.2's "Mark as paid". Only the payer (P-3). */
export async function markDebtPaid(debtId: string): Promise<WriteStatus> {
  return callScoring('mark_debt_paid', { p_debt_id: debtId });
}

/** J4.2's "I got it". Only the payee, and only after it is marked (P-3). */
export async function confirmDebt(debtId: string): Promise<WriteStatus> {
  return callScoring('confirm_debt', { p_debt_id: debtId });
}

/** J4.3. */
export async function potChoiceView(gameId: string): Promise<PotChoiceView> {
  return callScoring('pot_choice_view', { p_game_id: gameId });
}

/**
 * J4.3 has been shown to this player for this game, so it does not open
 * itself again (its row on Home stays until they choose, W-1). Idempotent,
 * and a row on the server rather than a set in this process, so it survives
 * a relaunch.
 */
export async function markPotChoiceSeen(gameId: string): Promise<WriteStatus> {
  return callScoring('mark_pot_choice_seen', { p_game_id: gameId });
}

/** J4.3's "Play". The amount is the game's, never the screen's (N-2). */
export async function setPotChoice(
  gameId: string,
  inPot: boolean,
): Promise<PotChoiceResult> {
  return callScoring('set_pot_choice', { p_game_id: gameId, p_in_pot: inPot });
}

/** J4.4. */
export async function myProfileView(crewId: string): Promise<MyProfileView> {
  return callScoring('my_profile_view', { p_crew_id: crewId });
}

/** J4.4 > Past games (Y-3). */
export async function pastGames(crewId: string): Promise<PastGames> {
  return callScoring('past_games', { p_crew_id: crewId });
}

/** Your record: the caller's own points in this crew's finished games. */
export async function myRecord(crewId: string): Promise<MyRecord> {
  return callScoring('my_record', { p_crew_id: crewId });
}

/**
 * J4.4's goal and weight. A change counts from the next game, because this
 * game's targets were frozen when it started (Y-1). Either argument may be
 * null, which leaves that answer alone.
 *
 * The photo is not here: `users.photo_path` is one of the columns the app
 * writes straight to its own row, so `finishPhotoStep` already replaces it
 * everywhere a face is shown (Y-2).
 */
export async function setMyProfile(
  goal: 'cut' | 'bulk' | 'maintain' | null,
  weightKg: number | null,
): Promise<WriteStatus> {
  return callScoring('set_my_profile', { p_goal: goal, p_weight_kg: weightKg });
}

const CHALLENGE_PROOF_BUCKET = 'challenge-proofs';

/**
 * J2.4's "Add a photo". The bucket is private and, as with a task's proof, a
 * storage rule allows writing only inside a folder named after your own
 * account. A new name each time: proof cannot be changed after it is sent
 * (C-11), so one upload must never overwrite another.
 */
export async function saveChallengeProofPhoto(bytes: Uint8Array): Promise<string> {
  const userId = await getSignedInUserId();

  if (!userId) throw new Error('not signed in');

  const path = `${userId}/${randomName()}.jpg`;

  const { error } = await supabase.storage.from(CHALLENGE_PROOF_BUCKET).upload(path, bytes, {
    contentType: 'image/jpeg',
    upsert: false,
  });

  if (error) throw error;

  return path;
}

/**
 * The crew may read a challenge proof only while the challenge is in its proof
 * or voting stage (C-13), so a signed URL asked for outside that window fails.
 */
export async function signedChallengeProofUrls(
  paths: string[],
): Promise<Record<string, string>> {
  return signedUrls(CHALLENGE_PROOF_BUCKET, paths);
}
