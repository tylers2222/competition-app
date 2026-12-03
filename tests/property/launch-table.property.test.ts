/**
 * SPEC section 3 gives "where the app opens on each launch" as a table, and
 * `routeForLaunch` is that table as one pure function. Most of what the build
 * claims about reopening the app rests on it, so there is a case here for
 * each row of the spec's table, named by the row.
 *
 * The guard of the root layout reads the same table, so its two functions are
 * checked here too: the table's own answer is always a screen the guard lets
 * through, or the app would redirect in a circle.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  QUESTION_STEPS,
  allowsRoute,
  backDestinationFor,
  crewHref,
  crewWelcomeHref,
  guardFor,
  hrefFor,
  loadStatusAfter,
  loadStatusOnRetry,
  routeForLaunch,
  routeFromPath,
} from '../../src/lib/model';
import type { Destination, LaunchFacts, LoadStatus, Route } from '../../src/lib/model';

/** A person who has just installed the app. Each case says what differs. */
const FRESH: LaunchFacts = {
  signedIn: false,
  hasName: false,
  inCrew: false,
  lastCrewId: null,
  invitationCount: 0,
  pendingChoice: null,
  photoStepDone: false,
  healthAsked: false,
};

const PENDING_JOIN = {
  kind: 'join',
  openingId: 'opening-1',
  crewId: 'crew-1',
  crewName: 'The Lads',
  inviterFirstName: 'Tyler',
  step: 'weight',
} as const;

/** C-1: the other half of the same slot. Start a crew, answers not in yet. */
const PENDING_CREATE = {
  kind: 'create',
  name: 'Northside',
  step: 'weight',
} as const;

const ROWS: readonly { row: string; facts: LaunchFacts; opens: Destination }[] = [
  {
    row: 'Not signed in → screen 1',
    facts: FRESH,
    opens: { screen: 'sign-in' },
  },
  {
    row: 'Signed in, and no name is known → screen N',
    facts: { ...FRESH, signedIn: true, invitationCount: 2 },
    opens: { screen: 'name' },
  },
  {
    row: 'Signed in, not in a crew, with invitations → screen 2',
    facts: { ...FRESH, signedIn: true, hasName: true, invitationCount: 1 },
    opens: { screen: 'invitations' },
  },
  {
    row: 'Signed in, not in a crew, with no invitations → No crew yet',
    facts: { ...FRESH, signedIn: true, hasName: true },
    opens: { screen: 'no-crew' },
  },
  {
    row: 'Chose Join, and the answers are not saved yet → the question they left',
    facts: { ...FRESH, signedIn: true, hasName: true, invitationCount: 1, pendingChoice: PENDING_JOIN },
    opens: { screen: 'question', step: 'weight' },
  },
  {
    row: 'In a crew, and the photo step was not done → screen P',
    facts: { ...FRESH, signedIn: true, hasName: true, inCrew: true, lastCrewId: 'crew-1' },
    opens: { screen: 'photo' },
  },
  {
    row: 'In a crew, the photo step done, and Health not asked → screen 7',
    facts: {
      ...FRESH,
      signedIn: true,
      hasName: true,
      inCrew: true,
      lastCrewId: 'crew-1',
      photoStepDone: true,
    },
    opens: { screen: 'health' },
  },
  {
    // H-2 replaces first-run L-1 to L-3: this row used to open screen 8.
    row: 'In a crew, the photo step done, and Health asked → Home, for the crew joined last',
    facts: {
      ...FRESH,
      signedIn: true,
      hasName: true,
      inCrew: true,
      lastCrewId: 'crew-9',
      photoStepDone: true,
      healthAsked: true,
    },
    opens: { screen: 'home', crewId: 'crew-9' },
  },
];

