#!/usr/bin/env bash
# Makes the test user on the local Supabase (docs/local-sign-in.md).
# `npm run backend:seed-test-user`. Safe to run twice: an existing test user
# is deleted first (its rows in public.* go with it, by foreign-key cascade),
# so the user always starts as a brand-new person and the app sends them
# into onboarding. The user gets a first name and one open invitation to a
# seeded crew, so the launch table sends them to screen 2 (Invitations).
#
# It also makes the other people the Maestro flows sign in as, each in a crew
# of their own so flows cannot disturb each other (docs/local-sign-in.md,
# "The seeded people"), and fails if one is not in the state that table says.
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
  const CREWS = { home: 'Home Crew', challenges: 'Challenge Crew', ended: 'Ended Crew', pot: 'Pot Crew', noName: 'No Name Crew' };
  for (const name of [CREW_NAME, ...Object.values(CREWS)]) {
    await rest('DELETE', `/crews?name=eq.${encodeURIComponent(name)}`);
  }
  for (const u of users.filter((u) => u.email?.endsWith('@local-sign-in.test'))) {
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

  // ---- The people of the game-setup flows (.maestro/game-setup-*.yaml and start-a-crew.yaml). Each
  // is signed in by one flow only, because a flow changes its person's state.
  //   setup-new-crew  a name, no crew and no invitation: No crew yet.
  //   setup-no-game   a member, not the owner, of No Game Crew: Home, no game.
  //   setup-game-set  a member of Game Set Crew, whose game starts in two days,
  //                   so it has not started in a run that crosses midnight.
  //   setup-running   a member of Running Crew, whose game runs and repeats.
  //   setup-buy-in    a member of Buy-in Crew, which has no game.
  // "Maestro Crew" is the crew the first flow creates, deleted for a rerun.
  const setupMail = (key) => `setup-${key}@local-sign-in.test`;
  for (const name of ['No Game Crew', 'Game Set Crew', 'Running Crew', 'Buy-in Crew', 'Maestro Crew']) {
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
  await setupCrew('Buy-in Crew', await setupPerson('buy-in', 'Priya', true));
  const setCrewId = await setupCrew('Game Set Crew', await setupPerson('game-set', 'Priya', true));
  const runningCrewId = await setupCrew('Running Crew', await setupPerson('running', 'Priya', true));
  const today = new Date();
  const setupMidnight = (offset) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).toISOString();
  for (const [crewId, first] of [[setCrewId, 2], [runningCrewId, 0]]) {
    const [made] = await rest('POST', '/games', { crew_id: crewId, starts_at: setupMidnight(first),
      ends_at: setupMidnight(first + 7), repeats: true });
    const started = await rest('POST', '/rpc/start_game', { p_game_id: made.id, p_time_zone: setupZone });
    if (started?.status !== 'ok') throw new Error(`start_game for a game-setup crew answered ${JSON.stringify(started)}`);
  }
  console.log('Seeded the people of the game-setup flows: setup-new-crew, setup-no-game, setup-game-set, setup-running, setup-buy-in');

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

  // ---- The people the Home flows sign in as. Every date is a local day of
  // this machine, which is the simulator's day too.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const now = new Date();
  const midnight = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const localDay = (offset) => {
    const at = midnight(offset);
    return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  };
  const signIn = async (email) => (await call('POST', '/token?grant_type=password', { email, password: TEST_PASSWORD },
    { apikey: ANON_KEY, 'Content-Type': 'application/json' })).access_token;
  // A function called as a person, which must answer ok where it has a status.
  const as = async (person, fn, args) => {
    const answer = await rest('POST', `/rpc/${fn}`, args, person.token);
    if (answer?.status && answer.status !== 'ok') throw new Error(`${fn} as ${person.name} answered ${JSON.stringify(answer)}`);
    return answer;
  };
  // Onboarded: a launch goes to Home, not to the photo or Health screen.
  const member = async (key, name) => {
    const email = `${key}@local-sign-in.test`;
    const id = await makeUser(email, TEST_PASSWORD);
    const done = now.toISOString();
    await rest('PATCH', `/users?id=eq.${id}`, { first_name: name, last_name: 'Test', timezone: zone,
      photo_step_done_at: done, healthkit_connected_at: done });
    await rest('POST', '/user_profiles', { user_id: id, birth_year: 1990, sex: 'male', weight_kg: 80, goal: 'cut' });
    return { id, name, token: await signIn(email) };
  };

  const home = await member('home', 'Priya');
  const challenges = await member('challenges', 'Priya');
  const ended = await member('ended', 'Priya');
  const pot = await member('pot', 'Priya');
  // Crew-mates, shared by the crews. No flow signs in as them.
  const tyler = await member('mate-tyler', 'Tyler');
  const jonas = await member('mate-jonas', 'Jonas');
  const dan = await member('mate-dan', 'Dan');

  // Daily totals as a share of each target (scoring version 1). They go in
  // before start_game, so the timed close never sees a day without them.
  const items = Object.fromEntries((await rest('GET', '/scoring_items?scoring_version=eq.1&select=id,key')).map((i) => [i.key, i.id]));
  const full = { sleep: 480, walk: 9000, gym: 45, run: 5000, eat: 2400 };
  // A share under 1 is under target every day, so it holds no streak and
  // carries no multiplier. The home person's sleep is on target for the last
  // two whole days and today, which is a streak of three at the second step
  // (x1.25), so Your day has a chip, Item detail has a multiplier row to tap
  // and Multipliers has a live streak. It is worth 14 points, and the check
  // at the end of this script proves Priya is still 3rd.
  const onTarget = new Set([-2, -1, 0].map(localDay));
  const metric = (person, item, localDate, share) =>
    Math.round(full[item] * (person === home && item === 'sleep' && onTarget.has(localDate) ? 1 : share));
  const history = (person, share, from, to) => {
    const rows = [];
    for (let day = from; day <= to; day++) {
      const localDate = localDay(day);
      for (const item of Object.keys(full)) {
        rows.push({ user_id: person.id, scoring_item_id: items[item], local_date: localDate,
          value: metric(person, item, localDate, share), reported_at: `${localDate}T06:00:00Z` });
      }
    }
    return rows;
  };
  const running = [[home, 0.8], [challenges, 0.8], [tyler, 1], [jonas, 0.9], [dan, 0.7]];
  await rest('POST', '/daily_metrics', [
    ...running.flatMap(([person, share]) => history(person, share, -6, -1)),
    // The last ended game: Jonas won. The one before it: the ended user won.
    ...[[jonas, 1], [ended, 0.8], [dan, 0.7]].flatMap(([person, share]) => history(person, share, -12, -8)),
    ...[[ended, 1], [jonas, 0.8], [dan, 0.7]].flatMap(([person, share]) => history(person, share, -20, -15)),
  ]);

  const makeCrew = async (name, people) => {
    const [made] = await rest('POST', '/crews', { name });
    await rest('POST', '/crew_members', people.map((p, i) => ({ crew_id: made.id, user_id: p.id,
      role: i ? 'member' : 'owner', joined_at: midnight(-30).toISOString() })));
    return made.id;
  };
  // Days `first` to `last`, both played. `inPot` are the people in the pot.
  const makeGame = async (crewId, first, last, buyIn = 0, inPot = []) => {
    const [game] = await rest('POST', '/games', { crew_id: crewId, starts_at: midnight(first).toISOString(),
      ends_at: midnight(last + 1).toISOString(), time_zone: zone, buy_in_cents: buyIn });
    if (inPot.length) {
      await rest('POST', '/pot_choices', inPot.map((p) => ({ game_id: game.id, user_id: p.id, in_pot: true })));
    }
    const started = await rest('POST', '/rpc/start_game', { p_game_id: game.id, p_time_zone: zone });
    if (started.status !== 'ok') throw new Error(`start_game answered ${JSON.stringify(started)}`);
    await rest('POST', '/rpc/close_due_days', { p_game_id: game.id });
    return game.id;
  };

  const homeCrew = await makeCrew(CREWS.home, [home, tyler, jonas, dan]);
  const homeGame = await makeGame(homeCrew, -6, 5);
  const challengeGame = await makeGame(await makeCrew(CREWS.challenges, [challenges, tyler, jonas, dan]), -6, 5);
  const endedCrew = await makeCrew(CREWS.ended, [ended, jonas, dan]);
  const wonGame = await makeGame(endedCrew, -20, -15, 2000, [ended, jonas, dan]);
  const lostGame = await makeGame(endedCrew, -12, -8, 2000, [ended, jonas, dan]);
  const potGame = await makeGame(await makeCrew(CREWS.pot, [pot, jonas]), 1, 14, 2000);

  // Yesterday may still be open and today always is, so the people send them
  // as the phone does. Nobody has logged Rest today.
  for (const [person, share] of running) {
    await as(person, 'submit_daily_totals', { p_rows: [
      ...Object.keys(full).map((item) => ({ item, local_date: localDay(-1), value: metric(person, item, localDay(-1), share) })),
      ...['sleep', 'walk'].map((item) => ({ item, local_date: localDay(0), value: metric(person, item, localDay(0), share) })),
    ] });
  }

  // ---- Challenge Crew: one challenge waiting in each stage, on scores of
  // three days ago, which are final. Every other score is free to challenge.
  const ask = async (asker, owner, item) => {
    const [score] = await rest('GET', `/scored_items?game_id=eq.${challengeGame}&user_id=eq.${owner.id}` +
      `&scoring_item_id=eq.${items[item]}&local_date=eq.${localDay(-3)}&select=id`);
    if (!score) throw new Error(`${owner.name} has no ${item} score to challenge`);
    return (await as(asker, 'ask_challenge', { p_scored_item_id: score.id })).challenge_id;
  };
  const vote = async (id, choice, people) => {
    for (const p of people) await as(p, 'cast_challenge_vote', { p_challenge_id: id, p_vote: choice });
  };
  const prove = (id, owner) => as(owner, 'send_challenge_proof', { p_challenge_id: id, p_body: 'My watch has the whole night.' });
  // Asking: waits for the user's first vote.
  await ask(dan, jonas, 'sleep');
  // Proof: the user was challenged and has to send proof.
  await vote(await ask(jonas, challenges, 'walk'), 'yes', [tyler, dan]);
  // Voting: the user's vote is the last one, so it closes as struck.
  const struck = await ask(dan, tyler, 'sleep');
  await vote(struck, 'yes', [jonas, challenges]);
  await prove(struck, tyler);
  await vote(struck, 'strike', [jonas, dan]);
  // Closed as kept, and the user has not opened the result.
  const kept = await ask(dan, jonas, 'walk');
  await vote(kept, 'yes', [tyler, challenges]);
  await prove(kept, jonas);
  await vote(kept, 'keep', [tyler, dan, challenges]);

  // Data requests: one to answer, one shown, one declined.
  const request = async (asker, owner, item) => (await as(asker, 'ask_data_request',
    { p_game_id: challengeGame, p_owner_user_id: owner.id, p_item: item, p_period: 'game_so_far' })).request_id;
  await request(dan, challenges, 'sleep');
  await as(jonas, 'answer_data_request', { p_request_id: await request(challenges, jonas, 'sleep'), p_answer: 'shown' });
  await as(dan, 'answer_data_request', { p_request_id: await request(challenges, dan, 'walk'), p_answer: 'declined' });

  // Ended Crew: Jonas has marked paid the debt from the game the user won.
  const [owed] = await rest('GET', `/debts?game_id=eq.${wonGame}&payer_user_id=eq.${jonas.id}&select=id`);
  if (!owed) throw new Error('Jonas owes nothing from the game the ended user won');
  await as(jonas, 'mark_debt_paid', { p_debt_id: owed.id });

  // ---- No name from Apple: an account with no name and one invitation.
  const noNameEmail = 'no-name@local-sign-in.test';
  await makeUser(noNameEmail, TEST_PASSWORD);
  const noName = { name: 'no-name', token: await signIn(noNameEmail) };
  const [noNameCrew] = await rest('POST', '/crews', { name: CREWS.noName });
  await rest('POST', '/crew_members', { crew_id: noNameCrew.id, user_id: inviterId, role: 'owner' });
  const [noNameInvite] = await rest('POST', '/crew_invites', { crew_id: noNameCrew.id, created_by_user_id: inviterId });
  await as(noName, 'open_invite', { p_code: noNameInvite.code });

  // ---- Prove the states, as the people the flows sign in as.
  const expectWaiting = async (person, gameId, kinds, flags = {}) => {
    const waits = await as(person, 'what_waits', { p_game_id: gameId });
    const got = waits.rows.map((r) => r.kind).sort().join(', ');
    const flagsOk = Object.entries(flags).every(([key, value]) => waits[key] === value);
    if (got !== [...kinds].sort().join(', ') || !flagsOk) {
      throw new Error(`Expected ${kinds} and ${JSON.stringify(flags)} to wait, got ${JSON.stringify(waits)}`);
    }
  };
  const board = await as(home, 'game_board', { p_crew_id: homeCrew });
  const places = board.players.map((p) => `${p.place} ${p.first_name} ${p.total}`).join(', ');
  console.log(`Home Crew board: ${places}`);
  if (board.game?.state !== 'running' || board.players.find((p) => p.user_id === home.id)?.place !== 3) {
    throw new Error(`The home user should be 3rd in a running game, got ${places}`);
  }
  await expectWaiting(home, homeGame, []);
  // The sleep streak above, in the numbers home-day-and-log.yaml asserts on
  // Your day, Item detail and Multipliers: 8 base points at x1.25 is +10.
  // Read with `rest` and not `as`: this one answers with the day's status
  // ('final'), which is not the ok/not-ok status `as` checks for.
  const sleep = await rest('POST', '/rpc/my_item_detail',
    { p_game_id: homeGame, p_item: 'sleep', p_local_date: localDay(0) }, home.token);
  const got = { streak: sleep.streak, multiplier: Number(sleep.multiplier), total: sleep.total };
  console.log(`Home Crew sleep today: ${JSON.stringify(got)}`);
  if (got.streak !== 3 || got.multiplier !== 1.25 || got.total !== 10) {
    throw new Error(`The home user's sleep today should be a streak of 3 at x1.25 for 10 points, got ${JSON.stringify(got)}`);
  }
  await expectWaiting(challenges, challengeGame, ['challenge_vote', 'challenge_proof', 'challenge_proof_vote',
    'challenge_result', 'data_request', 'data_request_answered', 'data_request_answered']);
  await expectWaiting(ended, lostGame, ['debt_owed', 'debt_confirm'], { result_unseen: true });
  await expectWaiting(pot, potGame, ['pot_choice'], { pot_choice_unseen: true });
  console.log('Seeded the people of the Home flows: home, challenges, ended, pot, no-name');
})().catch((e) => { console.error(e.message); process.exit(1); });
JS
