/**
 * Every line of text the home screens show, as pure functions.
 *
 * Two rules shape this file.
 *
 * X-14 and SC-12: no number that comes from a setting is written here. Steps,
 * deadlines, penalties, targets and maxima arrive as arguments read from
 * `scoring_config`, so changing a setting in a test project changes the words
 * with no code change (SC-11).
 *
 * X-15: missing data is words, never a 0. There is no path through this file
 * that turns an absent value into "0".
 *
 * The clock and the time zone are arguments, as in `display.ts`, so a test
 * states the moment it reads at rather than depending on the machine's.
 */
import {
  type ChallengeOutcome,
  type ChallengeStage,
  type ChallengeSteps,
  type DayItem,
  type GameBoard,
  type ItemKey,
  type ItemStatus,
  type MemberDayItem,
  type MultiplierRow,
  type MultiplierStep,
  type NextStep,
  type Outcome,
  type RequestAnswer,
  type RequestPeriod,
  type ScoringConfig,
  type ScoringItem,
  type Target,
  type WaitingRow,
  itemsInBucket,
} from './scoring';

// ------------------------------------------------------------- the numbers

const GROUPED = new Intl.NumberFormat('en-GB');

/** "6,400". */
export function countText(value: number): string {
  return GROUPED.format(Math.round(value));
}

/**
 * "8 h 10", "8 h", "45 min". The frame writes hours and minutes apart, with
 * no colon, and drops the minutes when there are none.
 */
export function durationText(minutes: number): string {
  const whole = Math.round(minutes);

  if (whole < 60) return `${whole} min`;

  const hours = Math.floor(whole / 60);
  const rest = whole % 60;

  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`;
}

/** "5.2 km", "5 km". Under a kilometre stays in metres. */
export function distanceText(metres: number): string {
  if (metres < 1000) return `${countText(metres)} m`;

  const km = Math.round(metres / 100) / 10;

  return `${km} km`;
}

/** "2,100 kcal". */
export function energyText(kcal: number): string {
  return `${countText(kcal)} kcal`;
}

/**
 * How each item's value reads. One table rather than a branch in every
 * caller: adding an item means adding a row here.
 */
type Measure = 'duration' | 'count' | 'distance' | 'energy';

const MEASURED_IN: Record<ItemKey, Measure> = {
  sleep: 'duration',
  walk: 'count',
  gym: 'duration',
  run: 'distance',
  eat: 'energy',
  rest: 'duration',
  side_project: 'count',
  overtime: 'count',
};

/**
 * The same value as a chart writes it. The frame's day chart puts "7:40"
 * under a bar where a row says "7 h 40": a column of clock times reads as
 * one column, and the unit is already in the target line above it (J1.3,
 * J5.2). Under an hour there is nothing to put a colon between, so it stays
 * "45 min".
 */
export function chartValueText(item: ItemKey, value: number): string {
  if (MEASURED_IN[item] !== 'duration') return valueText(item, value);

  const whole = Math.round(value);

  if (whole < 60) return `${whole} min`;

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** The owner's own value, in the unit the contract sends (section 5.2). */
export function valueText(item: ItemKey, value: number): string {
  switch (MEASURED_IN[item]) {
    case 'duration':
      return durationText(value);
    case 'count':
      return countText(value);
    case 'distance':
      return distanceText(value);
    case 'energy':
      return energyText(value);
  }
}

/**
 * The target, as the target line shows it. Walk drops its unit, as the frame
 * does ("6,400 of 9,000"); eat's band keeps one, because two bare numbers
 * either side of "to" would not say what they are.
 */
export function targetText(item: ItemKey, target: Target): string {
  if (target.target_max === null) {
    return item === 'walk' ? countText(target.target) : valueText(item, target.target);
  }

  return `${countText(target.target)} to ${valueText(item, target.target_max)}`;
}

/** "8 h 10 of 8 h", "6,400 of 9,000". */
export function valueOfTarget(item: ItemKey, value: number, target: Target | null): string {
  const shown = item === 'walk' ? countText(value) : valueText(item, value);

  return target ? `${shown} of ${targetText(item, target)}` : shown;
}

/** "8 h or more, ...", "2,200 to 2,600 kcal". */
export function targetPhrase(item: ItemKey, target: Target): string {
  return target.target_max === null
    ? `${targetText(item, target)} or more`
    : targetText(item, target);
}

/** X-15: "+13", "−2", and never a bare "0" for an absent value. */
export function pointsText(points: number): string {
  return points < 0 ? `−${Math.abs(points)}` : `+${points}`;
}

/** "2 points", "1 point". */
export function pointsWord(points: number): string {
  const whole = Math.abs(Math.round(points));

  return `${whole} ${whole === 1 ? 'point' : 'points'}`;
}

/** "×1.5". Trailing zeros go, so 1.50 and 2.0 read as the frame draws them. */
export function multiplierText(multiplier: number): string {
  return `×${Math.round(multiplier * 100) / 100}`;
}

/** "1st", "2nd", "3rd", "11th". */
export function ordinalText(place: number): string {
  const tens = place % 100;
  const ones = place % 10;

  const suffix =
    tens >= 11 && tens <= 13 ? 'th' : ones === 1 ? 'st' : ones === 2 ? 'nd' : ones === 3 ? 'rd' : 'th';

  return `${place}${suffix}`;
}

function capitalised(line: string): string {
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** "Tyler", "Tyler and Mateo", "Tyler, Mateo and Jonas". */
export function nameList(names: readonly string[]): string {
  if (names.length === 0) return '';

  if (names.length === 1) return names[0]!;

  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`;
}

// --------------------------------------------------------------- the days

/**
 * A local date is 'YYYY-MM-DD' and names a day, not a moment. Reading it at
 * noon UTC and formatting in UTC keeps it the same day everywhere; building
 * it from the phone's zone would slide it for anyone east or west of here.
 */
function dayFrom(localDate: string): Date {
  return new Date(`${localDate}T12:00:00Z`);
}

function partsOf(localDate: string, options: Intl.DateTimeFormatOptions): string[] {
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' })
    .formatToParts(dayFrom(localDate))
    .filter(part => part.type !== 'literal')
    .map(part => part.value.replace('.', ''));
}

/** "Wednesday". */
export function weekdayLong(localDate: string): string {
  return partsOf(localDate, { weekday: 'long' })[0] ?? '';
}

/** "Wed". */
export function weekdayShort(localDate: string): string {
  return partsOf(localDate, { weekday: 'short' })[0] ?? '';
}

/** "Wednesday 9 Dec". */
export function fullDay(localDate: string): string {
  const [weekday, day, month] = partsOf(localDate, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });

  return `${weekday} ${day} ${month}`;
}

/** "Wed 9 Dec". */
export function shortDay(localDate: string): string {
  const [weekday, day, month] = partsOf(localDate, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return `${weekday} ${day} ${month}`;
}

/** "Tue 1", the chart's x-axis label. */
export function dayAndNumber(localDate: string): string {
  const [weekday, day] = partsOf(localDate, { weekday: 'short', day: 'numeric' });

  return `${weekday} ${day}`;
}

/** The 'YYYY-MM-DD' a moment falls on, in a given zone. */
export function localDateOf(at: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).format(at);
}

