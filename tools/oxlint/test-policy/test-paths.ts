import type { Context } from "@oxlint/plugins";

const TEST_DIRECTORY = "__tests__";

const TESTS_ROOT = "tests/";

/**
 * The linted path, relative to the directory oxlint runs in. `npm run lint`
 * runs at the app root, so the result is the path as the repo spells it.
 */
export function repoRelativePath(context: Context): string {
  const linted = context.physicalFilename.replaceAll("\\", "/");
  const root = `${context.cwd.replaceAll("\\", "/")}/`;

  return linted.startsWith(root) ? linted.slice(root.length) : linted;
}

/** Whether a path names a test, by its own name or by the folder holding it. */
export function isTestPath(segments: readonly string[]): boolean {
  if (segments.includes(TEST_DIRECTORY)) return true;

  const basename = segments.at(-1) ?? "";

  return basename.includes(".test.") || basename.includes(".spec.");
}

/** Whether a path is test code: a test file, or any file under `tests/`, such as a helper. */
export function isTestCode(file: string): boolean {
  return file.startsWith(TESTS_ROOT) || isTestPath(file.split("/"));
}
