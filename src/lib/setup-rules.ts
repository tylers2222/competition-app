/**
 * The rules behind Home's four setup rows: which days may be picked, what
 * moving one does to the other, and the amounts the buy-in stepper stops at.
 *
 * Pure. A day is a local `YYYY-MM-DD` string in the creator's zone, which is
 * what `set_up_game` takes (G-2), and "today" is an argument. No clock is
 * read here, so the screen decides which moment it is asking about and a
 * property test can ask about any of them.
 */

/** A day in the creator's zone, `YYYY-MM-DD`. */
export type LocalDate = string;

/** G-4: the rows open on 7 days. */
export const DEFAULT_LENGTH_DAYS = 7;

/** G-4: 1 to 90 days. */
export const MIN_LENGTH_DAYS = 1;
export const MAX_LENGTH_DAYS = 90;

/**
 * The amount the buy-in row opens on, in cents.
 *
 * UNDECIDED: the frame draws $10, the spec names no amount, and it is with
 * Tyler. $0 until he says, and one name so there is one line to change.
 */
export const OPENING_BUY_IN_CENTS = 0;

/** G-5: a whole amount, 0 to 1,000. */
export const MAX_BUY_IN_CENTS = 100_000;

/** What the four rows hold while nobody has pressed "Set the game" yet. */
export type SetupDraft = {
  /**
   * Null until a day is picked. The default then follows the current day, so
   * a screen left open over midnight offers tomorrow, not yesterday's
   * tomorrow, which the server would refuse (G-3).
   */
  firstDay: LocalDate | null;
  lengthDays: number;
  buyInCents: number;
  repeats: boolean;
};

/** G-4 and G-6: tomorrow, 7 days, and the repeat on. */
export const OPENING_DRAFT: SetupDraft = {
  firstDay: null,
  lengthDays: DEFAULT_LENGTH_DAYS,
  buyInCents: OPENING_BUY_IN_CENTS,
  repeats: true,
};

export type SetupDates = {
  firstDay: LocalDate;
  lastDay: LocalDate;
  lengthDays: number;
};

/** The two dates the rows show, for the draft as it stands on `today`. */
export function datesOf(draft: SetupDraft, today: LocalDate): SetupDates {
  const firstDay = draft.firstDay ?? addDays(today, 1);

  return {
    firstDay,
    lastDay: addDays(firstDay, draft.lengthDays - 1),
    lengthDays: draft.lengthDays,
  };
}

/**
 * Moving the start keeps the length, so the end moves with it. A day before
 * tomorrow is clamped rather than refused: the calendar disables those days,
 * and clamping keeps this total for a tap that beats a midnight (G-3).
 */
export function withFirstDay(draft: SetupDraft, day: LocalDate, today: LocalDate): SetupDraft {
  const earliest = addDays(today, 1);

  return { ...draft, firstDay: day < earliest ? earliest : day };
}

/**
 * Moving the end sets the length. It also pins the start: otherwise the next
 * midnight would move the start and silently change the length just chosen.
 */
export function withLastDay(draft: SetupDraft, day: LocalDate, today: LocalDate): SetupDraft {
  const { firstDay } = datesOf(draft, today);
  const length = daysBetween(firstDay, day) + 1;

  return { ...draft, firstDay, lengthDays: clamp(length, MIN_LENGTH_DAYS, MAX_LENGTH_DAYS) };
}

/** G-3: the earliest first day is tomorrow. */
export function mayBeFirstDay(day: LocalDate, today: LocalDate): boolean {
  return day > today;
}

/** G-2 and G-4: on or after the first day, and 90 days at most. */
export function mayBeLastDay(day: LocalDate, firstDay: LocalDate): boolean {
  const length = daysBetween(firstDay, day) + 1;

  return length >= MIN_LENGTH_DAYS && length <= MAX_LENGTH_DAYS;
}

// --------------------------------------------------------------- the buy-in

/**
 * The amounts the − and + move between, in cents: 5 up to 50, then 10 up to
 * 100, then 50 up to 1,000. G-5 fixes the range and "a whole amount" and
 * leaves the step open; these are the amounts people name out loud.
 *
 * Both arrows walk this one list, so − always lands back on the amount +
 * came from.
 */
export const BUY_IN_STOPS: readonly number[] = buildStops();

function stepAt(dollars: number): number {
  if (dollars < 50) return 5;

  if (dollars < 100) return 10;

  return 50;
}

function buildStops(): number[] {
  const stops: number[] = [];

  for (let dollars = 0; dollars <= 1000; dollars += stepAt(dollars)) stops.push(dollars * 100);

  return stops;
}

/** The next stop up, or the amount itself at the top. */
export function buyInUp(cents: number): number {
  return BUY_IN_STOPS.find(stop => stop > cents) ?? cents;
}

/** The next stop down, or the amount itself at $0. */
export function buyInDown(cents: number): number {
  let lower = cents;

  for (const stop of BUY_IN_STOPS) {
    if (stop < cents) lower = stop;
  }

  return lower;
}

// -------------------------------------------------------------- the calendar

/**
 * One month of the drawn calendar, Monday first. Only this month's days are
 * in it: `setupCalendarDayId` is the day number, so a neighbouring month's
 * 1st would give two controls the same id. The gaps are the blanks before
 * the 1st.
 */
export function monthGrid(firstOfMonth: LocalDate): (LocalDate | null)[] {
  const start = utcOf(firstOfMonth);
  // getUTCDay is Sunday-first; the frame's calendar is Monday-first.
  const blanks = (new Date(start).getUTCDay() + 6) % 7;
  const grid: (LocalDate | null)[] = Array.from({ length: blanks }, () => null);

  for (let day = 0; day < daysInMonth(firstOfMonth); day += 1) {
    grid.push(addDays(firstOfMonth, day));
  }

  return grid;
}

/** The first of the month a day falls in. */
export function monthOf(day: LocalDate): LocalDate {
  return `${day.slice(0, 7)}-01`;
}

/** The first of the month `count` months on, for the two arrows. */
export function addMonths(firstOfMonth: LocalDate, count: number): LocalDate {
  const at = new Date(utcOf(firstOfMonth));

  return dayOf(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + count, 1));
}

export function dayOfMonth(day: LocalDate): number {
  return Number(day.slice(8, 10));
}

function daysInMonth(firstOfMonth: LocalDate): number {
  return daysBetween(firstOfMonth, addMonths(firstOfMonth, 1));
}

// ------------------------------------------------------------- day arithmetic

export function addDays(day: LocalDate, count: number): LocalDate {
  return dayOf(utcOf(day) + count * 86_400_000);
}

/** Whole days from one local day to another, negative when it goes back. */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((utcOf(to) - utcOf(from)) / 86_400_000);
}

/**
 * A local day as a UTC instant, which is only ever compared with another one
 * from this function. Calendar days are all 24 hours apart in UTC, so a
 * clock change in the creator's zone cannot add or lose one here.
 */
function utcOf(day: LocalDate): number {
  const parts = day.split('-');

  return Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
}

function dayOf(utc: number): LocalDate {
  return new Date(utc).toISOString().slice(0, 10);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