type ClockReading = { hour: number; minute: number };

function hourMinuteOf(at: Date, timeZone?: string): ClockReading {
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).formatToParts(at);

  const read = (type: 'hour' | 'minute') =>
    Number(parts.find(part => part.type === type)?.value ?? '0');

  // en-GB writes midnight as 24, which is the same instant as hour 0.
  return { hour: read('hour') % 24, minute: read('minute') };
}

function daysBetween(from: string, to: string): number {
  return Math.round((dayFrom(to).getTime() - dayFrom(from).getTime()) / 86_400_000);
}

/** "noon", "midnight", "9 am", "5.30 pm". */
export function clockWords(at: Date, timeZone?: string): string {
  const { hour, minute } = hourMinuteOf(at, timeZone);

  if (minute === 0 && hour === 12) return 'noon';

  if (minute === 0 && hour === 0) return 'midnight';

  const suffix = hour < 12 ? 'am' : 'pm';
  const shown = hour % 12 === 0 ? 12 : hour % 12;

  return minute === 0
    ? `${shown} ${suffix}`
    : `${shown}.${String(minute).padStart(2, '0')} ${suffix}`;
}

/**
 * "noon tomorrow", "noon Thursday", "8 pm today". D-3 and I-5 put the
 * deadline in the words, and the deadline is a setting.
 */
export function deadlineWords(deadlineAt: string, now: Date, timeZone?: string): string {
  const at = new Date(deadlineAt);
  const gap = daysBetween(localDateOf(now, timeZone), localDateOf(at, timeZone));
  const day = gap === 0 ? 'today' : gap === 1 ? 'tomorrow' : weekdayLong(localDateOf(at, timeZone));

  return `${clockWords(at, timeZone)} ${day}`;
}

/**
 * "20 min ago", "this morning", "yesterday", "Monday". Home's "Latest" and
 * the workout rows say when, never the number (H-5).
 */
export function whenWords(at: string, now: Date, timeZone?: string): string {
  const moment = new Date(at);
  const minutes = Math.floor((now.getTime() - moment.getTime()) / 60_000);

  if (minutes < 1) return 'just now';

  if (minutes < 60) return `${minutes} min ago`;

  const gap = daysBetween(localDateOf(moment, timeZone), localDateOf(now, timeZone));

  if (gap === 0) {
    const { hour } = hourMinuteOf(moment, timeZone);

    if (hour < 12) return 'this morning';

    return hour < 18 ? 'this afternoon' : 'this evening';
  }

  if (gap === 1) return 'yesterday';

  return weekdayLong(localDateOf(moment, timeZone));
}

// ------------------------------------------------------- words per item

/**
 * How many days, in the item's own word.
 *
 * `plural` is `scoring_items.day_word` ('days' for most items, 'nights' for
 * sleep), and one of them drops the s, which is what the database's own
 * `in_a_row_words` does. The app does not decide which items count nights.
 */
export function dayWord(plural: string, count: number): string {
  return count === 1 ? plural.replace(/s$/, '') : plural;
}

/** "4 nights in a row", "3 days in a row". */
export function streakLine(plural: string, days: number): string {
  return `${days} ${dayWord(plural, days)} in a row`;
}

/**
 * What a member has to do today to keep a streak alive (D-5, M-2).
 *
 * Two forms, because the frame draws two. On Your day the row has no count
 * in front of it, so the sentence carries "to keep it". On Multipliers the
 * count is already there ("3 days."), so the sentence is the instruction
 * alone. One table rather than two, so they cannot drift.
 */
type Keep = { onDay: string; onList: string };

function keepWords(item: ItemKey, target: Target | null): Keep {
  const goal = target ? targetText(item, target) : null;

  switch (item) {
    case 'sleep':
      // Not "tonight": a night belongs to the morning it ends on, so the
      // sleep that keeps today's streak is the one already behind them and
      // tonight's counts for tomorrow.
      return goal
        ? { onDay: `Last night needs ${goal}`, onList: `Last night needs ${goal}.` }
        : {
            onDay: 'Last night needs to be on target',
            onList: 'Last night needs to be on target.',
          };
    case 'walk':
      return goal
        ? { onDay: `Reach ${goal} today to keep it`, onList: `Reach ${goal} today.` }
        : { onDay: 'Reach your target today to keep it', onList: 'Reach your target today.' };
    case 'gym':
    case 'run':
      return { onDay: 'Go today to keep it', onList: 'Go today to keep it.' };
    case 'eat':
      return goal
        ? { onDay: `Stay inside ${goal} today to keep it`, onList: `Stay inside ${goal} today.` }
        : { onDay: 'Stay inside your band today to keep it', onList: 'Stay inside your band today.' };
    case 'rest':
      return { onDay: 'Log it today to keep it', onList: 'Log it today.' };
    case 'side_project':
    case 'overtime':
      return { onDay: 'Log one today to keep it', onList: 'Log one today.' };
  }
}

/** D-5's warning, for a row that has no count in front of it. */
export function keepWarning(item: ItemKey, target: Target | null): string {
  return keepWords(item, target).onDay;
}

/** What counts as missing it, for the "goes back to ×1" half of I-3. */
function missPhrase(item: ItemKey, target: Target | null): string {
  if (item === 'side_project' || item === 'overtime') return 'without one';

  if (!target) return 'off target';

  return target.target_max === null
    ? `under ${targetText(item, target)}`
    : `outside ${targetText(item, target)}`;
}

/** The noun the owner's own numbers go by, for the privacy footnote. */
const PRIVATE_NOUN: Record<ItemKey, string> = {
  sleep: 'hours',
  walk: 'steps',
  gym: 'minutes',
  run: 'distance',
  eat: 'calories',
  rest: 'minutes',
  side_project: 'words',
  overtime: 'words',
};

/** Where sleep, walk and eat come from, for the "no data" line. */
const SOURCE_WORDS: Partial<Record<ItemKey, string>> = {
  sleep: 'from Health',
  walk: 'from Health',
  eat: 'from your food app',
};

/** "No data from your food app" (D-1, X-15). */
export function noDataSubtitle(item: ItemKey): string {
  const source = SOURCE_WORDS[item];

  return source ? `No data ${source}` : 'No data';
}

/** What the "Fix" alert asks for, per item (D-3). */
type FixSubject = { what: string; when: string; next: string };

const FIX_SUBJECT: Partial<Record<ItemKey, FixSubject>> = {
  sleep: { what: 'sleep', when: 'last night', next: 'Open Health to check it, then try again.' },
  walk: { what: 'steps', when: 'today', next: 'Open Health to check them, then try again.' },
  eat: { what: 'food', when: 'today', next: 'Log it in your food app, then try again.' },
};

/** The two halves of an iOS alert. */
export type AlertWords = { title: string; body: string };

/**
 * D-3: "Still no food in Apple Health for today. Log it in your food app,
 * then try again. If it's not in by noon tomorrow, you lose 2 points and the
 * multiplier ends." The time and the points come from the settings.
 */
