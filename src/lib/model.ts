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
  /**
   * S6-5: screen 6 says "Ask {first name} for a new link" when the invite
   * stopped working, and by then the card it came from is gone. The name is
   * on screen 2's card, so it travels with the choice rather than being
   * fetched back from an invite the person can no longer read.
   */
  inviterFirstName: string | null;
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
  /** Home, the board of the crew joined last (H-2). */
  | { screen: 'home'; crewId: string };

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

    // H-2 replaces first-run L-1 to L-3: a launch after onboarding opens
    // Home for the crew joined last, not screen 8. Screen 8 is the last
    // step of the flow, pushed by screen 7, and "Go to the board" replaces
    // it with Home (H-1), so Back cannot return to it.
    //
    // lastCrewId is set whenever inCrew is, but the fallback keeps the
    // function total rather than asserting.
    return facts.lastCrewId
      ? { screen: 'home', crewId: facts.lastCrewId }
      : { screen: 'enter-code' };
  }

  return facts.invitationCount > 0
    ? { screen: 'invitations' }
    : { screen: 'enter-code' };
}

/**
 * Where Back goes from a question when there is nothing on the stack to pop.
 *
 * S4-4, S5-5 and S6-6 give every question a Back. On a relaunch the launch
 * table opens the question they left as the only screen, so Back has to name
 * the screen it goes to rather than pop one. Birth year goes back to screen 2
 * or 2b, where Join was tapped, which is what lets S2-4 choose another crew.
 */
export function backDestinationFor(
  step: QuestionStep,
  invitationCount: number,
): Destination {
  const index = QUESTION_STEPS.indexOf(step);

  if (index <= 0) {
    return invitationCount > 0 ? { screen: 'invitations' } : { screen: 'enter-code' };
  }

  return { screen: 'question', step: QUESTION_STEPS[index - 1]! };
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
    case 'home':
      return `/home?crewId=${encodeURIComponent(destination.crewId)}`;
  }
}

/** Screen 8, which screen 7 pushes and which is no launch destination. */
export function crewHref(crewId: string): string {
  return `/crew?crewId=${encodeURIComponent(crewId)}`;
}

/**
 * The screens of the flow, named from a path so the guard below can decide
 * about any route the app can be opened on, including a scheme link.
 */
export type Route =
  | 'index'
  | 'sign-in'
  | 'name'
  | 'invitations'
  | 'enter-code'
  | 'question'
  | 'photo'
  | 'health'
  | 'crew'
  /** The home screens of slice 1. */
  | 'home'
  | 'your-day'
  | 'item'
  | 'multipliers'
  | 'log'
  | 'task'
  | 'member'
  /** The home screens of slice 2: the challenge, the request, the end, You. */
  | 'challenge-ask'
  | 'challenge'
  | 'ask-data'
  | 'show-data'
  | 'shown'
  | 'result'
  | 'debt'
  | 'pot'
  | 'you'
  | 'you-goal'
  | 'you-weight'
  | 'past-games'
  /** The pre-game screens (docs/pre-game-contract.md). */
  | 'get-ready'
  | 'history'
  | 'record'
  | 'how-points-work'
  | 'crew-members'
  | 'join'
  | 'unknown';

const KNOWN_ROUTES: readonly Route[] = [
  'sign-in',
  'name',
  'invitations',
  'enter-code',
  'photo',
  'health',
  'crew',
  'home',
  'your-day',
  'item',
  'multipliers',
  'log',
  'task',
  'member',
  'challenge-ask',
  'challenge',
  'ask-data',
  'show-data',
  'shown',
  'result',
  'debt',
  'pot',
  'you',
  'you-goal',
  'you-weight',
  'past-games',
  'get-ready',
  'history',
  'record',
  'how-points-work',
  'crew-members',
];

export function routeFromPath(path: string): Route {
  const [, head] = path.split('?')[0]!.split('/');

  if (!head) return 'index';

  if (head === 'q') return 'question';

  if (head === 'join') return 'join';

  return KNOWN_ROUTES.find(route => route === head) ?? 'unknown';
}

