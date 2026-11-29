import { defineRule } from "@oxlint/plugins";

import type { ESTree, Context } from "@oxlint/plugins";

/**
 * One folder per allowed kind of test, so a path states what evidence the test
 * gives. A test at the root of `tests/` is reported, which makes the author
 * pick a kind. See docs/testing.md.
 */
const ALLOWED_TEST_FOLDERS = [
  "tests/e2e/",
  "tests/fuzz/",
  "tests/integration/",
  "tests/property/",
  "tests/runtime/",
];

const MOCK_DIRECTORY = "__mocks__";

const TEST_DIRECTORY = "__tests__";

/**
 * The linted path, relative to the directory oxlint runs in. `npm run lint`
 * runs at the app root, so the result is the path as the repo spells it.
 */
function repoRelativePath(context: Context): string {
  const linted = context.physicalFilename.replaceAll("\\", "/");
  const root = `${context.cwd.replaceAll("\\", "/")}/`;

  return linted.startsWith(root) ? linted.slice(root.length) : linted;
}

/** Whether a path names a test, by its own name or by the folder holding it. */
function isTestPath(segments: readonly string[]): boolean {
  if (segments.includes(TEST_DIRECTORY)) return true;

  const basename = segments.at(-1) ?? "";

  return basename.includes(".test.") || basename.includes(".spec.");
}

/** Keep tests in the folder that names their kind, and ban mock fixture folders. */
export const testFileLocationRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every test file to live in the folder for its kind of test, and ban __mocks__ folders.",
    },
    messages: {
      misplacedTest:
        "Test file `{{file}}` sits outside the test folders. Move it under one of {{folders}}, whichever names the evidence it gives. See docs/testing.md.",
      mockDirectory:
        "`{{file}}` sits in a `__mocks__` folder, which only serves mocked tests. Delete it and drive the real dependency. See docs/testing.md.",
    },
  },
  createOnce(context) {
    return {
      Program(node: ESTree.Program) {
        const file = repoRelativePath(context);
        const segments = file.split("/");

        if (segments.includes(MOCK_DIRECTORY)) {
          context.report({ node, messageId: "mockDirectory", data: { file } });

          return;
        }

        if (!isTestPath(segments)) return;

        if (ALLOWED_TEST_FOLDERS.some((folder) => file.startsWith(folder))) return;

        context.report({
          node,
          messageId: "misplacedTest",
          data: { file, folders: ALLOWED_TEST_FOLDERS.join(", ") },
        });
      },
    };
  },
});