export function fixAlert(
  item: ItemKey,
  deadlineAt: string,
  missPenalty: number,
  now: Date,
  timeZone?: string,
): AlertWords {
  const subject = FIX_SUBJECT[item] ?? {
    what: 'data',
    when: 'today',
    next: 'Open Health to check it, then try again.',
  };

  return {
    title: `Still no ${subject.what} in Apple Health for ${subject.when}.`,
    body:
      `${subject.next} If it's not in by ${deadlineWords(deadlineAt, now, timeZone)}, ` +
      `you lose ${pointsWord(missPenalty)} and the multiplier ends.`,
  };
}

// ------------------------------------------------------------------ Home

/**
 * H-1: "You're 3rd, 17 behind Tyler." The gap is to the member one place
 * away, not to the leader: 371 against Tyler's 388 is the 17 the frame draws.
 */
export function standingLine(board: GameBoard): string | null {
  if (!board.game) return 'No game set yet.';

  if (board.game.state === 'upcoming') return `The game starts ${shortDay(board.game.first_day)}.`;

  const me = board.players.find(player => player.user_id === board.me);

  if (!me) return null;

  const place = ordinalText(me.place);

  if (me.joint) {
    const others = board.players.filter(
      player => player.user_id !== me.user_id && player.place === me.place,
    );

    if (others.length > 0) {
      return `You're joint ${place} with ${nameList(others.map(nameOf))}.`;
    }
  }

  // The list is sorted by place, so the member one place ahead is the last
  // one above me, and the one behind is the first one below.
  const ahead = board.players.filter(player => player.place < me.place).at(-1);

  if (ahead) return `You're ${place}, ${ahead.total - me.total} behind ${nameOf(ahead)}.`;

  const behind = board.players.find(player => player.place > me.place);

  if (behind) return `You're ${place}, ${me.total - behind.total} ahead of ${nameOf(behind)}.`;

  return `You're ${place}.`;
}

function nameOf(player: { first_name: string | null }): string {
  return player.first_name?.trim() || 'them';
}

/** "Priya 412", "You 371": the label on the end of a line in the chart. */
export function chartLabel(name: string, total: number): string {
  return `${name} ${countText(total)}`;
}

/** "Ends Sun 13", the right end of the chart's axis, as the frame writes it. */
export function endsLabel(lastDay: string): string {
  return `Ends ${dayAndNumber(lastDay)}`;
}

/** "Gym, 20 min ago" and, with nothing scored yet, "No points yet". */
export function latestLine(
  latest: { item_name: string; at: string | null } | null,
  now: Date,
  timeZone?: string,
): string {
  if (!latest) return 'No points yet';

  return latest.at ? `${latest.item_name}, ${whenWords(latest.at, now, timeZone)}` : latest.item_name;
}

// -------------------------------------------------------------- Your day

/** "Wednesday 9 Dec. 4 days left." */
export function dayLine(localDate: string, daysLeft: number): string {
  const left =
    daysLeft <= 0 ? 'Last day.' : daysLeft === 1 ? '1 day left.' : `${daysLeft} days left.`;

  return `${fullDay(localDate)}. ${left}`;
}

/** D-2: "+29 so far", today's non-negotiable total. */
export function todayTotalLabel(total: number): string {
  return `${pointsText(total)} so far`;
}

/** The subtitle under an item on Your day, in the order D-1 and D-5 give. */
export function ownSubtitle(
  row: DayItem,
  item: ScoringItem,
  now: Date,
  timeZone?: string,
): string {
  if (row.status === 'no_data' || row.status === 'no_data_penalised') {
    return noDataSubtitle(row.item);
  }

  const target = targetFrom(row);

  // D-5: "With some progress today, the subtitle shows the progress." The
  // server clears `keep_warning` once something is in, and this reads the
  // value first anyway, so the two can never both show.
  if (row.value !== null) {
    // A workout says when it happened rather than measuring itself against a
    // target the frame does not draw ("5.2 km this morning"). Which items
    // those are is `scoring_items.shows_time`, not a pair of keys here.
    if (item.shows_time && row.at) {
      return `${valueText(row.item, row.value)} ${whenWords(row.at, now, timeZone)}`;
    }

    return valueOfTarget(row.item, row.value, target);
  }

  // The warning replaces the subtitle exactly when a streak is held and
  // nothing is in for today yet.
  if (row.keep_warning) return keepWords(row.item, target).onDay;

  // An item the person logs says what it is for rather than that it is
  // empty, because "Nothing yet today" would not tell them what to log.
  if (item.measured_by === 'person') {
    return row.item === 'rest' ? 'Time with no screens' : 'Not logged yet';
  }

  return 'Nothing yet today';
}

function targetFrom(row: { target: number | null; target_max: number | null }): Target | null {
  return row.target === null ? null : { target: row.target, target_max: row.target_max };
}

/**
 * D-4: the chip shows the multiplier today's points use, or failing that the
 * one the streak holds. `null` is "no chip", which is every item below the
 * first step, because the contract sends null there.
 */
export function chipFor(row: {
  multiplier_applied: number | null;
  multiplier_held: number | null;
}): { multiplier: number; applied: boolean } | null {
  if (row.multiplier_applied !== null) {
    return { multiplier: row.multiplier_applied, applied: true };
  }

  if (row.multiplier_held !== null) {
    return { multiplier: row.multiplier_held, applied: false };
  }

  return null;
}

/** "Side project, overtime", under "Did something else?". */
export function niceToHaveNames(config: ScoringConfig): string {
  const names = itemsInBucket(config, 'nice_to_have').map(item => item.name);

  return names.map((name, index) => (index === 0 ? name : name.toLowerCase())).join(', ');
}

// ------------------------------------------------------------ Item detail

/** "Sleep" or "Sleep, ×1.5". */
export function detailTitle(name: string, multiplier: number | null): string {
  return multiplier === null ? name : `${name}, ${multiplierText(multiplier)}`;
}

/**
 * The line under the title: the streak when there is one, the last value
 * against the target when there is not, and what is at stake when a day has
 * no data yet (I-5).
 */
export function detailSubtitle(
  args: {
    item: ItemKey;
    /** `scoring_items.day_word`, so a streak reads in the item's own word. */
    dayWord: string;
    status: ItemStatus;
    streak: number;
    value: number | null;
    target: Target | null;
    deadlineAt: string;
    missPenalty: number;
    isToday: boolean;
  },
  now: Date,
  timeZone?: string,
): string {
  const { item, target } = args;

  if (args.status === 'no_data') {
    const source = SOURCE_WORDS[item] ?? 'from Health';

    return (
      `No data ${source} yet. If it's not in by ${deadlineWords(args.deadlineAt, now, timeZone)}, ` +
      `you lose ${pointsWord(args.missPenalty)} and the multiplier ends.`
    );
  }

  if (args.status === 'no_data_penalised') {
    return `No data by ${deadlineWords(args.deadlineAt, now, timeZone)}.`;
  }

  if (args.streak > 0) {
    // A nice-to-have has no target, so the streak is the whole line.
    return target
      ? `${targetPhrase(item, target)}, ${streakLine(args.dayWord, args.streak)}.`
      : `${capitalised(streakLine(args.dayWord, args.streak))}.`;
  }

  if (args.value === null) return 'Nothing yet.';

  const when = item === 'sleep' ? 'Last night' : args.isToday ? 'Today' : 'This day';

  return target
    ? `${when}: ${valueText(item, args.value)} of your ${targetText(item, target)} target.`
    : `${when}: ${valueText(item, args.value)}.`;
}

