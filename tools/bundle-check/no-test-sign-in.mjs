#!/usr/bin/env node
/**
 * The production-bundle check of local-sign-in (docs/local-sign-in.md).
 *
 *   node tools/bundle-check/no-test-sign-in.mjs <dist dir>
 *     fails if any file in an `expo export` made without EXPO_PUBLIC_TEST_SIGN_IN
 *     holds the sentinel, the test user's email or the password.
 *
 *   node tools/bundle-check/no-test-sign-in.mjs <dist dir> --expect-present
 *     the other way: fails unless an export made with EXPO_PUBLIC_TEST_SIGN_IN=1
 *     holds all three, so the first check cannot pass by searching the wrong
 *     place or the wrong encoding.
 *
 * It searches bytes, not text: the iOS bundle is Hermes bytecode, which keeps
 * an ASCII string as its plain bytes and other strings as UTF-16, so both
 * encodings are searched. The values are repeated here rather than imported
 * from src/lib/test-sign-in.ts, which only holds them behind the flag.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const NEEDLES = [
  'TEST_SIGN_IN_SENTINEL_7f3c9a1e',
  'test-user@local-sign-in.test',
  'local-sign-in-test-password',
];

const args = process.argv.slice(2);
const expectPresent = args.includes('--expect-present');
const dist = args.find(a => !a.startsWith('--'));

if (!dist) {
  console.error('Usage: no-test-sign-in.mjs <dist dir> [--expect-present]');
  process.exit(2);
}

function filesUnder(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);

    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

const files = filesUnder(dist);
const bundles = files.filter(f => /\.(hbc|js)$/.test(f));

if (bundles.length === 0) {
  console.error(`No .hbc or .js bundle under ${dist}: nothing to check, so this fails.`);
  process.exit(1);
}

/** needle -> the files that hold it */
const found = new Map(NEEDLES.map(n => [n, []]));

for (const file of files) {
  const bytes = readFileSync(file);

  for (const needle of NEEDLES) {
    const hit =
      bytes.includes(Buffer.from(needle, 'utf8')) || bytes.includes(Buffer.from(needle, 'utf16le'));

    if (hit) found.get(needle).push(relative(dist, file));
  }
}

console.log(`Searched ${files.length} files (${bundles.length} bundles) under ${dist}.`);

let failed = false;

for (const [needle, where] of found) {
  if (expectPresent && where.length === 0) {
    console.error(`MISSING "${needle}": the flag-on bundle should hold it.`);
    failed = true;
  } else if (!expectPresent && where.length > 0) {
    console.error(`FOUND "${needle}" in ${where.join(', ')}: test sign-in reached a production bundle.`);
    failed = true;
  } else {
    console.log(`ok ${expectPresent ? 'present' : 'absent'}: "${needle}"`);
  }
}

if (failed) process.exit(1);
