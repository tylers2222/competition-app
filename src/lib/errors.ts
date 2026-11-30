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
 * A thrown error turned into the two cases the table distinguishes. The
 * network layer gives no reliable code for "offline", so this looks at what
 * fetch actually throws, and anything unrecognised is the generic case
 * rather than a wrong promise of a working connection.
 */
export function failureKind(cause: unknown): FailureKind {
  const message = cause instanceof Error ? cause.message : String(cause ?? '');

  return /network request failed|failed to fetch|network error|timeout/i.test(message)
    ? 'offline'
    : 'other';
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
