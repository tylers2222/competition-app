/**
 * SPEC section 6's error-message table, as one place. Copy is final, so it is
 * written once here rather than typed into each screen.
 */

/** What a call can come back as. The database functions return these names. */
export type CallStatus =
  | 'ok'
  | 'not_found'
  | 'expired'
  | 'revoked'
  | 'already_member'
  | 'crew_full';

const CALL_STATUSES: readonly CallStatus[] = [
  'ok',
  'not_found',
  'expired',
  'revoked',
  'already_member',
  'crew_full',
];

/**
 * The database returns a status as text. A name this app does not know is
 * read as "not found", which shows the plain "no crew" message rather than a
 * wrong promise that the join worked.
 */
export function parseCallStatus(text: string): CallStatus {
  return CALL_STATUSES.find(status => status === text) ?? 'not_found';
}

/** Why a call did not reach an answer. */
export type FailureKind = 'offline' | 'other';

export const MESSAGES = {
  signInFailed: "Couldn't sign in. Check your connection and try again.",
  unknownCode: 'No crew found for that code.',
  offline: 'No connection. Try again.',
  somethingWentWrong: 'Something went wrong. Try again.',
  healthReadFailed: "Couldn't read Apple Health just now. Try again.",
  notALink: "That doesn't look like a link. Paste a web address.",
  gameNotRunning: 'This game is not running, so there is nothing to log today.',
  notInGame: 'You are not in a game yet.',
  cameraOff: 'Camera is off for this app. Turn it on in Settings, or choose a photo.',
  /** C-1: the server refused the crew name the screen sent. */
  invalidCrewName: 'Pick a name of 1 to 40 characters.',
  /** C-4: only the owner replaces the link. */
  notCrewOwner: 'Only the crew owner can replace the link.',
} as const;

/** "This invite no longer works. Ask {first name} for a new link." */
export function deadInviteMessage(inviterFirstName: string | null): string {
  const who = inviterFirstName?.trim() || 'them';

  return `This invite no longer works. Ask ${who} for a new link.`;
}

/** "{Crew} is full. A crew has at most 8 people." */
export function crewFullMessage(crewName: string | null): string {
  const crew = crewName?.trim() || 'That crew';

  return `${crew} is full. A crew has at most 8 people.`;
}

/** "Any save: no connection" and "any save: another failure". */
export function saveFailureMessage(kind: FailureKind): string {
  return kind === 'offline' ? MESSAGES.offline : MESSAGES.somethingWentWrong;
}

/**
 * What a request that never reached the server says, in each runtime's own
 * words. There is no code to read: nothing below the fetch tells the app
 * "offline", so the text is all there is (docs/stack-notes.md records where
 * each wording comes from).
 *
 * `fetch failed` covers both Node and the phone: Expo's fetch reports every
 * native reason as `fetch failed: Could not connect to the server.`.
 *
 * A bare `timeout` is deliberately not one of them. The database says
 * `canceling statement due to statement timeout` when one of its own
 * queries runs too long, and that is a server that answered.
 */
const NEVER_REACHED_THE_SERVER =
  /fetch failed|network request failed|failed to fetch|network error|aborted due to timeout/i;

/**
 * A failed call turned into the two cases the table distinguishes. Anything
 * unrecognised is the generic case rather than a wrong promise of a working
 * connection.
 */
export function failureKind(cause: unknown): FailureKind {
  return NEVER_REACHED_THE_SERVER.test(failureText(cause)) ? 'offline' : 'other';
}

/**
 * The words a failed call carries. Only auth and storage raise an `Error`:
 * supabase-js reports a failed REST or RPC fetch as a plain object
 * (`{ message, details, hint, code }`), so reading `Error.message` alone
 * turned every one of those into `String({})`, which is "[object Object]",
 * and every offline Join into "Something went wrong".
 */
function failureText(cause: unknown): string {
  if (cause instanceof Error) return cause.message;

  if (cause instanceof Object && 'message' in cause) return String(cause.message);

  return String(cause ?? '');
}

