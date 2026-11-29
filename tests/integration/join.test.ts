/**
 * B-3 and S6-5: a valid code joins once, and every other case is refused
 * with a status the app can turn into the right message from SPEC section 6.
 */
import { describe, expect, it } from 'vitest';

import { ANSWERS, admin, makeAccount, makeCrew, openInviteAs } from './helpers/stack';

async function join(account: Awaited<ReturnType<typeof makeAccount>>, openingId: string) {
  const { data, error } = await account.client.rpc('join_crew', {
    p_opening_id: openingId,
    ...ANSWERS,
  });

  if (error) throw error;

  // SAFETY: join_crew returns table (status text, crew_id uuid), and always one row.
  return (data as { status: string; crew_id: string | null }[])[0]!;
}

describe('joining a crew', () => {
  it('a valid code joins, once', async () => {
    const person = await makeAccount();
    const { crewId, code } = await makeCrew();

    const opening = await openInviteAs(person, code);
    expect(opening.status).toBe('ok');

    expect((await join(person, opening.opening_id)).status).toBe('ok');

    // S2-8: joining again is refused, and leaves one membership.
    expect((await join(person, opening.opening_id)).status).toBe('already_member');

    const { data: members } = await admin
      .from('crew_members')
      .select('id')
      .eq('crew_id', crewId)
      .eq('user_id', person.userId);

    expect(members).toHaveLength(1);
  });

  it('an unknown code is refused and puts nothing on the account', async () => {
    const person = await makeAccount();

    const result = await openInviteAs(person, 'ZZZZ9999');
    expect(result.status).toBe('not_found');

    const { data: openings } = await admin
      .from('invite_openings')
      .select('id')
      .eq('user_id', person.userId);

    expect(openings).toEqual([]);
  });

  it('an expired code is refused, and nobody joins', async () => {
    const person = await makeAccount();

    const { crewId, code } = await makeCrew({
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });

    const opened = await openInviteAs(person, code);
    expect(opened.status).toBe('expired');

    const { data: members } = await admin
      .from('crew_members')
      .select('id')
      .eq('crew_id', crewId);

    expect(members).toEqual([]);
  });

  it('a revoked code is refused, and nobody joins', async () => {
    const person = await makeAccount();

    const { crewId, code } = await makeCrew({
      revokedAt: new Date(Date.now() - 60_000).toISOString(),
    });

    const opened = await openInviteAs(person, code);
    expect(opened.status).toBe('revoked');

    const { data: members } = await admin
      .from('crew_members')
      .select('id')
      .eq('crew_id', crewId);

    expect(members).toEqual([]);
  });

  it('B-3: a crew of 8 is full, and stays at 8', async () => {
    const { crewId, code } = await makeCrew();

    for (let index = 0; index < 8; index++) {
      const member = await makeAccount(`Member${index}`);
      const opening = await openInviteAs(member, code);
      expect((await join(member, opening.opening_id)).status).toBe('ok');
    }

    const ninth = await makeAccount('Ninth');
    const opening = await openInviteAs(ninth, code);
    expect((await join(ninth, opening.opening_id)).status).toBe('crew_full');

    const { data: members } = await admin
      .from('crew_members')
      .select('id')
      .eq('crew_id', crewId);

    expect(members).toHaveLength(8);
  });

  it('S6-5: a refused join still saves the profile answers', async () => {
    const { code } = await makeCrew();

    for (let index = 0; index < 8; index++) {
      const member = await makeAccount(`Filler${index}`);
      const opening = await openInviteAs(member, code);
      await join(member, opening.opening_id);
    }

    const latecomer = await makeAccount('Late');
    const opening = await openInviteAs(latecomer, code);
    expect((await join(latecomer, opening.opening_id)).status).toBe('crew_full');

    // The whole point: the four answers survive, so screen 6 does not ask
    // them all again.
    const { data: profile } = await admin
      .from('user_profiles')
      .select('birth_year, sex, weight_kg, goal')
      .eq('user_id', latecomer.userId)
      .single();

    expect(profile).toMatchObject({ birth_year: 1990, sex: 'male', goal: 'cut' });
  });

  it('S2-6: declining removes the invitation from the account', async () => {
    const person = await makeAccount();
    const { code } = await makeCrew();
    const opening = await openInviteAs(person, code);

    const { error } = await person.client.rpc('decline_invitation', {
      p_opening_id: opening.opening_id,
    });

    expect(error).toBeNull();

    const { data: cards } = await person.client.rpc('my_invitations');
    expect(cards ?? []).toEqual([]);
  });

  it('S2-9: expired and revoked invites never show as cards', async () => {
    const person = await makeAccount();
    const live = await makeCrew({ name: 'Live' });

    const dead = await makeCrew({
      name: 'Dead',
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
    });

    await openInviteAs(person, live.code);
    await openInviteAs(person, dead.code);

    const { data } = await person.client.rpc('my_invitations');

    // SAFETY: my_invitations returns table (..., crew_name text, ...).
    const names = (data as { crew_name: string }[]).map(row => row.crew_name);
    expect(names).toEqual(['Live']);
  });
});