describe('the launch table of SPEC section 3', () => {
  for (const { row, facts, opens } of ROWS) {
    it(row, () => {
      expect(routeForLaunch(facts)).toEqual(opens);
    });
  }

  /**
   * The last row of the table. A link is a route of its own, `/join/[code]`,
   * which opens the invitation and comes back through the table, so what the
   * table owns is the two states the link passes through: screen 1 first when
   * signed out, and the invitation on screen 2 once it is on the account.
   */
  it('Opened from an invite link, in any state → that invitation on screen 2, after sign-in if needed', () => {
    expect(routeForLaunch(FRESH)).toEqual({ screen: 'sign-in' });

    expect(
      routeForLaunch({ ...FRESH, signedIn: true, hasName: true, invitationCount: 1 }),
    ).toEqual({ screen: 'invitations' });

    // And the link itself is never gated, whatever the state says.
    expect(allowsRoute({ screen: 'sign-in' }, routeFromPath('/join/K7QM4WTR'))).toBe(true);
  });

  it('a pending choice reopens whichever question they left, join or create', () => {
    for (const pending of [PENDING_JOIN, PENDING_CREATE]) {
      for (const step of QUESTION_STEPS) {
        const facts: LaunchFacts = {
          ...FRESH,
          signedIn: true,
          hasName: true,
          invitationCount: 1,
          pendingChoice: { ...pending, step },
        };

        expect(routeForLaunch(facts)).toEqual({ screen: 'question', step });
      }
    }
  });

  /**
   * C-2 and C-5: a crew was made, so the questions are behind them whatever
   * the phone still remembers, and the flow carries on into the photo step.
   */
  it('ignores a pending choice once they are in a crew', () => {
    fc.assert(
      fc.property(fc.constantFrom(PENDING_JOIN, PENDING_CREATE), pending => {
        expect(
          routeForLaunch({
            ...FRESH,
            signedIn: true,
            hasName: true,
            inCrew: true,
            lastCrewId: 'crew-1',
            pendingChoice: pending,
          }),
        ).toEqual({ screen: 'photo' });
      }),
      { numRuns: 100 },
    );
  });

  /** The two crew-making screens are reachable exactly before a crew. */
  it('opens the crew-making screens only to someone with no crew', () => {
    for (const route of ['no-crew', 'name-crew'] as const) {
      expect(allowsRoute({ screen: 'no-crew' }, route)).toBe(true);
      expect(allowsRoute({ screen: 'invitations' }, route)).toBe(true);
      expect(allowsRoute({ screen: 'question', step: 'weight' }, route)).toBe(true);
      expect(allowsRoute({ screen: 'name-crew' }, route)).toBe(true);
      expect(allowsRoute({ screen: 'sign-in' }, route)).toBe(false);
      expect(allowsRoute({ screen: 'name' }, route)).toBe(false);
    }

    // The code entry stays reachable from both, as it is today.
    expect(allowsRoute({ screen: 'no-crew' }, 'enter-code')).toBe(true);
    expect(allowsRoute({ screen: 'home', crewId: 'crew-1' }, 'enter-code')).toBe(true);
  });

  it('signing out is the one row that answers whatever else is true', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.nat({ max: 8 }),
        (hasName, inCrew, photoStepDone, invitationCount) => {
          const facts: LaunchFacts = {
            ...FRESH,
            hasName,
            inCrew,
            photoStepDone,
            invitationCount,
            lastCrewId: inCrew ? 'crew-1' : null,
          };

          expect(routeForLaunch(facts)).toEqual({ screen: 'sign-in' });
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('the route guard reads the same table', () => {
  it('lets through the screen the table names, so a launch cannot loop', () => {
    const destinations = ROWS.map(({ opens }) => opens);

    for (const destination of destinations) {
      expect(allowsRoute(destination, routeFromPath(hrefFor(destination)))).toBe(true);
    }
  });

  it('S1-1: a signed-out person reaches screen 1 and the invite link, nothing else', () => {
    const guarded: readonly Route[] = [
      'name',
      'invitations',
      'enter-code',
      'no-crew',
      'name-crew',
      'question',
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
      // A path this app does not know is gated too, so a screen added later
      // is closed until it is named in the table.
      'unknown',
    ];

    for (const route of guarded) {
      expect(allowsRoute({ screen: 'sign-in' }, route)).toBe(false);
    }

    expect(allowsRoute({ screen: 'sign-in' }, 'sign-in')).toBe(true);
    expect(allowsRoute({ screen: 'sign-in' }, 'join')).toBe(true);
    expect(allowsRoute({ screen: 'sign-in' }, 'index')).toBe(true);
  });

  /**
   * S2-2, S2-5 and section 6's "joining a second crew": an invitation can
   * arrive while the person is already in a crew, so screens 2 and 2b stay
   * reachable from the three screens after a crew is joined. The launch
   * table still opens on screen 8, because the link is what brings them to
   * the card.
   */
  it('lets a person already in a crew reach a new invitation', () => {
    const inCrew: readonly Destination[] = [
      { screen: 'photo' },
      { screen: 'health' },
      { screen: 'home', crewId: 'crew-1' },
    ];

    for (const destination of inCrew) {
      expect(allowsRoute(destination, 'invitations')).toBe(true);
      expect(allowsRoute(destination, 'enter-code')).toBe(true);
      // S2-8: a link to a crew they are already in opens screen 8 for it.
      expect(allowsRoute(destination, 'crew')).toBe(true);
      // The questions are not in that group: a member has a complete
      // profile, and joining another crew skips them.
      expect(allowsRoute(destination, 'question')).toBe(false);
      expect(allowsRoute(destination, 'name')).toBe(false);
      // C-5: and neither is making a crew, because Home cannot switch crews.
      expect(allowsRoute(destination, 'no-crew')).toBe(false);
      expect(allowsRoute(destination, 'name-crew')).toBe(false);
    }

    expect(
      routeForLaunch({
        ...FRESH,
        signedIn: true,
        hasName: true,
        inCrew: true,
        lastCrewId: 'crew-1',
        photoStepDone: true,
        healthAsked: true,
        invitationCount: 1,
      }),
    ).toEqual({ screen: 'home', crewId: 'crew-1' });
  });

  it('keeps the screens after a crew out of reach before there is one', () => {
    for (const route of ['photo', 'health', 'crew'] as const) {
      expect(allowsRoute({ screen: 'invitations' }, route)).toBe(false);
      expect(allowsRoute({ screen: 'question', step: 'weight' }, route)).toBe(false);
    }
  });

  it('reads a route out of the path a scheme link opens', () => {
    expect(routeFromPath('/')).toBe('index');
    expect(routeFromPath('/q/weight')).toBe('question');
    expect(routeFromPath('/crew?crewId=crew-1')).toBe('crew');
    expect(routeFromPath('/home?crewId=crew-1')).toBe('home');
    expect(routeFromPath('/your-day?crewId=crew-1')).toBe('your-day');
    expect(routeFromPath('/item?gameId=g&item=sleep')).toBe('item');
    expect(routeFromPath('/multipliers?gameId=g')).toBe('multipliers');
    expect(routeFromPath('/log?gameId=g')).toBe('log');
    expect(routeFromPath('/task?taskId=t')).toBe('task');
    expect(routeFromPath('/member?userId=u')).toBe('member');
    expect(routeFromPath('/challenge-ask?scoredItemId=s')).toBe('challenge-ask');
    expect(routeFromPath('/challenge?challengeId=c')).toBe('challenge');
    expect(routeFromPath('/ask-data?gameId=g&userId=u')).toBe('ask-data');
    expect(routeFromPath('/show-data?requestId=r')).toBe('show-data');
    expect(routeFromPath('/shown?requestId=r')).toBe('shown');
    expect(routeFromPath('/result?gameId=g&past=1')).toBe('result');
    expect(routeFromPath('/debt?debtId=d')).toBe('debt');
    expect(routeFromPath('/pot?gameId=g')).toBe('pot');
    expect(routeFromPath('/you?crewId=c')).toBe('you');
    expect(routeFromPath('/you-goal?goal=cut')).toBe('you-goal');
    expect(routeFromPath('/you-weight?kg=82.4')).toBe('you-weight');
    expect(routeFromPath('/past-games?crewId=c')).toBe('past-games');
    expect(routeFromPath('/join/K7QM4WTR')).toBe('join');
    expect(routeFromPath('/enter-code')).toBe('enter-code');
    expect(routeFromPath('/no-crew')).toBe('no-crew');
    expect(routeFromPath('/name-crew')).toBe('name-crew');
    expect(routeFromPath('/whatever-this-is')).toBe('unknown');
  });

  it('keeps the questions reachable from each other while a join is pending', () => {
    for (const step of QUESTION_STEPS) {
      expect(allowsRoute({ screen: 'question', step }, 'question')).toBe(true);
      expect(allowsRoute({ screen: 'question', step }, 'invitations')).toBe(true);
      expect(allowsRoute({ screen: 'question', step }, 'crew')).toBe(false);
    }
  });
});

/**
 * H-1 and H-2, the rows the home slice changed. "Go to the board" on screen
 * 8 opens Home for that crew; every launch after onboarding opens Home for
 * the crew joined last; and screen 8 is no longer a launch destination, so
 * the only way back to it would be the flow pushing it.
 */
describe('Home replaces screen 8 as where a launch lands', () => {
  const MEMBER: LaunchFacts = {
    ...FRESH,
    signedIn: true,
    hasName: true,
    inCrew: true,
    lastCrewId: 'crew-1',
    photoStepDone: true,
    healthAsked: true,
  };

  it('H-2: opens Home for whichever crew was joined last', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 40 }), crewId => {
        expect(routeForLaunch({ ...MEMBER, lastCrewId: crewId })).toEqual({
          screen: 'home',
          crewId,
        });
      }),
      { numRuns: 200 },
    );
  });

  it('never answers screen 8, whatever else is true of a member', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.nat({ max: 8 }), (photoStepDone, healthAsked, invitationCount) => {
        const destination = routeForLaunch({
          ...MEMBER,
          photoStepDone,
          healthAsked,
          invitationCount,
        });

        expect(destination.screen).not.toBe('crew');
      }),
      { numRuns: 200 },
    );
  });

  it('H-1: the crew id survives the round trip into a route and back', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 40 }), crewId => {
        const href = hrefFor({ screen: 'home', crewId });

        expect(routeFromPath(href)).toBe('home');
        expect(href).toContain(encodeURIComponent(crewId));
      }),
      { numRuns: 200 },
    );
  });

  it('keeps every home screen behind a crew', () => {
    const home: readonly Route[] = [
      'home',
      'your-day',
      'item',
      'multipliers',
      'log',
      'task',
      'member',
      // Slice 2's screens join the same group: they all need a crew and
      // nothing else, and they open from each other.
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
    ];

    for (const route of home) {
      expect(allowsRoute({ screen: 'home', crewId: 'crew-1' }, route)).toBe(true);
      expect(allowsRoute({ screen: 'invitations' }, route)).toBe(false);
      expect(allowsRoute({ screen: 'question', step: 'weight' }, route)).toBe(false);
      expect(allowsRoute({ screen: 'sign-in' }, route)).toBe(false);
      expect(allowsRoute({ screen: 'name' }, route)).toBe(false);
    }
  });

  it('still lets screen 8 show, because screen 7 pushes it', () => {
    expect(allowsRoute({ screen: 'home', crewId: 'crew-1' }, 'crew')).toBe(true);
    expect(allowsRoute({ screen: 'health' }, 'crew')).toBe(true);
  });

  /**
   * The crew route has two entries: the plain one the game screens open,
   * and first-run's "You're in". Both are the same guarded route, and only
   * the second carries the param that picks that screen.
   */
  it('tells the two crew entries apart by the param, not the route', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 40 }), crewId => {
        const plain = crewHref(crewId);
        const welcome = crewWelcomeHref(crewId);

        expect(routeFromPath(plain)).toBe('crew');
        expect(routeFromPath(welcome)).toBe('crew');
        expect(plain).toContain(encodeURIComponent(crewId));
        expect(welcome).toContain(encodeURIComponent(crewId));
        expect(plain).not.toContain('welcome=');
        expect(welcome).toContain('welcome=1');
      }),
      { numRuns: 200 },
    );
  });
});

