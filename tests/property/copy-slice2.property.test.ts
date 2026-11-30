/**
 * The words slice 2 shows: the challenge, the data request, the end of a
 * game and You.
 *
 * Four rules are checked here, each one a property rather than a sample.
 *
 * X-14 and SC-12: every number that comes from a setting is read from it.
 * The stage lengths, the buy-in and the answer window are arguments, and
 * changing one changes the words.
 *
 * X-15: missing data is words, never a 0.
 *
 * Money is whole cents in and the exact amount out, to the cent (P-1).
 *
 * No pronoun stands for a member. The app knows a crew-mate's first name
 * and nothing else, so every line the frame wrote with "he", "his" or "him"
 * is rewritten, and the last property here holds that line across every
 * function that takes a name.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  answerInLine,
  askDataCaption,
  askDataSubtitle,
  askDataTitle,
  askPersonLabel,
  askToSeeDataLabel,
  askVoteCaption,
  askVoteCountLine,
  askVoteSubtitle,
  askVoteTitle,
  canSeeLine,
  challengeRowTitle,
  challengeStepList,
  challengeTitle,
  challengedByLine,
  closesInLine,
  confirmedLabel,
  countsLine,
  crewAndDates,
  dayRange,
  debtCaption,
  debtTitle,
  declineCardLine,
  declineCardTitle,
  doesNotCountLine,
  evidenceSubtitle,
  goalLabel,
  inForLabel,
  keepsItsPointsLine,
  markedLabel,
  memberFootnote,
  moneyText,
  mustShowProofLine,
  nextGameSubtitle,
  nextGameTitle,
  outcomeLabel,
  owedCaption,
  owedRowLabel,
  owingCaption,
  owingRowLabel,
  pastGameLine,
  periodLine,
  playedForThePot,
  potLabel,
  potRowValue,
  proofCaption,
  proofSubtitle,
  proofVoteCountLine,
  proofVoteSubtitle,
  proofVoteTitle,
  resultLine,
  resultPrivacyFootnote,
  resultTitle,
  sentProofLine,
  showDeclineCaption,
  showOrDeclineTitle,
  showPersonLabel,
  shownCaption,
  shownSubtitle,
  shownTitle,
  stakeLabel,
  stepWhen,
  takesLabel,
  timeLeftLine,
  timeLeftText,
  votedCount,
  waitingStageLine,
  waitingSubtitle,
  waitingTitle,
  weightLabel,
  wouldSeeLabel,
  wroteLabel,
} from '../../src/lib/copy';
import type { WaitingRow } from '../../src/lib/scoring';

/** Saturday 5 December 2026, 9 am, the day journey 2 is drawn on. */
const SAT = '2026-12-05';
const SAT_MORNING = new Date('2026-12-05T09:00:00Z');

/** A deadline a whole number of minutes after the moment we read at. */
function inMinutes(minutes: number, from: Date = SAT_MORNING): string {
  return new Date(from.getTime() + minutes * 60_000).toISOString();
}

describe('money is whole cents in and the exact amount out (P-1, N-2)', () => {
  it('writes the frame’s "$10", and the cents when there are any', () => {
    expect(moneyText(1000, 'USD')).toBe('$10');
    expect(moneyText(1050, 'USD')).toBe('$10.50');
    expect(moneyText(1, 'USD')).toBe('$0.01');
    expect(moneyText(4000, 'GBP')).toBe('£40');
    expect(moneyText(999, 'EUR')).toBe('€9.99');
  });

  it('names a currency it has no symbol for rather than guessing one', () => {
    expect(moneyText(9900, 'SEK')).toBe('SEK 99');
    expect(moneyText(9950, 'sek')).toBe('SEK 99.50');
  });

  it('loses no cent, whatever the amount', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000_000 }), cents => {
        const written = moneyText(cents, 'USD');
        const back = Math.round(Number(written.replace('$', '')) * 100);

        expect(back).toBe(cents);
      }),
      { numRuns: 500 },
    );
  });

  it('carries the game’s own buy-in into every line that names it', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 50_000 }), cents => {
        const amount = moneyText(cents, 'USD');

        expect(potLabel(cents, 'USD')).toBe(`The pot, ${amount} each`);
        expect(inForLabel(cents, 'USD')).toBe(`I'm in for ${amount}`);
        expect(potRowValue(true, cents, 'USD')).toBe(`In, ${amount}`);
        expect(debtTitle('payer', 'Dan', 'Priya', cents, 'USD')).toBe(`You owe Priya ${amount}`);
      }),
      { numRuns: 300 },
    );
  });
});