/** "Why +13". */
export function whyLabel(total: number): string {
  return `Why ${pointsText(total)}`;
}

/**
 * The trailing value of a "Why" row. The frame writes the base as a bare
 * number, the consistency row as the multiplier it applied, and the other two
 * as signed points.
 */
export function entryValue(
  factor: 'base' | 'consistency' | 'baseline' | 'miss_penalty',
  points: number,
  multiplier: number | null,
): string {
  if (factor === 'base') return String(points);

  if (factor === 'consistency' && multiplier !== null) return multiplierText(multiplier);

  return pointsText(points);
}

/** The bold last row of "Why": "Last night", "Today so far", "Saturday". */
export function totalRowLabel(
  item: ItemKey,
  status: ItemStatus,
  localDate: string,
  today: string,
): string {
  if (status === 'so_far') return 'Today so far';

  if (localDate === today) return item === 'sleep' ? 'Last night' : 'Today';

  return weekdayLong(localDate);
}

/**
 * I-3: "3 more nights on target makes it ×2. One night under 8 h and it goes
 * back to ×1." Both numbers are settings, and there is no line at the top
 * step, where the contract sends `next_step: null`.
 */
export function nextStepFootnote(
  item: ItemKey,
  dayWordPlural: string,
  nextStep: NextStep | null,
  target: Target | null,
  /** What the item carries today. Null is ×1, as everywhere in the contract. */
  multiplier: number | null,
): string | null {
  if (!nextStep) return null;

  const togo = nextStep.days_to_go;
  const makes = `${togo} more ${dayWord(dayWordPlural, togo)} on target makes it ${multiplierText(nextStep.multiplier)}.`;

  // Nothing to go back to at ×1: there is no multiplier to lose yet.
  if (multiplier === null) return makes;

  return `${makes} One ${dayWord(dayWordPlural, 1)} ${missPhrase(item, target)} and it goes back to ×1.`;
}

/**
 * "Only you see your hours. Your crew sees +13."
 *
 * Null is a day with no points yet, and then the second sentence goes: a
 * day with nothing in it has no score to show the crew, and "+0" would be
 * the zero X-15 says never to draw.
 */
export function privacyFootnote(item: ItemKey, total: number | null): string {
  const mine = `Only you see your ${PRIVATE_NOUN[item]}.`;

  return total === null ? mine : `${mine} Your crew sees ${pointsText(total)}.`;
}

/** "Above your usual 6 h 55", the baseline row when the server sends no reason. */
export function baselineReason(item: ItemKey, baseline: number): string {
  return `Above your usual ${valueText(item, baseline)}`;
}

// ------------------------------------------------------------ Multipliers

/** M-1: "2 days in a row", from the settings. */
export function stepLabel(step: MultiplierStep): string {
  return `${step.days} ${step.days === 1 ? 'day' : 'days'} in a row`;
}

/** M-2: the line under an item on Multipliers, for each of the three states. */
export function multiplierRowSubtitle(row: MultiplierRow, dayWordPlural: string): string {
  const target: Target | null =
    row.target === null ? null : { target: row.target, target_max: row.target_max };

  switch (row.state) {
    case 'live':
      return streakLine(dayWordPlural, row.streak);
    case 'not_kept_today':
      return `${row.streak} ${dayWord(dayWordPlural, row.streak)}. ${keepWords(row.item, target).onList}`;
    case 'ended': {
      if (!row.ended_on) return 'Ended';

      const ended = row.ended_at_streak ?? row.streak;

      return `Ended ${weekdayLong(row.ended_on)} at ${ended} ${dayWord(dayWordPlural, ended)}`;
    }
  }
}

// ----------------------------------------------------------- Task scored

/** "+10 points". */
export function taskHeadline(total: number | null): string {
  return total === null ? 'Waiting for a score' : `${pointsText(total)} points`;
}

/** "Side project, Wednesday 9 Dec." */
export function taskSubtitle(itemName: string, localDate: string): string {
  return `${itemName}, ${fullDay(localDate)}.`;
}

/** T-3: 'Your crew sees "Side project, ×1.25, +10".' */
export function crewSeesTask(
  itemName: string,
  multiplier: number | null,
  points: number | null,
): string {
  if (points === null) return 'Your crew sees nothing until it is scored.';

  const chip = multiplier === null ? '' : `, ${multiplierText(multiplier)}`;

  return `Your crew sees "${itemName}${chip}, ${pointsText(points)}".`;
}

/** "Log one tomorrow to reach ×1.5." Only while a later day can reach it. */
export function taskNextStepFootnote(nextStep: NextStep | null): string | null {
  if (!nextStep) return null;

  const when =
    nextStep.days_to_go === 1 ? 'tomorrow' : `on ${nextStep.days_to_go} more days`;

  return `Log one ${when} to reach ${multiplierText(nextStep.multiplier)}.`;
}

// --------------------------------------------------------- Member's game

/** "1st. 762 points, +40 today." Joint places say so (H-3). */
export function memberHeadline(
  place: number,
  joint: boolean,
  total: number,
  today: number,
): string {
  const where = joint ? `Joint ${ordinalText(place)}` : ordinalText(place);
  const points = `${countText(total)} ${total === 1 ? 'point' : 'points'}`;

  return today === 0 ? `${where}. ${points}.` : `${where}. ${points}, ${pointsText(today)} today.`;
}

/** "Today, Wed 9 Dec", the label over a member's day. */
export function memberDayLabel(localDate: string, today: string): string {
  return localDate === today ? `Today, ${shortDay(localDate)}` : shortDay(localDate);
}

/**
 * G-1: the subtitle on a member's row. It can say that a streak holds, or
 * where the points came from, but never a value, a target or a reason.
 */
export function memberSubtitle(
  row: MemberDayItem,
  item: ScoringItem,
  firstStepDays: number | null,
  now: Date,
  timeZone?: string,
): string {
  // C-17: a struck score is not "nothing yet"; it is a score the crew took.
  if (row.struck) return 'Struck';

  if (firstStepDays !== null && row.streak >= firstStepDays) {
    return streakLine(item.day_word, row.streak);
  }

  return sourceSubtitle(item, row.status, row.at, now, timeZone);
}

/**
 * Where a score came from, with no number in it: "From Health, this
 * morning", "Counting", "Not logged". It is the subtitle of a member's row
 * and of the challenged score on every screen of journey 2 (G-1, C-13).
 */
export function sourceSubtitle(
  item: ScoringItem,
  status: ItemStatus,
  at: string | null,
  now: Date,
  timeZone?: string,
): string {
  switch (status) {
    case 'final': {
      if (item.measured_by === 'person') return 'Logged';

      // The frame puts a time on the run and not on the night's sleep: a
      // workout happened at a moment, a day's steps did not (J2.1, J5.5).
      return item.shows_time && at ? `From Health, ${whenWords(at, now, timeZone)}` : 'From Health';
    }

    case 'so_far':
      return 'Counting';
    case 'nothing_yet':
      return 'Nothing yet';
    case 'not_logged':
      return 'Not logged';
    case 'no_data':
    case 'no_data_penalised':
      return 'No data';
  }
}

