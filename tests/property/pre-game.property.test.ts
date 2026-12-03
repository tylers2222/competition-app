/**
 * The pure logic behind Home before a game starts and behind Get ready: the
 * countdown, each item's week, the lines the rows show, and the four checks.
 *
 * The two rules of section 7 hold here as they do for `copy.ts`. Every
 * target, step and buy-in is an argument read from `scoring_config`, and no
 * case may turn missing data into a 0 (X-14, X-15, N-2).
 *
 * "Today" is an argument everywhere, so a case states the day it reads at.
 * The countdown's cases include a clock change, which is the edge a count
 * made from hours gets wrong.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { getReadySteps } from '../../src/lib/get-ready-checks';
import type { GetReadyInput, GetReadyStep } from '../../src/lib/get-ready-checks';
import type { HealthDay, HealthItem } from '../../src/lib/health-history';
import { HEALTH_ITEMS, healthItemsOf, itemWeek } from '../../src/lib/pre-game-days';
import type { ItemWeek } from '../../src/lib/pre-game-days';
import {
  crewLine,
  daysToGo,
  getReadyButton,
  getReadySubtitle,
  homeSubtitle,
  homeTitle,
  itemDetail,
  itemName,
  itemValue,
  recordLine,
  stepDetail,
  stepTitle,
  thingsLeft,
} from '../../src/lib/pre-game-home-copy';
import type { ItemKey, PastGames, ScoringConfig, ScoringItem, Target } from '../../src/lib/scoring';

// ------------------------------------------------------------- the fixtures

type ServerTarget = Target & { safe_min: number | null; safe_max: number | null };

type ServerItem = ScoringItem & { unit: string; rounding_step: number };

type ServerConfig = Omit<ScoringConfig, 'items' | 'my_targets'> & {
  items: ServerItem[];
  my_targets: Partial<Record<ItemKey, ServerTarget>>;
};

/** Version 1's five Health items, with its own grids and names. */
const SEEDED: Record<HealthItem, { name: string; step: number; order: number }> = {
  sleep: { name: 'Sleep', step: 15, order: 1 },
  walk: { name: 'Walk', step: 100, order: 2 },
  gym: { name: 'Gym', step: 5, order: 3 },
  run: { name: 'Run', step: 100, order: 4 },
  eat: { name: 'Eat', step: 50, order: 5 },
};

function item(key: HealthItem): ServerItem {
  const seeded = SEEDED[key];

  return {
    key,
    name: seeded.name,
    bucket: 'non_negotiable',
    measured_by: 'health',
    unit: 'minutes',
    rounding_step: seeded.step,
    max_points: 8,
    miss_penalty: 2,
    absent_means: 'no_data',
    final_when: key === 'walk' || key === 'eat' ? 'day_end' : 'on_data',
    loggable: false,
    day_word: key === 'sleep' ? 'nights' : 'days',
    shows_time: key === 'gym' || key === 'run',
    sort_order: seeded.order,
  };
}

function config(targets: Partial<Record<HealthItem, ServerTarget>> = {}): ScoringConfig {
  const built: ServerConfig = {
    scoring_version: 1,
    time_zone: ZONE,
    data_deadline_hours: 36,
    steps: [],
    items: HEALTH_ITEMS.map(key => item(key)),
    my_targets: targets,
  };

  return built;
}

function floor(target: number): ServerTarget {
  return { target, target_max: null, safe_min: null, safe_max: null };
}

function band(low: number, high: number): ServerTarget {
  return { target: low, target_max: high, safe_min: null, safe_max: null };
}

const ZONE = 'Europe/London';

/** The day the design frame is drawn on, and the Monday it counts to. */
const THU = '2026-12-03';

const MON = '2026-12-07';

function addDays(localDate: string, days: number): string {
  const at = new Date(`${localDate}T00:00:00Z`);

  at.setUTCDate(at.getUTCDate() + days);

  return at.toISOString().slice(0, 10);
}

/** A week of days ending on `today`, oldest first, with the values given. */
function week(today: string, values: Partial<Record<HealthItem, number>>[]): HealthDay[] {
  return values.map((day, index) => ({
    local_date: addDays(today, index - (values.length - 1)),
    values: day,
  }));
}

