import { defineConfig } from 'vitest/config';

/**
 * The integration, concurrency and fuzz tests talk to a real local Supabase
 * that CI starts, so they are not fast and they must not run in parallel
 * against one database: several files filling crews at once would race each
 * other rather than the thing under test. One file at a time, and the races
 * inside a file are the ones written on purpose.
 *
 * `tests/property` holds the tests of one pure function on its own
 * (docs/testing.md), which reach nothing and pass with no database.
 */
export default defineConfig({
  test: {
    include: ['tests/{integration,property,fuzz}/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ['default'],
  },
});
