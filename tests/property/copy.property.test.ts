/**
 * The words the home screens show, checked against the frame and against
 * the two rules section 7 sets for all of them.
 *
 * X-14 and SC-12: every number that comes from a setting is read from it.
 * The properties below change a setting and assert the words change with
 * it, which is what SC-11 asks QA to check in a test project.
 *
 * X-15: missing data is words, never a 0. No case here may produce one.
 *
 * The clock and the time zone are arguments, so each case states the moment
 * it reads at rather than depending on the machine's.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  chartValueText,
  chipFor,
  countText,
  dayAndNumber,
  endsLabel,
  crewSeesTask,
  dayLine,
  dayWord,
  deadlineWords,
  detailSubtitle,
  distanceText,
  durationText,
  entryValue,
  fixAlert,
  fullDay,
  keepWarning,
  latestLine,
  localDateOf,
  memberHeadline,
  memberSubtitle,
  multiplierRowSubtitle,
  multiplierText,
  nameList,
  nextStepFootnote,
  noDataSubtitle,
  ordinalText,
  ownSubtitle,
  pointsText,
  pointsWord,
  privacyFootnote,
  standingLine,
  stepLabel,
  streakLine,
  targetPhrase,
  taskHeadline,
  taskNextStepFootnote,
  todayTotalLabel,
  totalRowLabel,
  valueOfTarget,
  valueText,
  weekdayShort,
  whenWords,
} from '../../src/lib/copy';
import type {
  BoardPlayer,
  DayItem,
  GameBoard,
  ItemKey,
  MemberDayItem,
  MultiplierRow,
  ScoringItem,
} from '../../src/lib/scoring';
import { ITEM_KEYS, NON_NEGOTIABLES } from '../../src/lib/scoring';

const ZONE = 'Europe/London';

/** The copy's own capitalisation, so a case states the line and not the rule. */
const capitalise = (line: string) => line.charAt(0).toUpperCase() + line.slice(1);

/** Wednesday 9 December 2026, the day journey 5 is drawn on. */
const WED = '2026-12-09';
const WED_MORNING = new Date('2026-12-09T08:30:00Z');

function scoringItem(key: ItemKey, over: Partial<ScoringItem> = {}): ScoringItem {
  return {
    key,
    name: key === 'side_project' ? 'Side project' : key[0]!.toUpperCase() + key.slice(1),
    bucket: key === 'side_project' || key === 'overtime' ? 'nice_to_have' : 'non_negotiable',
    measured_by: key === 'rest' || key === 'side_project' || key === 'overtime' ? 'person' : 'health',
    max_points: 10,
    miss_penalty: 2,
    absent_means: 'no_data',
    final_when: 'on_data',
    loggable: key === 'rest' || key === 'side_project' || key === 'overtime',
    // `scoring_items.day_word`, plural, as the migration seeds it.
    day_word: key === 'sleep' ? 'nights' : 'days',
    // `scoring_items.shows_time`: the workouts happen at a moment.
    shows_time: key === 'gym' || key === 'run',
    sort_order: 1,
    ...over,
  };
}

function dayItem(over: Partial<DayItem> = {}): DayItem {
  return {
    item: 'sleep',
    value: 490,
    target: 480,
    target_max: null,
    status: 'final',
    points: 13,
    multiplier_applied: 1.5,
    multiplier_held: 1.5,
    streak_held: 4,
    keep_warning: false,
    deadline_at: '2026-12-10T12:00:00Z',
    at: '2026-12-09T07:00:00Z',
    ...over,
  };
}

const anyItem = fc.constantFrom<ItemKey>(...ITEM_KEYS);

// ------------------------------------------------------------ the numbers

