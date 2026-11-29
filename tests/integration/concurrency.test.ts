/**
 * The two races that matter.
 *
 * Both run the calls at the same time rather than one after the other. A
 * sequential version of either passes against a function with no lock at
 * all, which would make the test worthless.
 */
import { describe, expect, it } from 'vitest';

import { ANSWERS, admin, makeAccount, makeCrew, openInviteAs } from './helpers/stack';

describe('two writes at once', () => {
  it('a double tap on Continue makes one membership and one profile, not two', async () => {
    const person = await makeAccount();
    const { crewId, code } = await makeCrew();
    const opening = await openInviteAs(person, code);

    // X-6 puts a spinner on the button, but a dropped reply and a second
    // tap can still put two of these in flight, so the database has to be
    // the thing that stops it.
    const both = await Promise.all([
      person.client.rpc('join_crew', { p_opening_id: opening.opening_id, ...ANSWERS }),
      person.client.rpc('join_crew', { p_opening_id: opening.opening_id, ...ANSWERS }),
    ]);

    // SAFETY: join_crew returns table (status text, crew_id uuid).
    const statuses = both
      .map(result => (result.data as { status: string }[] | null)?.[0]?.status)
      .filter(Boolean)
      .sort();

    // One wins. The other either loses the race or is told it is already a
    // member; both are correct, and neither may produce a second row.
    expect(statuses).toContain('ok');

    const { data: members } = await admin
      .from('crew_members')
      .select('id')
      .eq('crew_id', crewId)
      .eq('user_id', person.userId);

    expect(members).toHaveLength(1);

    const { data: profiles } = await admin
      .from('user_profiles')
      .select('id')
      .eq('user_id', person.userId);

    expect(profiles).toHaveLength(1);
  });

  it('B-4: two accounts race for the last place, and exactly one gets it', async () => {
    const { crewId, code } = await makeCrew();

    // Fill it to seven, so there is exactly one place left.
    for (let index = 0; index < 7; index++) {
      const member = await makeAccount(`Member${index}`);
      const opening = await openInviteAs(member, code);
      await member.client.rpc('join_crew', { p_opening_id: opening.opening_id, ...ANSWERS });
    }

    const first = await makeAccount('First');
    const second = await makeAccount('Second');
    const firstOpening = await openInviteAs(first, code);
    const secondOpening = await openInviteAs(second, code);

    const results = await Promise.all([
      first.client.rpc('join_crew', { p_opening_id: firstOpening.opening_id, ...ANSWERS }),
      second.client.rpc('join_crew', { p_opening_id: secondOpening.opening_id, ...ANSWERS }),
    ]);

    // SAFETY: join_crew returns table (status text, crew_id uuid).
    const statuses = results
      .map(result => (result.data as { status: string }[] | null)?.[0]?.status)
      .sort();

    expect(statuses).toEqual(['crew_full', 'ok']);

    const { data: members } = await admin
      .from('crew_members')
      .select('id')
      .eq('crew_id', crewId);

    expect(members).toHaveLength(8);
  });
});
