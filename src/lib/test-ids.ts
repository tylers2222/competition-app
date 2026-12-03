/**
 * The testIDs Maestro presses for game setup.
 *
 * One place, imported by the screens that render the controls and read by
 * whoever writes the flows in .maestro/, so a renamed control breaks the
 * typecheck rather than a flow at 3 a.m. `test-sign-in.ts` already does this
 * for the one id the sign-in screen needs; this is the same idea for a
 * feature's worth of them.
 *
 * Flows today mostly `tapOn` visible text. Copy is not final here (the
 * buy-in row's wording depends on a decision still with Tyler), and two
 * controls on the crew screen show the same word, so these flows tap ids:
 *   - tapOn: { id: "setup-set-the-game" }
 */
export const SETUP_IDS = {
  /** Home, no game: the four rows and the button (frame screens 1 and 2). */
  startsRow: 'setup-starts-row',
  endsRow: 'setup-ends-row',
  buyInLess: 'setup-buy-in-less',
  buyInMore: 'setup-buy-in-more',
  repeatToggle: 'setup-repeat-toggle',
  setTheGame: 'setup-set-the-game',

  /** Home, every state: the row that opens the crew screen. */
  crewRow: 'home-crew-row',

  /** The crew screen, game set (frame screen 3). */
  inviteCode: 'crew-invite-code',
  inviteCopy: 'crew-invite-copy',
  /** C-4, owner only. Not drawn on the frame; the rule asks for it. */
  inviteReplace: 'crew-invite-replace',
  /** G-6: turn the repeat off or on after the game is set. Not on the frame. */
  gameRepeatToggle: 'crew-repeat-toggle',
  cancelGame: 'crew-cancel-game',
  /** The confirm step of cancelling. G-7 makes cancel the only undo. */
  cancelConfirm: 'crew-cancel-confirm',

  /** No crew yet (frame screen 5). */
  startACrew: 'no-crew-start-a-crew',
  enterACode: 'no-crew-enter-a-code',

  /** Name your crew (frame screen 6). */
  crewNameField: 'crew-name-field',
  crewNameContinue: 'crew-name-continue',
} as const;

/**
 * A day in the calendar that opens inside the Starts or Ends row. The day
 * number alone is unique within one open month, which is all a flow taps.
 */
export function setupCalendarDayId(dayOfMonth: number): string {
  return `setup-calendar-day-${dayOfMonth}`;
}
