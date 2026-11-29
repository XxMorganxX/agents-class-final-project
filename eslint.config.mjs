// ESLint flat config.
//
// Besides the TypeScript recommended rules, this file enforces the design's import rules
// (component-dependency.md, dependency rules 2 and 5; tech-env §6 prohibited libraries).
// Each rule is proved by test/support/lint-rules.test.ts.
//
// Flat config replaces a rule's options when a later block matches the same file, so each area
// lists its complete set of restricted patterns.
import js from "@eslint/js";
import globals from "globals";
import { builtinModules } from "node:module";
import tseslint from "typescript-eslint";

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const pkg = (name) => `^${escape(name)}(/.*)?$`;

/** tech-env §6, plus `@sinclair/typebox` (Pi uses the `typebox` package the pi SDK uses). */
const PROHIBITED = [
  ["@anthropic-ai/sdk", "Call models through the TutorModel contract (pi ModelRuntime), never the SDK directly."],
  ["openai", "Call models through the TutorModel contract (pi ModelRuntime)."],
  ["langchain", "No second agent framework on top of pi."],
  ["@langchain", "No second agent framework on top of pi."],
  ["@langchain/langgraph", "No second agent framework on top of pi."],
  ["zod", "Use TypeBox (`typebox`), the schema library pi uses."],
  ["@sinclair/typebox", "Import from `typebox` (1.x), the version the pi SDK uses."],
  ["express", "Use Fastify 5."],
  ["axios", "Use the global fetch."],
  ["node-fetch", "Use the global fetch."],
  ["lodash", "Use native array and object methods."],
  ["lodash-es", "Use native array and object methods."],
  ["moment", "Use Date and Intl."],
  ["shelljs", "Use the injected SpawnFn (argument array, no shell)."],
  ["@electron/remote", "Use the typed preload API; @electron/remote breaks context isolation."],
  ["socket.io", "Use Electron IPC through the preload API."],
  ["socket.io-client", "Use Electron IPC through the preload API."],
  ["ws", "Use Electron IPC through the preload API."],
  ["next", "Use React with Vite."],
  ["jest", "Use Vitest."],
  ["@jest/globals", "Use Vitest."],
  ["prisma", "State lasts one session: in-memory plus the JSONL event log."],
  ["@prisma/client", "State lasts one session: in-memory plus the JSONL event log."],
].map(([name, message]) => ({ regex: name.startsWith("@") && !name.includes("/") ? `^${escape(name)}/` : pkg(name), message }));

const EXEC_PATHS = ["child_process", "node:child_process"].map((name) => ({
  name,
  importNames: ["exec", "execSync"],
  message: "Use the injected SpawnFn: an argument array with shell: false (NFR-5.7).",
}));

const NODE_BUILTINS = builtinModules.filter((m) => !m.startsWith("_")).map(escape).join("|");

