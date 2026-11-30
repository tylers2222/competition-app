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
  type DayItem,
  type GameBoard,
  type ItemKey,
  type ItemStatus,
  type MemberDayItem,
  type MultiplierRow,
  type MultiplierStep,
  type NextStep,
  type ScoringConfig,
  type ScoringItem,
  type Target,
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
  if (firstStepDays !== null && row.streak >= firstStepDays) {
    return streakLine(item.day_word, row.streak);
  }

  switch (row.status) {
    case 'final': {
      if (item.measured_by === 'person') return 'Logged';

      // The frame puts a time on the run and not on the night's sleep: a
      // workout happened at a moment, a day's steps did not (J2.1, J5.5).
      return item.shows_time && row.at
        ? `From Health, ${whenWords(row.at, now, timeZone)}`
        : 'From Health';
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

/** The footnote on a member's game, in slice 1 (no challenge tap yet). */
export function memberFootnote(firstName: string | null): string {
  const name = firstName?.trim();
  const whose = name ? `${name}'s` : 'Their';

  return `${whose} numbers and proof are private. If the crew strikes a day, the streak built on it ends.`;
}

// Proof for the test impact PR.
// A second line for the timing sample.
