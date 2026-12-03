/**
 * Creating a crew and replacing its invite: the calls the crew and invite
 * screens make.
 *
 * Contract only, as `game-setup.ts` is. Split from it so the crew/invite
 * slice and the game-screens slice never edit the same file. The shapes both
 * read live in `game-setup.ts`.
 */
import { supabase } from './backend';
import type { ProfileAnswers } from './model';

/**
 * C-2: the crew and the four profile answers are saved together, so nobody
 * answers them twice. `null` means "my profile is already complete", exactly
 * as `backend.joinCrew` takes it.
 */
export type CreateCrewResult =
  | { status: 'ok'; crewId: string; inviteCode: string }
  /** C-5 and SPEC 6: already in one, or the same tap twice. Home opens on it. */
  | { status: 'already_in_crew'; crewId: string }
  | { status: 'invalid_name' };

export type ReplaceInviteResult =
  | { status: 'ok'; code: string }
  | { status: 'not_found' | 'not_allowed' };

/**
 * A status the app does not know is a database it does not match, so it
 * throws and the screen shows "something went wrong". Reading it as `ok`
 * would tell someone their crew exists when nothing was written, and
 * reading it as a refusal would hide a real one.
 */
function parseStatus<T extends string>(
  known: readonly T[],
  text: string,
  fn: string,
): T {
  const status = known.find(candidate => candidate === text);

  if (!status) throw new Error(`${fn} answered with an unknown status: ${text}`);

  return status;
}

const CREATE_STATUSES = ['ok', 'already_in_crew', 'invalid_name'] as const;

/** `public.create_crew`. "Continue" on Name your crew (frame screen 6). */
export async function createCrew(
  name: string,
  answers: ProfileAnswers | null,
): Promise<CreateCrewResult> {
  const { data, error } = await supabase.rpc('create_crew', {
    p_name: name,
    // All four, or all four null, exactly as `join_crew` takes them.
    p_birth_year: answers?.birthYear ?? null,
    p_sex: answers?.sex ?? null,
    p_weight_kg: answers?.weightKg ?? null,
    p_goal: answers?.goal ?? null,
  });

  if (error) throw error;

  const row = data?.[0];

  if (!row) throw new Error('create_crew returned nothing');

  const status = parseStatus(CREATE_STATUSES, row.status, 'create_crew');

  if (status === 'invalid_name') return { status };

  if (!row.crew_id) throw new Error(`create_crew answered ${status} with no crew`);

  if (status === 'already_in_crew') return { status, crewId: row.crew_id };

  if (!row.invite_code) throw new Error('create_crew answered ok with no invite code');

  return { status, crewId: row.crew_id, inviteCode: row.invite_code };
}

const REPLACE_STATUSES = ['ok', 'not_found', 'not_allowed'] as const;

/** `public.replace_crew_invite`. C-4: the owner only. */
export async function replaceCrewInvite(crewId: string): Promise<ReplaceInviteResult> {
  const { data, error } = await supabase.rpc('replace_crew_invite', { p_crew_id: crewId });

  if (error) throw error;

  const row = data?.[0];

  if (!row) throw new Error('replace_crew_invite returned nothing');

  const status = parseStatus(REPLACE_STATUSES, row.status, 'replace_crew_invite');

  if (status !== 'ok') return { status };

  if (!row.code) throw new Error('replace_crew_invite answered ok with no code');

  return { status, code: row.code };
}
