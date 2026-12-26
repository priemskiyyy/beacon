import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint } from "eslint";
import { workspace } from "./packWorkspace.mjs";

// Canon is a private package, so its rules come from a checkout of the owner: ASSAY_CANON=~/canon pnpm lint:canon

const checkout = process.env.ASSAY_CANON;

if (checkout === undefined) {
  console.error(
    "Set ASSAY_CANON to a built checkout of priemskiyyy/canon, for example ASSAY_CANON=~/canon pnpm lint:canon",
  );
  process.exit(1);
}

const entry = path.join(checkout, "packages/eslint-config/dist/configs.js");

if (!existsSync(entry)) {
  console.error(`${entry} does not exist. Build Canon first: pnpm build`);
  process.exit(1);
}

const { base, formatting, library, node, typeChecked, typescript } =
  await import(pathToFileURL(entry).href);

const sources = ["packages/**/src/**/*.{ts,tsx}"];

const FIXABLE = ["import-x/order", "@typescript-eslint/array-type"];

const eslint = new ESLint({
  cwd: workspace,
  // Only what cannot change a meaning. The other fixes rewrite types that users extend.
  fix:
    process.argv.includes("--fix") &&
    (({ ruleId }) => FIXABLE.includes(ruleId)),
  overrideConfigFile: true,
  overrideConfig: [
    {
      ignores: [
        "**/dist/**",
        "**/node_modules/**",
        "**/.svelte-kit/**",
        ".artifacts/**",
        "docs/.vitepress/**",
        "scripts/snippets.*.ts",
        // The documentation shows these files as they are.
        "examples/{expo,react-minimal}/src/**",
        // Wrong on purpose.
        "**/*.contracts.{ts,tsx}",
      ],
    },
    ...base,
    ...typescript(),
    ...typeChecked({ tsconfigRootDir: workspace, files: sources }),
    ...library({
      files: sources,
      entryPoints: [
        "packages/*/src/index.ts",
        "packages/adapters/*/src/index.ts",
        "packages/core/src/{adapter,mock,testing,triggers,versions}.ts",
        "packages/core/src/triggers/browser.ts",
        "packages/adapters/expo/src/mock.ts",
      ],
    }),
    ...node({ files: ["scripts/**/*.mjs", "*.config.js"] }),
    formatting,
    {
      // ESLint of the repository owns the comments: no inline one can switch a rule off, so none needs a description.
      linterOptions: { reportUnusedDisableDirectives: "off" },
      rules: {
        // What an application, a provider or a caller in JavaScript hands over is checked though its type promises it, and a union ends in assertUnreachable, where the last member is known already.
        "@typescript-eslint/no-unnecessary-condition": "off",
        "@typescript-eslint/no-unnecessary-boolean-literal-compare": "off",
        // A public type says what it is, and does not lean on the default of another one.
        "@typescript-eslint/no-unnecessary-type-arguments": "off",
        // The parts of an adapter and the public hooks say what they return, or the packed types follow the code.
        "canon/no-unnecessary-type-annotations": "off",
        // A method signature keeps a parameter bivariant, which is how the module of a real SDK fits the structural type.
        "@typescript-eslint/method-signature-style": "off",
        // The names were there before Canon, and `away` or `lapsed` read well without a prefix.
        "@typescript-eslint/naming-convention": "off",
        // A command answers through a promise and never throws at once, so a runner without a wait is still async.
        "@typescript-eslint/require-await": "off",
        // The patterns name the alphabet that a version, an id or a store allows, as its specification writes it.
        "regexp/prefer-d": "off",
        "regexp/prefer-w": "off",
        "regexp/use-ignore-case": "off",
        "regexp/prefer-quantifier": "off",
      },
    },
    {
      // They print what they found, and read files of this repository, which nobody else writes.
      files: ["scripts/**/*.mjs"],
      rules: {
        "no-console": "off",
        "regexp/no-unused-capturing-group": "off",
        "regexp/optimal-quantifier-concatenation": "off",
      },
    },
    {
      // Each empties a list of its own, or sorts a copy. Hermes has no toSorted.
      files: [
        "packages/adapters/http/src/utils/readRelease.ts",
        "packages/adapters/service-worker/src/utils/WorkerSession.ts",
        "packages/core/src/mock/createGate.ts",
        "packages/core/src/triggers/utils/openGate.ts",
        "packages/devtools/src/components/Timeline/TimelineTypes.tsx",
      ],
      rules: { "canon/no-array-mutation": "off" },
    },
    {
      // A branch asks for the members it means, and the rest is one answer by its contract: a flow that Play started, an order that is no conflict, a phase without a session.
      files: [
        "packages/adapters/google-play/src/utils/readFlow.ts",
        "packages/core/src/utils/internal/commands/CommandCoordinator.ts",
        "packages/core/src/utils/internal/revisions/judgeRevision.ts",
        "packages/core/src/utils/internal/running/describeMissingRunning.ts",
        "packages/core/src/utils/internal/runtime/BeaconRuntime.ts",
      ],
      rules: { "canon/no-partial-union-checks": "off" },
    },
    {
      // None of them rejects, which stands beside each. `void` is not allowed here.
      files: [
        "packages/core/src/triggers/utils/openGate.ts",
        "packages/core/src/utils/Beacon.ts",
        "packages/core/src/utils/internal/commands/CommandCoordinator.ts",
        "packages/core/src/utils/internal/running/RunningRegistry.ts",
      ],
      rules: { "@typescript-eslint/no-floating-promises": "off" },
    },
    {
      // It resolves an answer that is there already, and calls nothing that could throw.
      files: [
        "packages/core/src/utils/internal/commands/CommandCoordinator.ts",
        "packages/core/src/testing/testRunningReader.ts",
      ],
      rules: { "canon/no-promise-resolve-call": "off" },
    },
    {
      // What the application answers is assimilated in an executor, so that a throw becomes a rejection.
      files: [
        "packages/core/src/utils/internal/journal/Journal.ts",
        "packages/core/src/utils/internal/routes/DriverRoutes.ts",
        "packages/core/src/utils/internal/running/RunningRegistry.ts",
      ],
      rules: { "no-promise-executor-return": "off" },
    },
    {
      files: ["packages/core/src/utils/internal/routes/DriverRoutes.ts"],
      rules: { "@typescript-eslint/unbound-method": "off" },
    },
    {
      // The failure is reported by who asked for the work, or says that the package was not confirmed. A preference that cannot be stored is no failure of the panel.
      files: [
        "packages/adapters/code-push/src/utils/CodePushSession.ts",
        "packages/core/src/utils/internal/common/{createDeferred,untilAborted}.ts",
        "packages/devtools/src/hooks/usePreferences.ts",
      ],
      rules: { "canon/no-swallowed-errors": "off", "no-useless-return": "off" },
    },
    {
      // Private helpers with one kind of caller each.
      files: [
        "packages/core/src/utils/internal/routes/RouteRegistry.ts",
        "packages/devtools/src/hooks/useAutoFocus.ts",
      ],
      rules: { "canon/no-boolean-parameters": "off" },
    },
    {
      // Declaration merging needs an interface, and a name of a route narrows a text.
      files: ["packages/*/src/types/{Register,internal/RoutesOf}.ts"],
      rules: {
        "canon/no-interfaces": "off",
        "@typescript-eslint/no-empty-object-type": "off",
        "@typescript-eslint/no-redundant-type-constituents": "off",
        "@typescript-eslint/consistent-indexed-object-style": "off",
      },
    },
    {
      // What `Object` makes or reads is any, and each one is given its type where it is made.
      files: [
        "packages/devtools/src/utils/{describeClass,inspectCause,inspectValue}.ts",
      ],
      rules: { "@typescript-eslint/no-unsafe-assignment": "off" },
    },
    {
      // `Intl.DateTimeFormat` answers a `format` that is bound already.
      files: ["packages/devtools/src/formatting/*.ts"],
      rules: { "@typescript-eslint/unbound-method": "off" },
    },
    {
      // The entry point of the React wrapper is public.
      files: ["packages/devtools/src/react.ts"],
      rules: { "canon/no-internal-reexports": "off" },
    },
    {
      files: ["**/*.test.{ts,tsx}", "**/*.fixture.{ts,tsx}"],
      rules: {
        // An untyped value comes from JSON.parse, because casts are not allowed.
        "@typescript-eslint/no-unsafe-argument": "off",
        "@typescript-eslint/no-unsafe-assignment": "off",
        "@typescript-eslint/no-unsafe-call": "off",
        "@typescript-eslint/no-unsafe-member-access": "off",
        "@typescript-eslint/no-unsafe-return": "off",
        // What answers later is played by what answers at once, and an application may hand over an async callback.
        "@typescript-eslint/no-misused-promises": "off",
        "@typescript-eslint/no-floating-promises": "off",
        "@typescript-eslint/unbound-method": "off",
        "@typescript-eslint/only-throw-error": "off",
        "@typescript-eslint/use-unknown-in-catch-callback-variable": "off",
        "canon/no-promise-resolve-call": "off",
        "no-promise-executor-return": "off",
        // They sort, empty and delete what is their own, and swallow what is not under test.
        "@typescript-eslint/no-dynamic-delete": "off",
        "canon/no-array-mutation": "off",
        "canon/no-swallowed-errors": "off",
        // The wrong input is the test: a date that is none, a link that runs code, an empty class.
        "canon/no-ambiguous-date-parsing": "off",
        "no-script-url": "off",
        "@typescript-eslint/no-extraneous-class": "off",
        "@typescript-eslint/no-misused-spread": "off",
        // The fake has the signature of the provider.
        "canon/no-boolean-parameters": "off",
        // It picks the few it looks at, and writes a value out where the point is the value.
        "canon/no-partial-union-checks": "off",
        "@typescript-eslint/no-inferrable-types": "off",
        "@typescript-eslint/no-unnecessary-template-expression": "off",
        "@typescript-eslint/no-useless-default-assignment": "off",
        "regexp/no-unused-capturing-group": "off",
        "regexp/prefer-question-quantifier": "off",
      },
    },
  ],
});

const results = await eslint.lintFiles(["."]);

await ESLint.outputFixes(results);

const { format } = await eslint.loadFormatter("stylish");
const output = await format(results);

if (output !== "") {
  console.log(output);
}

if (
  results.some(
    ({ errorCount, warningCount }) => errorCount > 0 || warningCount > 0,
  )
) {
  process.exit(1);
}

console.log(`${results.length} files follow Canon.`);
