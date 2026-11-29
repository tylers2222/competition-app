import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

/**
 * Packages whose job is to stand in for a real dependency. An entry matches a
 * module id that equals it or starts with it plus a slash, which covers
 * subpaths such as `msw/node` and every package in the `@mswjs` and
 * `@sinonjs` scopes.
 */
const MOCKING_PACKAGES = [
  "@mswjs",
  "@sinonjs",
  "axios-mock-adapter",
  "fetch-mock",
  "jest-fetch-mock",
  "jest-mock",
  "jest-mock-extended",
  "mock-fs",
  "mockdate",
  "msw",
  "nock",
  "proxyquire",
  "sinon",
  "testdouble",
  "timekeeper",
  "ts-mockito",
  "vitest-fetch-mock",
  "vitest-mock-extended",
];

/** The banned entry a module id belongs to. */
function mockingPackage(source: string): string | null {
  const banned = MOCKING_PACKAGES.find(
    (entry) => source === entry || source.startsWith(`${entry}/`),
  );

  return banned ?? null;
}

/** The module id of a literal request, such as the argument of `import("sinon")`. */
function literalSource(expression: ESTree.Expression): string | null {
  return expression.type === "Literal" ? `${expression.value}` : null;
}

/** Ban every package that exists to fake a dependency. */
export const noMockingLibrariesRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow importing mocking libraries; tests must talk to the real dependency or a faithful implementation.",
    },
    messages: {
      mockingLibrary:
        "`{{packageName}}` exists to fake a dependency. Run the real one, or write a faithful implementation behind its own interface. See docs/testing.md.",
    },
  },
  createOnce(context) {
    const reportMockingPackage = (node: ESTree.Node, source: string | null) => {
      if (source === null) return;

      const banned = mockingPackage(source);

      if (banned === null) return;

      context.report({ node, messageId: "mockingLibrary", data: { packageName: banned } });
    };

    return {
      ImportDeclaration(node) {
        reportMockingPackage(node, node.source.value);
      },
      ImportExpression(node) {
        reportMockingPackage(node, literalSource(node.source));
      },
      ExportAllDeclaration(node) {
        reportMockingPackage(node, node.source.value);
      },
      ExportNamedDeclaration(node) {
        reportMockingPackage(node, node.source?.value ?? null);
      },
      CallExpression(node) {
        if (node.callee.type !== "Identifier" || node.callee.name !== "require") return;

        const [request] = node.arguments;

        if (request === undefined || request.type === "SpreadElement") return;

        reportMockingPackage(node, literalSource(request));
      },
    };
  },
});
