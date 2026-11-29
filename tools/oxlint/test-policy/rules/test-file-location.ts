import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

import { isTestPath, repoRelativePath } from "../test-paths.ts";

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