const P = {
  piSdk: { regex: "^@earendil-works/", message: "Only src/main/tutor/pi-tutor-model.ts (and its test) may import the pi SDK." },
  videoPlugin: { regex: "(^|/)plugins/video(/|$)", message: "Core code never imports the video plug-in (dependency rule 5). Only app.ts loads it." },
  main: { regex: "(^|/)main/", message: "This process can't import main-process code (dependency rule 2)." },
  preload: { regex: "(^|/)preload(/|$)", message: "Only the preload bundle contains preload code." },
  renderer: { regex: "(^|/)renderer(/|$)", message: "Main-process code never imports renderer code (dependency rule 2)." },
  grader: { regex: "(^|/)grader(\\.ts)?$", message: "Graders run in main only; the window never imports grader.ts (dependency rule 2)." },
  card: { regex: "(^|/)Card(\\.tsx)?$", message: "Main never imports Card.tsx (dependency rule 2)." },
  cardRegistry: { regex: "(^|/)CardRegistry(\\.tsx)?$", message: "Main never imports the renderer half of the registry (dependency rule 2)." },
  registryMain: { regex: "(^|/)component-registry(\\.ts)?$", message: "The main half of the registry holds graders and the TutorModel; only main imports it (dependency rule 2)." },
  // Dependency rule 2 is an allowlist: the window may import only shared code, components/*/schema.ts,
  // components/*/Card.tsx, the registry's contract and renderer half, and its own files. These two
  // patterns close everything else under src/components/; main, preload and the video plug-in are closed by their own patterns.
  // card-parts/ is the cards' shared renderer-only kit (U4, D-29), so the window may import it too.
  componentFiles: {
    regex: "(^|/)components/(?!registry/|card-parts/)[^/]+/(?!(schema(\\.ts)?|Card(\\.tsx)?)$)[^/]+$",
    message: "From a component folder the window may import only schema.ts and Card.tsx (dependency rule 2).",
  },
  registryFiles: {
    regex: "(^|/)components/registry/(?!(definition(\\.ts)?|CardRegistry(\\.tsx)?)$)[^/]+$",
    message: "From the registry the window may import only definition.ts and CardRegistry.tsx (dependency rule 2).",
  },
  // The same allowlist for relative imports from inside src/components/ (a Card.tsx reaching into a
  // sibling folder as "../other/helpers" has no "components/" in its specifier).
  siblingComponentFiles: {
    regex: "^\\.\\./(?!registry/|card-parts/)[^/]+/(?!(schema(\\.ts)?|Card(\\.tsx)?)$)[^/]+$",
    message: "From a component folder the window may import only schema.ts and Card.tsx (dependency rule 2).",
  },
  siblingRegistryFiles: {
    regex: "^\\.\\./registry/(?!(definition(\\.ts)?|CardRegistry(\\.tsx)?)$)[^/]+$",
    message: "From the registry the window may import only definition.ts and CardRegistry.tsx (dependency rule 2).",
  },
  // U4: the cards' shared kit and the renderer half of the core registration are window code; the
  // main half of the registration imports graders, so the window never imports it.
  cardParts: { regex: "(^|/)card-parts(/|$)", message: "The shared card parts are window code; main and shared code never import them (dependency rule 2)." },
  coreCards: { regex: "(^|/)core-cards(\\.ts)?$", message: "The core cards are window code; main never imports them (dependency rule 2)." },
  coreTypes: { regex: "(^|/)core-types(\\.ts)?$", message: "The core types carry the graders; only main imports them (dependency rule 2)." },
  react: { regex: "^react(-dom)?(/.*)?$", message: "React belongs to the renderer." },
  node: { regex: `^(node:.*|(${NODE_BUILTINS})(/.*)?)$`, message: "No Node built-ins here: this code runs in the sandboxed window or in every process." },
  electron: { regex: "^electron(/.*)?$", message: "No Electron here: this code is shared by every process." },
  // Covers namespace and default imports too, which would otherwise reach exec without naming it.
  childProcess: { regex: "^(node:)?child_process$", message: "Start subprocesses through the injected SpawnFn; only src/main/ports.ts touches child_process (NFR-5.7)." },
};

const restrict = (...patterns) => [
  "error",
  { paths: EXEC_PATHS, patterns: [...PROHIBITED, ...patterns] },
];

const SYNTAX = [
  "error",
  // `shell` accepts true or a shell path; only a literal false is safe. Quoted keys count too.
  { selector: "Property:matches([key.name='shell'], [key.value='shell']):not([value.value=false])", message: "Never start a subprocess through a shell (NFR-5.7)." },
  { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: "Render model text as plain text only (US-10)." },
  { selector: "Property:matches([key.name='dangerouslySetInnerHTML'], [key.value='dangerouslySetInnerHTML'])", message: "Render model text as plain text only (US-10)." },
  { selector: "AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]", message: "Render model text as plain text only (US-10)." },
  { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: "Render model text as plain text only (US-10)." },
];