/**
 * The footnote on a member's game. The middle sentence is slice 2's challenge
 * tap, and it is dropped when no row on the screen can be challenged: an
 * ended game, or a day where every score is already challenged or struck
 * (G-5).
 */
export function memberFootnote(firstName: string | null, canChallenge: boolean): string {
  const tap = canChallenge ? ' Tap a score to challenge it.' : '';

  return (
    `${possessiveName(firstName)} numbers and proof are private.${tap}` +
    ' If the crew strikes a day, the streak built on it ends.'
  );
}

// ===========================================================================
// Slice 2: the challenge, the data request, the end of a game and You.
//
// Three rules on top of the two above.
//
// No pronoun stands for a member. The frame writes "he", "his" and "him"
// because Jonas is a he; the app knows a crew-mate's first name and nothing
// else, and `user_profiles.sex` is the caller's own and private (X-7). So
// every drawn pronoun is rewritten to the name, to the item, or out of the
// sentence, and the property tests hold that line.
//
// Where an item is the object of a sentence with no owner in front of it, it
// is written as the app names it ("Declined to show Sleep"), because the
// possessive the frame used there was the pronoun.
//
// Money is whole cents and a currency code from the game, never an amount
// this file knows (N-2).
// ===========================================================================

/** "Jonas", and what a member with no name is called. */
function subjectName(firstName: string | null): string {
  return firstName?.trim() || 'Someone';
}

/** "Jonas's". Reads the same at the start of a sentence and inside one. */
function possessiveName(firstName: string | null): string {
  return `${subjectName(firstName)}'s`;
}

/** "run", "side project": the item as it reads inside a sentence. */
function itemWord(itemName: string): string {
  return itemName.toLowerCase();
}

// ------------------------------------------------------------------ money

/** The symbol for the currencies a crew can be set to, else none. */
function currencySymbol(code: string): string | null {
  switch (code) {
    case 'USD':
    case 'AUD':
    case 'CAD':
    case 'NZD':
      return '$';
    case 'GBP':
      return '£';
    case 'EUR':
      return '€';
    default:
      return null;
  }
}

/**
 * "$10", "$10.50", "SEK 99.99". Whole cents in, to the cent out: the
 * decimals go only when the amount is a whole unit, which is how the frame
 * writes "$10" and what P-1's "to the cent" needs for everything else.
 */
export function moneyText(cents: number, currency: string): string {
  const code = currency.toUpperCase();
  const symbol = currencySymbol(code);
  const whole = Math.round(cents);
  const size = Math.abs(whole);
  const amount = size % 100 === 0 ? String(size / 100) : (size / 100).toFixed(2);
  const sign = whole < 0 ? '−' : '';

  return symbol ? `${sign}${symbol}${amount}` : `${sign}${code} ${amount}`;
}

// ------------------------------------------------------------- the clock

/** "1 Dec", the day without its weekday. */
function dayAndMonth(localDate: string): string {
  const [day, month] = partsOf(localDate, { day: 'numeric', month: 'short' });

  return `${day} ${month}`;
}

/**
 * "1 to 13 Dec", and "28 Nov to 13 Dec" across a month. The frame writes one
 * month name for a range inside one month.
 */
export function dayRange(firstDay: string, lastDay: string): string {
  const [, firstMonth] = partsOf(firstDay, { day: 'numeric', month: 'short' });
  const [lastDayNumber, lastMonth] = partsOf(lastDay, { day: 'numeric', month: 'short' });

  if (firstMonth === lastMonth) {
    const [firstDayNumber] = partsOf(firstDay, { day: 'numeric' });

    return `${firstDayNumber} to ${lastDayNumber} ${lastMonth}`;
  }

  return `${dayAndMonth(firstDay)} to ${dayAndMonth(lastDay)}`;
}

/** "Northside, 1 to 13 Dec." */
export function crewAndDates(crewName: string, firstDay: string, lastDay: string): string {
  return `${crewName}, ${dayRange(firstDay, lastDay)}.`;
}

/**
 * How long is left, in the frame's own units: "21 h", then "45 min" inside
 * the last hour, then "under a minute". Hours and minutes are rounded down,
 * so a clock never promises time that is not there, and a deadline already
 * past reads as the smallest amount rather than a negative one.
 *
 * The end time is the server's (`stage_ends_at`, `deadline_at`); this only
 * reads the gap to it.
 */
export function timeLeftText(deadlineAt: string, now: Date): string {
  const minutes = Math.floor((new Date(deadlineAt).getTime() - now.getTime()) / 60_000);

  if (minutes < 1) return 'under a minute';

  if (minutes < 60) return `${minutes} min`;

  return `${Math.floor(minutes / 60)} h`;
}

/** "Closes in 21 h." */
export function closesInLine(deadlineAt: string, now: Date): string {
  return `Closes in ${timeLeftText(deadlineAt, now)}.`;
}

/** "23 h left." */
export function timeLeftLine(deadlineAt: string, now: Date): string {
  return `${capitalised(timeLeftText(deadlineAt, now))} left.`;
}

/** "Answer in 20 h." */
export function answerInLine(deadlineAt: string, now: Date): string {
  return `Answer in ${timeLeftText(deadlineAt, now)}.`;
}

// ------------------------------------------------- what waits (Home, 6.6)

/** The row's first line. `kind` alone decides it (W-1). */
export function waitingTitle(row: WaitingRow): string {
  switch (row.kind) {
    case 'challenge_vote':
      return `Vote: ${lowerFirst(askVoteTitle(row.challenged_first_name, row.item_name))}`;
    case 'challenge_proof':
      return `Show your proof for your ${itemWord(row.item_name)}`;
    case 'challenge_proof_vote':
      return `Vote: ${lowerFirst(proofVoteTitle(row.challenged_first_name, row.item_name))}`;
    case 'challenge_result':
      return `${possessiveName(row.challenged_first_name)} ${itemWord(row.item_name)} ${
        row.outcome === 'struck' ? 'is struck' : 'stands'
      }`;
    case 'data_request':
      return `${subjectName(row.requester_first_name)} asks to see your ${itemWord(row.item_name)}`;
    case 'data_request_answered':
      return answeredRowTitle(row.owner_first_name, row.item_name, row.answer);
    case 'debt_owed':
      return `You owe ${subjectName(row.payee_first_name)} ${moneyText(row.amount_cents, row.currency)}`;
    case 'debt_confirm':
      return `${subjectName(row.payer_first_name)} marked ${moneyText(row.amount_cents, row.currency)} paid`;
    case 'pot_choice':
      return 'Choose the pot for this game';
  }
}

