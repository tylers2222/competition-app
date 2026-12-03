/**
 * Every line the four pre-game screens show, as pure functions.
 *
 * It follows `copy.ts` and keeps to the same two rules. No number that comes
 * from a setting is written here: targets, limits and dates arrive as
 * arguments read from `scoring_config`, `game_board` and `my_record`
 * (X-14, N-3). And missing data is words, never a 0 (X-15, N-2).
 *
 * The contract puts new text in a file the slice owns, so this sits beside
 * `copy.ts` rather than inside it.
 */
import {
  chartValueText,
  countText,
  dayWord,
  fullDay,
  ordinalText,
  shortDay,
  targetText,
  valueText,
  weekdayLong,
  weekdayShort,
} from './copy';
import type { MemberWins } from './finished-games';
import type { ItemFacts, Span } from './item-history';
import type { ItemKey, Target } from './scoring';

/** X-15: a figure that is not in yet is a dash, never a 0. */
const ABSENT = '—';

// ------------------------------------------------------------ the item screen

/** What the chart's right-hand label says when there is no target (N-5). */
export const NO_TARGET_YET = 'No target yet';

/** The switch above the chart. It opens on 7. */
export function spanLabel(span: Span): string {
  return `${span} days`;
}

/**
 * "Your target is 8 h a night." N-3: the target is the one the server holds
 * for this member and game, so it arrives as an argument.
 *
 * With no target the subtitle says only that. "Your target comes when the
 * game starts" would be a promise the app cannot keep: a member who joined
 * after `start_game()` ran gets no target for this game at all, and eat has
 * none until a weight is saved.
 */
export function targetSubtitle(
  item: ItemKey,
  target: Target | null,
  dayWordPlural: string,
): string {
  if (!target) return `${NO_TARGET_YET}.`;

  return `Your target is ${targetText(item, target)} a ${dayWord(dayWordPlural, 1)}.`;
}

/** The label on the dashed line: "Target 8 h". */
export function targetLineLabel(item: ItemKey, target: Target): string {
  return `Target ${targetText(item, target)}`;
}

export type Fact = { label: string; value: string };

/**
 * The figures under the chart.
 *
 * With a target: on target, the average, and the best day. With none: how
 * many days have data, and the average (N-5). Food has no best day (N-6), so
 * `facts.best` is already null for it and the row is simply not there.
 *
 * Every figure counts the days that have data, so a window with none has no
 * average, no "On target" and no best day to give. It keeps one row, the
 * count of days that have data, which is a count of days and not a count of
 * hours: the only honest 0 on the screen (X-15). The note under the chart
 * says why they are missing and what they will cost.
 */
export function itemFactRows(
  item: ItemKey,
  facts: ItemFacts,
  dayWordPlural: string,
): Fact[] {
  const rows: Fact[] = [];

  if (facts.withData === 0) {
    return [{ label: 'Days with data', value: `0 of ${facts.days}` }];
  }

  if (facts.onTarget === null) {
    rows.push({ label: 'Days with data', value: `${facts.withData} of ${facts.days}` });
  } else {
    rows.push({
      label: 'On target',
      value: `${facts.onTarget} of ${facts.withData} ${dayWord(dayWordPlural, facts.withData)}`,
    });
  }

  rows.push({
    label: 'Average',
    value: facts.average === null ? ABSENT : valueText(item, facts.average),
  });

  if (facts.best !== null && facts.best.value !== null) {
    rows.push({
      label: `Best ${dayWord(dayWordPlural, 1)}`,
      value: `${valueText(item, facts.best.value)}, ${shortDay(facts.best.local_date)}`,
    });
  }

  return rows;
}

/** The 30-day chart's axis: "4 Nov", with "Today" at the end. */
export function axisDay(localDate: string): string {
  return dayAndMonth(localDate);
}

export const TODAY_LABEL = 'Today';

/** "M" for Monday: seven of these share the width of a phone. */
export function weekdayInitial(localDate: string): string {
  return weekdayShort(localDate).slice(0, 1);
}

/** The label over the 30-day chart, and what its bars are. */
export const BY_WEEKDAY_LABEL = 'By day of the week';

export const AVERAGE_LABEL = 'Average';

/**
 * What the chart is counting: "Hours asleep", "Steps a day". The item's own
 * name is already the title, so the chart says the measure instead.
 */
export function chartHeading(item: ItemKey): string {
  switch (item) {
    case 'sleep':
      return 'Hours asleep';
    case 'walk':
      return 'Steps a day';
    case 'gym':
      return 'Minutes in the gym';
    case 'run':
      return 'Distance run';
    case 'eat':
      return 'Calories eaten';
    case 'rest':
    case 'side_project':
    case 'overtime':
      return 'A day';
  }
}

/**
 * A value under a bar. Seven of these share the width of a phone, so steps
 * go to "7.3k" and calories drop their unit, which the heading already
 * carries. `copy.ts` writes the rest.
 */
