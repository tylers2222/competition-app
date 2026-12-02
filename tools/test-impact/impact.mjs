#!/usr/bin/env node
// Test impact analysis for pull requests: which Vitest files or Maestro flows
// a change affects, and why. CI runs it in the Tests and maestro-ios jobs.
//
//   node tools/test-impact/impact.mjs --suite vitest|maestro --event <github event>
//     [--base <base sha>] [--json <path>] [--summary <path>]
//
// A pull request runs what its changed files reach. Every other event runs the
// full suite. A shared input forces the full suite. Any error gives mode
// "fallback", which also runs the full suite: never zero tests by mistake.
//
// The JSON written to --json is { suite, mode, reason, run, needsDb } where
// mode is impacted, full or fallback, and run lists the test files or flow
// files to run in impacted mode. --summary gets the Markdown for the job.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const MAP_FILE = 'tools/test-impact/flow-map.json';
const FLOW_DIR = '.maestro';

// Test helpers start or reach the local Supabase.
const HELPER = /^tests\/(.+\/)?helpers\//;

// A change to one of these runs every test and every flow.
const SHARED = [
  [/^package\.json$/, 'dependencies (package.json)'],
  [/^package-lock\.json$/, 'dependencies (lockfile)'],
  [/^app\.json$/, 'app config'],
  [/^(vitest|vite)\.config\.[cm]?[jt]s$/, 'Vitest config'],
  [/^tsconfig[^/]*\.json$/, 'TypeScript config'],
  [/^babel\.config\.[cm]?js$/, 'Babel config'],
  [/^metro\.config\.[cm]?js$/, 'Metro config'],
  [HELPER, 'test helper'],
  [/^\.maestro\/subflows\//, 'Maestro subflow shared by the flows'],
  [/^src\/lib\/backend\.ts$/, 'backend client'],
  [/^src\/theme\//, 'theme'],
  [/^src\/(.+\/)?[^/]*theme[^/]*$/i, 'theme'],
  [/^src\/app\/_layout\.tsx$/, 'root layout'],
  [/^\.github\/workflows\//, 'CI workflow'],
  [/^tools\/test-impact\//, 'the impact script or the flow map'],
];

// Every other path has a kind, which says what it can affect. A path with no
// kind is not covered by these rules, so it runs everything.
const KINDS = [
  [/^supabase\//, 'database'],
  [/^src\//, 'app'],
  [/^assets\//, 'app'],
  [/^tests\/(integration|property|fuzz)\//, 'test'],
  [/^\.maestro\/[^/]+\.ya?ml$/, 'flow'],
  [/^docs\//, 'docs'],
  [/^web\//, 'docs'],
  [/^\.claude\//, 'docs'],
  [/(^|\/)[^/]+\.md$/, 'docs'],
  [/^LICENSE$/, 'docs'],
  [/^\.env\.example$/, 'docs'],
  [/^tools\/oxlint\//, 'lint'],
  [/^oxlint\.config\.ts$/, 'lint'],
  [/^\.githooks\//, 'lint'],
  [/^\.gitignore$/, 'lint'],
];

const NOT_RUN_BY = {
  vitest: {
    flow: 'a Maestro flow, not a Vitest input',
    docs: 'docs, which no test reads',
    lint: 'lint config, which the Lint job checks',
  },
  maestro: {
    test: 'a Vitest file, which no flow runs',
    docs: 'docs, which the app does not ship',
    lint: 'lint config, which the Lint job checks',
  },
};

function parseArgs(argv) {
  const args = new Map();

  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`bad argument ${argv[i]}`);
    args.set(argv[i].slice(2), argv[i + 1]);
  }

  return args;
}

function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

function changedFiles(base) {
  if (!base) throw new Error('no base commit given');

  if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('the clone is shallow, so the merge base is unknown');

  const mergeBase = git('merge-base', base, 'HEAD');
  const names = git('diff', '--name-only', '--no-renames', mergeBase, 'HEAD');

  return { mergeBase, files: names ? names.split('\n') : [] };
}

function sharedRule(file) {
  const hit = SHARED.find(([pattern]) => pattern.test(file));

  return hit ? hit[1] : undefined;
}

function kindOf(file) {
  const hit = KINDS.find(([pattern]) => pattern.test(file));

  return hit ? hit[1] : undefined;
}

function walk(dir) {
  if (!existsSync(path.join(ROOT, dir))) return [];

  return readdirSync(path.join(ROOT, dir), { recursive: true }).map((name) => path.posix.join(dir, String(name).split(path.sep).join('/')));
}

function allTestFiles() {
  return ['tests/integration', 'tests/property', 'tests/fuzz']
    .flatMap(walk)
    .filter((file) => file.endsWith('.test.ts'))
    .sort();
}

function allFlows() {
  return readdirSync(path.join(ROOT, FLOW_DIR), { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

// The full-run reason when a shared or unknown file changed, else undefined.
function forcedFull(files) {
  const reasons = [];

  for (const file of files) {
    const rule = sharedRule(file);

    if (rule) reasons.push(`${file} is a shared input (${rule})`);
    else if (!kindOf(file)) reasons.push(`${file} is not covered by the impact rules`);
  }

  return reasons.length ? reasons.join('; ') : undefined;
}

// ---- Vitest: the import graph Vitest itself builds for `vitest related`.

async function vitestImpact(files) {
  const forced = forcedFull(files);

  if (forced) return { mode: 'full', reason: forced };

  const database = files.filter((file) => kindOf(file) === 'database');

  if (database.length) return { mode: 'full', reason: `${database.join(', ')} changed: the import graph does not link SQL to tests, so every database test runs` };

  const inputs = files.filter((file) => ['app', 'test'].includes(kindOf(file)));
  const deleted = inputs.filter((file) => !existsSync(path.join(ROOT, file)));

  if (deleted.length) return { mode: 'full', reason: `${deleted.join(', ')} was deleted, and Vitest's graph cannot see a test that still imports it` };

  if (!inputs.length) return { mode: 'impacted', reason: 'no changed file is a Vitest input', run: [], why: new Map() };

  const { createVitest } = await import('vitest/node');
  const vitest = await createVitest('test', { watch: false, run: true, related: inputs, passWithNoTests: true });

  try {
    const specs = await vitest.getRelevantTestSpecifications([]);
    const why = new Map();
    const db = [];

    for (const spec of specs) {
      const test = path.relative(ROOT, spec.moduleId);
      const deps = await vitest.specifications.getTestDependencies(spec);
      const reached = new Set([...deps].map((dep) => path.relative(ROOT, dep)));
      const causes = inputs.filter((file) => file === test || reached.has(file));

      if (!causes.length) throw new Error(`Vitest selected ${test} but none of its imports changed`);

      // A test helper (tests/integration/helpers/stack.ts) connects to the
      // local Supabase, so a test that reaches one needs the database, in
      // whichever folder the test lives.
      if ([...reached].some((dep) => HELPER.test(dep))) db.push(test);

      why.set(test, causes[0] === test ? `the test itself changed${causes.length > 1 ? `; imports ${causes.slice(1).join(', ')}` : ''}` : `imports ${causes.join(', ')}`);
    }

    const run = [...why.keys()].sort();

    return { mode: 'impacted', reason: `${run.length} test file(s) import a changed file`, run, why, needsDb: db.length > 0 };
  } finally {
    await vitest.close();
  }
}

// ---- Maestro: the flow map plus the import graph of src/ from each screen.

const IMPORT = /(?:\bfrom\s*|\bimport\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)(['"])([^'"]+)\1/g;
const NON_LITERAL = /\b(?:import|require)\s*\(\s*[^'"\s)]/;
const EXTENSIONS = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js'];

function resolveImport(from, spec) {
  let base;

  if (spec.startsWith('@/')) base = path.posix.join('src', spec.slice(2));
  else if (spec.startsWith('.')) base = path.posix.join(path.posix.dirname(from), spec);
  else return undefined;

  for (const ext of EXTENSIONS) {
    const candidate = base + ext;

    if (existsSync(path.join(ROOT, candidate)) && !candidate.endsWith('/')) {
      if (ext === '' && !/\.[a-z0-9]+$/i.test(candidate)) continue;

      return candidate;
    }
  }

  throw new Error(`${from} imports ${spec}, which does not resolve to a file`);
}

function importsOf(file) {
  if (!/\.[cm]?[jt]sx?$/.test(file)) return [];

  const source = readFileSync(path.join(ROOT, file), 'utf8');

  if (NON_LITERAL.test(source)) throw new Error(`${file} has an import or require that is not a string literal`);

  const found = [];

  for (const match of source.matchAll(IMPORT)) {
    const resolved = resolveImport(file, match[2]);

    if (resolved) found.push(resolved);
  }

  return found;
}

function reachableFrom(screen, cache) {
  if (cache.has(screen)) return cache.get(screen);

  const seen = new Set([screen]);
  const queue = [screen];

  while (queue.length) {
    for (const next of importsOf(queue.shift())) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }

  cache.set(screen, seen);

  return seen;
}

function readFlowMap() {
  const map = JSON.parse(readFileSync(path.join(ROOT, MAP_FILE), 'utf8')).flows;

  if (!map || !Object.keys(map).length) throw new Error(`${MAP_FILE} has no flows`);

  for (const [flow, screens] of Object.entries(map)) {
    if (!existsSync(path.join(ROOT, FLOW_DIR, flow))) throw new Error(`${MAP_FILE} names ${flow}, which is not in ${FLOW_DIR}/`);

    if (!Array.isArray(screens) || !screens.length) throw new Error(`${MAP_FILE} gives ${flow} no screens`);

    for (const screen of screens) {
      if (!existsSync(path.join(ROOT, screen))) throw new Error(`${MAP_FILE} gives ${flow} the screen ${screen}, which does not exist`);
    }
  }

  return map;
}

function maestroImpact(files) {
  const map = readFlowMap();
  const unmapped = allFlows().filter((flow) => !(flow in map));
  const forced = [forcedFull(files), unmapped.length ? `${unmapped.join(', ')} not in ${MAP_FILE}` : undefined].filter(Boolean).join('; ');

  if (forced) return { mode: 'full', reason: forced };

  // onboarding-happy-path signs in against the local Supabase, which runs the
  // migrations and the seed in supabase/, and no map links SQL to a flow.
  const database = files.filter((file) => kindOf(file) === 'database');

  if (database.length) return { mode: 'full', reason: `${database.join(', ')} changed: the flows run against the local Supabase, so every flow runs` };

  const why = new Map();
  const add = (flow, cause) => why.set(flow, [...(why.get(flow) || []), cause]);
  const cache = new Map();
  const unreached = [];

  for (const file of files) {
    const kind = kindOf(file);

    if (kind === 'flow') {
      add(path.posix.basename(file), 'the flow itself changed');
      continue;
    }

    if (kind !== 'app') continue;

    let hit = false;

    for (const [flow, screens] of Object.entries(map)) {
      const screen = screens.find((candidate) => reachableFrom(candidate, cache).has(file));

      if (!screen) continue;
      hit = true;
      add(flow, screen === file ? `goes through ${file}` : `goes through ${screen}, which imports ${file}`);
    }

    if (!hit) unreached.push(file);
  }

  if (unreached.length) return { mode: 'full', reason: `${unreached.join(', ')} is reached by no screen in ${MAP_FILE}` };

  const run = [...why.keys()].sort();
  const reasons = new Map(run.map((flow) => [flow, why.get(flow).join('; ')]));

  return { mode: 'impacted', reason: run.length ? `${run.length} flow(s) go through a changed file` : 'no changed file is an app file or a flow', run, why: reasons };
}

// ---- Summary and output.

function summarize(suite, event, changed, result) {
  const name = suite === 'vitest' ? 'Vitest' : 'Maestro';
  const everything = suite === 'vitest' ? allTestFiles() : allFlows();
  const lines = [`## ${name} test impact: ${result.mode}`, '', `Event: \`${event}\`. ${result.reason}.`, ''];

  if (changed) {
    lines.push(`<details><summary>${changed.files.length} changed file(s) since ${changed.mergeBase.slice(0, 7)}</summary>`, '');

    for (const file of changed.files) {
      const kind = sharedRule(file) ? 'shared' : kindOf(file) || 'not covered';
      lines.push(`- \`${file}\` (${kind})`);
    }

    lines.push('', '</details>', '');
  }

  if (result.mode !== 'impacted') {
    lines.push(`Ran the full suite: all ${everything.length} ${suite === 'vitest' ? 'test files' : 'flows'}.`, '');

    return lines.join('\n');
  }

  if (result.run.length) {
    lines.push('| Ran | Why |', '| --- | --- |');

    for (const item of result.run) lines.push(`| \`${item}\` | ${result.why.get(item)} |`);
    lines.push('');
  } else {
    lines.push(`Ran no ${suite === 'vitest' ? 'test files' : 'flows'}.`, '');
  }

  const skipped = everything.filter((item) => !result.run.includes(item));

  if (skipped.length) {
    lines.push(`Left out (${skipped.length}), because no changed file reaches them:`, '');

    for (const item of skipped) lines.push(`- \`${item}\``);
    lines.push('');
  }

  const notInputs = changed ? changed.files.filter((file) => NOT_RUN_BY[suite][kindOf(file)]) : [];

  if (notInputs.length) {
    lines.push('Changed files that this suite does not test:', '');

    for (const file of notInputs) lines.push(`- \`${file}\`: ${NOT_RUN_BY[suite][kindOf(file)]}`);
    lines.push('');
  }

  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const suite = args.get('suite');
  const event = args.get('event') || 'unknown';

  if (!['vitest', 'maestro'].includes(suite)) throw new Error('--suite must be vitest or maestro');

  let changed;
  let result;

  try {
    if (event !== 'pull_request') {
      result = { mode: 'full', reason: `a ${event} run tests everything` };
    } else {
      changed = changedFiles(args.get('base'));
      result = suite === 'vitest' ? await vitestImpact(changed.files) : maestroImpact(changed.files);
    }

    if (result.mode === 'impacted' && !Array.isArray(result.run)) throw new Error('the impact list is missing');
  } catch (error) {
    result = { mode: 'fallback', reason: `the impact list could not be computed (${error.message}), so the full suite runs` };
  }

  const run = result.mode === 'impacted' ? result.run : [];
  // needsDb comes from the import graph: an impacted Vitest run needs the
  // database only when a chosen test reaches a test helper.
  const needsDb = result.mode !== 'impacted' || result.needsDb === true;
  const out = { suite, mode: result.mode, reason: result.reason, run, needsDb };

  if (args.has('json')) writeFileSync(args.get('json'), `${JSON.stringify(out, null, 2)}\n`);
  else process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);

  if (args.has('summary')) writeFileSync(args.get('summary'), `${summarize(suite, event, changed, result)}\n`);
}

await main();