/** The row's grey second line, or nothing when the row has none drawn. */
export function waitingSubtitle(row: WaitingRow, now: Date): string | null {
  switch (row.kind) {
    case 'challenge_vote':
      return `${subjectName(row.asker_first_name)} asked. ${closesInLine(row.deadline_at, now)}`;
    case 'challenge_proof':
      return timeLeftLine(row.deadline_at, now);
    case 'challenge_proof_vote':
      return `${sentProofLine(row.challenged_first_name, row.has_proof)} ${closesInLine(row.deadline_at, now)}`;
    case 'challenge_result':
      return 'See the vote.';
    case 'data_request':
      return answerInLine(row.deadline_at, now);
    case 'data_request_answered':
      return row.answer === 'shown' ? 'Only you see it.' : 'See their game.';
    case 'debt_owed':
      return null;
    case 'debt_confirm':
      return 'Confirm you got it.';
    case 'pot_choice':
      return closesInLine(row.deadline_at, now);
  }
}

/** "Jonas showed you Sleep", "Jonas declined", "Jonas didn't answer". */
function answeredRowTitle(
  ownerFirstName: string | null,
  itemName: string,
  answer: RequestAnswer,
): string {
  const owner = subjectName(ownerFirstName);

  if (answer === 'shown') return `${owner} showed you ${itemName}`;

  return answer === 'declined' ? `${owner} declined` : `${owner} didn't answer`;
}

/** A title reused inside "Vote: …" keeps its sentence shape, not its capital. */
function lowerFirst(line: string): string {
  return line.charAt(0).toLowerCase() + line.slice(1);
}

// -------------------------------------------------- J2.2 Ask to challenge

/** "Challenge Jonas's run?" */
export function challengeTitle(firstName: string | null, itemName: string): string {
  return `Challenge ${possessiveName(firstName)} ${itemWord(itemName)}?`;
}

/** "Run, Sat 5 Dec": the challenged score, on every screen of journey 2. */
export function challengeRowTitle(itemName: string, localDate: string): string {
  return `${itemName}, ${shortDay(localDate)}`;
}

/** One numbered step of "What happens next". */
export type ChallengeStep = {
  title: string;
  body: string;
};

/**
 * C-1: the three steps, with the lengths from the settings. Only the proof
 * step has a length in its words, and it is `steps.proof_hours`, never 24.
 */
export function challengeStepList(
  firstName: string | null,
  steps: ChallengeSteps,
): ChallengeStep[] {
  const name = subjectName(firstName);

  return [
    {
      title: 'The crew votes to challenge',
      body: `Everyone but ${name} says yes or no.`,
    },
    {
      title: `${name} shows proof`,
      body: `${name} gets ${hoursText(steps.proof_hours)} to add a photo or write what happened.`,
    },
    {
      title: 'The crew votes on the proof',
      body: 'Keep the points, or strike them.',
    },
  ];
}

/** "24 h", "1 h": a stage length from the settings, in the frame's unit. */
export function hoursText(hours: number): string {
  return `${hours} h`;
}

// --------------------------------------------------- J2.3 Vote to challenge

/** "Should Jonas prove this run?" */
export function askVoteTitle(firstName: string | null, itemName: string): string {
  return `Should ${subjectName(firstName)} prove this ${itemWord(itemName)}?`;
}

/** "Dan wants to challenge it. Closes in 21 h." */
export function askVoteSubtitle(
  askerFirstName: string | null,
  deadlineAt: string | null,
  now: Date,
): string {
  const asked = `${subjectName(askerFirstName)} wants to challenge it.`;

  return deadlineAt ? `${asked} ${closesInLine(deadlineAt, now)}` : asked;
}

/**
 * C-1: "If most of you say yes, Jonas gets 24 h to show proof. Nothing is
 * struck yet."
 *
 * The length is the settings', and `challenge_view.steps` carries it. Null is
 * still allowed for a caller that has no settings to hand: the sentence then
 * drops the length rather than writing a number of its own (X-14).
 */
export function askVoteCaption(firstName: string | null, proofHours: number | null): string {
  const name = subjectName(firstName);

  const gets =
    proofHours === null
      ? `${name} has to show proof`
      : `${name} gets ${hoursText(proofHours)} to show proof`;

  return `If most of you say yes, ${gets}. Nothing is struck yet.`;
}

/**
 * The line for a stage this caller only waits through: the crew while the
 * challenged person writes, and the challenged person while the crew votes.
 * Null when this caller has something to do on the screen.
 */
export function waitingStageLine(
  stage: ChallengeStage,
  iAmChallenged: boolean,
  firstName: string | null,
  stageEndsAt: string | null,
  now: Date,
): string | null {
  if (stage === 'proof' && !iAmChallenged) {
    const left = stageEndsAt ? ` has ${timeLeftText(stageEndsAt, now)} left` : ' has time';

    return `${subjectName(firstName)}${left} to show proof.`;
  }

  if (stage === 'voting' && iAmChallenged) {
    const closes = stageEndsAt ? ` ${closesInLine(stageEndsAt, now)}` : '';

    return `Your crew is voting on your proof.${closes}`;
  }

  if (stage === 'asking' && iAmChallenged) {
    const closes = stageEndsAt ? ` ${closesInLine(stageEndsAt, now)}` : '';

    return `Your crew is voting on whether you have to show proof.${closes}`;
  }

  return null;
}

/** "Jonas has to show proof." */
export function mustShowProofLine(firstName: string | null): string {
  return `${subjectName(firstName)} has to show proof.`;
}

/** "The run keeps its points." */
export function keepsItsPointsLine(itemName: string): string {
  return `The ${itemWord(itemName)} keeps its points.`;
}

/** "1 of 3 have voted", the running count while a stage is open. */
export function votedCount(voted: number, eligible: number): string {
  return `${voted} of ${eligible} have voted`;
}

/** C-4: "1 of 3 have voted. Dan counts as a yes. Jonas can't vote." */
export function askVoteCountLine(
  voted: number,
  eligible: number,
  askerFirstName: string | null,
  challengedFirstName: string | null,
): string {
  return (
    `${votedCount(voted, eligible)}. ${subjectName(askerFirstName)} counts as a yes. ` +
    `${cannotVoteLine(challengedFirstName)}`
  );
}

/** C-14: "2 of 4 have voted. Jonas can't vote. A tie keeps the points." */
export function proofVoteCountLine(
  voted: number,
  eligible: number,
  challengedFirstName: string | null,
): string {
  return `${votedCount(voted, eligible)}. ${cannotVoteLine(challengedFirstName)} A tie keeps the points.`;
}

/** C-8 and C-14: the challenged person never votes on their own score. */
function cannotVoteLine(firstName: string | null): string {
  return `${subjectName(firstName)} can't vote.`;
}

// ------------------------------------------------------- J2.4, J2.5 Proof

/** "Your crew challenged your run. 23 h left." */
export function proofSubtitle(
  itemName: string,
  deadlineAt: string | null,
  now: Date,
): string {
  const challenged = `Your crew challenged your ${itemWord(itemName)}.`;

  return deadlineAt ? `${challenged} ${timeLeftLine(deadlineAt, now)}` : challenged;
}

/**
 * C-13: "Until the vote ends, your crew sees the 12.4 km and what you send
 * here. If you send nothing, they vote without it."
 *
 * The value is the challenged person's own, which only this screen and the
 * vote on the proof may read. A task has no day total, so the sentence names
 * what was logged instead of a number that is not there (X-15).
 */