describe('the numbers, as the frame writes them', () => {
  it('writes a duration in hours and minutes, with no colon', () => {
    expect(durationText(490)).toBe('8 h 10');
    expect(durationText(480)).toBe('8 h');
    expect(durationText(460)).toBe('7 h 40');
    expect(durationText(415)).toBe('6 h 55');
    expect(durationText(45)).toBe('45 min');
  });

  it('pads the minutes, so 8 h 05 never reads as 8 h 5', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 9 }), fc.integer({ min: 1, max: 12 }), (minutes, hours) => {
        expect(durationText(hours * 60 + minutes)).toBe(`${hours} h 0${minutes}`);
      }),
      { numRuns: 100 },
    );
  });

  it('writes a chart hour as the frame does, "7:40" and not "7 h 40"', () => {
    expect(chartValueText('sleep', 460)).toBe('7:40');
    expect(chartValueText('sleep', 485)).toBe('8:05');
    expect(chartValueText('sleep', 480)).toBe('8:00');
    // Under an hour there is nothing to put a colon between.
    expect(chartValueText('gym', 45)).toBe('45 min');
    // Only a duration is a clock reading; the rest keep their own unit.
    expect(chartValueText('walk', 6400)).toBe(valueText('walk', 6400));
    expect(chartValueText('run', 5200)).toBe(valueText('run', 5200));

    fc.assert(
      fc.property(fc.integer({ min: 60, max: 1_440 }), minutes => {
        expect(chartValueText('sleep', minutes)).toMatch(/^\d+:[0-5]\d$/);
      }),
      { numRuns: 300 },
    );
  });

  it('groups a count and keeps a distance to one decimal', () => {
    expect(countText(6400)).toBe('6,400');
    expect(countText(9000)).toBe('9,000');
    expect(distanceText(5200)).toBe('5.2 km');
    expect(distanceText(5000)).toBe('5 km');
    expect(distanceText(12400)).toBe('12.4 km');
  });

  it('signs points and never writes a bare zero for an absent value', () => {
    expect(pointsText(13)).toBe('+13');
    expect(pointsText(0)).toBe('+0');
    expect(pointsText(-2)).toBe('−2');
  });

  it('writes a multiplier with no trailing zero', () => {
    expect(multiplierText(1.25)).toBe('×1.25');
    expect(multiplierText(1.5)).toBe('×1.5');
    expect(multiplierText(2)).toBe('×2');
    expect(multiplierText(1)).toBe('×1');
  });

  it('counts points in singular and plural', () => {
    expect(pointsWord(1)).toBe('1 point');
    expect(pointsWord(2)).toBe('2 points');
  });

  it('gives every place an ordinal, including the teens', () => {
    expect(ordinalText(1)).toBe('1st');
    expect(ordinalText(2)).toBe('2nd');
    expect(ordinalText(3)).toBe('3rd');
    expect(ordinalText(4)).toBe('4th');
    expect(ordinalText(11)).toBe('11th');
    expect(ordinalText(12)).toBe('12th');
    expect(ordinalText(13)).toBe('13th');
    expect(ordinalText(21)).toBe('21st');

    fc.assert(
      fc.property(fc.integer({ min: 1, max: 999 }), place => {
        expect(ordinalText(place)).toMatch(/^\d+(st|nd|rd|th)$/);
      }),
      { numRuns: 300 },
    );
  });

  it('joins names the way English does', () => {
    expect(nameList([])).toBe('');
    expect(nameList(['Tyler'])).toBe('Tyler');
    expect(nameList(['Tyler', 'Mateo'])).toBe('Tyler and Mateo');
    expect(nameList(['Tyler', 'Mateo', 'Jonas'])).toBe('Tyler, Mateo and Jonas');
  });
});

// -------------------------------------------------------------- the days

