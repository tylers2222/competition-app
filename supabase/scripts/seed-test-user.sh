#!/usr/bin/env bash
# Makes the test user on the local Supabase (docs/local-sign-in.md).
# `npm run backend:seed-test-user`. Safe to run twice: an existing test user
# is deleted first (its rows in public.* go with it, by foreign-key cascade),
# so the user always starts as a brand-new person and the app sends them
# into onboarding.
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

node - << 'JS'
const { API_URL, SERVICE_ROLE_KEY, ANON_KEY, TEST_EMAIL, TEST_PASSWORD } = process.env;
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
  for (const u of users.filter((u) => u.email === TEST_EMAIL)) {
    await call('DELETE', `/admin/users/${u.id}`);
    console.log(`Deleted the old test user ${u.id}`);
  }
  const made = await call('POST', '/admin/users', { email: TEST_EMAIL, password: TEST_PASSWORD, email_confirm: true });
  console.log(`Made the test user ${TEST_EMAIL} (${made.id ?? made.user?.id})`);
  // Prove the app's own path works: a password sign-in with the anon key.
  const session = await call('POST', '/token?grant_type=password', { email: TEST_EMAIL, password: TEST_PASSWORD },
    { apikey: ANON_KEY, 'Content-Type': 'application/json' });
  if (!session.access_token) throw new Error('The password sign-in gave no session token');
  console.log(`Signed in as ${session.user.email}: session token received`);
})().catch((e) => { console.error(e.message); process.exit(1); });
JS