describe('Back from a question', () => {
  it('goes to the question before it', () => {
    for (const pending of [null, PENDING_JOIN, PENDING_CREATE]) {
      expect(backDestinationFor('sex', 0, pending)).toEqual({ screen: 'question', step: 'birth-year' });
      expect(backDestinationFor('weight', 0, pending)).toEqual({ screen: 'question', step: 'sex' });
      expect(backDestinationFor('goal', 0, pending)).toEqual({ screen: 'question', step: 'weight' });
    }
  });

  it('goes from birth year to the screen Join was tapped on', () => {
    expect(backDestinationFor('birth-year', 2, PENDING_JOIN)).toEqual({ screen: 'invitations' });
    expect(backDestinationFor('birth-year', 0, PENDING_JOIN)).toEqual({ screen: 'no-crew' });
    expect(backDestinationFor('birth-year', 2, null)).toEqual({ screen: 'invitations' });
    expect(backDestinationFor('birth-year', 0, null)).toEqual({ screen: 'no-crew' });
  });

  /**
   * C-1: the questions after Name your crew go back to it, whatever
   * invitations happen to be on the account, and it prefills the kept name.
   */
  it('goes from birth year back to Name your crew while a create is pending', () => {
    fc.assert(
      fc.property(fc.nat({ max: 8 }), invitationCount => {
        expect(backDestinationFor('birth-year', invitationCount, PENDING_CREATE)).toEqual({
          screen: 'name-crew',
        });
      }),
      { numRuns: 100 },
    );
  });
});