export function chartValue(item: ItemKey, value: number | null): string {
  if (value === null) return ABSENT;

  if (item === 'walk') {
    return value >= 1000 ? `${Math.round(value / 100) / 10}k` : countText(value);
  }

  if (item === 'eat') return countText(value);

  return chartValueText(item, value);
}

/**
 * The note under the item screen.
 *
 * It says where the numbers come from, that they are the member's alone, and
 * when they start to count. `firstDay` is the game's first day, or null with
 * no game: nothing is counting then, so nothing is said about it.
 */
export function itemNote(firstDay: string | null): string {
  const scores = firstDay === null ? '' : ` Nothing before ${weekdayLong(firstDay)} scores.`;

  return `From Apple Health. Only you see this.${scores}`;
}

/**
 * What a grey tick means, and what it will cost.
 *
 * N-2: the app cannot tell a refused read from an empty one, so this never
 * says that access was refused, and it never says that a dash is not a miss.
 * It says what the day is worth once the game starts, which is the one thing
 * the member can act on.
 */
export function emptyDayNote(item: ItemKey): string {
  return `A grey tick is a day with no data. ${sharingSentence(item)} Once the game starts, a day like this takes points off.`;
}

/**
 * How to get this item's days into Apple Health, per item.
 *
 * Sleep and steps come from the phone or a watch, the workouts from whatever
 * records them, and food from a separate app, so the four sentences differ.
 */
function sharingSentence(item: ItemKey): string {
  switch (item) {
    case 'sleep':
      return 'Sleep comes from your phone or your watch, through Apple Health. Health shares only the days and types you allow, which you can change in the Health app under Sharing.';
    case 'walk':
    case 'gym':
    case 'run':
      return 'These days come from Apple Health. It shares only the days and types you allow, which you can change in the Health app under Sharing.';
    case 'eat':
      return 'Calories come from a food app that writes to Apple Health. Connect one, and let Health share it with this app under Sharing.';
    case 'rest':
    case 'side_project':
    case 'overtime':
      // Not on this screen: these are logged, not read from Health.
      return 'This one is logged, not read from Apple Health.';
  }
}

// ---------------------------------------------------------- the record screen

export const RECORD_TITLE = 'Your record';

/**
 * "4 games with Northside.", and with no finished game the next one, which
 * is what the member is waiting for.
 */
export function recordSubtitle(crewName: string, games: number, firstDay: string | null): string {
  if (games > 0) return `${games} ${games === 1 ? 'game' : 'games'} with ${crewName}.`;

  return firstDay === null ? 'No finished games yet.' : `It starts ${weekdayLong(firstDay)}.`;
}

export const RECORD_FIGURES = {
  wins: 'Games won',
  total: 'Total points',
  perDay: 'Points a day',
} as const;

/**
 * A points figure. R-1: the total is the sum of the frozen final points, so
 * it is a dash until a game is frozen and never a 0 (X-15).
 *
 * A total can be below zero, because a miss takes points off (R-2), and the
 * minus is the one `copy.ts` writes.
 */
export function pointsFigure(points: number | null): string {
  if (points === null) return ABSENT;

  return points < 0 ? `−${countText(-points)}` : countText(points);
}

/** "Points a day" to one decimal, which is the only place a fraction shows. */
export function perDayFigure(points: number | null): string {
  if (points === null) return ABSENT;

  const rounded = Math.round(Math.abs(points) * 10) / 10;

  return points < 0 ? `−${rounded}` : `${rounded}`;
}

export const POINTS_BY_DAY_LABEL = 'Points by day';

export const BY_ITEM_LABEL = 'Where your points come from';

/** Under a game's group of bars: "1st, 1 Sep", "No result, 2 Nov". */
export function gameCaption(place: number | null, firstDay: string): string {
  const where = place === null ? 'No result' : ordinalText(place);

  return `${where}, ${dayAndMonth(firstDay)}`;
}

/** The row under the two charts: "Mon 7 Sep", "+61". */
export function bestDayRow(day: { local_date: string; points: number } | null): Fact {
  return {
    label: 'Best day',
    value: day === null ? ABSENT : `${shortDay(day.local_date)}, ${signed(day.points)}`,
  };
}

/** One item's row of the share list: "Sleep", "+450". */
export function sharePoints(points: number): string {
  return signed(points);
}

/** The note under the empty record (11). */
export function recordEmptyNote(firstDay: string | null): string {
  if (firstDay === null) {
    return 'Your points land here each day, once a game starts. Your wins and places stay after each game ends.';
  }

  return `Your points land here each day from ${weekdayLong(firstDay)}. Your wins and places stay after each game ends.`;
}

export const PAST_GAMES_ROW = 'Past games';

export const HOW_POINTS_WORK_ROW = 'How points work';

export const FIRST_GAME_ROW = 'First game';

/** The empty chart box (11). */
export const NO_GAMES_YET = 'No games yet';

/**
 * Check 22: with no past games the screen says so, and names the first game
 * when there is one. "Northside, Mon 7 Dec."
 */
