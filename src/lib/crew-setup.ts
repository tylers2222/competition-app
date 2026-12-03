/**
 * Creating a crew and replacing its invite: the calls the crew and invite
 * screens make.
 *
 * Contract only, as `game-setup.ts` is. Split from it so the crew/invite
 * slice and the game-screens slice never edit the same file. The shapes both
 * read live in `game-setup.ts`.
 */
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

/** `public.create_crew`. "Continue" on Name your crew (frame screen 6). */
export async function createCrew(
  _name: string,
  _answers: ProfileAnswers | null,
): Promise<CreateCrewResult> {
  throw new Error('not implemented: createCrew');
}

/** `public.replace_crew_invite`. C-4: the owner only. */
export async function replaceCrewInvite(_crewId: string): Promise<ReplaceInviteResult> {
  throw new Error('not implemented: replaceCrewInvite');
}