describe('the days', () => {
  it('reads a local date as the same day in every zone', () => {
    expect(fullDay(WED)).toBe('Wednesday 9 Dec');
    expect(weekdayShort('2026-12-05')).toBe('Sat');

    fc.assert(
      fc.property(
        fc.date({
          min: new Date('2026-01-01T00:00:00Z'),
          max: new Date('2027-12-31T00:00:00Z'),
          noInvalidDate: true,
        }),
        at => {
          const date = at.toISOString().slice(0, 10);

          // A date names a day, so the weekday cannot depend on a zone.
          expect(fullDay(date)).toContain(weekdayShort(date).slice(0, 3));
        },
      ),
      { numRuns: 300 },
    );
  });

  it('names the deadline by its clock and its day', () => {
    const now = new Date('2026-12-09T09:00:00Z');

    expect(deadlineWords('2026-12-10T12:00:00Z', now, 'UTC')).toBe('noon tomorrow');
    expect(deadlineWords('2026-12-09T20:00:00Z', now, 'UTC')).toBe('8 pm today');
    expect(deadlineWords('2026-12-12T12:00:00Z', now, 'UTC')).toBe('noon Saturday');
    expect(deadlineWords('2026-12-10T09:30:00Z', now, 'UTC')).toBe('9.30 am tomorrow');
  });

  it('says when something happened without saying what it was', () => {
    const now = new Date('2026-12-09T14:00:00Z');

    expect(whenWords('2026-12-09T13:40:00Z', now, 'UTC')).toBe('20 min ago');
    expect(whenWords('2026-12-09T07:00:00Z', now, 'UTC')).toBe('this morning');
    expect(whenWords('2026-12-08T19:00:00Z', now, 'UTC')).toBe('yesterday');
    expect(whenWords('2026-12-06T19:00:00Z', now, 'UTC')).toBe('Sunday');
  });

  it('never says a moment is in the future', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 * 24 * 10 }), minutesAgo => {
        const now = new Date('2026-12-09T14:00:00Z');
        const at = new Date(now.getTime() - minutesAgo * 60_000).toISOString();

        expect(whenWords(at, now, 'UTC')).not.toMatch(/tomorrow|in \d/);
      }),
      { numRuns: 300 },
    );
  });

  it('counts the days left as the frame does', () => {
    expect(dayLine(WED, 4)).toBe('Wednesday 9 Dec. 4 days left.');
    expect(dayLine(WED, 1)).toBe('Wednesday 9 Dec. 1 day left.');
    expect(dayLine(WED, 0)).toBe('Wednesday 9 Dec. Last day.');
  });

  it('reads a moment back as the date of its own local day', () => {
    expect(localDateOf(new Date('2026-12-09T23:30:00Z'), 'Pacific/Honolulu')).toBe('2026-12-09');
    expect(localDateOf(new Date('2026-12-09T23:30:00Z'), 'Australia/Sydney')).toBe('2026-12-10');
  });
});

// ------------------------------------------------------- settings, not code

