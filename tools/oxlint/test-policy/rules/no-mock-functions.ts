import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

/** Test frameworks that hand out mocking helpers. */
const FRAMEWORK_MODULES = new Set(["vitest", "@jest/globals", "bun:test", "node:test"]);

/** Namespaces that own the helpers, read as a bare name or as a member such as `t.mock`. */
const FRAMEWORK_NAMESPACES = new Set(["vi", "jest", "mock"]);

/**
 * Mock, spy and stub helpers. `mock`, `doMock` and `unstable_mockModule` are
 * left out on purpose: anti-slop/no-module-mocking already reports those, and
 * listing them here would report the same call twice. Fake timers are also
 * absent, because freezing the clock keeps a real code path real.
 */
const MOCK_HELPERS = new Set([
  // Mock and spy factories.
  "createMockFromModule",
  "fn",
  "genMockFromModule",
  "hoisted",
  "importActual",
  "importMock",
  "isMockFunction",
  "mockObject",
  "mocked",
  "replaceProperty",
  "requireActual",
  "requireMock",
  "setMock",
  "spyOn",
  // Global and environment stubs.
  "stubEnv",
  "stubGlobal",
  "unstubAllEnvs",
  "unstubAllGlobals",
  // Bookkeeping that exists only to serve mocks.
  "clearAllMocks",
  "mockClear",
  "mockReset",
  "mockRestore",
  "resetAllMocks",
  "resetModules",
  "restoreAllMocks",
  // The `mock` namespace of node:test.
  "getter",
  "method",
  "reset",
  "restoreAll",
  "setter",
]);

type MockBindings = {
  readonly namespaces: ReadonlySet<string>;
  readonly helpers: ReadonlySet<string>;
};

const NO_MOCK_BINDINGS: MockBindings = { namespaces: new Set(), helpers: new Set() };

/** The exported name an import specifier binds, which may be written as a string. */
function importedName(specifier: ESTree.ImportSpecifier): string {
  return specifier.imported.type === "Identifier"
    ? specifier.imported.name
    : specifier.imported.value;
}

/**
 * The names a file binds to mocking APIs, so an alias such as
 * `import { vi as v } from "vitest"` is caught alongside the plain name.
 */
function collectMockBindings(program: ESTree.Program): MockBindings {
  const namespaces = new Set(["vi", "jest"]);
  const helpers = new Set<string>();

  for (const statement of program.body) {
    if (statement.type !== "ImportDeclaration") continue;

    if (!FRAMEWORK_MODULES.has(statement.source.value)) continue;

    for (const specifier of statement.specifiers) {
      if (specifier.type !== "ImportSpecifier") continue;

      const exported = importedName(specifier);

      if (FRAMEWORK_NAMESPACES.has(exported)) namespaces.add(specifier.local.name);

      if (MOCK_HELPERS.has(exported) || exported === "mock") helpers.add(specifier.local.name);
    }
  }

  return { namespaces, helpers };
}

/** The statically known property name of a member expression. */
function memberName(member: ESTree.MemberExpression): string | null {
  if (!member.computed) {
    return member.property.type === "Identifier" ? member.property.name : null;
  }

  return member.property.type === "Literal" ? `${member.property.value}` : null;
}

/** Whether an expression reads a mocking namespace such as `vi`, `jest` or `t.mock`. */
function isFrameworkNamespace(
  expression: ESTree.Expression,
  namespaces: ReadonlySet<string>,
): boolean {
  if (expression.type === "Identifier") return namespaces.has(expression.name);

  if (expression.type === "MemberExpression" && !expression.computed) {
    return (
      expression.property.type === "Identifier" &&
      FRAMEWORK_NAMESPACES.has(expression.property.name)
    );
  }

  return false;
}

/** Ban mock and spy helpers, so every test runs the code it claims to cover. */
export const noMockFunctionsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow mock, spy and stub helpers from test frameworks; tests must run the real code.",
    },
    messages: {
      mockHelper:
        "`{{helper}}` builds a mock, spy or stub. Drive the real dependency from an integration, E2E, runtime, property or fuzz test instead. See docs/testing.md.",
    },
  },
  createOnce(context) {
    let bindings = NO_MOCK_BINDINGS;

    return {
      Program(node) {
        bindings = collectMockBindings(node);
      },
      MemberExpression(node) {
        const helper = memberName(node);

        if (helper === null || !MOCK_HELPERS.has(helper)) return;

        if (!isFrameworkNamespace(node.object, bindings.namespaces)) return;

        context.report({ node, messageId: "mockHelper", data: { helper } });
      },
      CallExpression(node) {
        if (node.callee.type !== "Identifier") return;

        if (!bindings.helpers.has(node.callee.name)) return;

        context.report({
          node,
          messageId: "mockHelper",
          data: { helper: node.callee.name },
        });
      },
    };
  },
});
