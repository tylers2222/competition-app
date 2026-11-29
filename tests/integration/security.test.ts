/**
 * SPEC 7.2 and B-1, B-2, B-5, B-6: the database is the only thing stopping
 * one account reading or changing another's. The repo is public and the app
 * holds a public key, so these rules are the whole protection.
 */
import { describe, expect, it } from 'vitest';

import { ANSWERS, admin, makeAccount, makeCrew, openInviteAs } from './helpers/stack';

describe('one account cannot reach another', () => {
  it('B-5: cannot read a crew-mate\'s row, profile answers, timezone or health time', async () => {
    const owner = await makeAccount('Tyler', 'Stewart');
    const other = await makeAccount('Dan', 'Mills');
    const { code } = await makeCrew({ ownerId: owner.userId });

    const opening = await openInviteAs(other, code);

    const { error: joinError } = await other.client.rpc('join_crew', {
      p_opening_id: opening.opening_id,
      ...ANSWERS,
    });

    expect(joinError).toBeNull();

    // They are now in the same crew, which is the case the rule has to
    // survive: being a crew-mate buys a face, not the answers behind it.
    const { data: rows } = await other.client
      .from('users')
      .select('id, timezone, healthkit_connected_at');

    expect(rows?.map(row => row.id)).toEqual([other.userId]);

    const { data: profiles } = await other.client
      .from('user_profiles')
      .select('user_id, birth_year, sex, weight_kg, goal')
      .eq('user_id', owner.userId);

    expect(profiles).toEqual([]);
  });

  it('B-5: cannot change another account\'s row', async () => {
    const a = await makeAccount();
    const b = await makeAccount();

    await a.client.from('users').update({ first_name: 'Hacked' }).eq('id', b.userId);

    const { data } = await admin.from('users').select('first_name').eq('id', b.userId).single();
    expect(data?.first_name).not.toBe('Hacked');
  });

  it('X-7: cannot write profile answers directly, even its own', async () => {
    const a = await makeAccount();

    const { error } = await a.client
      .from('user_profiles')
      .insert({ user_id: a.userId, birth_year: 1990, sex: 'male', weight_kg: 80, goal: 'cut' });

    expect(error).not.toBeNull();
  });

  it('B-1: reading the invites table directly returns nothing', async () => {
    const a = await makeAccount();
    await makeCrew();

    const { data, error } = await a.client.from('crew_invites').select('id, code');
    // Refused outright, or allowed and empty. Either way no code leaks, and
    // listing codes is what the rule exists to stop.
    expect(error !== null || (data ?? []).length === 0).toBe(true);
  });

  it('B-2: cannot add itself to a crew, or make itself the owner', async () => {
    const a = await makeAccount();
    const { crewId } = await makeCrew();

    const { error: joinError } = await a.client
      .from('crew_members')
      .insert({ crew_id: crewId, user_id: a.userId, role: 'member' });

    expect(joinError).not.toBeNull();

    const { error: ownerError } = await a.client
      .from('crew_members')
      .insert({ crew_id: crewId, user_id: a.userId, role: 'owner' });

    expect(ownerError).not.toBeNull();

    const { data: members } = await admin
      .from('crew_members')
      .select('id')
      .eq('crew_id', crewId);

    expect(members).toEqual([]);
  });

  it('B-2: cannot make a crew, an invite or a game', async () => {
    const a = await makeAccount();

    const { error: crewError } = await a.client.from('crews').insert({ name: 'Mine' });
    expect(crewError).not.toBeNull();

    const { crewId } = await makeCrew();

    const { error: inviteError } = await a.client
      .from('crew_invites')
      .insert({ crew_id: crewId });

    expect(inviteError).not.toBeNull();

    const { error: gameError } = await a.client.from('games').insert({
      crew_id: crewId,
      starts_at: new Date().toISOString(),
      ends_at: new Date(Date.now() + 86_400_000).toISOString(),
    });

    expect(gameError).not.toBeNull();
  });

  it('B-6: a stranger reads nothing about a crew, its members or their faces', async () => {
    const owner = await makeAccount('Tyler', 'Stewart');
    const stranger = await makeAccount('Nobody', 'Here');
    const { crewId } = await makeCrew({ ownerId: owner.userId });

    const { data: crews } = await stranger.client.from('crews').select('id').eq('id', crewId);
    expect(crews ?? []).toEqual([]);

    const { data: members } = await stranger.client
      .from('crew_members')
      .select('id')
      .eq('crew_id', crewId);

    expect(members ?? []).toEqual([]);

    const { data: faces } = await stranger.client.rpc('crew_faces', { p_crew_id: crewId });
    expect(faces ?? []).toEqual([]);
  });

  it('7.2: a face shows a first name and a last initial, never a full last name', async () => {
    const owner = await makeAccount('Tyler', 'Stewart');
    const invitee = await makeAccount('Dan', 'Mills');
    const { crewId, code } = await makeCrew({ ownerId: owner.userId });

    // An open invitation is enough to see the faces, and nothing more.
    await openInviteAs(invitee, code);

    const { data } = await invitee.client.rpc('crew_faces', { p_crew_id: crewId });

    // SAFETY: crew_faces returns table (user_id, first_name, last_initial, photo_path, joined_at).
    const face = (data as { first_name: string; last_initial: string }[]).find(
      row => row.first_name === 'Tyler',
    );

    expect(face).toBeDefined();
    expect(face!.last_initial).toBe('S');
    expect(JSON.stringify(data)).not.toContain('Stewart');
  });
});
