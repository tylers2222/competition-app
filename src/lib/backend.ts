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

import type { CallStatus } from './errors';
import type { ProfileAnswers } from './model';
import { sessionStorage } from './store';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY. See .env.example.',
  );
}

const supabase = createClient(supabaseUrl, supabaseAnonKey, {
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
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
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
    if ((error as { code?: string })?.code === 'ERR_REQUEST_CANCELED') {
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

  const patch: Record<string, string> = {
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
    userId: data.id as string,
    firstName: data.first_name as string | null,
    lastName: data.last_name as string | null,
    photoPath: data.photo_path as string | null,
    photoStepDoneAt: data.photo_step_done_at as string | null,
    healthkitConnectedAt: data.healthkit_connected_at as string | null,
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
async function updateOwnRow(patch: Record<string, string | null>): Promise<void> {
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
  const patch: Record<string, string | null> = {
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

function toCard(row: Record<string, unknown>): InvitationCard {
  return {
    openingId: row.opening_id as string,
    crewId: row.crew_id as string,
    crewName: (row.crew_name as string | null) ?? null,
    inviterFirstName: (row.inviter_first_name as string | null) ?? null,
    memberCount: (row.member_count as number | null) ?? null,
    gameStartsAt: (row.game_starts_at as string | null) ?? null,
    gameEndsAt: (row.game_ends_at as string | null) ?? null,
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
  const row = (data as Record<string, unknown>[] | null)?.[0];
  if (!row) return { ...emptyCard(), status: 'not_found' };
  return { ...toCard(row), status: row.status as CallStatus };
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
  return ((data as Record<string, unknown>[] | null) ?? []).map(toCard);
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
  const row = (data as Record<string, unknown>[] | null)?.[0];
  if (!row) return { status: 'not_found', crewId: null };
  return {
    status: row.status as CallStatus,
    crewId: (row.crew_id as string | null) ?? null,
  };
}

// --------------------------------------------------------------- crews

/** L-2: screen 8 opens on the crew joined last, so this is in that order. */
export async function myCrews(): Promise<CrewSummary[]> {
  const { data, error } = await supabase.rpc('my_crews');
  if (error) throw error;
  return ((data as Record<string, unknown>[] | null) ?? []).map(row => ({
    crewId: row.crew_id as string,
    crewName: row.crew_name as string,
    joinedAt: row.joined_at as string,
    gameStartsAt: (row.game_starts_at as string | null) ?? null,
    gameEndsAt: (row.game_ends_at as string | null) ?? null,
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
  return ((data as Record<string, unknown>[] | null) ?? []).map(row => ({
    userId: row.user_id as string,
    firstName: (row.first_name as string | null) ?? null,
    lastInitial: (row.last_initial as string | null) ?? null,
    photoPath: (row.photo_path as string | null) ?? null,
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
  const wanted = [...new Set(paths.filter(Boolean))];
  if (wanted.length === 0) return {};

  const { data, error } = await supabase.storage
    .from(SELFIE_BUCKET)
    .createSignedUrls(wanted, SIGNED_URL_SECONDS);
  if (error) throw error;

  const urls: Record<string, string> = {};
  for (const entry of data ?? []) {
    if (entry.signedUrl && entry.path) urls[entry.path] = entry.signedUrl;
  }
  return urls;
}
