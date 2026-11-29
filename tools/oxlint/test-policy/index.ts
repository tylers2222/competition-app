import { eslintCompatPlugin } from "@oxlint/plugins";

import { noMockFunctionsRule } from "./rules/no-mock-functions.ts";
import { noMockingLibrariesRule } from "./rules/no-mocking-libraries.ts";
import { testFileLocationRule } from "./rules/test-file-location.ts";

/** Oxlint rules that keep tests unmocked and keep each test file in the folder for its kind. */
const testPolicyPlugin = eslintCompatPlugin({
  meta: { name: "test-policy" },
  rules: {
    "no-mock-functions": noMockFunctionsRule,
    "no-mocking-libraries": noMockingLibrariesRule,
    "test-file-location": testFileLocationRule,
  },
});

export default testPolicyPlugin;
