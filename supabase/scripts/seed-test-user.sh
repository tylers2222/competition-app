#!/usr/bin/env bash
# Makes the test user on the local Supabase (docs/local-sign-in.md).
# `npm run backend:seed-test-user`. Safe to run twice: an existing test user
# is deleted first (its rows in public.* go with it, by foreign-key cascade),
# so the user always starts as a brand-new person and the app sends them
# into onboarding. The user gets a first name and one open invitation to a
# seeded crew, so the launch table sends them to screen 2 (Invitations).
#
# Refuses any address that is not on this machine: the credentials are
# public, and the user must never exist on a real project.
set -euo pipefail
cd "$(dirname "$0")/../.."
# shellcheck source=supabase/scripts/local-env.sh
. supabase/scripts/local-env.sh
read_local_env

# Must match TEST_SIGN_IN in src/lib/test-sign-in.ts.
export TEST_EMAIL="test-user@local-sign-in.test"
export TEST_PASSWORD="local-sign-in-test-password"
# The person who invited the test user, and their crew. Nobody signs in as
# the inviter; the password only satisfies the admin API.
export INVITER_EMAIL="inviter@local-sign-in.test"
export CREW_NAME="Local Test Crew"

node - << 'JS'
const { API_URL, SERVICE_ROLE_KEY, ANON_KEY, TEST_EMAIL, TEST_PASSWORD, INVITER_EMAIL, CREW_NAME } = process.env;
const host = new URL(API_URL).hostname;
if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
  console.error(`Refusing to seed ${API_URL}: the test user is for a local Supabase only.`);
  process.exit(1);
}
const admin = { apikey: SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' };
const call = async (method, path, body, headers = admin) => {
  const res = await fetch(`${API_URL}/auth/v1${path}`, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
};
// PostgREST, as the service key (the owner script of SPEC 7.2) or as a person.
const rest = async (method, path, body, token = SERVICE_ROLE_KEY) => {
  const res = await fetch(`${API_URL}/rest/v1${path}`, {
    method,
    headers: { apikey: token === SERVICE_ROLE_KEY ? SERVICE_ROLE_KEY : ANON_KEY, Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
};
(async () => {
  // Auth starts lazily on the native runtime, so the first request can wait.
  const listUsers = async () => {
    const all = [];
    for (let page = 1; ; page++) {
      const { users } = await call('GET', `/admin/users?page=${page}&per_page=200`);
      all.push(...users);
      if (users.length < 200) return all;
    }
  };
  let users;
  for (let attempt = 1; !users; attempt++) {
    try {
      users = await listUsers();
    } catch (e) {
      if (attempt >= 30) throw e;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  // Start clean: the old crew (its members, game, invite and invitations go
  // with it by cascade), then the old test user and inviter.
  await rest('DELETE', `/crews?name=eq.${encodeURIComponent(CREW_NAME)}`);
  for (const u of users.filter((u) => u.email === TEST_EMAIL || u.email === INVITER_EMAIL)) {
    await call('DELETE', `/admin/users/${u.id}`);
    console.log(`Deleted the old user ${u.email} (${u.id})`);
  }
  const makeUser = async (email, password) => {
    const made = await call('POST', '/admin/users', { email, password, email_confirm: true });
    return made.id ?? made.user.id;
  };
  const userId = await makeUser(TEST_EMAIL, TEST_PASSWORD);
  console.log(`Made the test user ${TEST_EMAIL} (${userId})`);
  // Prove the app's own path works: a password sign-in with the anon key.
  const session = await call('POST', '/token?grant_type=password', { email: TEST_EMAIL, password: TEST_PASSWORD },
    { apikey: ANON_KEY, 'Content-Type': 'application/json' });
  if (!session.access_token) throw new Error('The password sign-in gave no session token');
  console.log(`Signed in as ${session.user.email}: session token received`);

  // A brand-new person who signed in once: Apple gave a name (else the
  // launch table asks for one), nothing else is answered.
  await rest('PATCH', `/users?id=eq.${userId}`, { first_name: 'Test', last_name: 'User' }, session.access_token);

  // ---- The people of the game-setup flows (.maestro/game-setup-*.yaml). Each
  // is signed in by one flow only, because a flow changes its person's state.
  //   setup-new-crew  a name, no crew and no invitation: No crew yet.
  //   setup-no-game   a member, not the owner, of No Game Crew: Home, no game.
  //   setup-game-set  a member of Game Set Crew, whose game starts tomorrow.
  // "Maestro Crew" is the crew the first flow creates, deleted for a rerun.
  const setupMail = (key) => `setup-${key}@local-sign-in.test`;
  for (const name of ['No Game Crew', 'Game Set Crew', 'Maestro Crew']) {
    await rest('DELETE', `/crews?name=eq.${encodeURIComponent(name)}`);
  }
  for (const u of (await listUsers()).filter((u) => /^setup-.*@local-sign-in\.test$/.test(u.email ?? ''))) {
    await call('DELETE', `/admin/users/${u.id}`);
  }
  const setupZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const setupPerson = async (key, name, onboarded) => {
    const id = await makeUser(setupMail(key), TEST_PASSWORD);
    const done = onboarded ? new Date().toISOString() : null;
    await rest('PATCH', `/users?id=eq.${id}`, { first_name: name, last_name: 'Test', timezone: setupZone,
      photo_step_done_at: done, healthkit_connected_at: done });
    if (onboarded) {
      await rest('POST', '/user_profiles', { user_id: id, birth_year: 1990, sex: 'male', weight_kg: 80, goal: 'cut' });
    }
    return id;
  };
  await setupPerson('new-crew', 'Robin', false);
  const setupOwner = await setupPerson('owner', 'Sam', true);
  const setupCrew = async (name, memberId) => {
    const [made] = await rest('POST', '/crews', { name });
    await rest('POST', '/crew_members', [{ crew_id: made.id, user_id: setupOwner, role: 'owner' },
      { crew_id: made.id, user_id: memberId, role: 'member' }]);
    await rest('POST', '/crew_invites', { crew_id: made.id, created_by_user_id: setupOwner });
    return made.id;
  };
  await setupCrew('No Game Crew', await setupPerson('no-game', 'Priya', true));
  const setCrewId = await setupCrew('Game Set Crew', await setupPerson('game-set', 'Priya', true));
  const today = new Date();
  const setupMidnight = (offset) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).toISOString();
  const [setGame] = await rest('POST', '/games', { crew_id: setCrewId, starts_at: setupMidnight(1), ends_at: setupMidnight(8) });
  const setStarted = await rest('POST', '/rpc/start_game', { p_game_id: setGame.id, p_time_zone: setupZone });
  if (setStarted?.status !== 'ok') throw new Error(`start_game for Game Set Crew answered ${JSON.stringify(setStarted)}`);
  console.log('Seeded the people of the game-setup flows: setup-new-crew, setup-no-game, setup-game-set');

  // One open invitation, so screen 2 has a card to join: an inviter who owns
  // a crew with a game, an invite code, and the code opened by the test user
  // through open_invite, as the app does when a link is opened.
  const inviterId = await makeUser(INVITER_EMAIL, `${TEST_PASSWORD}-inviter`);
  await rest('PATCH', `/users?id=eq.${inviterId}`, { first_name: 'Sam', last_name: 'Inviter' });
  const [crew] = await rest('POST', '/crews', { name: CREW_NAME });
  await rest('POST', '/crew_members', { crew_id: crew.id, user_id: inviterId, role: 'owner' });
  const day = 86_400_000;
  const [upcoming] = await rest('POST', '/games', { crew_id: crew.id, starts_at: new Date(Date.now() + day).toISOString(),
    ends_at: new Date(Date.now() + 14 * day).toISOString() });
  // Gives the game its dates, so Home shows it as one that has not started.
  const setUp = await rest('POST', '/rpc/start_game', { p_game_id: upcoming.id,
    p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (setUp?.status !== 'ok') throw new Error(`start_game answered ${JSON.stringify(setUp)}`);
  const [invite] = await rest('POST', '/crew_invites', { crew_id: crew.id, created_by_user_id: inviterId });
  const [opened] = await rest('POST', '/rpc/open_invite', { p_code: invite.code }, session.access_token);
  if (opened?.status !== 'ok') throw new Error(`open_invite answered ${JSON.stringify(opened)}`);
  const invitations = await rest('POST', '/rpc/my_invitations', {}, session.access_token);
  if (invitations.length !== 1) throw new Error(`Expected one invitation, got ${JSON.stringify(invitations)}`);
  console.log(`Invited the test user to ${CREW_NAME} by ${invitations[0].inviter_first_name}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
JS