/** The squares a week came to, as the marks alone. */
function marksOf(read: ItemWeek): string[] {
  return read.marks.map(square => square.mark);
}

const aDay = fc
  .date({ min: new Date('2020-01-01T00:00:00Z'), max: new Date('2040-12-31T00:00:00Z'), noInvalidDate: true })
  .map(at => at.toISOString().slice(0, 10));

// ------------------------------------------------------------- the countdown

describe('the countdown', () => {
  it('counts whole days between the two calendar dates', () => {
    fc.assert(
      fc.property(aDay, fc.integer({ min: -30, max: 400 }), (today, offset) => {
        expect(daysToGo(addDays(today, offset), today)).toBe(offset);
      }),
    );
  });

  it('reads as the three lines check 4 asks for', () => {
    fc.assert(
      fc.property(aDay, fc.integer({ min: 2, max: 400 }), (today, offset) => {
        expect(homeTitle(addDays(today, offset), today)).toBe(`${offset} days to go`);
        expect(homeTitle(addDays(today, 1), today)).toBe('Tomorrow');
        expect(homeTitle(today, today)).toBe('Starts today');
        // A first day already gone is still "Starts today": there is no
        // past tense on a game that has not started.
        expect(homeTitle(addDays(today, -1), today)).toBe('Starts today');
      }),
    );
  });

  it('is not moved by a clock change inside the span', () => {
    // The clocks go forward in Europe/London on 28 March 2027 and back on
    // 31 October. A count made from the hours between two dates loses or
    // gains a day across each.
    expect(homeTitle('2027-03-28', '2027-03-27')).toBe('Tomorrow');
    expect(homeTitle('2027-03-29', '2027-03-27')).toBe('2 days to go');
    expect(homeTitle('2027-11-01', '2027-10-30')).toBe('2 days to go');
    expect(homeTitle('2027-10-31', '2027-10-31')).toBe('Starts today');
    // And not by a month or a year boundary.
    expect(homeTitle('2027-01-01', '2026-12-31')).toBe('Tomorrow');
  });

  it('says there is no game, and names nobody as the one who sets the dates', () => {
    fc.assert(
      fc.property(aDay, fc.string({ minLength: 1, maxLength: 20 }), (today, crew) => {
        expect(homeTitle(null, today)).toBe('No game yet');
        // Check 11: the subtitle names no member.
        expect(homeSubtitle(crew, null)).toBe('No dates yet.');
        expect(homeSubtitle(crew, MON)).toBe(`${crew} starts Monday 7 Dec.`);
      }),
    );
  });
});

// -------------------------------------------------------------- the crew row

describe('the crew row', () => {
  it('counts who is in before a game and the crew with none', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 40 }), fc.string({ minLength: 1 }), (members, crew) => {
        expect(crewLine(members, crew, true)).toBe(`${members} are in`);
        expect(crewLine(members, crew, false)).toBe(`${members} in ${crew}`);
        expect(crewLine(1, crew, true)).toBe('1 is in');
      }),
    );
  });
});

// ---------------------------------------------------------- an item's week