export function proofCaption(item: ItemKey, value: number | null): string {
  const seen = value === null ? 'what you logged' : `the ${valueText(item, value)}`;

  return (
    `Until the vote ends, your crew sees ${seen} and what you send here. ` +
    'If you send nothing, they vote without it.'
  );
}

// ------------------------------------------------- J2.6 Vote on the proof

/** "Is Jonas's run real?" */
export function proofVoteTitle(firstName: string | null, itemName: string): string {
  return `Is ${possessiveName(firstName)} ${itemWord(itemName)} real?`;
}

/** "Jonas sent proof." or "Jonas sent no proof." (C-12). */
export function sentProofLine(firstName: string | null, hasProof: boolean): string {
  return `${subjectName(firstName)} sent ${hasProof ? 'proof' : 'no proof'}.`;
}

/** "Jonas sent proof. Closes in 21 h." */
export function proofVoteSubtitle(
  firstName: string | null,
  hasProof: boolean,
  deadlineAt: string | null,
  now: Date,
): string {
  const sent = sentProofLine(firstName, hasProof);

  return deadlineAt ? `${sent} ${closesInLine(deadlineAt, now)}` : sent;
}

/** "Jonas wrote", over the words the challenged person sent. */
export function wroteLabel(firstName: string | null): string {
  return `${subjectName(firstName)} wrote`;
}

/** "The run counts." */
export function countsLine(itemName: string): string {
  return `The ${itemWord(itemName)} counts.`;
}

/** "The run doesn't count." */
export function doesNotCountLine(itemName: string): string {
  return `The ${itemWord(itemName)} doesn't count.`;
}

/** The row's own subtitle once the crew may read the number (C-13). */
export function evidenceSubtitle(
  item: ItemKey,
  value: number | null,
  description: string | null,
): string {
  if (value !== null) return `${valueText(item, value)}, from Health`;

  return description?.trim() || 'Logged';
}

// ------------------------------------------------------------ J2.7 Result

/** "The run stands" or "The run is struck". */
export function resultTitle(itemName: string, outcome: ChallengeOutcome): string {
  return `The ${itemWord(itemName)} ${outcome === 'struck' ? 'is struck' : 'stands'}`;
}

/** C-6: the one line on what happened, including the stage that never ran. */
export function resultLine(
  firstName: string | null,
  itemName: string,
  outcome: ChallengeOutcome,
): string {
  const whose = possessiveName(firstName);

  if (outcome === 'not_challenged') {
    return `The crew didn't challenge ${whose} ${itemWord(itemName)}.`;
  }

  return `The crew voted to ${outcome === 'struck' ? 'strike' : 'keep'} ${whose} points.`;
}

/** "Challenged by Dan", the row's subtitle on the result. */
export function challengedByLine(askerFirstName: string | null): string {
  return `Challenged by ${subjectName(askerFirstName)}`;
}

/** C-18: "Jonas's proof and numbers are private again." */
export function resultPrivacyFootnote(firstName: string | null): string {
  return `${possessiveName(firstName)} proof and numbers are private again.`;
}

// ------------------------------------------------------- J3.1 Ask to see

/** "See Jonas's numbers" */
export function askDataTitle(firstName: string | null): string {
  return `See ${possessiveName(firstName)} numbers`;
}

/** "Pick one thing. Jonas decides." */
export function askDataSubtitle(firstName: string | null): string {
  return `Pick one thing. ${subjectName(firstName)} decides.`;
}

/** R-1 and J3.4: "Jonas can show you or decline. If Jonas declines, the crew sees it." */
export function askDataCaption(firstName: string | null): string {
  const name = subjectName(firstName);

  return `${name} can show you or decline. If ${name} declines, the crew sees it.`;
}

/** "Ask Jonas", the button and the nav title. */
export function askPersonLabel(firstName: string | null): string {
  return `Ask ${subjectName(firstName)}`;
}

/** "Today" and "This game so far", the two periods a request can name. */
export function periodLabel(period: RequestPeriod): string {
  return period === 'today' ? 'Today' : 'This game so far';
}

/** "This game so far, 1 to 5 Dec." and "Today, 5 Dec." */
export function periodLine(period: RequestPeriod, firstDay: string, lastDay: string): string {
  const days = firstDay === lastDay ? dayAndMonth(lastDay) : dayRange(firstDay, lastDay);

  return `${periodLabel(period)}, ${days}.`;
}

// -------------------------------------------------- J3.2 Show or decline

/** "Dan asks to see your sleep" */
export function showOrDeclineTitle(requesterFirstName: string | null, itemName: string): string {
  return `${subjectName(requesterFirstName)} asks to see your ${itemWord(itemName)}`;
}

/** "What Dan would see" (R-2). */
export function wouldSeeLabel(requesterFirstName: string | null): string {
  return `What ${subjectName(requesterFirstName)} would see`;
}

/**
 * R-3: "If you show it, Dan can see these nights for good. If you decline,
 * your crew sees that you declined. Your points stay the same either way."
 *
 * "nights" is `scoring_items.day_word`, so sleep says nights and the rest
 * say days without this file deciding which.
 */
export function showDeclineCaption(
  requesterFirstName: string | null,
  dayWordPlural: string,
): string {
  return (
    `If you show it, ${subjectName(requesterFirstName)} can see these ${dayWordPlural} for good. ` +
    'If you decline, your crew sees that you declined. Your points stay the same either way.'
  );
}

/** "Show Dan" */
export function showPersonLabel(requesterFirstName: string | null): string {
  return `Show ${subjectName(requesterFirstName)}`;
}

// -------------------------------------------------------------- J3.3 Shown

/** "Jonas's sleep" */
export function shownTitle(ownerFirstName: string | null, itemName: string): string {
  return `${possessiveName(ownerFirstName)} ${itemWord(itemName)}`;
}

/** R-5: "Jonas showed you this. Only you see it." */
export function shownSubtitle(ownerFirstName: string | null): string {
  return `${subjectName(ownerFirstName)} showed you this. Only you see it.`;
}

/** The noun an item's own numbers go by: "hours", "steps", "calories". */
export function valueNoun(item: ItemKey): string {
  return PRIVATE_NOUN[item];
}

/** R-5: "Hours on top, points underneath. Jonas's target is private, so it is not shown." */
export function shownCaption(ownerFirstName: string | null, item: ItemKey): string {
  return (
    `${capitalised(valueNoun(item))} on top, points underneath. ` +
    `${possessiveName(ownerFirstName)} target is private, so it is not shown.`
  );
}

// ------------------------------------------------- J3.4 The decline card

/** R-7: "Declined to show Sleep", "Didn't answer Dan's request for Sleep". */
export function declineCardTitle(
  itemName: string,
  answer: 'declined' | 'not_answered',
  requesterFirstName: string | null,
): string {
  if (answer === 'declined') return `Declined to show ${itemName}`;

  return `Didn't answer ${possessiveName(requesterFirstName)} request for ${itemName}`;
}

/** "Dan asked today, for this game so far." */
export function declineCardLine(
  requesterFirstName: string | null,
  askedAt: string,
  period: RequestPeriod,
  now: Date,
  timeZone?: string,
): string {
  const when = whenWords(askedAt, now, timeZone);

  return `${subjectName(requesterFirstName)} asked ${when}, for ${lowerFirst(periodLabel(period))}.`;
}