export function firstGameValue(crewName: string, firstDay: string | null): string {
  return firstDay === null ? 'Not set yet' : `${crewName}, ${shortDay(firstDay)}`;
}

// -------------------------------------------------- how points work (static)

export type RuleRow = { line: string; says: string };

/**
 * The spec's own table (section 5, "How points work"), in its order.
 *
 * No point value and no multiplier size: they are still samples, and the
 * screen states the rule only. During a game `/multipliers` reads the real
 * steps from the settings.
 */
export const HOW_POINTS_WORK_TITLE = 'How points work';

export type RuleGroup = { label: string; rules: readonly RuleRow[] };

export const POINT_RULE_GROUPS: readonly RuleGroup[] = [
  {
    label: 'Each day, each item',
    rules: [
      { line: 'On your target', says: 'Full points' },
      { line: 'Close to it', says: 'Part of the points' },
      { line: 'A miss', says: 'Points off' },
      { line: 'No data in time', says: 'Points off' },
    ],
  },
  {
    label: 'Days in a row',
    rules: [
      { line: 'Days in a row on target', says: "Multiply that item's points" },
      { line: 'A day off', says: 'Back to ×1' },
    ],
  },
  {
    label: 'What you log yourself',
    rules: [
      { line: 'A task you log', says: 'Points, with proof' },
      { line: 'A challenge', says: 'The crew votes' },
    ],
  },
];

/** The spec's table in one list, in its order. */
export const POINT_RULES: readonly RuleRow[] = POINT_RULE_GROUPS.flatMap(group => [
  ...group.rules,
]);

/** The note under the table, word for word from the spec. */
export const POINT_RULES_NOTE =
  'Your crew sees your points. Your numbers stay yours, unless you show them or a day is challenged.';

/** "Counting starts Monday 7 Dec." Omitted with no game, which counts nothing. */
export function countingStarts(firstDay: string | null): string | undefined {
  return firstDay === null ? undefined : `Counting starts ${fullDay(firstDay)}.`;
}

// ------------------------------------------------------------ the crew screen

/** "4 are in for Monday 7 Dec." and "4 members." with no game. */
export function crewSubtitle(members: number, firstDay: string | null): string {
  if (firstDay === null) {
    return `${members} ${members === 1 ? 'member' : 'members'}.`;
  }

  return `${members} ${members === 1 ? 'is' : 'are'} in for ${fullDay(firstDay)}.`;
}

/**
 * C-2: the label says which games the wins are counted from, so a member who
 * joined last month does not read "No wins yet" about a game they never saw.
 */
export const WINS_LABEL = 'Wins in the games you played';

export const MEMBERS_LABEL = 'In this crew';

/** "Won the last game", "Won on 17 Oct", "No wins yet". */
export function winsLine(wins: MemberWins): string {
  if (wins.wonLastGame) return 'Won the last game';

  if (wins.lastWinDay !== null) return `Won on ${dayAndMonth(wins.lastWinDay)}`;

  return 'No wins yet';
}

export function winsValue(wins: MemberWins): string {
  return `${wins.wins}`;
}

/**
 * C-2 in words: the wins above are counted from the games the viewer played,
 * so nobody reads "No wins yet" about a game they never saw. C-1 follows: the
 * crew sees points and wins, and no number of anyone's own.
 */
export function crewNote(games: number): string {
  const counted =
    games === 1
      ? 'Wins are counted from the 1 game you played with this crew.'
      : `Wins are counted from the ${games} games you played with this crew.`;

  return `${counted} ${CREW_NOTE_NO_GAMES}`;
}

/**
 * The same, with no past games to count from (C-2 hides the wins).
 *
 * The second sentence is the spec's own (section 5). "Nobody sees your
 * numbers" would be false: a challenged day shows the crew that day's number
 * until the challenge closes, and a data request shows them what the owner
 * agreed to.
 */
export const CREW_NOTE_NO_GAMES =
  'Your crew sees your points and your wins. Your numbers stay yours, unless you show them or a day is challenged.';

export const POT_ROW = 'The pot';

// ------------------------------------------------------------------- shared

/** "+61", "−2", as `copy.ts` writes points. */
function signed(points: number): string {
  return points < 0 ? `−${countText(-points)}` : `+${countText(points)}`;
}

/**
 * "1 Sep". `copy.ts` keeps its own `dayAndMonth` private and is not this
 * slice's to edit, so this is the one here. It reads the date at noon UTC,
 * as every other date in the app does: a local date names a day, and reading
 * it in the phone's zone would slide it for anyone east or west of here.
 */
function dayAndMonth(localDate: string): string {
  const parts = DAY_AND_MONTH.formatToParts(new Date(`${localDate}T12:00:00Z`));

  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(part => part.type === type)?.value.replace('.', '') ?? '';

  return `${value('day')} ${value('month')}`;
}

/** Built once: a formatter is expensive, and this one never varies. */
const DAY_AND_MONTH = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