describe('the clock counts down from the end time the server gave', () => {
  it('writes the frame’s hours, then minutes, then the last minute', () => {
    expect(timeLeftText(inMinutes(21 * 60), SAT_MORNING)).toBe('21 h');
    expect(timeLeftText(inMinutes(45), SAT_MORNING)).toBe('45 min');
    expect(timeLeftText(inMinutes(0), SAT_MORNING)).toBe('under a minute');

    expect(closesInLine(inMinutes(21 * 60), SAT_MORNING)).toBe('Closes in 21 h.');
    expect(timeLeftLine(inMinutes(23 * 60), SAT_MORNING)).toBe('23 h left.');
    expect(answerInLine(inMinutes(20 * 60), SAT_MORNING)).toBe('Answer in 20 h.');
  });

  it('starts every "left" line with a capital, whatever the unit', () => {
    fc.assert(
      fc.property(fc.integer({ min: -600, max: 10_000 }), minutes => {
        const line = timeLeftLine(inMinutes(minutes), SAT_MORNING);

        expect(line[0]).toBe(line[0]?.toUpperCase());
        expect(line.endsWith(' left.')).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  it('never promises time that is not there', () => {
    fc.assert(
      fc.property(fc.integer({ min: -10_000, max: 10_000 }), minutes => {
        const said = timeLeftText(inMinutes(minutes), SAT_MORNING);
        const hours = /^(\d+) h$/.exec(said);
        const mins = /^(\d+) min$/.exec(said);

        if (hours) expect(Number(hours[1]) * 60).toBeLessThanOrEqual(minutes);

        if (mins) expect(Number(mins[1])).toBeLessThanOrEqual(minutes);

        // A deadline already past is the smallest amount, never a negative.
        if (minutes < 1) expect(said).toBe('under a minute');
      }),
      { numRuns: 500 },
    );
  });
});

describe('the counts, as the frame writes them (C-4, C-14)', () => {
  it('J2.3: "1 of 3 have voted. Dan counts as a yes. Jonas can’t vote."', () => {
    expect(askVoteCountLine(1, 3, 'Dan', 'Jonas')).toBe(
      "1 of 3 have voted. Dan counts as a yes. Jonas can't vote.",
    );
  });

  it('J2.6: "2 of 4 have voted. Jonas can’t vote. A tie keeps the points."', () => {
    expect(proofVoteCountLine(2, 4, 'Jonas')).toBe(
      "2 of 4 have voted. Jonas can't vote. A tie keeps the points.",
    );
  });

  it('says the two numbers it was given and no others', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 7 }),
        fc.integer({ min: 1, max: 7 }),
        (voted, eligible) => {
          expect(votedCount(voted, eligible)).toBe(`${voted} of ${eligible} have voted`);

          const numbers = proofVoteCountLine(voted, eligible, 'Jonas').match(/\d+/g) ?? [];

          expect(numbers).toEqual([String(voted), String(eligible)]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('P-1: the pot says how many of the crew played for it', () => {
    expect(playedForThePot(4, 5)).toBe('4 of 5');
  });
});

describe('every stage length comes from the settings (C-1, X-14)', () => {
  it('J2.2: the three steps, with the proof window from the settings', () => {
    const steps = challengeStepList('Jonas', {
      asking_hours: 24,
      proof_hours: 24,
      voting_hours: 24,
    });

    expect(steps.map(step => step.title)).toEqual([
      'The crew votes to challenge',
      'Jonas shows proof',
      'The crew votes on the proof',
    ]);
    expect(steps[0]?.body).toBe('Everyone but Jonas says yes or no.');
    expect(steps[1]?.body).toBe('Jonas gets 24 h to add a photo or write what happened.');
    expect(steps[2]?.body).toBe('Keep the points, or strike them.');
  });

  it('changes the words when a test project changes the setting (SC-11)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 240 }), hours => {
        const steps = challengeStepList('Jonas', {
          asking_hours: 1,
          proof_hours: hours,
          voting_hours: 1,
        });

        expect(steps[1]?.body).toContain(`${hours} h`);
        expect(askVoteCaption('Jonas', hours)).toContain(`${hours} h`);
      }),
      { numRuns: 200 },
    );
  });

  it('writes no length at all rather than inventing one', () => {
    expect(askVoteCaption('Jonas', null)).toBe(
      'If most of you say yes, Jonas has to show proof. Nothing is struck yet.',
    );
    expect(askVoteCaption('Jonas', null)).not.toMatch(/\d/);
  });
});

describe('Journey 2, as drawn', () => {
  it('J2.2: the title, the row and the subtitle', () => {
    expect(challengeTitle('Jonas', 'Run')).toBe("Challenge Jonas's run?");
    expect(challengeRowTitle('Run', SAT)).toBe('Run, Sat 5 Dec');
  });

  it('J2.3: the question, who asked and what each answer does', () => {
    expect(askVoteTitle('Jonas', 'Run')).toBe('Should Jonas prove this run?');
    expect(askVoteSubtitle('Dan', inMinutes(21 * 60), SAT_MORNING)).toBe(
      'Dan wants to challenge it. Closes in 21 h.',
    );
    expect(mustShowProofLine('Jonas')).toBe('Jonas has to show proof.');
    expect(keepsItsPointsLine('Run')).toBe('The run keeps its points.');
  });

  it('J2.4: the clock, and what the crew will see (C-13)', () => {
    expect(proofSubtitle('Run', inMinutes(23 * 60), SAT_MORNING)).toBe(
      'Your crew challenged your run. 23 h left.',
    );
    expect(proofCaption('run', 12_400)).toBe(
      'Until the vote ends, your crew sees the 12.4 km and what you send here. ' +
        'If you send nothing, they vote without it.',
    );
  });

  it('X-15: a task has no day total, so the caption names no number', () => {
    expect(proofCaption('side_project', null)).toBe(
      'Until the vote ends, your crew sees what you logged and what you send here. ' +
        'If you send nothing, they vote without it.',
    );
    expect(proofCaption('side_project', null)).not.toMatch(/\d/);
  });

  it('J2.6: the question, the proof and the two answers', () => {
    expect(proofVoteTitle('Jonas', 'Run')).toBe("Is Jonas's run real?");
    expect(proofVoteSubtitle('Jonas', true, inMinutes(21 * 60), SAT_MORNING)).toBe(
      'Jonas sent proof. Closes in 21 h.',
    );
    expect(sentProofLine('Jonas', false)).toBe('Jonas sent no proof.');
    expect(wroteLabel('Jonas')).toBe('Jonas wrote');
    expect(countsLine('Run')).toBe('The run counts.');
    expect(doesNotCountLine('Run')).toBe("The run doesn't count.");
    expect(evidenceSubtitle('run', 12_400, null)).toBe('12.4 km, from Health');
  });

  it('J2.7: the three endings a challenge can have (C-6)', () => {
    expect(resultTitle('Run', 'kept')).toBe('The run stands');
    expect(resultTitle('Run', 'struck')).toBe('The run is struck');
    expect(resultTitle('Run', 'not_challenged')).toBe('The run stands');

    expect(resultLine('Jonas', 'Run', 'kept')).toBe("The crew voted to keep Jonas's points.");
    expect(resultLine('Jonas', 'Run', 'struck')).toBe("The crew voted to strike Jonas's points.");
    expect(resultLine('Jonas', 'Run', 'not_challenged')).toBe(
      "The crew didn't challenge Jonas's run.",
    );

    expect(challengedByLine('Dan')).toBe('Challenged by Dan');
  });

  it('C-18: the result names no number, because it may no longer read one', () => {
    expect(resultPrivacyFootnote('Jonas')).toBe("Jonas's proof and numbers are private again.");
    expect(resultPrivacyFootnote('Jonas')).not.toMatch(/\d/);
  });

  it('says who waits for whom while nothing is asked of this caller', () => {
    expect(waitingStageLine('proof', false, 'Jonas', inMinutes(23 * 60), SAT_MORNING)).toBe(
      'Jonas has 23 h left to show proof.',
    );
    expect(waitingStageLine('voting', true, 'Jonas', inMinutes(21 * 60), SAT_MORNING)).toBe(
      'Your crew is voting on your proof. Closes in 21 h.',
    );
    expect(waitingStageLine('voting', false, 'Jonas', inMinutes(60), SAT_MORNING)).toBeNull();
    expect(waitingStageLine('closed', false, 'Jonas', null, SAT_MORNING)).toBeNull();
  });
});

describe('Journey 3, as drawn', () => {
  it('J3.1: one thing, one period, and who decides', () => {
    expect(askDataTitle('Jonas')).toBe("See Jonas's numbers");
    expect(askDataSubtitle('Jonas')).toBe('Pick one thing. Jonas decides.');
    expect(askDataCaption('Jonas')).toBe(
      'Jonas can show you or decline. If Jonas declines, the crew sees it.',
    );
    expect(askPersonLabel('Jonas')).toBe('Ask Jonas');
    expect(askToSeeDataLabel('Jonas')).toBe("Ask to see Jonas's data");
  });

  it('J3.2: the period in days, and what showing costs', () => {
    expect(periodLine('game_so_far', '2026-12-01', SAT)).toBe('This game so far, 1 to 5 Dec.');
    expect(periodLine('today', SAT, SAT)).toBe('Today, 5 Dec.');
    expect(wouldSeeLabel('Dan')).toBe('What Dan would see');
    expect(showPersonLabel('Dan')).toBe('Show Dan');
    expect(showDeclineCaption('Dan', 'nights')).toBe(
      'If you show it, Dan can see these nights for good. If you decline, your crew sees ' +
        'that you declined. Your points stay the same either way.',
    );
  });

  it('R-5: the owner’s target is named as private, never shown', () => {
    expect(shownTitle('Jonas', 'Sleep')).toBe("Jonas's sleep");
    expect(shownSubtitle('Jonas')).toBe('Jonas showed you this. Only you see it.');
    expect(shownCaption('Jonas', 'sleep')).toBe(
      "Hours on top, points underneath. Jonas's target is private, so it is not shown.",
    );
    expect(shownCaption('Jonas', 'walk')).toContain('Steps on top');
    expect(shownCaption('Jonas', 'sleep')).not.toMatch(/\d/);
    expect(canSeeLine('Jonas', 'Sleep')).toBe("You can see Jonas's sleep");
  });

  it('R-7: the card every player sees on the owner’s game', () => {
    expect(declineCardTitle('Sleep', 'declined', 'Dan')).toBe('Declined to show Sleep');
    expect(declineCardTitle('Sleep', 'not_answered', 'Dan')).toBe(
      "Didn't answer Dan's request for Sleep",
    );
    expect(
      declineCardLine('Dan', '2026-12-05T08:00:00Z', 'game_so_far', SAT_MORNING, 'UTC'),
    ).toBe('Dan asked this morning, for this game so far.');
  });
});

describe('Journey 4, as drawn', () => {
  it('E-2: one winner, or several', () => {
    expect(outcomeLabel('winner')).toBe('Winner');
    expect(outcomeLabel('loser')).toBe('Last place');
    expect(outcomeLabel('neither')).toBeNull();
  });

  it('J4.1: the crew and the dates, in one month and across two', () => {
    expect(dayRange('2026-12-01', '2026-12-13')).toBe('1 to 13 Dec');
    expect(dayRange('2026-11-28', '2026-12-13')).toBe('28 Nov to 13 Dec');
    expect(crewAndDates('Northside', '2026-12-01', '2026-12-13')).toBe(
      'Northside, 1 to 13 Dec.',
    );
  });

  it('J4.1 and J4.2: each side of a debt reads from its own side (P-3)', () => {
    expect(owedRowLabel('Priya')).toBe('You owe Priya');
    expect(owingRowLabel('Dan')).toBe('Dan owes you');
    expect(owedCaption('Priya')).toBe('Pay Priya yourself, then mark it paid.');
    expect(owingCaption('Dan')).toBe('Dan pays you, then you confirm it.');

    expect(debtTitle('payee', 'Dan', 'Priya', 1000, 'USD')).toBe('Dan owes you $10');
    expect(takesLabel('Priya')).toBe('Priya takes');
    expect(stakeLabel('payer', 'Dan', 1000, 'USD')).toBe('Your $10');
    expect(stakeLabel('payee', 'Dan', 1000, 'USD')).toBe("Dan's $10");
    expect(markedLabel('payer', 'Dan')).toBe('You marked it paid');
    expect(markedLabel('payee', 'Dan')).toBe('Dan marked it paid');
    expect(confirmedLabel('payer', 'Priya')).toBe('Priya confirmed');
    expect(confirmedLabel('payee', 'Priya')).toBe('You confirmed');
  });

  it('P-4: no line on the debt screen moves money', () => {
    for (const side of ['payer', 'payee', 'player'] as const) {
      expect(debtCaption(side, 'Dan', 'Priya')).toContain(
        "The app doesn't hold or send money.",
      );
    }
  });

  it('X-15: a step that has not happened says so, never a zero or a blank', () => {
    expect(stepWhen(null, SAT_MORNING)).toBe('Not yet');
    expect(stepWhen('2026-12-05T08:00:00Z', SAT_MORNING, 'UTC')).toBe('This morning');
  });

  it('J4.3: the first game of a crew and every one after it', () => {
    expect(nextGameTitle(true)).toBe('The game is on');
    expect(nextGameTitle(false)).toBe('The next game is on');
    expect(nextGameSubtitle('Northside', '2026-12-14', '2026-12-26', false)).toBe(
      'Northside, 14 to 26 Dec. Same crew, same length.',
    );
    expect(nextGameSubtitle('Northside', '2026-12-14', '2026-12-26', true)).toBe(
      'Northside, 14 to 26 Dec.',
    );
  });

  it('N-1: not choosing is its own state, not "out"', () => {
    expect(potRowValue(null, 1000, 'USD')).toBe('Not chosen');
    expect(potRowValue(false, 1000, 'USD')).toBe('Not in');
  });

  it('J4.4: a goal or a weight that is not set says so (X-15)', () => {
    expect(goalLabel('cut')).toBe('Cutting');
    expect(goalLabel('bulk')).toBe('Bulking');
    expect(goalLabel('maintain')).toBe('Maintaining');
    expect(goalLabel(null)).toBe('Not set');
    expect(weightLabel(82.4)).toBe('82.4 kg');
    expect(weightLabel(null)).toBe('Not set');
    expect(weightLabel(null)).not.toMatch(/\d/);
  });

  it('Y-3: a past game reads as a place out of the crew, or a win', () => {
    expect(pastGameLine(1, 'winner', 1048, 5)).toBe('Winner. 1,048 points.');
    expect(pastGameLine(3, 'neither', 987, 5)).toBe('3rd of 5. 987 points.');
    expect(pastGameLine(null, null, null, 5)).toBe('No result');
  });
});

describe('what waits for you (6.6, W-1)', () => {
  const deadline = inMinutes(21 * 60);

  it('names each row and when it closes, as the table draws it', () => {
    const rows: WaitingRow[] = [
      {
        kind: 'challenge_vote',
        challenge_id: 'c1',
        item: 'run',
        item_name: 'Run',
        local_date: SAT,
        points: 14,
        challenged_user_id: 'u1',
        challenged_first_name: 'Jonas',
        asker_first_name: 'Dan',
        deadline_at: deadline,
      },
      {
        kind: 'challenge_proof',
        challenge_id: 'c1',
        item: 'run',
        item_name: 'Run',
        local_date: SAT,
        points: 14,
        asker_first_name: 'Dan',
        deadline_at: inMinutes(23 * 60),
      },
      {
        kind: 'challenge_proof_vote',
        challenge_id: 'c1',
        item: 'run',
        item_name: 'Run',
        local_date: SAT,
        points: 14,
        challenged_user_id: 'u1',
        challenged_first_name: 'Jonas',
        has_proof: true,
        deadline_at: deadline,
      },
      {
        kind: 'challenge_result',
        challenge_id: 'c1',
        item: 'run',
        item_name: 'Run',
        local_date: SAT,
        outcome: 'kept',
        challenged_user_id: 'u1',
        challenged_first_name: 'Jonas',
        deadline_at: null,
      },
      {
        kind: 'data_request',
        request_id: 'r1',
        item: 'sleep',
        item_name: 'Sleep',
        period: 'game_so_far',
        first_day: '2026-12-01',
        last_day: SAT,
        requester_user_id: 'u2',
        requester_first_name: 'Dan',
        deadline_at: inMinutes(20 * 60),
      },
      {
        kind: 'debt_confirm',
        debt_id: 'd1',
        game_id: 'g1',
        payer_user_id: 'u2',
        payer_first_name: 'Dan',
        amount_cents: 1000,
        currency: 'USD',
        deadline_at: null,
      },
    ];

    expect(rows.map(waitingTitle)).toEqual([
      'Vote: should Jonas prove this run?',
      'Show your proof for your run',
      "Vote: is Jonas's run real?",
      "Jonas's run stands",
      'Dan asks to see your sleep',
      'Dan marked $10 paid',
    ]);

    expect(rows.map(row => waitingSubtitle(row, SAT_MORNING))).toEqual([
      'Dan asked. Closes in 21 h.',
      '23 h left.',
      'Jonas sent proof. Closes in 21 h.',
      'See the vote.',
      'Answer in 20 h.',
      'Confirm you got it.',
    ]);
  });

  it('says a struck score was struck, and a debt you owe in money', () => {
    expect(
      waitingTitle({
        kind: 'challenge_result',
        challenge_id: 'c1',
        item: 'run',
        item_name: 'Run',
        local_date: SAT,
        outcome: 'struck',
        challenged_user_id: 'u1',
        challenged_first_name: 'Jonas',
        deadline_at: null,
      }),
    ).toBe("Jonas's run is struck");

    expect(
      waitingTitle({
        kind: 'debt_owed',
        debt_id: 'd1',
        game_id: 'g1',
        payee_user_id: 'u1',
        payee_first_name: 'Priya',
        amount_cents: 1050,
        currency: 'USD',
        deadline_at: null,
      }),
    ).toBe('You owe Priya $10.50');
  });

  it('says what an answered request became (R-3, R-4)', () => {
    const answered = (answer: 'shown' | 'declined' | 'not_answered'): WaitingRow => ({
      kind: 'data_request_answered',
      request_id: 'r1',
      item: 'sleep',
      item_name: 'Sleep',
      period: 'game_so_far',
      answer,
      owner_user_id: 'u1',
      owner_first_name: 'Jonas',
      deadline_at: null,
    });

    expect(waitingTitle(answered('shown'))).toBe('Jonas showed you Sleep');
    expect(waitingTitle(answered('declined'))).toBe('Jonas declined');
    expect(waitingTitle(answered('not_answered'))).toBe("Jonas didn't answer");
    expect(waitingSubtitle(answered('shown'), SAT_MORNING)).toBe('Only you see it.');
  });

  it('N-1: the pot row carries its own deadline', () => {
    const row: WaitingRow = {
      kind: 'pot_choice',
      game_id: 'g1',
      amount_cents: 1000,
      currency: 'USD',
      deadline_at: deadline,
    };

    expect(waitingTitle(row)).toBe('Choose the pot for this game');
    expect(waitingSubtitle(row, SAT_MORNING)).toBe('Closes in 21 h.');
  });
});

/**
 * The frame writes "he", "his" and "him" because Jonas is a he. The app
 * knows a crew-mate's first name and nothing else, so no line may carry a
 * pronoun that claims to know more.
 */
describe('no line stands a pronoun in for a member', () => {
  const GENDERED = /\b(he|him|his|she|her|hers|himself|herself)\b/i;

  /** Every line that takes a member's name, as the screens call it. */
  const lines: ((name: string | null) => string)[] = [
    name => challengeTitle(name, 'Run'),
    name => challengeStepList(name, { asking_hours: 24, proof_hours: 24, voting_hours: 24 })
      .map(step => `${step.title}. ${step.body}`)
      .join(' '),
    name => askVoteTitle(name, 'Run'),
    name => askVoteSubtitle(name, inMinutes(60), SAT_MORNING),
    name => askVoteCaption(name, 24),
    name => askVoteCountLine(1, 3, name, name),
    name => proofVoteTitle(name, 'Run'),
    name => proofVoteSubtitle(name, true, inMinutes(60), SAT_MORNING),
    name => proofVoteCountLine(2, 4, name),
    name => mustShowProofLine(name),
    name => wroteLabel(name),
    name => resultLine(name, 'Run', 'kept'),
    name => resultLine(name, 'Run', 'struck'),
    name => resultLine(name, 'Run', 'not_challenged'),
    name => resultPrivacyFootnote(name),
    name => challengedByLine(name),
    name => askDataTitle(name),
    name => askDataSubtitle(name),
    name => askDataCaption(name),
    name => askToSeeDataLabel(name),
    name => askPersonLabel(name),
    name => showOrDeclineTitle(name, 'Sleep'),
    name => wouldSeeLabel(name),
    name => showDeclineCaption(name, 'nights'),
    name => showPersonLabel(name),
    name => shownTitle(name, 'Sleep'),
    name => shownSubtitle(name),
    name => shownCaption(name, 'sleep'),
    name => canSeeLine(name, 'Sleep'),
    name => declineCardTitle('Sleep', 'not_answered', name),
    name => declineCardLine(name, '2026-12-05T08:00:00Z', 'today', SAT_MORNING, 'UTC'),
    name => owedRowLabel(name),
    name => owingRowLabel(name),
    name => owedCaption(name),
    name => owingCaption(name),
    name => debtTitle('payer', name, name, 1000, 'USD'),
    name => debtTitle('payee', name, name, 1000, 'USD'),
    name => debtTitle('player', name, name, 1000, 'USD'),
    name => debtCaption('payer', name, name),
    name => debtCaption('payee', name, name),
    name => takesLabel(name),
    name => stakeLabel('payee', name, 1000, 'USD'),
    name => markedLabel('payee', name),
    name => confirmedLabel('payer', name),
    name => memberFootnote(name, true),
    name => waitingStageLine('proof', false, name, inMinutes(60), SAT_MORNING) ?? '',
    name => sentProofLine(name, false),
  ];

  it('writes the name, or a neutral word when there is none', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<string | null>('Jonas', 'Priya', 'Dan', 'Mateo', 'Ash', null),
        name => {
          for (const line of lines) {
            const written = line(name);

            expect(written).not.toMatch(GENDERED);

            if (name !== null) expect(written).toContain(name);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it('never leaves a gap where a name should be', () => {
    for (const line of lines) {
      const written = line(null);

      expect(written.trim()).not.toBe('');
      expect(written).not.toContain('null');
      expect(written).not.toContain('undefined');
      expect(written).not.toMatch(/\s{2,}/);
    }
  });
});
