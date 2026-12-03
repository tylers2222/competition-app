/**
 * Every line the setup rows, the crew row and the game's facts show.
 *
 * Beside `copy.ts` rather than in it, so the game slice and the pre-game
 * slice do not edit the same file while both are open. Same rules: pure
 * functions, no clock, and a day arrives as a local `YYYY-MM-DD`.
 */
import { dayRange, moneyText, shortDay } from './copy';
import type { LocalDate } from './setup-rules';

/** "7 days", and "1 day" when there is one. */
export function lengthText(days: number): string {
  return days === 1 ? '1 day' : `${days} days`;
}

/** "Monday 7 December 2026", what a screen reader says for a day. */
export function fullDayText(day: LocalDate): string {
  return longDate(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

/** "December 2026", the calendar's heading. */
export function monthText(day: LocalDate): string {
  return longDate(day, { month: 'long', year: 'numeric' });
}

/** "7 to 20 Dec", and "Mon 7 Dec" for a game of one day. */
export function gameDatesText(firstDay: LocalDate, lastDay: LocalDate): string {
  return firstDay === lastDay ? shortDay(firstDay) : dayRange(firstDay, lastDay);
}

/** The buy-in row's value and the pot row's. G-5: zero means no pot. */
export function potText(cents: number, currency: string): string {
  return cents === 0 ? 'No pot' : `${moneyText(cents, currency)} each`;
}

/**
 * The line under "Go again". On, it names the day the next game starts, which
 * is the day after this one ends. Off, it says what that costs, because
 * nothing else on the screen would tell them the games stop (G-6).
 */
export function repeatLine(repeats: boolean, nextDay: LocalDate): string {
  if (!repeats) return 'This is the last game. Nothing starts after it.';

  return `Next game starts ${shortDay(nextDay)}`;
}

/** The crew row: "3 in Northside". */
export function crewCountText(memberCount: number, crewName: string): string {
  return `${memberCount} in ${crewName}`;
}

/** The crew row's second line: "You, Priya, Tyler". */
export function namesLine(names: readonly string[]): string {
  return names.join(', ');
}

/** The label over the game's facts: "Set by Dan", or nothing when unknown. */
export function setByText(firstName: string | null): string | undefined {
  const who = firstName?.trim();

  return who ? `Set by ${who}` : undefined;
}

// ----------------------------------------------------------- the refusals

/** G-6: why the switch went back. */
export function repeatRefusalMessage(status: 'not_found' | 'not_allowed' | 'game_over'): string {
  switch (status) {
    case 'game_over':
      return 'This game is over, so there is no next one to stop.';
    case 'not_allowed':
      return 'Only someone in this crew can change that.';
    case 'not_found':
      return 'This game is gone.';
  }
}

/** G-8 and SPEC 6: why the cancel did not happen. */
export function cancelRefusalMessage(
  status: 'not_found' | 'not_allowed' | 'already_started',
): string {
  switch (status) {
    case 'already_started':
      return "The game has started, so it can't be cancelled.";
    case 'not_allowed':
      return 'Only the person who set this game up, or the crew’s owner, can cancel it.';
    case 'not_found':
      return 'This game is gone.';
  }
}

/** SPEC 6: the same tap twice, or someone else got there first. */
export const GAME_EXISTS_MESSAGE = 'Your crew already has a game.';

/** SPEC 6: midnight passed while the rows were open. */
export const START_PASSED_MESSAGE = 'That start date has passed. Pick a new one.';

/** Read and written in UTC, so a day never slides for a phone east or west of it. */
function longDate(day: LocalDate, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' })
    .format(new Date(`${day}T12:00:00Z`))
    .replace(',', '');
}
