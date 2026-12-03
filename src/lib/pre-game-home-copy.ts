/**
 * Every line Home and Get ready show before a game starts, as pure
 * functions.
 *
 * The same two rules as `copy.ts`. No number that comes from a setting is
 * written here: a target, a buy-in and a deadline all arrive as arguments
 * (X-14, SC-12). Missing data is words, never a 0 (X-15, N-2).
 *
 * The clock is an argument too, as "today" read in the game's zone, so a
 * case states the day it reads at rather than depending on the machine's.
 *
 * The first release does not coach, so no line here tells anyone what to do
 * about a number.
 */
import { countText, dayWord, fullDay, valueOfTarget, valueText, weekdayLong, weekdayShort } from './copy';
import type { GetReadyStep } from './get-ready-checks';
import type { HealthItem } from './health-history';
import { WINDOW_DAYS } from './pre-game-days';
import type { ItemWeek } from './pre-game-days';
import type { PastGames, Target } from './scoring';

/**
 * What the five Health items are called when there is no game to ask.
 *
 * An item's name belongs to the game's scoring version and is read from
 * `scoring_config` whenever there is one. With no game there is no version
 * and no config, and a row still has to be labelled, so these five stand in.
 * They are version 1's seeded names.
 */
const ITEM_NAMES: Record<HealthItem, string> = {
  sleep: 'Sleep',
  walk: 'Walk',
  gym: 'Gym',
  run: 'Run',
  eat: 'Eat',
};

export function itemName(item: HealthItem, fromConfig: string | null): string {
  return fromConfig ?? ITEM_NAMES[item];
}

// ------------------------------------------------------------ the countdown

/**
 * Whole days from today to the first day, counted between the two calendar
 * dates and not from the hours between them. Both are 'YYYY-MM-DD' read in
 * the game's zone, so a clock change inside the span cannot move the count.
 */
export function daysToGo(firstDay: string, today: string): number {
  return Math.round((dayAt(firstDay) - dayAt(today)) / DAY_MS);
}

const DAY_MS = 86_400_000;

function dayAt(localDate: string): number {
  return Date.parse(`${localDate}T00:00:00Z`);
}

/** "4 days to go", "Tomorrow", "Starts today", and "No game yet" (check 4). */
export function homeTitle(firstDay: string | null, today: string): string {
  if (firstDay === null) return 'No game yet';

  const left = daysToGo(firstDay, today);

  if (left <= 0) return 'Starts today';

  if (left === 1) return 'Tomorrow';

  return `${left} days to go`;
}

/**
 * "Hamstring Club starts Monday 7 Dec." With no game there are no dates, and
 * nobody is named as the one who sets them (check 11).
 */
export function homeSubtitle(crewName: string, firstDay: string | null): string {
  return firstDay === null ? 'No dates yet.' : `${crewName} starts ${fullDay(firstDay)}.`;
}

// -------------------------------------------------------------- the crew row

/** "4 are in" before a game, "4 in Hamstring Club" with none. */
export function crewLine(members: number, crewName: string, hasGame: boolean): string {
  if (!hasGame) return `${countText(members)} in ${crewName}`;

  return members === 1 ? '1 is in' : `${countText(members)} are in`;
}

// ------------------------------------------------------------- an item's row

/**
 * The line under an item's name.
 *
 * With a target it is the latest day against that target, and names the day
 * when that is not today. With none it says what the number on the right is
 * (`itemValue`, N-5). A read that found nothing says so, never a 0 (N-2).
 */
export function itemDetail(
  item: HealthItem,
  week: ItemWeek,
  target: Target | null,
  today: string,
): string {
  if (week.latest === null || week.average === null) {
    return item === 'eat' ? 'No food app is sending data' : 'Nothing in Health yet';
  }

  if (target) {
    const line = valueOfTarget(item, week.latest.value, target);

    return week.latest.local_date === today
      ? line
      : `${line}, ${weekdayShort(week.latest.local_date)}`;
  }

  if (item === 'gym' || item === 'run') return `Last ${countText(week.days)} days`;

  const unit = item === 'sleep' ? 'night' : 'day';

  return week.withData === week.days
    ? `Average ${unit}`
    : `Average of ${countText(week.withData)} ${dayWord(`${unit}s`, week.withData)}`;
}