export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      ".vite/**",
      "out/**",
      "dist/**",
      "coverage/**",
      "test-results/**",
      "playwright-report/**",
      "design/**",
      // The demo repo is a student's project that Pi reads, not Pi's code (D-2).
      "resources/demo-repo/**",
      "aidlc-docs/**",
      ".aidlc-rule-details/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "no-restricted-imports": restrict(P.piSdk, P.videoPlugin),
      "no-restricted-syntax": SYNTAX,
    },
  },
  {
    files: ["src/main/**", "src/components/**/grader.ts", "src/components/registry/component-registry.ts", "src/components/core-types.ts"],
    rules: { "no-restricted-imports": restrict(P.piSdk, P.videoPlugin, P.card, P.cardRegistry, P.cardParts, P.coreCards, P.react, P.renderer, P.childProcess) },
  },
  {
    // The composition root alone may load the video plug-in (Q15 A).
    files: ["src/main/app.ts"],
    rules: { "no-restricted-imports": restrict(P.piSdk, P.card, P.cardRegistry, P.cardParts, P.coreCards, P.react, P.renderer, P.childProcess) },
  },
  {
    // The only file that may import the pi SDK (tech-env §6, C12), plus its own test, which drives
    // the real adapter against pi's offline faux provider (U3).
    files: ["src/main/tutor/pi-tutor-model.ts", "src/main/tutor/pi-tutor-model.test.ts"],
    rules: { "no-restricted-imports": restrict(P.videoPlugin, P.card, P.react, P.renderer, P.childProcess) },
  },
  {
    // nodeSpawn, the real SpawnFn, is the one place that starts a process (exec stays banned here too).
    files: ["src/main/ports.ts"],
    rules: { "no-restricted-imports": restrict(P.piSdk, P.videoPlugin, P.card, P.react, P.renderer) },
  },
  {
    files: [
      "src/renderer/**",
      "src/components/**/Card.tsx",
      "src/components/registry/CardRegistry.tsx",
      "src/components/card-parts/**",
      "src/components/core-cards.ts",
      "src/components/system-design-graph/mermaid-render.ts",
    ],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      "no-restricted-imports": restrict(P.piSdk, P.videoPlugin, P.main, P.preload, P.grader, P.registryMain, P.coreTypes, P.componentFiles, P.registryFiles, P.node, P.electron),
    },
  },
  {
    // Window code inside src/components/ also gets the relative-path form of the allowlist.
    files: ["src/components/**/Card.tsx", "src/components/registry/CardRegistry.tsx", "src/components/card-parts/**"],
    rules: {
      "no-restricted-imports": restrict(
        P.piSdk, P.videoPlugin, P.main, P.preload, P.grader, P.registryMain, P.coreTypes, P.componentFiles, P.registryFiles,
        P.siblingComponentFiles, P.siblingRegistryFiles, P.node, P.electron,
      ),
    },
  },
  {
    files: ["src/shared/**", "src/components/**/schema.ts", "src/components/registry/definition.ts"],
    rules: {
      "no-restricted-imports": restrict(P.piSdk, P.videoPlugin, P.main, P.preload, P.renderer, P.grader, P.card, P.cardRegistry, P.registryMain, P.cardParts, P.coreCards, P.coreTypes, P.react, P.node, P.electron),
    },
  },
  {
    files: ["src/preload/**"],
    languageOptions: { globals: { ...globals.browser } },
    rules: { "no-restricted-imports": restrict(P.piSdk, P.videoPlugin, P.main, P.renderer, P.grader, P.card, P.cardRegistry, P.registryMain, P.react, P.node) },
  },
  {
    files: ["src/plugins/video/**"],
    rules: { "no-restricted-imports": restrict(P.piSdk, P.card, P.react, P.renderer, P.childProcess) },
  },
  {
    // V8's linear-time engine (the `l` flag), so model-supplied grep and find patterns can't freeze
    // the main process (U3 verification). Only this file turns it on and uses it.
    files: ["src/main/repo-tools/linear-regexp.ts"],
    rules: { "no-invalid-regexp": ["error", { allowConstructorFlags: ["l"] }] },
  },
);
