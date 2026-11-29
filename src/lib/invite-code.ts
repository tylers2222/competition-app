/**
 * Invite codes. SPEC screen 2b: 8 characters from capital letters and digits
 * with the look-alikes removed (no 0, O, 1, I or L), shown as two groups of
 * four. The database holds the same alphabet as a CHECK constraint, so this
 * is the phone's half of one rule, not a second rule.
 */

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

/**
 * S2b-2: letters and digits, shown as capitals, with spaces and hyphens
 * ignored. Anything outside the alphabet is dropped rather than rejected, so
 * pasting "north-4821" from a chat does not strand the person on an error.
 */
export function normalizeCode(raw: string): string {
  const upper = raw.toUpperCase();
  let out = '';

  for (const character of upper) {
    if (CODE_ALPHABET.includes(character)) out += character;

    if (out.length === CODE_LENGTH) break;
  }

  return out;
}

/** S2b-2: two groups of four, as "K7QM-4WTR". */
export function displayCode(normalized: string): string {
  if (normalized.length <= 4) return normalized;

  return `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
}

/** S2b-3: "Find crew" stays disabled until 8 characters are entered. */
export function isCompleteCode(normalized: string): boolean {
  return normalized.length === CODE_LENGTH;
}