describe("an item's week", () => {
  it('draws one square per day with a target, and none without', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), fc.integer({ min: 1, max: 600 }), (days, value) => {
        const read = week(THU, Array.from({ length: days }, () => ({ sleep: value })));

        expect(itemWeek(config({ sleep: floor(480) }), 'sleep', read, THU).marks).toHaveLength(days);
        // N-5: no target, no squares, whatever the days hold.
        expect(itemWeek(config(), 'sleep', read, THU).marks).toHaveLength(0);
        expect(itemWeek(null, 'sleep', read, THU).marks).toHaveLength(0);
      }),
    );
  });

  it('leaves a day with no data a dash, and never a zero', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 14 }), days => {
        const empty = week(THU, Array.from({ length: days }, () => ({})));
        const target = config({ sleep: floor(480) });
        const read = itemWeek(target, 'sleep', empty, THU);

        expect(read.marks.map(square => square.mark).every(mark => mark === 'none')).toBe(true);
        expect(read.average).toBeNull();
        expect(read.latest).toBeNull();
        expect(read.withData).toBe(0);
        // X-15: the line says there is nothing, and holds no digit at all.
        expect(itemDetail('sleep', read, { target: 480, target_max: null }, THU)).toBe(
          'Nothing in Health yet',
        );
        expect(itemDetail('sleep', read, null, THU)).not.toMatch(/\d/);
      }),
    );
  });

  it('marks a past day hit or miss against the target, on the grid', () => {
    const target = config({ sleep: floor(480) });
    // 7 h 53 rounds up onto an 8 h target; 7 h 52 is a step below it.
    const read = itemWeek(target, 'sleep', week(MON, [{ sleep: 473 }, { sleep: 472 }]), MON);

    expect(marksOf(read)).toEqual(['hit', 'miss']);
    expect(marksOf(itemWeek(target, 'sleep', week(MON, [{ sleep: 472 }, {}]), MON))).toEqual([
      'miss',
      'none',
    ]);
  });

  it('leaves today unsettled unless a floor target is already met', () => {
    const floorTarget = config({ sleep: floor(480), walk: floor(9000) });
    const bandTarget = config({ eat: band(2200, 2600) });
    const today = (values: Partial<Record<HealthItem, number>>) => week(THU, [values]);

    expect(marksOf(itemWeek(floorTarget, 'walk', today({ walk: 9100 }), THU))).toEqual(['hit']);
    expect(marksOf(itemWeek(floorTarget, 'walk', today({ walk: 3000 }), THU))).toEqual(['soon']);
    // Last night is over, so a short one is a miss already.
    expect(marksOf(itemWeek(floorTarget, 'sleep', today({ sleep: 300 }), THU))).toEqual(['miss']);
    // A band is never settled early: the next meal can still leave it.
    expect(marksOf(itemWeek(bandTarget, 'eat', today({ eat: 2400 }), THU))).toEqual(['soon']);
    expect(marksOf(itemWeek(bandTarget, 'eat', today({ eat: 9000 }), THU))).toEqual(['soon']);
    expect(marksOf(itemWeek(bandTarget, 'eat', today({}), THU))).toEqual(['none']);
  });

  it('reads the latest day against the target, and the plain line without one', () => {
    // Check 7: the average counts only the days with data, so the empty day
    // in the middle does not drag it down. The latest is the newest day that
    // has data, not the newest day.
    const read = itemWeek(
      config({ sleep: floor(480) }),
      'sleep',
      week(THU, [{ sleep: 400 }, {}, { sleep: 440 }]),
      THU,
    );

    expect(read.average).toBe(420);
    expect(read.withData).toBe(2);
    expect(read.days).toBe(3);
    expect(read.latest).toEqual({ local_date: THU, value: 440 });
    expect(itemDetail('sleep', read, { target: 480, target_max: null }, THU)).toBe('7 h 20 of 8 h');
    expect(itemDetail('sleep', read, { target: 480, target_max: null }, MON)).toBe(
      '7 h 20 of 8 h, Thu',
    );
    // No target: the average of the days with data, as a plain number (N-5).
    expect(itemDetail('sleep', read, null, THU)).toBe('Average of 2 nights');
    expect(itemValue('sleep', read)).toBe('7 h');
  });

  it('counts the days Gym and Run happened on instead of averaging them', () => {
    const read = itemWeek(config(), 'gym', week(THU, [{ gym: 40 }, {}, { gym: 50 }]), THU);

    expect(itemDetail('gym', read, null, THU)).toBe('Last 3 days');
    expect(itemValue('gym', read)).toBe('2 days');
  });

  it('says a food app is sending nothing, and no other item blames one', () => {
    const empty = itemWeek(config(), 'eat', week(THU, [{}, {}]), THU);

    expect(itemDetail('eat', empty, null, THU)).toBe('No food app is sending data');

    for (const key of HEALTH_ITEMS.filter(one => one !== 'eat')) {
      const read = itemWeek(config(), key, week(THU, [{}, {}]), THU);

      expect(itemDetail(key, read, null, THU)).toBe('Nothing in Health yet');
    }
  });

  it('shows the Health items the game lists, and the five with no game', () => {
    expect(healthItemsOf(null)).toEqual([...HEALTH_ITEMS]);
    expect(healthItemsOf(config())).toEqual([...HEALTH_ITEMS]);

    // A version that dropped Run shows no Run row, and an item the phone
    // cannot read is not a row either.
    const withoutRun: ScoringConfig = {
      ...config(),
      items: config().items.filter(one => one.key !== 'run'),
    };

    expect(healthItemsOf(withoutRun)).toEqual(['sleep', 'walk', 'gym', 'eat']);
  });

  it('names an item from the game, and falls back only with no game', () => {
    expect(itemName('gym', 'Strength')).toBe('Strength');
    expect(itemName('gym', null)).toBe('Gym');
  });
});