// ------------------------------------------------------- J4.1 Game result

/** E-2: "Priya won", "You won", "Priya and Tyler won". */
export function winnerHeadline(names: readonly string[]): string {
  return names.length === 0 ? 'Nobody won' : `${nameList(names)} won`;
}

/** The subtitle on a final place: "Winner", "Last place", or nothing. */
export function outcomeLabel(outcome: Outcome): string | null {
  if (outcome === 'winner') return 'Winner';

  return outcome === 'loser' ? 'Last place' : null;
}

/** "You owe Priya", the row on the result (P-3). */
export function owedRowLabel(payeeFirstName: string | null): string {
  return `You owe ${subjectName(payeeFirstName)}`;
}

/** "Dan owes you". */
export function owingRowLabel(payerFirstName: string | null): string {
  return `${subjectName(payerFirstName)} owes you`;
}

/** P-4: "Pay Priya yourself, then mark it paid." */
export function owedCaption(payeeFirstName: string | null): string {
  return `Pay ${subjectName(payeeFirstName)} yourself, then mark it paid.`;
}

/** The same line from the other side: "Dan pays you, then you confirm it." */
export function owingCaption(payerFirstName: string | null): string {
  return `${subjectName(payerFirstName)} pays you, then you confirm it.`;
}

// --------------------------------------------------------------- J4.2 Debt

/** "You owe Priya $10", "Dan owes you $10", "Dan owes Priya $10". */
export function debtTitle(
  iAm: 'payer' | 'payee' | 'player',
  payerFirstName: string | null,
  payeeFirstName: string | null,
  cents: number,
  currency: string,
): string {
  const amount = moneyText(cents, currency);

  if (iAm === 'payer') return `${owedRowLabel(payeeFirstName)} ${amount}`;

  if (iAm === 'payee') return `${owingRowLabel(payerFirstName)} ${amount}`;

  return `${subjectName(payerFirstName)} owes ${subjectName(payeeFirstName)} ${amount}`;
}

/** "4 of 5", the players who are in the pot (P-1). */
export function playedForThePot(playersInPot: number, players: number): string {
  return `${playersInPot} of ${players}`;
}

/** "Priya takes". */
export function takesLabel(payeeFirstName: string | null): string {
  return `${subjectName(payeeFirstName)} takes`;
}

/** "Your $10" and, from the payee's side, "Dan's $10". */
export function stakeLabel(
  iAm: 'payer' | 'payee' | 'player',
  payerFirstName: string | null,
  cents: number,
  currency: string,
): string {
  const amount = moneyText(cents, currency);

  return iAm === 'payer' ? `Your ${amount}` : `${possessiveName(payerFirstName)} ${amount}`;
}

/** "You marked it paid" / "Dan marked it paid". */
export function markedLabel(
  iAm: 'payer' | 'payee' | 'player',
  payerFirstName: string | null,
): string {
  return iAm === 'payer' ? 'You marked it paid' : `${subjectName(payerFirstName)} marked it paid`;
}

/** "Priya confirmed" / "You confirmed". */
export function confirmedLabel(
  iAm: 'payer' | 'payee' | 'player',
  payeeFirstName: string | null,
): string {
  return iAm === 'payee' ? 'You confirmed' : `${subjectName(payeeFirstName)} confirmed`;
}

/** "Not yet", or when it happened. X-15: never a date that is not there. */
export function stepWhen(at: string | null, now: Date, timeZone?: string): string {
  return at === null ? 'Not yet' : capitalised(whenWords(at, now, timeZone));
}

/** P-4: "The app doesn't hold or send money. Pay Priya the way you usually do." */
export function debtCaption(
  iAm: 'payer' | 'payee' | 'player',
  payerFirstName: string | null,
  payeeFirstName: string | null,
): string {
  const never = "The app doesn't hold or send money.";

  if (iAm === 'payer') {
    return `${never} Pay ${subjectName(payeeFirstName)} the way you usually do.`;
  }

  if (iAm === 'payee') {
    return `${never} ${subjectName(payerFirstName)} pays you the way they usually do.`;
  }

  return `${never} They settle it between themselves.`;
}

// --------------------------------------------------------- J4.3 Pot choice

/** "The next game is on", or "The game is on" for a crew's first game. */
export function nextGameTitle(isFirstGame: boolean): string {
  return isFirstGame ? 'The game is on' : 'The next game is on';
}

/** "Northside, 14 to 26 Dec. Same crew, same length." */
export function nextGameSubtitle(
  crewName: string,
  firstDay: string,
  lastDay: string,
  isFirstGame: boolean,
): string {
  const dates = crewAndDates(crewName, firstDay, lastDay);

  return isFirstGame ? dates : `${dates} Same crew, same length.`;
}

/** N-2: "The pot, $10 each", with the game's own buy-in. */
export function potLabel(cents: number, currency: string): string {
  return `The pot, ${moneyText(cents, currency)} each`;
}

/** N-2: "I'm in for $10". */
export function inForLabel(cents: number, currency: string): string {
  return `I'm in for ${moneyText(cents, currency)}`;
}

// ---------------------------------------------------------------- J4.4 You

/** "Cutting", "Bulking", "Maintaining". */
export function goalLabel(goal: 'cut' | 'bulk' | 'maintain' | null): string {
  switch (goal) {
    case 'cut':
      return 'Cutting';
    case 'bulk':
      return 'Bulking';
    case 'maintain':
      return 'Maintaining';
    case null:
      return 'Not set';
  }
}

/** "82.4 kg". X-15: a weight that is not there is words, not a 0. */
export function weightLabel(weightKg: number | null): string {
  return weightKg === null ? 'Not set' : `${weightKg.toFixed(1)} kg`;
}

/** "In, $10", "Not in", "Not chosen" (N-1). */
export function potRowValue(
  inPot: boolean | null,
  cents: number,
  currency: string,
): string {
  if (inPot === null) return 'Not chosen';

  return inPot ? `In, ${moneyText(cents, currency)}` : 'Not in';
}

/** Where an item's numbers come from, as `my_profile_view.sources` names it. */
export function sourceLabel(source: 'apple_health'): string {
  return source === 'apple_health' ? 'Apple Health' : source;
}

/** Y-3: "Winner. 1,048 points." and "3rd of 5. 987 points." */
export function pastGameLine(
  place: number | null,
  outcome: Outcome | null,
  points: number | null,
  players: number,
): string {
  if (place === null || points === null) return 'No result';

  const where = outcome === 'winner' ? 'Winner' : `${ordinalText(place)} of ${players}`;

  return `${where}. ${countText(points)} ${points === 1 ? 'point' : 'points'}.`;
}

/** J3.3 from the owner's game: "You can see Jonas's sleep". */
export function canSeeLine(ownerFirstName: string | null, itemName: string): string {
  return `You can see ${possessiveName(ownerFirstName)} ${itemWord(itemName)}`;
}

/** G-6: "Ask to see Jonas's data", the grey button on a member's game. */
export function askToSeeDataLabel(firstName: string | null): string {
  return `Ask to see ${possessiveName(firstName)} data`;
}