/**
 * QA round 2, N1 and N2: the launch table is read only after a load has
 * succeeded. Before that the app knows nothing about the person, and a
 * signed-in member with no connection must not be asked for their name.
 */
describe('nothing routes until a load succeeds', () => {
  const ALL_ROUTES: readonly Route[] = [
    'index',
    'sign-in',
    'name',
    'invitations',
    'enter-code',
    'no-crew',
    'name-crew',
    'question',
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
    'join',
    'unknown',
  ];

  it('makes a failed first load offline, not signed in with no name', () => {
    expect(loadStatusAfter('loading', 'failed')).toBe('offline');
    expect(loadStatusAfter('offline', 'failed')).toBe('offline');
  });

  it('becomes ready on the first load that succeeds, and a retry waits again', () => {
    expect(loadStatusOnRetry('offline')).toBe('loading');
    expect(loadStatusAfter('loading', 'loaded')).toBe('ready');
    expect(loadStatusAfter('offline', 'loaded')).toBe('ready');
  });

  it('keeps a good load when a later one fails', () => {
    expect(loadStatusAfter('ready', 'failed')).toBe('ready');
    expect(loadStatusOnRetry('ready')).toBe('ready');
  });

  it('covers every guarded route while not ready, whatever the table would say', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<LoadStatus>('loading', 'offline'),
        fc.constantFrom(...ALL_ROUTES),
        (status, route) => {
          const expected = ['index', 'sign-in', 'join'].includes(route) ? 'show' : 'cover';

          // Screen N is what the old code sent an offline member to.
          expect(guardFor(status, { screen: 'name' }, route)).toBe(expected);
          expect(guardFor(status, { screen: 'home', crewId: 'crew-1' }, route)).toBe(expected);
        },
      ),
    );
  });

  it('once ready, shows what the table allows and redirects the rest', () => {
    expect(guardFor('ready', { screen: 'name' }, 'name')).toBe('show');
    expect(guardFor('ready', { screen: 'name' }, 'health')).toBe('redirect');
    expect(guardFor('ready', { screen: 'sign-in' }, 'sign-in')).toBe('show');
    expect(guardFor('ready', { screen: 'sign-in' }, 'unknown')).toBe('redirect');
  });
});