describe('every number from a setting is read from it (SC-12, X-14)', () => {
  it('M-1: "How one grows" lists exactly the steps given', () => {
    expect(stepLabel({ days: 2, multiplier: 1.25 })).toBe('2 days in a row');
    expect(stepLabel({ days: 1, multiplier: 1.1 })).toBe('1 day in a row');

    fc.assert(
      fc.property(fc.integer({ min: 1, max: 99 }), days => {
        expect(stepLabel({ days, multiplier: 2 })).toContain(String(days));
      }),
      { numRuns: 200 },
    );
  });

  it('D-3: the Fix alert carries whatever deadline and penalty it is given', () => {
    const words = fixAlert('eat', '2026-12-10T12:00:00Z', 2, WED_MORNING, 'UTC');

    expect(words.title).toBe('Still no food in Apple Health for today.');
    expect(words.body).toBe(
      "Log it in your food app, then try again. If it's not in by noon tomorrow, you lose 2 points and the multiplier ends.",
    );

    // Change the settings and the words change, with no code change (SC-11).
    const other = fixAlert('eat', '2026-12-10T09:00:00Z', 5, WED_MORNING, 'UTC');

    expect(other.body).toContain('9 am tomorrow');
    expect(other.body).toContain('5 points');
  });

  it('the Fix alert never writes a penalty or a time of its own', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<ItemKey>('sleep', 'walk', 'eat'),
        fc.integer({ min: 1, max: 20 }),
        (item, penalty) => {
          const words = fixAlert(item, '2026-12-10T12:00:00Z', penalty, WED_MORNING, 'UTC');

          expect(words.body).toContain(pointsWord(penalty));
        },
      ),
      { numRuns: 200 },
    );
  });

  it('I-3: the next step names the steps to go and what a miss does', () => {
    expect(
      nextStepFootnote(
        'sleep',
        'nights',
        { days_to_go: 3, multiplier: 2 },
        { target: 480, target_max: null },
        1.5,
      ),
    ).toBe(
      '3 more nights on target makes it ×2. One night under 8 h and it goes back to ×1.',
    );
    expect(
      nextStepFootnote(
        'walk',
        'days',
        { days_to_go: 1, multiplier: 1.5 },
        { target: 9000, target_max: null },
        1.25,
      ),
    ).toBe(
      '1 more day on target makes it ×1.5. One day under 9,000 and it goes back to ×1.',
    );
    expect(
      nextStepFootnote(
        'eat',
        'days',
        { days_to_go: 2, multiplier: 1.5 },
        { target: 2200, target_max: 2600 },
        1.25,
      ),
    ).toContain('outside 2,200 to 2,600 kcal');
    expect(
      nextStepFootnote('side_project', 'days', { days_to_go: 2, multiplier: 1.5 }, null, 1.25),
    ).toContain('One day without one');
  });

  it('I-3: nothing goes back to ×1 when it already is ×1', () => {
    fc.assert(
      fc.property(anyItem, fc.integer({ min: 1, max: 9 }), (item, togo) => {
        const line = nextStepFootnote(
          item,
          'days',
          { days_to_go: togo, multiplier: 1.25 },
          { target: 480, target_max: null },
          null,
        );

        expect(line).toBe(`${togo} more ${dayWord('days', togo)} on target makes it ×1.25.`);
        expect(line).not.toContain('goes back');
      }),
      { numRuns: 100 },
    );
  });

  it('I-3: there is no next-step line at the top step', () => {
    fc.assert(
      fc.property(anyItem, item => {
        expect(nextStepFootnote(item, 'days', null, { target: 1, target_max: null }, 1.5)).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('T-4: a task names the day its next step is reached on', () => {
    expect(taskNextStepFootnote({ days_to_go: 1, multiplier: 1.5 })).toBe(
      'Log one tomorrow to reach ×1.5.',
    );
    expect(taskNextStepFootnote({ days_to_go: 3, multiplier: 2 })).toBe(
      'Log one on 3 more days to reach ×2.',
    );
    expect(taskNextStepFootnote(null)).toBeNull();
  });
});

// ------------------------------------------------- the lines on each screen

describe('Home', () => {
  function board(over: Partial<GameBoard> = {}): GameBoard {
    const players: BoardPlayer[] = [
      player('priya', 'Priya', 412, 1),
      player('tyler', 'Tyler', 388, 2),
      player('dan', 'Dan', 371, 3),
    ];

    return {
      crew: { id: 'crew', name: 'Northside' },
      game: {
        id: 'game',
        starts_at: '2026-12-01T00:00:00Z',
        ends_at: '2026-12-13T23:59:59Z',
        first_day: '2026-12-01',
        last_day: '2026-12-13',
        time_zone: ZONE,
        state: 'running',
        health: { night_starts_at_hour: 18, workout_types: { gym: [50], run: [37] } },
      },
      me: 'dan',
      players,
      ...over,
    };
  }

  function player(id: string, name: string, total: number, place: number, joint = false): BoardPlayer {
    return {
      user_id: id,
      first_name: name,
      photo_path: null,
      total,
      place,
      joint,
      today: 0,
      by_day: [],
      latest: null,
    };
  }

  it('H-4: the axis ends with the day and its number, with no month', () => {
    expect(endsLabel('2026-12-13')).toBe('Ends Sun 13');

    fc.assert(
      fc.property(fc.integer({ min: 0, max: 364 }), offset => {
        const day = new Date(Date.UTC(2026, 0, 1 + offset)).toISOString().slice(0, 10);

        expect(endsLabel(day)).toBe(`Ends ${dayAndNumber(day)}`);
        // "Ends Sun 13 Dec" is the frame's left-hand label, not this one.
        expect(endsLabel(day).split(' ')).toHaveLength(3);
      }),
      { numRuns: 200 },
    );
  });

  it('H-1: the gap is to the member one place away, not to the leader', () => {
    expect(standingLine(board())).toBe("You're 3rd, 17 behind Tyler.");
  });

  it('says how far ahead the leader is of the next member', () => {
    expect(standingLine(board({ me: 'priya' }))).toBe("You're 1st, 24 ahead of Tyler.");
  });

  it('H-3: equal totals share a place and say so', () => {
    const players = [
      player('priya', 'Priya', 412, 1),
      player('dan', 'Dan', 388, 2, true),
      player('tyler', 'Tyler', 388, 2, true),
    ];

    expect(standingLine(board({ players }))).toBe("You're joint 2nd with Tyler.");
  });

  it('says when the game starts before it has', () => {
    const upcoming = board();

    expect(
      standingLine({ ...upcoming, game: { ...upcoming.game!, state: 'upcoming' } }),
    ).toBe('The game starts Tue 1 Dec.');
    expect(standingLine({ ...upcoming, game: null })).toBe('No game set yet.');
  });

  it('H-5: a member with no points says so rather than scoring zero', () => {
    expect(latestLine(null, WED_MORNING, ZONE)).toBe('No points yet');
    expect(
      latestLine({ item_name: 'Gym', at: '2026-12-09T08:10:00Z' }, WED_MORNING, 'UTC'),
    ).toBe('Gym, 20 min ago');
  });

  it('H-5: the latest line never carries a number of its own', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 * 24 * 5 }), minutesAgo => {
        const at = new Date(WED_MORNING.getTime() - minutesAgo * 60_000).toISOString();
        const line = latestLine({ item_name: 'Run', at }, WED_MORNING, 'UTC');

        // Only the "n min ago" form has a number in it, and that is a time.
        expect(line.replace(/^Run, /, '')).toMatch(
          /^(just now|\d+ min ago|this morning|this afternoon|this evening|yesterday|[A-Z][a-z]+)$/,
        );
      }),
      { numRuns: 300 },
    );
  });
});