/** The message under the field on screen 2b, for a code that did not work. */
export function codeStatusMessage(
  status: Exclude<CallStatus, 'ok' | 'already_member'>,
  inviterFirstName: string | null,
  crewName: string | null,
): string {
  switch (status) {
    case 'not_found':
      return MESSAGES.unknownCode;
    case 'expired':
    case 'revoked':
      return deadInviteMessage(inviterFirstName);
    case 'crew_full':
      return crewFullMessage(crewName);
  }
}

// ---------------------------------------------------------------- slice 2

/**
 * Every refusal the challenge, the data request, the pot and the debts can
 * answer with, in the spec's own words (C-2, C-3, C-7, R-1, N-1, P-3).
 *
 * The database decides; these only say what it decided. An unknown name
 * falls through to the generic message rather than claiming the write
 * worked, as slice 1 does with `parseCallStatus`.
 */
export function challengeRefusalMessage(status: string): string {
  switch (status) {
    case 'already_challenged':
      return 'This score was already challenged.';
    case 'own_score':
      return "You can't challenge your own score.";
    case 'game_not_running':
      return 'This game is not running, so nothing can be challenged.';
    case 'struck':
      return 'This score is already struck.';
    case 'no_points':
      return 'There are no points to challenge yet.';
    case 'not_allowed':
    case 'not_found':
      return "This score can't be challenged.";
    default:
      return MESSAGES.somethingWentWrong;
  }
}

export function voteRefusalMessage(status: string): string {
  switch (status) {
    case 'already_voted':
      return 'Your vote is already in. It cannot be changed.';
    case 'stage_closed':
      return 'This vote has closed.';
    case 'not_allowed':
      return "You can't vote on this one.";
    case 'not_found':
      return 'This challenge is gone.';
    default:
      return MESSAGES.somethingWentWrong;
  }
}

export function proofRefusalMessage(status: string): string {
  switch (status) {
    case 'already_sent':
      return 'Your proof is already sent. It cannot be changed.';
    case 'stage_closed':
      return 'The time to send proof has passed.';
    case 'invalid_input':
      return 'Add a photo or write what happened, up to 500 characters.';
    default:
      return MESSAGES.somethingWentWrong;
  }
}

/** R-1: the two ways the same ask is refused name the person it was for. */
export function askRequestMessage(status: string, ownerFirstName: string | null): string {
  const who = ownerFirstName?.trim() || 'They';

  switch (status) {
    case 'already_answered':
      return `${who} already answered this.`;
    case 'already_open':
      return `You already asked ${ownerFirstName?.trim() || 'them'} for this.`;
    case 'game_not_running':
      return 'This game is not running.';
    case 'not_allowed':
      return "You can't ask for this.";
    default:
      return MESSAGES.somethingWentWrong;
  }
}

export function answerRequestMessage(status: string): string {
  switch (status) {
    case 'already_answered':
      return 'This was already answered.';
    case 'not_found':
      return 'This request is gone.';
    default:
      return MESSAGES.somethingWentWrong;
  }
}

/** N-1: the pot closes, and a player who did not choose is out of it. */
export function potChoiceMessage(status: string): string {
  switch (status) {
    case 'window_closed':
      return 'The pot is closed for this game.';
    case 'no_pot':
      return 'This game has no pot.';
    default:
      return MESSAGES.somethingWentWrong;
  }
}

/** P-3: only the payer marks, and only the payee confirms, after marking. */
export function debtMessage(status: string, payerFirstName: string | null): string {
  switch (status) {
    case 'not_marked':
      return `Wait for ${payerFirstName?.trim() || 'them'} to mark it paid.`;
    case 'not_allowed':
      return 'Only the two of you can settle this.';
    case 'not_found':
      return 'This debt is gone.';
    default:
      return MESSAGES.somethingWentWrong;
  }
}
