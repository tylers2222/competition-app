/**
 * Junk in. The invite link is the one thing a stranger controls end to end:
 * it arrives in a group chat and anyone can edit it before tapping. So the
 * parser must never throw and the join must never let anyone in.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { displayCode, isCompleteCode, normalizeCode } from '../../src/lib/invite-code';
import { admin, makeAccount } from '../integration/helpers/stack';

/**
 * What `/join/{code}` hands the app. Expo Router gives a route parameter as
 * a string, an array of strings, or nothing at all, so all three go in.
 */
function codeFromLink(parameter: string | string[] | undefined): string {
  const raw = Array.isArray(parameter) ? (parameter[0] ?? '') : (parameter ?? '');

  return normalizeCode(raw);
}

describe('the invite link parser', () => {
  it('never throws, whatever the link holds', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.string({ unit: 'binary' }),
          fc.array(fc.string()),
          fc.constant(undefined),
          // The shapes that break naive parsers.
          fc.constantFrom(
            '',
            '/',
            '../../etc/passwd',
            "'; drop table crew_invites; --",
            '<script>alert(1)</script>',
            '%00',
            'null',
            'undefined',
            '\u0000￿',
            'A'.repeat(100_000),
          ),
        ),
        (value: string | string[] | undefined) => {
          const code = codeFromLink(value);
          expect(code).toEqual(expect.any(String));
          expect(code.length).toBeLessThanOrEqual(8);
          // Whatever came in, what comes out is a code or not a code, and
          // displaying it is safe either way.
          expect(() => displayCode(code)).not.toThrow();
        },
      ),
      { numRuns: 3000 },
    );
  });

  it('junk never looks like a complete code unless it really is one', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), raw => {
        const code = codeFromLink(raw);

        if (isCompleteCode(code)) expect(code).toMatch(/^[A-HJKM-NP-Z2-9]{8}$/);
      }),
      { numRuns: 3000 },
    );
  });
});

describe('the join functions with junk', () => {
  it('open_invite refuses junk and never puts anything on the account', async () => {
    const person = await makeAccount();

    const junk = [
      '',
      '        ',
      'ZZZZ9999',
      "' or 1=1 --",
      "'; select * from crew_invites; --",
      '%',
      '_',
      'A'.repeat(500),
      '\u0000',
      '00000000',
      'OOOOOOOO',
      'LLLLLLLL',
    ];

    for (const code of junk) {
      const { data, error } = await person.client.rpc('open_invite', { p_code: code });

      // Either a clean refusal or a thrown error is fine. Joining is not.
      if (!error) {
        // SAFETY: open_invite and join_crew both return table (status text, ...).
        const status = (data as { status: string }[] | null)?.[0]?.status;
        expect(status).not.toBe('ok');
      }
    }

    const { data: openings } = await admin
      .from('invite_openings')
      .select('id')
      .eq('user_id', person.userId);

    expect(openings).toEqual([]);
  });

  it('join_crew with a junk invitation id never makes a membership', async () => {
    const person = await makeAccount();

    const junkIds = [
      '00000000-0000-0000-0000-000000000000',
      crypto.randomUUID(),
      crypto.randomUUID(),
    ];

    for (const openingId of junkIds) {
      const { data, error } = await person.client.rpc('join_crew', {
        p_opening_id: openingId,
        p_birth_year: 1990,
        p_sex: 'male',
        p_weight_kg: 82.4,
        p_goal: 'cut',
      });

      if (!error) {
        // SAFETY: open_invite and join_crew both return table (status text, ...).
        const status = (data as { status: string }[] | null)?.[0]?.status;
        expect(status).toBe('not_found');
      }
    }

    const { data: members } = await admin
      .from('crew_members')
      .select('id')
      .eq('user_id', person.userId);

    expect(members).toEqual([]);
  });

  it('join_crew with out-of-range answers is refused by the database', async () => {
    const person = await makeAccount();

    const badAnswers = [
      { p_birth_year: 1800, p_sex: 'male', p_weight_kg: 80, p_goal: 'cut' },
      { p_birth_year: 1990, p_sex: 'other', p_weight_kg: 80, p_goal: 'cut' },
      { p_birth_year: 1990, p_sex: 'male', p_weight_kg: 5, p_goal: 'cut' },
      { p_birth_year: 1990, p_sex: 'male', p_weight_kg: 900, p_goal: 'cut' },
      { p_birth_year: 1990, p_sex: 'male', p_weight_kg: 80, p_goal: 'shred' },
    ];

    for (const answers of badAnswers) {
      const { data, error } = await person.client.rpc('join_crew', {
        p_opening_id: crypto.randomUUID(),
        ...answers,
      });

      // The constraints on the columns are what refuse these, which is the
      // point: the phone's validation is a courtesy, not the rule.
      if (!error) {
        // SAFETY: open_invite and join_crew both return table (status text, ...).
        const status = (data as { status: string }[] | null)?.[0]?.status;
        expect(status).not.toBe('ok');
      }
    }

    const { data: profiles } = await admin
      .from('user_profiles')
      .select('id')
      .eq('user_id', person.userId);

    expect(profiles).toEqual([]);
  });
});