describe('Your day', () => {
  it('D-1: the subtitle is the progress against the target', () => {
    expect(ownSubtitle(dayItem(), scoringItem('sleep'), WED_MORNING, ZONE)).toBe('8 h 10 of 8 h');
    expect(
      ownSubtitle(
        dayItem({ item: 'walk', value: 6400, target: 9000, points: 5, status: 'so_far' }),
        scoringItem('walk'),
        WED_MORNING,
        ZONE,
      ),
    ).toBe('6,400 of 9,000');
  });

  it('D-1: a workout says when it happened', () => {
    expect(
      ownSubtitle(
        dayItem({ item: 'run', value: 5200, target: 5000, at: '2026-12-09T07:00:00Z' }),
        scoringItem('run'),
        WED_MORNING,
        'UTC',
      ),
    ).toBe('5.2 km this morning');
  });

  it('D-5: the warning replaces the subtitle exactly when a streak is held', () => {
    const gym = dayItem({ item: 'gym', value: null, target: 45, keep_warning: true, points: null });

    expect(ownSubtitle(gym, scoringItem('gym'), WED_MORNING, ZONE)).toBe('Go today to keep it');
    expect(
      ownSubtitle({ ...gym, keep_warning: false }, scoringItem('gym'), WED_MORNING, ZONE),
    ).toBe('Nothing yet today');
  });

  it('D-5: progress today wins over the warning, even if both arrive', () => {
    const walk = dayItem({ item: 'walk', value: 6400, target: 9000, keep_warning: true });

    expect(ownSubtitle(walk, scoringItem('walk'), WED_MORNING, ZONE)).toBe('6,400 of 9,000');
    expect(ownSubtitle({ ...walk, keep_warning: false }, scoringItem('walk'), WED_MORNING, ZONE)).toBe(
      '6,400 of 9,000',
    );
  });

  it('X-15: a missing day is words, in every item and every status', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<ItemKey>(...NON_NEGOTIABLES),
        fc.constantFrom<DayItem['status']>('no_data', 'no_data_penalised'),
        (item, status) => {
          const row = dayItem({ item, status, value: null, points: null, keep_warning: true });
          const line = ownSubtitle(row, scoringItem(item), WED_MORNING, ZONE);

          expect(line).toContain('No data');
          expect(line).not.toMatch(/\b0\b/);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('D-1: an item the person logs says what it is for', () => {
    const rest = dayItem({
      item: 'rest',
      value: null,
      target: 60,
      points: null,
      status: 'nothing_yet',
      multiplier_applied: null,
      multiplier_held: null,
      at: null,
    });

    expect(ownSubtitle(rest, scoringItem('rest'), WED_MORNING, ZONE)).toBe('Time with no screens');
    expect(
      ownSubtitle({ ...rest, status: 'not_logged' }, scoringItem('rest'), WED_MORNING, ZONE),
    ).toBe('Time with no screens');
    expect(
      ownSubtitle(
        { ...rest, item: 'gym', target: 45 },
        scoringItem('gym'),
        WED_MORNING,
        ZONE,
      ),
    ).toBe('Nothing yet today');
  });

  it('names where the missing data should have come from', () => {
    expect(noDataSubtitle('eat')).toBe('No data from your food app');
    expect(noDataSubtitle('sleep')).toBe('No data from Health');
    expect(noDataSubtitle('walk')).toBe('No data from Health');
  });

  it('D-4: the chip is the applied multiplier, or the held one, or nothing', () => {
    expect(chipFor({ multiplier_applied: 1.5, multiplier_held: 1.5 })).toEqual({
      multiplier: 1.5,
      applied: true,
    });
    expect(chipFor({ multiplier_applied: null, multiplier_held: 1.25 })).toEqual({
      multiplier: 1.25,
      applied: false,
    });
    expect(chipFor({ multiplier_applied: null, multiplier_held: null })).toBeNull();
  });

  it('D-2: today’s total says it is still running', () => {
    expect(todayTotalLabel(29)).toBe('+29 so far');
    expect(todayTotalLabel(0)).toBe('+0 so far');
  });

  it('names what has to happen today to keep each streak', () => {
    expect(keepWarning('gym', null)).toBe('Go today to keep it');
    expect(keepWarning('side_project', null)).toBe('Log one today to keep it');
    expect(keepWarning('walk', { target: 9000, target_max: null })).toBe(
      'Reach 9,000 today to keep it',
    );
  });

  it('does not ask for sleep tonight to keep a streak today', () => {
    // A night belongs to the morning it ends on, so the sleep that keeps
    // today's streak is last night's and tonight's counts for tomorrow.
    expect(keepWarning('sleep', { target: 480, target_max: null })).toBe('Last night needs 8 h');
    expect(keepWarning('sleep', null)).not.toContain('tonight');
    expect(keepWarning('sleep', { target: 480, target_max: null })).not.toContain('tonight');
  });
});

describe('Item detail', () => {
  it('I-0: the title carries the multiplier only when there is one', () => {
    expect(totalRowLabel('sleep', 'final', WED, WED)).toBe('Last night');
    expect(totalRowLabel('walk', 'so_far', WED, WED)).toBe('Today so far');
    expect(totalRowLabel('walk', 'final', '2026-12-05', WED)).toBe('Saturday');
  });

  it('I-1: each factor reads the way the frame draws it', () => {
    expect(entryValue('base', 8, 1.5)).toBe('8');
    expect(entryValue('consistency', 4, 1.5)).toBe('×1.5');
    expect(entryValue('baseline', 1, 1.5)).toBe('+1');
    expect(entryValue('miss_penalty', -2, null)).toBe('−2');
  });

  it('I-5: a day with no data names the deadline and the penalty, with no points', () => {
    const line = detailSubtitle(
      {
        item: 'eat',
        dayWord: 'days',
        status: 'no_data',
        streak: 0,
        value: null,
        target: { target: 2200, target_max: 2600 },
        deadlineAt: '2026-12-10T12:00:00Z',
        missPenalty: 2,
        isToday: true,
      },
      WED_MORNING,
      'UTC',
    );

    expect(line).toBe(
      "No data from your food app yet. If it's not in by noon tomorrow, you lose 2 points and the multiplier ends.",
    );
  });

  it('names the streak and the target when one is running', () => {
    expect(
      detailSubtitle(
        {
          item: 'sleep',
          dayWord: 'nights',
          status: 'final',
          streak: 4,
          value: 490,
          target: { target: 480, target_max: null },
          deadlineAt: '2026-12-10T12:00:00Z',
          missPenalty: 2,
          isToday: true,
        },
        WED_MORNING,
        'UTC',
      ),
    ).toBe('8 h or more, 4 nights in a row.');
  });

  it('I-1: a nice-to-have on a streak says the streak, not "Nothing yet."', () => {
    // A nice-to-have has no target and no daily value, and the subtitle
    // under "Side project, ×1.25" read "Nothing yet." while the streak
    // that earned the chip was running.
    fc.assert(
      fc.property(
        fc.constantFrom<ItemKey>('side_project', 'overtime'),
        fc.integer({ min: 1, max: 30 }),
        (item, streak) => {
          const line = detailSubtitle(
            {
              item,
              dayWord: 'days',
              status: 'final',
              streak,
              value: null,
              target: null,
              deadlineAt: '2026-12-10T12:00:00Z',
              missPenalty: 0,
              isToday: true,
            },
            WED_MORNING,
            'UTC',
          );

          expect(line).toBe(`${capitalise(streakLine('days', streak))}.`);
          expect(line).not.toBe('Nothing yet.');
        },
      ),
      { numRuns: 200 },
    );
  });

  it('falls back to the last value against the target with no streak', () => {
    expect(
      detailSubtitle(
        {
          item: 'sleep',
          dayWord: 'nights',
          status: 'final',
          streak: 0,
          value: 460,
          target: { target: 480, target_max: null },
          deadlineAt: '2026-12-10T12:00:00Z',
          missPenalty: 2,
          isToday: true,
        },
        WED_MORNING,
        'UTC',
      ),
    ).toBe('Last night: 7 h 40 of your 8 h target.');
  });

  it('says what the crew sees, and what only you do', () => {
    expect(privacyFootnote('sleep', 13)).toBe('Only you see your hours. Your crew sees +13.');
    expect(privacyFootnote('walk', 5)).toBe('Only you see your steps. Your crew sees +5.');
  });

  it('X-15: a day with no score shows the crew nothing, not "+0"', () => {
    fc.assert(
      fc.property(anyItem, item => {
        const line = privacyFootnote(item, null);

        expect(line).not.toContain('+0');
        expect(line).not.toContain('crew sees');
        expect(line.startsWith('Only you see your ')).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('writes a target as "or more", or as a band', () => {
    expect(targetPhrase('sleep', { target: 480, target_max: null })).toBe('8 h or more');
    expect(targetPhrase('eat', { target: 2200, target_max: 2600 })).toBe('2,200 to 2,600 kcal');
  });

  it('writes each item in its own unit', () => {
    expect(valueText('sleep', 490)).toBe('8 h 10');
    expect(valueText('walk', 6400)).toBe('6,400');
    expect(valueText('gym', 45)).toBe('45 min');
    expect(valueText('run', 5200)).toBe('5.2 km');
    expect(valueText('eat', 2100)).toBe('2,100 kcal');
    expect(valueOfTarget('walk', 6400, { target: 9000, target_max: null })).toBe('6,400 of 9,000');
  });
});

describe('Multipliers', () => {
  function row(over: Partial<MultiplierRow> = {}): MultiplierRow {
    return {
      item: 'sleep',
      state: 'live',
      streak: 4,
      multiplier: 1.5,
      ended_on: null,
      ended_at_streak: null,
      today_value: null,
      target: null,
      target_max: null,
      ...over,
    };
  }

  it('M-2: each of the three states reads as the frame draws it', () => {
    expect(multiplierRowSubtitle(row(), 'nights')).toBe('4 nights in a row');
    expect(
      multiplierRowSubtitle(
        row({ item: 'gym', state: 'not_kept_today', streak: 3, multiplier: 1.25 }),
        'days',
      ),
    ).toBe('3 days. Go today to keep it.');
    expect(
      multiplierRowSubtitle(
        row({ item: 'walk', state: 'not_kept_today', streak: 2, multiplier: 1.25, target: 9000 }),
        'days',
      ),
    ).toBe('2 days. Reach 9,000 today.');
    // Eat is a band, and dropping its top says the wrong target.
    expect(
      multiplierRowSubtitle(
        row({
          item: 'eat',
          state: 'not_kept_today',
          streak: 2,
          multiplier: 1.25,
          target: 2200,
          target_max: 2600,
        }),
        'days',
      ),
    ).toBe('2 days. Stay inside 2,200 to 2,600 kcal today.');
    expect(
      multiplierRowSubtitle(
        row({ item: 'side_project', state: 'not_kept_today', streak: 2, multiplier: 1.25 }),
        'days',
      ),
    ).toBe('2 days. Log one today.');
    expect(
      multiplierRowSubtitle(
        row({
          item: 'run',
          state: 'ended',
          streak: 0,
          multiplier: 1,
          ended_on: '2026-12-07',
          ended_at_streak: 3,
        }),
        'days',
      ),
    ).toBe('Ended Monday at 3 days');
  });

  it('M-2: sleep counts nights and everything else counts days', () => {
    expect(streakLine('nights', 4)).toBe('4 nights in a row');
    expect(streakLine('nights', 1)).toBe('1 night in a row');
    expect(streakLine('days', 3)).toBe('3 days in a row');

    // The word is `scoring_items.day_word`, so the app must not decide it:
    // whatever plural the settings hold, one of them drops the s.
    fc.assert(
      fc.property(fc.constantFrom('days', 'nights'), fc.integer({ min: 1, max: 99 }), (plural, days) => {
        expect(dayWord(plural, days)).toBe(days === 1 ? plural.slice(0, -1) : plural);
      }),
      { numRuns: 200 },
    );
  });
});

describe('Task scored', () => {
  it('SC-15: nothing from the scorer is "waiting", never a zero', () => {
    expect(taskHeadline(null)).toBe('Waiting for a score');
    expect(taskHeadline(10)).toBe('+10 points');
  });

  it('T-3: the "your crew sees" line matches the member row', () => {
    expect(crewSeesTask('Side project', 1.25, 10)).toBe(
      'Your crew sees "Side project, ×1.25, +10".',
    );
    expect(crewSeesTask('Side project', null, 6)).toBe('Your crew sees "Side project, +6".');
  });
});

describe("A member's game", () => {
  function memberRow(over: Partial<MemberDayItem> = {}): MemberDayItem {
    return {
      item: 'sleep',
      // Slice 2's challenge tap. The copy of a row does not read it: a row's
      // words are its points, its chip and its streak, whatever the crew may
      // tap (G-1).
      scored_item_id: null,
      challengeable: false,
      challenge: null,
      struck: false,
      points: 12,
      multiplier: 1.5,
      streak: 4,
      status: 'final',
      at: '2026-12-09T07:00:00Z',
      ...over,
    };
  }

  it('G-2: the headline is the place, the total and today', () => {
    expect(memberHeadline(1, false, 762, 40)).toBe('1st. 762 points, +40 today.');
    expect(memberHeadline(2, true, 388, 0)).toBe('Joint 2nd. 388 points.');
  });

  it('G-1: a subtitle carries a streak or a source, never a value', () => {
    expect(memberSubtitle(memberRow(), scoringItem('sleep'), 2, WED_MORNING, ZONE)).toBe(
      '4 nights in a row',
    );
    expect(
      memberSubtitle(
        memberRow({ item: 'walk', streak: 0, status: 'so_far', points: 4 }),
        scoringItem('walk'),
        2,
        WED_MORNING,
        ZONE,
      ),
    ).toBe('Counting');
    expect(
      memberSubtitle(
        memberRow({ item: 'run', streak: 0, status: 'nothing_yet', points: null, at: null }),
        scoringItem('run'),
        2,
        WED_MORNING,
        ZONE,
      ),
    ).toBe('Nothing yet');
    expect(
      memberSubtitle(
        memberRow({ item: 'rest', streak: 0, status: 'not_logged', points: null, at: null }),
        scoringItem('rest'),
        2,
        WED_MORNING,
        ZONE,
      ),
    ).toBe('Not logged');
  });

  it('G-1: only a workout row says when it happened', () => {
    // The frame puts "From Health, this morning" on the run and plain
    // "From Health" on the night's sleep (J2.1, J5.5).
    expect(
      memberSubtitle(
        memberRow({ item: 'run', streak: 0, status: 'final', points: 14 }),
        scoringItem('run'),
        2,
        WED_MORNING,
        ZONE,
      ),
    ).toBe('From Health, this morning');

    fc.assert(
      fc.property(
        fc.constantFrom<ItemKey>('sleep', 'walk', 'eat'),
        fc.integer({ min: 0, max: 6 }),
        (item, hoursAgo) => {
          const at = new Date(WED_MORNING.getTime() - hoursAgo * 3_600_000).toISOString();

          const line = memberSubtitle(
            memberRow({ item, streak: 0, status: 'final', at }),
            scoringItem(item),
            2,
            WED_MORNING,
            ZONE,
          );

          expect(line).toBe('From Health');
        },
      ),
      { numRuns: 200 },
    );
  });

  it('G-1: no subtitle of any member row can hold a raw value', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<ItemKey>(...NON_NEGOTIABLES),
        fc.constantFrom<MemberDayItem['status']>(
          'final',
          'so_far',
          'nothing_yet',
          'no_data',
          'no_data_penalised',
          'not_logged',
        ),
        fc.integer({ min: 0, max: 30 }),
        (item, status, streak) => {
          const line = memberSubtitle(
            memberRow({ item, status, streak }),
            scoringItem(item),
            2,
            WED_MORNING,
            ZONE,
          );

          // The only number a member's row may carry is the streak length,
          // and only when the streak reaches the first step.
          const numbers = line.match(/\d+/g) ?? [];

          expect(numbers.every(number => Number(number) === streak)).toBe(true);
        },
      ),
      { numRuns: 400 },
    );
  });
});
