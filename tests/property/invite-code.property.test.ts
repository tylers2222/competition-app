/**
 * PROOF for #12 (needsDb). Invite codes, on both sides of the wire: the generator in the database
 * that makes them, and the pure functions on the phone that read them.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  CODE_ALPHABET,
  CODE_LENGTH,
  displayCode,
  isCompleteCode,
  normalizeCode,
} from '../../src/lib/invite-code';
import { sql } from '../integration/helpers/stack';

/** SPEC screen 2b: capitals and digits, with the look-alikes removed. */
const LOOKALIKES = ['0', 'O', '1', 'I', 'L'];

describe('the generator in the database', () => {
  it('makes 8 characters, drawn only from the alphabet without look-alikes', async () => {
    const rows = await sql<{ code: string }>(
      'select public.generate_invite_code() as code from generate_series(1, 2000)',
    );

    expect(rows).toHaveLength(2000);

    for (const { code } of rows) {
      expect(code).toHaveLength(CODE_LENGTH);
      expect(code).toMatch(/^[A-HJKM-NP-Z2-9]{8}$/);

      for (const lookalike of LOOKALIKES) expect(code).not.toContain(lookalike);
    }
  });

  it('does not repeat itself in 10,000 codes', async () => {
    // 31^8 is about 850 billion, so a collision here would mean the
    // generator is not drawing uniformly rather than bad luck.
    const rows = await sql<{ distinct_codes: string; total: string }>(`
      with generated as (
        select public.generate_invite_code() as code from generate_series(1, 10000)
      )
      select count(distinct code)::text as distinct_codes, count(*)::text as total from generated
    `);

    expect(rows[0]!.distinct_codes).toBe('10000');
    expect(rows[0]!.total).toBe('10000');
  });

  it('the column refuses a code with a look-alike in it', async () => {
    for (const lookalike of LOOKALIKES) {
      const bad = (lookalike + 'ABCDEFG').slice(0, CODE_LENGTH);
      await expect(
        sql('insert into public.crew_invites (crew_id, code) values (gen_random_uuid(), $1)', [bad]),
      ).rejects.toThrow();
    }
  });
});

describe('reading a code on the phone', () => {
  it('normalizing never produces a character outside the alphabet', () => {
    fc.assert(
      fc.property(fc.string(), raw => {
        const normalized = normalizeCode(raw);
        expect(normalized.length).toBeLessThanOrEqual(CODE_LENGTH);

        for (const character of normalized) expect(CODE_ALPHABET).toContain(character);
      }),
      { numRuns: 2000 },
    );
  });

  it('a real code survives spaces, hyphens and any casing', () => {
    const codeArbitrary = fc
      .array(fc.constantFrom(...CODE_ALPHABET.split('')), {
        minLength: CODE_LENGTH,
        maxLength: CODE_LENGTH,
      })
      .map(characters => characters.join(''));

    fc.assert(
      fc.property(codeArbitrary, fc.boolean(), (code, lower) => {
        const typed = displayCode(code);
        const messy = ` ${lower ? typed.toLowerCase() : typed} `;
        expect(normalizeCode(messy)).toBe(code);
        expect(isCompleteCode(normalizeCode(messy))).toBe(true);
      }),
      { numRuns: 2000 },
    );
  });

  it('S2b-3: only a full 8 characters counts as complete', () => {
    fc.assert(
      fc.property(fc.string(), raw => {
        const normalized = normalizeCode(raw);
        expect(isCompleteCode(normalized)).toBe(normalized.length === CODE_LENGTH);
      }),
      { numRuns: 1000 },
    );
  });

  it('S2b-2: a complete code always displays as two groups of four', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 8 }), raw => {
        const normalized = normalizeCode(raw);

        if (!isCompleteCode(normalized)) return;
        const shown = displayCode(normalized);
        expect(shown).toHaveLength(9);
        expect(shown[4]).toBe('-');
        expect(normalizeCode(shown)).toBe(normalized);
      }),
      { numRuns: 1000 },
    );
  });
});