/**
 * S1-1: a signed-out person sees screen 1 and nothing else. The app registers
 * a scheme, so `competeonanything://photo` is a way into any screen, and the
 * launch table alone cannot stop it: it only decides where a launch starts.
 *
 * So each answer of the table also says which screens may show. There are two
 * groups, because the flow walks around inside each one while the table's
 * answer stays put: before a crew, and in a crew.
 *
 * Screens 2 and 2b are in both. An invitation can arrive at any time, and
 * S2-2 says a link works from any screen, so a person already in a crew has
 * to be able to see and join the next one. The questions are not in the
 * second group: a person in a crew has a complete profile, and joining
 * another crew skips them (S2-5).
 */
const INVITATIONS: readonly Route[] = ['invitations', 'enter-code'];

const BEFORE_CREW: readonly Route[] = [...INVITATIONS, 'question'];

/**
 * The home screens join this group rather than making a third one. They all
 * need a crew and nothing else, they open from each other, and the launch
 * table's answer for anyone in a crew is one of photo, health or home.
 */
const HOME: readonly Route[] = [
  'home',
  'your-day',
  'item',
  'multipliers',
  'log',
  'task',
  'member',
  'challenge-ask',
  'challenge',
  'ask-data',
  'show-data',
  'shown',
  'result',
  'debt',
  'pot',
  'you',
  'you-goal',
  'you-weight',
  'past-games',
  'get-ready',
  'history',
  'record',
  'how-points-work',
  'crew-members',
];

const IN_CREW: readonly Route[] = [...INVITATIONS, 'photo', 'health', 'crew', ...HOME];

const ALLOWED_ROUTES: Record<Destination['screen'], readonly Route[]> = {
  'sign-in': [],
  name: ['name'],
  invitations: BEFORE_CREW,
  'enter-code': BEFORE_CREW,
  question: BEFORE_CREW,
  photo: IN_CREW,
  health: IN_CREW,
  home: IN_CREW,
};

/**
 * Always reachable: the launch route itself, screen 1, and the invite link.
 *
 * An unknown path is not here, so a screen added later is gated until it is
 * named in this table, and a junk scheme link lands the person where they
 * belong instead of on the not-found screen.
 */
const UNGUARDED: readonly Route[] = ['index', 'sign-in', 'join'];

export function allowsRoute(destination: Destination, route: Route): boolean {
  if (UNGUARDED.includes(route)) return true;

  return ALLOWED_ROUTES[destination.screen].includes(route);
}

/**
 * Where the app's state is before anything may route on it (SN-1, X-5).
 *
 * `loading`: no load has finished yet. `offline`: every load so far has
 * failed, so the app knows nothing about this person, and "signed in, no
 * account" must not be read as "has no name" and sent to screen N.
 * `ready`: a load has succeeded, and the launch table may be read.
 */
export type LoadStatus = 'loading' | 'offline' | 'ready';

/**
 * A load that succeeds makes the state ready. One that fails leaves a ready
 * state as it was, because the last good load still stands (the load sets
 * nothing until all of it is in), and leaves any other state offline.
 */
export function loadStatusAfter(previous: LoadStatus, outcome: 'loaded' | 'failed'): LoadStatus {
  if (outcome === 'loaded') return 'ready';

  return previous === 'ready' ? 'ready' : 'offline';
}

/** A retry shows the wait again, unless a good load already stands. */
export function loadStatusOnRetry(previous: LoadStatus): LoadStatus {
  return previous === 'ready' ? 'ready' : 'loading';
}

/**
 * S1-1 with SN-1: what the root guard does with the screen now showing.
 * The launch route, screen 1 and the link draw their own state, so they
 * show. Any other screen is covered until a load succeeds, then shown if the
 * launch table allows it and sent to the table's answer if not.
 */
export function guardFor(
  status: LoadStatus,
  destination: Destination,
  route: Route,
): 'show' | 'cover' | 'redirect' {
  if (UNGUARDED.includes(route)) return 'show';

  if (status !== 'ready') return 'cover';

  return allowsRoute(destination, route) ? 'show' : 'redirect';
}

/** True when all four answers are in, so screens 3 to 6 are skipped. */
export function isProfileComplete(
  answers: DraftAnswers | null | undefined,
): answers is ProfileAnswers {
  if (!answers) return false;

  return (
    answers.birthYear !== undefined &&
    (answers.sex === 'female' || answers.sex === 'male') &&
    answers.weightKg !== undefined &&
    (answers.goal === 'cut' || answers.goal === 'bulk')
  );
}