// -------------------------------------------------------------- the two rows

describe('the record row', () => {
  it('counts the wins and the games the member played', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('winner', 'loser', 'neither'), { maxLength: 12 }),
        outcomes => {
          const past = pastGames(outcomes);
          const wins = outcomes.filter(outcome => outcome === 'winner').length;
          const line = recordLine(past, MON);

          if (outcomes.length === 0) {
            expect(line).toBe('Starts Monday');

            return;
          }

          expect(line).toBe(
            `${wins} ${wins === 1 ? 'win' : 'wins'} in ${outcomes.length} ${
              outcomes.length === 1 ? 'game' : 'games'
            }`,
          );
        },
      ),
    );
  });

  it('has no line at all when the read did not answer', () => {
    expect(recordLine(null, MON)).toBeNull();
    expect(recordLine(pastGames([]), null)).toBe('No games yet');
  });
});

function pastGames(outcomes: readonly ('winner' | 'loser' | 'neither')[]): PastGames {
  return {
    games: outcomes.map((outcome, index) => ({
      game_id: `game-${index}`,
      first_day: THU,
      last_day: MON,
      ends_at: `${MON}T00:00:00Z`,
      results_frozen_at: `${MON}T00:00:00Z`,
      my_place: 1,
      my_outcome: outcome,
      my_points: 10,
      players: 4,
      winners: [],
    })),
  };
}

// ----------------------------------------------------------------- Get ready

describe('the Get ready checks', () => {
  const input = (over: Partial<GetReadyInput> = {}): GetReadyInput => ({
    days: [],
    pot: null,
    goal: null,
    weightKg: null,
    ...over,
  });

  it('counts choosing to stay out of the pot as a choice', () => {
    const potRow = (chosen: boolean | null) =>
      getReadySteps(input({ pot: { in_pot: chosen } })).find(step => step.row === 'pot')?.missing;

    expect(potRow(null)).toEqual(['pot']);
    expect(potRow(false)).toEqual([]);
    expect(potRow(true)).toEqual([]);
  });

  it('is four rows with a pot to choose and three without', () => {
    fc.assert(
      fc.property(fc.option(fc.boolean(), { nil: null }), chosen => {
        expect(getReadySteps(input({ pot: { in_pot: chosen } }))).toHaveLength(4);
        // Check 12: no buy-in and no game both mean no pot row.
        const rows = getReadySteps(input()).map(step => step.row);

        expect(rows).toEqual(['sleep_and_steps', 'food', 'goal_and_weight']);
      }),
    );
  });

  it('names which of sleep and steps is missing', () => {
    const days = (values: Partial<Record<HealthItem, number>>) => week(THU, [values]);
    const first = (steps: GetReadyStep[]) => steps[0]!;

    // Check 16: steps but no sleep leaves the row not done, naming sleep.
    expect(first(getReadySteps(input({ days: days({ walk: 8000 }) }))).missing).toEqual(['sleep']);
    expect(first(getReadySteps(input({ days: days({ sleep: 400 }) }))).missing).toEqual(['walk']);
    expect(first(getReadySteps(input({ days: days({}) }))).missing).toEqual(['sleep', 'walk']);
    expect(
      first(getReadySteps(input({ days: days({ sleep: 400, walk: 8000 }) }))).missing,
    ).toEqual([]);
  });

  it('is done when the data is there, anywhere in the week', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 6 }), fc.integer({ min: 1, max: 9000 }), (which, value) => {
        const days = week(
          THU,
          Array.from({ length: 7 }, (_, index) => (index === which ? { eat: value } : {})),
        );

        const food = getReadySteps(input({ days })).find(step => step.row === 'food');

        expect(food?.missing).toEqual([]);
      }),
    );
  });

  it('asks for the goal and the weight, each on its own', () => {
    fc.assert(
      fc.property(
        fc.option(fc.constantFrom('cut' as const, 'bulk' as const, 'maintain' as const), {
          nil: null,
        }),
        fc.option(fc.double({ min: 30, max: 250, noNaN: true }), { nil: null }),
        (goal, weightKg) => {
          const steps = getReadySteps(input({ goal, weightKg }));
          const row = steps.find(step => step.row === 'goal_and_weight');

          expect(row?.missing).toEqual([
            ...(goal === null ? ['goal'] : []),
            ...(weightKg === null ? ['weight'] : []),
          ]);
        },
      ),
    );
  });

  it('counts a step as left exactly while something is missing', () => {
    fc.assert(
      fc.property(
        fc.option(fc.boolean(), { nil: null }),
        fc.option(fc.constantFrom('cut' as const), { nil: null }),
        (chosen, goal) => {
          const steps = getReadySteps(input({ pot: { in_pot: chosen }, goal }));

          expect(thingsLeft(steps)).toBe(steps.filter(step => step.missing.length > 0).length);
        },
      ),
    );
  });
});

