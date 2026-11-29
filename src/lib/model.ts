/**
 * The shapes the first-run flow is written in, and the launch routing table.
 *
 * SPEC section 3 gives "where the app opens on each launch" as a table. It is
 * a table here too, resolved by one pure function, so there is one place that
 * decides and it can be read against the spec line by line.
 */

export type Sex = 'female' | 'male';
export type Goal = 'cut' | 'bulk';
export type WeightUnit = 'kg' | 'lb';

/** The four answers screens 3 to 6 collect. */
export type ProfileAnswers = {
  birthYear: number;
  sex: Sex;
  weightKg: number;
  goal: Goal;
};

/** The same four while they are still being answered, so each may be missing. */
export type DraftAnswers = Partial<ProfileAnswers>;

export const QUESTION_STEPS = ['birth-year', 'sex', 'weight', 'goal'] as const;
export type QuestionStep = (typeof QUESTION_STEPS)[number];

/** X-2 / S3-1: the progress bar is "n of 4". */
export function stepNumber(step: QuestionStep): number {
  return QUESTION_STEPS.indexOf(step) + 1;
}

export const QUESTION_COUNT = QUESTION_STEPS.length;

/**
 * The person tapped Join while their profile was incomplete. SPEC section 3:
 * nothing is saved on the server yet, the phone remembers the choice, and the
 * next launch returns to the question they left with their answers kept.
 */
export type PendingJoin = {
  openingId: string;
  crewId: string;
  crewName: string;
  /** The question they left, so a relaunch returns to it (X-5). */
  step: QuestionStep;
};

/** Everything the launch table asks about, and nothing else. */
export type LaunchFacts = {
  signedIn: boolean;
  /** SPEC: Apple sends the name only on the first sign-in, so it can be absent. */
  hasName: boolean;
  inCrew: boolean;
  /** The crew joined last, which screen 8 opens on (L-2). */
  lastCrewId: string | null;
  invitationCount: number;
  pendingJoin: PendingJoin | null;
  photoStepDone: boolean;
  healthAsked: boolean;
};

export type Destination =
  | { screen: 'sign-in' }
  | { screen: 'name' }
  | { screen: 'invitations' }
  | { screen: 'enter-code' }
  | { screen: 'question'; step: QuestionStep }
  | { screen: 'photo' }
  | { screen: 'health' }
  | { screen: 'crew'; crewId: string };

/**
 * SPEC section 3, "Where the app opens on each launch", in the spec's order.
 *
 * The row for an invite link is not here: a link is a route of its own
 * (`/join/[code]`), which opens the invitation and then comes back through
 * this table. Putting a guard in front of that route would redirect a brand
 * new person off the invite before anything had read the code.
 */
export function routeForLaunch(facts: LaunchFacts): Destination {
  if (!facts.signedIn) return { screen: 'sign-in' };
  if (!facts.hasName) return { screen: 'name' };

  // Chose Join, and the answers are not saved yet: the question they left.
  // Only reachable while they are in no crew, because a complete profile
  // joins at once (S2-5) and an incomplete one cannot be in a crew at all.
  if (facts.pendingJoin && !facts.inCrew) {
    return { screen: 'question', step: facts.pendingJoin.step };
  }

  if (facts.inCrew) {
    if (!facts.photoStepDone) return { screen: 'photo' };
    if (!facts.healthAsked) return { screen: 'health' };
    // lastCrewId is set whenever inCrew is, but the fallback keeps the
    // function total rather than asserting.
    return facts.lastCrewId
      ? { screen: 'crew', crewId: facts.lastCrewId }
      : { screen: 'enter-code' };
  }

  return facts.invitationCount > 0
    ? { screen: 'invitations' }
    : { screen: 'enter-code' };
}

/** The route each destination maps to, kept beside the table it serves. */
export function hrefFor(destination: Destination): string {
  switch (destination.screen) {
    case 'sign-in':
      return '/sign-in';
    case 'name':
      return '/name';
    case 'invitations':
      return '/invitations';
    case 'enter-code':
      return '/enter-code';
    case 'question':
      return `/q/${destination.step}`;
    case 'photo':
      return '/photo';
    case 'health':
      return '/health';
    case 'crew':
      return `/crew?crewId=${encodeURIComponent(destination.crewId)}`;
  }
}

/** True when all four answers are in, so screens 3 to 6 are skipped. */
export function isProfileComplete(
  answers: DraftAnswers | null | undefined,
): answers is ProfileAnswers {
  if (!answers) return false;
  return (
    typeof answers.birthYear === 'number' &&
    (answers.sex === 'female' || answers.sex === 'male') &&
    typeof answers.weightKg === 'number' &&
    (answers.goal === 'cut' || answers.goal === 'bulk')
  );
}
