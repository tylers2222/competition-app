/**
 * The two pieces of text the frame shows about other people: a face's
 * initials and a crew's game line.
 */

/**
 * X-8: the first letters of the first and last name, or one letter when
 * there is only one name. Shown when a person has no selfie.
 */
export function initialsOf(firstName: string | null, lastName?: string | null): string {
  const first = (firstName ?? '').trim();
  const last = (lastName ?? '').trim();
  const head = first ? [...first][0]! : '';
  const tail = last ? [...last][0]! : '';

  return (head + tail).toUpperCase();
}

export type GameWindow = {
  startsAt: string | null;
  endsAt: string | null;
};

/**
 * The game line. SPEC screen 2 uses the short weekday and screen 8 the long
 * one; the three cases are otherwise the same, so they live together.
 *
 * `timeZone` is the person's own, because the game-end rule is in their time
 * zone and "Tue 1 Dec." must not slide a day for a crew-mate abroad.
 */
export function gameLine(
  game: GameWindow | null,
  style: 'short' | 'long',
  timeZone?: string,
  now: Date = new Date(),
): string {
  if (!game?.startsAt || !game.endsAt) return 'No game set yet.';

  const startsAt = new Date(game.startsAt);
  const endsAt = new Date(game.endsAt);

  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    return 'No game set yet.';
  }

  if (now < startsAt) {
    const when = formatDay(startsAt, style, timeZone);

    return style === 'short' ? `Starts ${when}.` : `Game starts ${when}.`;
  }

  if (now <= endsAt) {
    return `Game on. Ends ${formatDay(endsAt, style, timeZone)}.`;
  }

  // The game is over and no next one is set.
  return 'No game set yet.';
}

/** "Tue 1 Dec" or "Tuesday 1 Dec". */
function formatDay(date: Date, style: 'short' | 'long', timeZone?: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    weekday: style === 'short' ? 'short' : 'long',
    day: 'numeric',
    month: 'short',
    timeZone,
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(part => part.type === type)?.value ?? '';

  // Built from parts rather than a format string because locales differ on
  // the separators, and the frame's wording is fixed.
  return `${get('weekday')} ${get('day')} ${get('month').replace('.', '')}`;
}

/** Screen 2: "4 friends", and "1 friend" when there is one. */
export function friendCount(count: number): string {
  return count === 1 ? '1 friend' : `${count} friends`;
}