describe("Get ready's words", () => {
  const sleepless: GetReadyStep[] = [
    { row: 'sleep_and_steps', missing: ['sleep'] },
    { row: 'food', missing: [] },
    { row: 'pot', missing: ['pot'] },
    { row: 'goal_and_weight', missing: [] },
  ];

  it('keeps the button alive in every state (H-1)', () => {
    expect(getReadyButton(null)).toBe('Get ready');
    expect(getReadyButton(sleepless)).toBe('Get ready: 2 things left');
    expect(getReadyButton([{ row: 'food', missing: ['eat'] }])).toBe('Get ready: 1 thing left');
    expect(getReadyButton([{ row: 'food', missing: [] }])).toBe('All set. See the list');
  });

  it('counts what is done and what is left before the first day', () => {
    expect(getReadySubtitle(sleepless, MON)).toBe('2 of 4 done. 2 left before Monday.');
    expect(getReadySubtitle(sleepless, null)).toBe('2 of 4 done.');
    expect(getReadySubtitle([{ row: 'food', missing: [] }], MON)).toBe('1 of 1 done.');
  });

  it('names each row and what it is waiting for', () => {
    expect(sleepless.map(stepTitle)).toEqual([
      'Sleep and steps',
      'Food',
      'The pot',
      'Goal and weight',
    ]);

    expect(stepDetail(sleepless[0]!, 7)).toBe('No sleep in the last 7 days');
    expect(stepDetail({ row: 'sleep_and_steps', missing: ['sleep', 'walk'] }, 7)).toBe(
      'No sleep or steps in the last 7 days',
    );
    expect(stepDetail({ row: 'food', missing: ['eat'] }, 7)).toBe(
      'No calories in the last 7 days',
    );
    expect(stepDetail(sleepless[1]!, 7)).toBe('Arriving from Apple Health');
    expect(stepDetail(sleepless[2]!, 7)).toBe('You have not chosen');
    expect(stepDetail(sleepless[3]!, 7)).toBe('Both saved');
    expect(stepDetail({ row: 'goal_and_weight', missing: ['goal', 'weight'] }, 7)).toBe(
      'No goal or weight yet',
    );
  });

  it('never claims Apple granted anything', () => {
    for (const step of sleepless) {
      expect(stepDetail(step, 7)).not.toMatch(/permission|allowed|refused|denied/i);
    }
  });
});
