import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";

import { isTestCode, repoRelativePath } from "../test-paths.ts";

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
  // The `mock` namespace of node:test and bun:test.
  "getter",
  "method",
  "module",
  "reset",
  "restoreAll",
  "setter",
]);

type MockBindings = {
  readonly namespaces: ReadonlySet<string>;
  readonly helpers: ReadonlySet<string>;
  readonly modules: ReadonlySet<string>;
};

type MutableMockBindings = {
  readonly namespaces: Set<string>;
  readonly helpers: Set<string>;
  readonly modules: Set<string>;
};

const NO_MOCK_BINDINGS: MockBindings = {
  namespaces: new Set(),
  helpers: new Set(),
  modules: new Set(),
};

/** Namespaces a test file may read without importing them, as test runners inject them. */
const GLOBAL_NAMESPACES = ["vi", "jest"];

/** The exported name an import specifier binds, which may be written as a string. */
function importedName(specifier: ESTree.ImportSpecifier): string {
  return specifier.imported.type === "Identifier"
    ? specifier.imported.name
    : specifier.imported.value;
}

/** Record a local name bound to one export of a test framework. */
function bindExport(bindings: MutableMockBindings, exported: string, local: string): void {
  if (FRAMEWORK_NAMESPACES.has(exported)) bindings.namespaces.add(local);

  if (MOCK_HELPERS.has(exported) || exported === "mock") bindings.helpers.add(local);
}

/** The test framework a `require("...")` call loads. */
function requiredFramework(expression: ESTree.Expression | null | undefined): string | null {
  if (expression?.type !== "CallExpression") return null;

  if (expression.callee.type !== "Identifier" || expression.callee.name !== "require") return null;

  const [request] = expression.arguments;

  if (request?.type !== "Literal") return null;

  const source = `${request.value}`;

  return FRAMEWORK_MODULES.has(source) ? source : null;
}

/** Record the names an ESM import from a test framework binds. */
function bindImport(bindings: MutableMockBindings, statement: ESTree.ImportDeclaration): void {
  if (!FRAMEWORK_MODULES.has(statement.source.value)) return;

  for (const specifier of statement.specifiers) {
    if (specifier.type === "ImportSpecifier") {
      bindExport(bindings, importedName(specifier), specifier.local.name);

      continue;
    }

    bindings.modules.add(specifier.local.name);
  }
}

/**
 * Record the names a `require()` of a test framework binds: the whole module
 * (`const t = require("node:test")`), a destructured export
 * (`const { mock: m } = require("node:test")`), or one member
 * (`const m = require("node:test").mock`).
 */
function bindRequire(bindings: MutableMockBindings, declarator: ESTree.VariableDeclarator): void {
  const { id, init } = declarator;

  if (init?.type === "MemberExpression" && requiredFramework(init.object) !== null) {
    const exported = memberName(init);

    if (exported !== null && id.type === "Identifier") bindExport(bindings, exported, id.name);

    return;
  }

  if (requiredFramework(init) === null) return;

  if (id.type === "Identifier") {
    bindings.modules.add(id.name);

    return;
  }

  if (id.type !== "ObjectPattern") return;

  for (const property of id.properties) {
    if (property.type !== "Property" || property.computed) continue;

    const { key } = property;

    if (key.type !== "Identifier" && key.type !== "Literal") continue;

    const exported = key.type === "Identifier" ? key.name : `${key.value}`;

    const local = property.value.type === "AssignmentPattern" ? property.value.left : property.value;

    if (local.type === "Identifier") bindExport(bindings, exported, local.name);
  }
}

/**
 * The names a file binds to mocking APIs through a top-level import or
 * `require()` of a test framework, so an alias such as
 * `import { vi as v } from "vitest"` is caught alongside the plain name. In
 * test code, the runner's global `vi` and `jest` count as bound too.
 */
function collectMockBindings(program: ESTree.Program, testCode: boolean): MockBindings {
  const bindings: MutableMockBindings = {
    namespaces: new Set(testCode ? GLOBAL_NAMESPACES : []),
    helpers: new Set(),
    modules: new Set(),
  };

  for (const statement of program.body) {
    if (statement.type === "ImportDeclaration") bindImport(bindings, statement);

    if (statement.type !== "VariableDeclaration") continue;

    for (const declarator of statement.declarations) bindRequire(bindings, declarator);
  }

  return bindings;
}

/** The statically known property name of a member expression. */
function memberName(member: ESTree.MemberExpression): string | null {
  if (!member.computed) {
    return member.property.type === "Identifier" ? member.property.name : null;
  }

  return member.property.type === "Literal" ? `${member.property.value}` : null;
}

/**
 * Whether an expression reads a mocking namespace: a bound `vi`, `jest` or
 * `mock`, a whole framework module such as `import * as bun from "bun:test"`,
 * or a namespace member of one such as `vitest.vi` or `nodeTest.mock`. In test
 * code, any `<x>.mock` also counts, which catches the node:test context
 * argument `t.mock`. Outside test code, only names bound to a framework count,
 * so `settings.mock.reset()` in app code is left alone.
 */
function isFrameworkNamespace(
  expression: ESTree.Expression,
  bindings: MockBindings,
  testCode: boolean,
): boolean {
  if (expression.type === "Identifier") {
    return bindings.namespaces.has(expression.name) || bindings.modules.has(expression.name);
  }

  if (expression.type !== "MemberExpression" || expression.computed) return false;

  if (expression.property.type !== "Identifier") return false;

  if (!FRAMEWORK_NAMESPACES.has(expression.property.name)) return false;

  if (testCode) return true;

  return expression.object.type === "Identifier" && bindings.modules.has(expression.object.name);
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
    let testCode = false;

    return {
      Program(node) {
        testCode = isTestCode(repoRelativePath(context));
        bindings = collectMockBindings(node, testCode);
      },
      MemberExpression(node) {
        const helper = memberName(node);

        if (helper === null || !MOCK_HELPERS.has(helper)) return;

        if (!isFrameworkNamespace(node.object, bindings, testCode)) return;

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