/**
 * The plain number on the right of a row with no target. Gym and Run are not
 * daily, so they show the days trained and the distance run, not an average.
 */
export function itemValue(item: HealthItem, week: ItemWeek): string | null {
  if (week.average === null) return null;

  if (item === 'gym') return `${countText(week.withData)} ${dayWord('days', week.withData)}`;

  return valueText(item, item === 'run' ? week.average * week.withData : week.average);
}

/** The label over the item rows, and the words on its right. */
export const OWN_DAYS_LABEL = `Your last ${WINDOW_DAYS} days, not scored`;

export const OWN_DAYS_PRIVACY = 'Only you see this';

export const READING_HEALTH = 'Reading Apple Health';

export const HEALTH_FAILED = 'Could not read Apple Health';

// ------------------------------------------------------------ the two rows

/**
 * "1 win in 4 games", on the row named "Your record": the member's own wins
 * in the games they played. With none, the first game's day.
 */
export function recordLine(past: PastGames | null, firstDay: string | null): string | null {
  if (past === null) return null;

  const games = past.games.length;

  if (games === 0) {
    return firstDay === null ? 'No games yet' : `Starts ${weekdayLong(firstDay)}`;
  }

  const wins = past.games.filter(game => game.my_outcome === 'winner').length;

  return `${countText(wins)} ${wins === 1 ? 'win' : 'wins'} in ${countText(games)} ${
    games === 1 ? 'game' : 'games'
  }`;
}

// -------------------------------------------------------------- Get ready

/** How many of the steps are not done. */
export function thingsLeft(steps: GetReadyStep[]): number {
  return steps.filter(step => step.missing.length > 0).length;
}

/** H-1: the button is never dead, and it always opens Get ready. */
export function getReadyButton(steps: GetReadyStep[] | null): string {
  if (steps === null) return 'Get ready';

  const left = thingsLeft(steps);

  if (left === 0) return 'All set. See the list';

  return `Get ready: ${left} ${left === 1 ? 'thing' : 'things'} left`;
}

/** "2 of 4 done. 2 left before Monday." */
export function getReadySubtitle(steps: GetReadyStep[], firstDay: string | null): string {
  const left = thingsLeft(steps);
  const done = `${steps.length - left} of ${steps.length} done.`;

  if (left === 0 || firstDay === null) return done;

  return `${done} ${left} left before ${weekdayLong(firstDay)}.`;
}

const STEP_TITLES: Record<GetReadyStep['row'], string> = {
  sleep_and_steps: 'Sleep and steps',
  food: 'Food',
  pot: 'The pot',
  goal_and_weight: 'Goal and weight',
};

export function stepTitle(step: GetReadyStep): string {
  return STEP_TITLES[step.row];
}

/** What the member taps to fix a step. */
export function stepAction(step: GetReadyStep): string {
  return step.row === 'pot' ? 'Choose' : step.row === 'goal_and_weight' ? 'Set' : 'Fix';
}

type Missing = 'sleep' | 'walk' | 'eat' | 'goal' | 'weight';

const MISSING_WORDS: Record<Missing, string> = {
  sleep: 'sleep',
  walk: 'steps',
  eat: 'calories',
  goal: 'goal',
  weight: 'weight',
};

/**
 * The line under a step. A step that is not done names what is missing, so
 * a row with steps but no sleep says sleep (check 16).
 *
 * Nothing here claims Apple granted anything. The app cannot tell a refusal
 * from an empty week, so a row that has data says data is arriving and a row
 * that has none says only that (N-2, G-2).
 */
export function stepDetail(step: GetReadyStep, days: number): string {
  switch (step.row) {
    case 'pot':
      return step.missing.length === 0 ? 'Chosen' : 'You have not chosen';
    case 'goal_and_weight':
      return step.missing.length === 0 ? 'Both saved' : `No ${missingWords(step.missing)} yet`;
    default:
      return step.missing.length === 0
        ? 'Arriving from Apple Health'
        : `No ${missingWords(step.missing)} in the last ${days} ${dayWord('days', days)}`;
  }
}

function missingWords(missing: readonly Missing[]): string {
  const words = missing.map(one => MISSING_WORDS[one]);

  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;
}

/** G-3: what a day with no food data will cost, once the game counts. */
export const GET_READY_NOTE =
  'Once the game starts, a day with no food data takes points off.';

export const GET_READY_CHECKING = 'Checking what you have.';
