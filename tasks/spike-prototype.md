# Spike Prototype: Pi, the learning sidecar

**Branch:** `spike/prototype` (worktree `Final-Project-spike`). Throwaway. Never pushed, never merged without the team deciding to.
**Status:** U1a and U1b done and independently verified 2026-11-29. Next: U4.

## Goal

Build a working, throwaway prototype of Pi from the approved Inception design, to find out early where the design breaks. It must build, run and pass its tests with fakes only, because there is no API key yet. A demo mode (`PI_FAKE_MODEL=1`) runs the whole loop with a scripted fake `TutorModel` and fake `BuilderBridge`, so every card type can be seen without a key.

This runs **outside the AI-DLC approval gates**. It writes no AI-DLC stage artifacts and doesn't touch `aidlc-docs/aidlc-state.md` or `aidlc-docs/audit.md`. This file is the record.

## Sources read in full (2026-11-29)

- `README.md`, `tasks/milestone-1-inception.md`
- `aidlc-docs/inception/requirements/requirements.md`
- `aidlc-docs/inception/user-stories/stories.md`, `personas.md`
- `aidlc-docs/inception/application-design/`: `application-design.md`, `components.md`, `component-methods.md`, `services.md`, `component-dependency.md`, `unit-of-work.md`, `unit-of-work-dependency.md`, `unit-of-work-story-map.md`
- `docs/technical-environment.md`, `docs/founding-idea.md`
- `design/03-focus-deck.html`, `design/shared.css` (the approved "Focus deck" look; the PNG is the same mock-up rendered)
- The installed type definitions and docs of `@earendil-works/pi-coding-agent@1.4.0`, `pi-agent-core@1.4.0` and `pi-ai@1.4.0` (unpacked into the session scratchpad, see "pi SDK API surface")

## Approach

- **Unit order:** U1a → U1b → U4 → U3 → U5 → U2 → U6. **U7 (video) is out.** Each unit is built test-first (red, green, refactor), joins `createApp` when done, and leaves `npm run typecheck`, `npm run lint` and `npm test` green before the next starts.
- **Layout:** the approved by-process layout (D1, components.md "Source layout"), with the file ownership in unit-of-work.md. Tests sit beside the code. Shared fakes in `test/fakes/`, hook payloads in `test/fixtures/hooks/`, the e2e test in `test/e2e/`.
- **Single source of truth:** every prompt and tunable in `src/shared/config.ts`. A test fails if a prompt or cap value appears elsewhere (US-33).
- **No live model call anywhere.** `npm run test:live` exists and reads `.env`, but is never run in this spike.
- **Nothing writes to the watched student repo**, and nothing touches the real `~/.claude/settings.json`. The installer always takes `settingsPath` by injection; tests and demo mode point it at a temp or app-data file.
- **UI:** the Focus deck. One card fills the window; earlier cards live in a drawer; progress segments at the top; the mock-up's palette, radii and type. Fonts bundled from `@fontsource/*`. Strict CSP, nothing loaded from the network. Model text rendered as plain text only.

## Toolchain (observed 2026-11-29)

| Tool | Version | Note |
|---|---|---|
| node | v24.4.1 | Meets tech-env (Node 24, ≥ 22.19 for pi) |
| npm | 11.4.2 | |
| claude | 2.1.332 (Claude Code) | `claude auth status` and `-p --allowedTools … --permission-mode … --output-format` all exist |
| `@earendil-works/pi-coding-agent` | **1.4.0 exists** (published 2026-10-21) | Latest is 1.7.0 (2026-11-27). 1.4.0 covers what the design needs (below), so stay on the pin |

Candidate pins (latest on npm today; U1a picks exact versions at least two weeks old where one is available, and records them):

| Package | Latest | Pin note |
|---|---|---|
| typescript | 7.0.2 | **Use 5.9.3.** tech-env says TypeScript 5.x, and `typescript-eslint@8.74.0` needs `<6.1.0` |
| typebox | 1.3.27 | The version pi 1.4.0 depends on (tech-env: "the version the pi SDK uses"). Import from `"typebox"`, not `@sinclair/typebox` |
| electron | 45.5.0 (2026-11-24) | 45.4.1 (2026-11-19) or older to satisfy the two-week rule; check its bundled Node is ≥ 22.19 |
| @electron-forge/cli, plugin-vite | 8.0.1 | |
| vite | 8.4.0 | Check Forge 8's plugin-vite peer range before pinning |
| react, react-dom | 19.3.1 | |
| fastify | 5.12.8 | |
| @fastify/type-provider-typebox | 6.3.0 | Peer `typebox ^1.1.14`, so it works with typebox 1.3.27 |
| vitest | 5.1.2 | |
| fast-check | 4.11.0 | |
| @testing-library/react | 16.3.3 | plus jsdom 31.0.1 |
| @playwright/test | 1.65.1 | Electron support via `_electron.launch` |
| eslint / typescript-eslint | 10.16.0 / 8.74.0 | |
| mermaid | 12.4.0 | Bundled locally for the system-design-graph card, with the code-block fallback |
| @fontsource/bricolage-grotesque, dm-sans, jetbrains-mono | 5.3.0 | |

**Pinned by U1a (2026-11-29, each at least two weeks old, exact in `package.json`):** electron 45.3.2 (bundles Node 24.22.2, so pi's `>=22.19` holds), @electron-forge/cli and plugin-vite 8.0.1, vite 8.3.8, react and react-dom 19.3.1, @types/react and @types/react-dom 19.3.0, typescript 5.9.3, typebox 1.3.27, fastify 5.12.8, @fastify/type-provider-typebox 6.3.0, vitest 5.1.0, fast-check 4.10.2, @testing-library/react 16.3.3, @testing-library/dom 10.4.2, jsdom 31.0.0, @playwright/test 1.65.0, eslint 10.15.0, @eslint/js 10.0.1, typescript-eslint 8.72.2, globals 17.14.0, @types/node 24.19.2, @fontsource/* 5.3.0. Not installed yet: `@earendil-works/pi-coding-agent` (U3) and mermaid (U4).

## pi SDK API surface (read from the 1.4.0 `.d.ts` files)

What the Tutor Agent adapter (`PiTutorModel`, C12) needs, and how 1.4.0 provides it. Only `src/main/tutor/pi-tutor-model.ts` may import pi.

| Need | 1.4.0 API |
|---|---|
| Model runtime | `ModelRuntime.create({ authPath, modelsPath, allowModelNetwork: false, refreshOnCreate: false })`, then `await runtime.setRuntimeApiKey("anthropic", apiKey)`. Point `authPath` and `modelsPath` into Pi's app-data folder so nothing is read from `~/.pi` |
| Haiku 5.5 | `runtime.getModel("anthropic", "claude-haiku-5-5")` is in the built-in catalog. `reasoning: true`, `supportsTemperature: false`, `forceAdaptiveThinking: true`, cost $0.10 / $0.50 per Mtok in/out. Don't pass `temperature` |
| One-shot JSON (`generateJson`) | `runtime.completeSimple(model, { systemPrompt, messages }, { maxTokens, signal })` returns an `AssistantMessage` with `content` (text parts), `stopReason` (`"stop" \| "length" \| "toolUse" \| "error" \| "aborted" \| …`), `errorMessage` and `usage` (`input`, `output`, `cost.total` in USD). Parse the text as JSON and check it with TypeBox |
| Agent run (`runAgent`) | `createAgentSession({ cwd: repoRoot, agentDir: <app-data>, model, thinkingLevel: "off", modelRuntime, resourceLoader, sessionManager: SessionManager.inMemory(repoRoot), settingsManager: SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: true, maxRetries: N } }), noTools: "builtin", customTools })`, then `await session.prompt(message)`, `session.getSessionStats()` (`tokens`, `toolCalls`, `cost`), `session.abort()`, `session.dispose()` |
| No discovery | Pass a custom `ResourceLoader` object (as in the SDK's `12-full-control.ts`) that returns no extensions, skills, prompts, themes or AGENTS files and returns Pi's system prompt from config. Without it, `DefaultResourceLoader` would load extensions and context files from `~/.pi/agent` **and from the student repo's `.pi/`**, which is unsafe |
| Custom tools | `ToolDefinition { name, label, description, parameters: TSchema, execute(toolCallId, params, signal, onUpdate, ctx) => Promise<AgentToolResult> }`. `AgentToolResult { content: [{ type: "text", text }], details, isError?, terminate? }`. `terminate: true` ends the run after this tool batch, which is how `show_component` ends a run |
| Path guard as `tool_call` handler | An inline extension factory with `pi.on("tool_call", (e) => ({ block: true, reason }))` can block a call before it runs. Our own tools also call `guardPath` themselves |
| Step limit | **No `maxSteps` option.** Count tool calls in the `tool_call` handler (or `session.subscribe` events) and, at the limit, block with `terminate: true`, or call `session.abort()` |
| Timeout | Our own `AbortSignal` / timer calling `session.abort()` |

Things in 1.4.0 that the design must avoid:
- **Built-in `grep` and `find` shell out to ripgrep and fd, and `utils/tools-manager.js` downloads those binaries from GitHub on first use.** So C13 implements its own `read`, `grep`, `find` and `ls` as custom tools over the injected `FileSystem` (pure Node, no binaries, no network), each calling `guardPath`. Built-ins stay off (`noTools: "builtin"`). If custom tools can't reuse the built-in names, rename them and record it under Deviations.
- The package is **ESM-only** (`exports` has only `import`) and pulls native/wasm deps (`@silvia-odwyer/photon-node`, `quickjs-wasi`, `jiti`). Keep it out of the Vite main bundle (mark external) and load it with a dynamic `import()` inside `PiTutorModel`, so tests and demo mode never load it.
- Sessions, settings and auth are file-backed by default. Always use the in-memory managers.

## Per-unit build brief

Notation: **AC (fakes)** lists the acceptance criteria this spike can check with fakes. [review] criteria, live checks and Build-and-Test items are out of the spike.

### U1a Project Skeleton and Contracts

- **Components:** C1 Config, C2 Shared Schemas, contract interfaces, fakes, C22 skeleton.
- **Files owned:** repo-root build files (`package.json`, `package-lock.json`, Forge, Vite, `tsconfig*.json` one per process, ESLint, Vitest config); `src/shared/config.ts`; `src/shared/schemas/`; `src/shared/result.ts`; `src/main/app.ts` (skeleton); `src/main/ports.ts` (`FileSystem`, `SpawnFn`, `Clock`); `src/main/tutor/tutor-model.ts` (interface); `src/main/builder-bridge/builder-bridge.ts` (interface); `src/main/learning-record/agent-summary.ts` (type); `test/fakes/` (`FakeTutorModel`, `FakeBuilderBridge`, in-memory FS, recorded spawns, fake clock); `.env.example`; npm scripts `start`, `typecheck`, `lint`, `test`, `test:live`, `test:e2e`.
- **Stories:** US-33. **AC (fakes):** config holds caps, timeouts, step limit, exercises per turn, countdown, concept list and every prompt; a test fails if a prompt string or cap value appears outside config; an invalid config value (e.g. a negative cap) makes `validateConfig`/`createApp().start()` refuse and name the value.
- **Property tests:** schema round-trips for C2 schemas (encode→decode identity; valid values pass `check`).
- **Produces:** `Result`, `PiConfig`/`CONFIG`/`validateConfig`, C2 schemas and types (`CardId`, `ConceptId`, `CodeRef`, `CodeSnapshot`, `Grade`, `MasteryLabel`, `CapKind`, `BuilderEvent`, `TestRun`, `Trigger`, `HookPayload`, `RuntimeFile`, `IpcRequest`, `IpcEvent`, `CardView`, `CardPatch`, `StatusView`, `FeedSnapshot`, `CardAction`, `SettingsView`), `check()`, `TutorModel` (+ `TokenUsage`, `ModelError`, `AgentTool`, `ToolCallLog`), `BuilderBridge` (+ `VerificationReceipt`, `BridgeError`), `FileSystem`/`SpawnFn`/`Clock`, `RecordSummaryForAgent`, `createApp`/`App`/`AppOverrides` (no `videoRunner`)/`StartupError`.
- **Consumes:** nothing.
- **Lint and tsconfig rules (dependency rule 2):** renderer imports only `src/shared/`, `src/components/*/schema.ts`, `src/components/*/Card.tsx`, `src/renderer/`; main never imports `Card.tsx`; nothing in core imports `src/plugins/video/`; only `pi-tutor-model.ts` imports `@earendil-works/*`; `@anthropic-ai/sdk`, `openai`, `zod`, `express`, `axios`, `node-fetch`, `lodash`, `moment`, `shelljs`, `@electron/remote` and `child_process.exec` are banned.

### U1b Shared Core

- **Components:** C3 Component Registry (main `ComponentRegistry` and renderer `CardRegistry`), C8 Builder Events, C16 Budget Ledger, C17 Event Log, hook fixtures.
- **Files owned:** `src/components/registry/`; `src/main/builder-events/`; `src/main/budget/`; `src/main/event-log/`; `test/fixtures/hooks/`.
- **Stories:** US-13, US-27, US-32.
- **AC (fakes):**
  - US-13: each type registers with a field schema, a response schema or none, and an optional grader (main) or card (renderer); only registered types validate; `showComponentSchema()` is a union of registered types and changes when a type is added or removed; schema round-trips; a test-only type registers without changing other code; unknown type in `CardRegistry.get` gives a plain-text fallback card.
  - US-27: caps $0.25, 15 Builder calls, 3 videos read from config; the ledger never goes over a cap and never counts one call twice; `onCapReached` fires once per cap.
  - US-32: every log line is metadata only; `logContent` is a no-op unless debug is on; logs go to the app-data dir through the injected `FileSystem`; a write failure is reported once through `onWriteFailure` and never throws.
  - C8: `toBuilderEvent` maps PostToolUse(Edit/Write) to `file-changed`, Stop to `turn-ended`, UserPromptSubmit to `prompt-sent`; `cwd` outside the repo gives `{ ignored: "outside-repo" }`; other tools give `irrelevant-tool`; `mergeActivity` merges events into one `builder-activity` trigger; `readTurnDetails` pulls the end-of-turn message and test runs from a transcript fixture.
- **Property tests:** registry validation and union (C3); C8 translator (never throws on any payload, repo filter is exact) and merge (order-preserving, idempotent counts); cap accounting (C16: sum of settled ≤ limit, settle/release after settle is ignored, reserve fails exactly when over).
- **Consumes:** U1a C1, C2, `FileSystem`, `Clock`. **Produces:** `ComponentTypeDefinition`, `MainComponentType`, `GradeInput`, `ComponentRegistry`, `CardRegistry`, `CardProps`, `toBuilderEvent`, `mergeActivity`, `readTurnDetails`, `BudgetLedger`/`Reservation`/`BudgetSnapshot`, `EventLog`/`AgentRunLog`, the fixtures.
- **Fixture caveat:** recording real payloads needs a hand-made hook in `~/.claude/settings.json`, which this spike must not touch. Fixtures are **hand-written from the documented hook shapes** and labelled synthetic (see Risks).

### U4 Lesson Component Types

- **Components:** C4, the eight core types: explanation, multiple-choice, written-response, quick-time, system-design-graph, data-graphic, prediction, session-summary.
- **Files owned:** `src/components/<type>/` with `schema.ts`, `grader.ts` (answered types), `Card.tsx`, plus tests beside them.
- **Stories:** US-14, US-15, US-18, US-19, US-20, US-21, US-23.
- **AC (fakes):**
  - US-14: explanation has text and a code snippet with file path and lines; a card whose file changed shows its stored snippet plus a "file changed" note.
  - US-15: system-design-graph draws Mermaid locally; unparseable Mermaid shows as a plain code block with a note, no error; data-graphic draws bar, line or table from inline rows and loads nothing.
  - US-18: picking an option grades right/wrong; an architecture-compare question shows Claude's actual choice beside the student's pick.
  - US-19: written-response grading returns got-it / partly / not-yet with hit and missed points, through `model.generateJson` (fake); a grading failure keeps the answer and says grading will retry.
  - US-20: quick-time graded right/wrong before the countdown; timeout gives `skipped` (reason `timeout`); countdown length from config.
  - US-21: prediction takes an option or short text; once the actual result is added the card shows prediction and result side by side.
  - US-23: a card notes "code has since changed" when its `codeChanged` flag is set.
  - Every card renders model text as plain text (no `dangerouslySetInnerHTML`); a `<script>` in a field shows as text (US-10).
  - Card controls follow the mock-up: options A–D, **Skip** ("Not now"), **Dispute**, **Show me the answer**, **Drill down**, **Got it / Next card** (close).
- **Property tests:** field and response round-trips per type; component validation (invalid fields rejected); right/wrong grading is correct iff `choice === correctIndex`.
- **Consumes:** U1a C2, `TutorModel`, `FakeTutorModel`; U1b C3. **Produces:** the eight `MainComponentType`s and `Card`s, `judgePrediction`, `ActualResult`, the field types U3's `show_component` union uses.

### U3 Tutor Agent and Card Pipeline

- **Components:** C11 Tutor Agent, C12 `PiTutorModel` and `BudgetedTutorModel`, C13 Repo Read Tools, C14 `ClaudeCliBuilderBridge`, C10 Card Pipeline.
- **Files owned:** `src/main/tutor/` (except `tutor-model.ts`), `src/main/builder-bridge/` (except `builder-bridge.ts`), `src/main/repo-tools/`, `src/main/session/card-pipeline.ts` and its tests.
- **Stories:** US-09, US-11, US-12, US-17, US-24, US-28.
- **AC (fakes):**
  - US-09: the agent's tools are exactly read, grep, find, ls, `ask_builder`, `show_component` (no `offer_video`, U7 out); `guardPath` refuses outside-repo paths (after `..` and symlinks) and secret files (`.env*`, `*.pem`, `id_*`, `.git/`) and logs each refusal; the Builder argv is `["-p", prompt, "--allowedTools", "Read,Grep,Glob", "--permission-mode", "dontAsk", "--output-format", "json"]` with `shell: false` and `cwd = repoRoot` (checked with recorded spawns); only needed snippets go into prompts.
  - US-11: runs go through `TutorModel` (fake); concept tags not in config are dropped; "nothing to teach" shows nothing and logs why; a run ends on a shown card, nothing to teach, step limit or cap; at the step limit nothing half-finished is shown.
  - US-12: the agent only proposes registered types (union); the run context carries `nextLessonHint` per concept (built in U5; U3 tests use hand-built summaries).
  - US-17: a card not ready within 15 s (60 s if Builder-checked) is dropped and logged (fake clock).
  - US-24: a flagged card is held until the Builder agrees; disagree, timeout and cap drop it and log it; a covering receipt skips a second call; each call reserves a Builder call in C16.
  - US-28: `TutorModel` retries briefly then returns a typed `ModelError`; a Builder failure returns a typed result and never throws.
  - C10: unknown concept dropped; schema failure regenerates once, then drops as `invalid-twice`; snapshot taken for `refersToCode` types; `markCodeChanged(file)` returns patches for open cards on that file.
- **Property tests:** `guardPath` (random paths incl. `..`, absolute paths, symlinks, secret names: allowed implies inside the repo and not secret); `receiptCovers` / `hashAnswerKey` (hash is deterministic, any change to question or key breaks coverage, "disagrees" never covers); pipeline validation drops every invalid component.
- **Consumes:** U1a C1, `TutorModel`, `BuilderBridge`, `RecordSummaryForAgent`, `SpawnFn`, `FileSystem`, `Clock`; U1b C3, C8, fixtures, C16, C17; U4 types and graders. **Produces:** `TutorAgent`, `AgentRunContext`, `RunOutcome`, `AgentToolSet`, `CardPipeline`, `ProposedComponent`, `CardRecord`, `DropReason`, `RepoReader`, `guardPath`, `createRepoTools`, `receiptCovers`, `hashAnswerKey`, `BudgetedTutorModel`, `PiTutorModel` (never run here), `ClaudeCliBuilderBridge` (only tested with recorded spawns).
- **Live suite (written, not run):** `PiTutorModel.generateJson` against the checklist schema; one `runAgent` on a fixture; one `claude -p` answer-key check. Lives under `test/live/`, run only by `npm run test:live`, reads `.env`.

### U5 Session and Learning Record

- **Components:** C9 Session Orchestrator (run queue, `cadence.ts`, `recovery.ts`, caps, status, End session, `FeedSink`), C15 Learning Record (event store and `rules.ts`).
- **Files owned:** `src/main/session/` (except `card-pipeline.ts`), `src/main/learning-record/` (except `agent-summary.ts`).
- **Stories:** US-08, US-16, US-22, US-25, US-26, US-29, US-30, US-31.
- **AC (fakes):**
  - US-08: Claude Code restart or `/clear` (new `session_id`) leaves record and feed as they were; a new `createApp` starts with an empty record; the record is the agent's only state.
  - US-16: exercises only after `Stop`, at most two per turn (config); explanations may show live; a third exercise is dropped and logged.
  - US-22: Skip records `skipped`, not wrong; that question isn't asked again; skips count in interruption cost.
  - US-25: a wrong answer or "not yet" offers **Show me the answer** and **Drill down**; show-answer reveals answer and why; drill-down gives at most two follow-ups and one retest, then reveals; a cap mid-drill reveals the answer and ends it.
  - US-26: Dispute marks the grade disputed; nothing is rechecked; the summary lists disputes.
  - US-29: End session shows one "after" prediction per covered concept; actual result comes from the student or a Builder test run; a skipped "after" shows "after: skipped".
  - US-30: per-concept record of questions, answers, grades, skips, disputes; labels not-yet-shown / shaky / solid by fixed rules; solid needs correct answers in two exercise types.
  - US-31: summary lists concepts, labels, before/after, still-weak concepts, and the four metrics; no concepts gives a zero summary with no errors.
  - From other units, checked here: US-18 only the first response is graded; US-19 partly → one follow-up, not-yet → drill-down; US-21 before saved as "before", "no result" in the summary; US-27 at the Haiku cap Pi stops, shows the notice once, and End session + summary still work with no model call; US-17 and US-28 the preparing indicator and the model-failure notice show and clear; US-11 student response and End session as triggers.
  - Run queue: one run at a time; Builder triggers merge while busy; responses and End session never merge and go first; `FileChanged` goes to `markCodeChanged` at once.
- **Property tests:** `masteryLabel` (a skip never changes a label; solid impossible with fewer than two exercise types; labels are order-independent for identical event multisets where the rule says so), `nextLessonHint`, `predictionPairs`, `sessionMetrics` (no NaN, zero session gives zeros), `mayShow`, `nextRecoveryStep` (drill-down never exceeds two follow-ups plus one retest; always ends in reveal or done).
- **Full-app check for U4 and U3:** fixtures through C8 → C9 → C11 (fake model) → C10 → C9 → a recording `FeedSink`.
- **Consumes:** U1a C1, C2; U1b C3, C8, C16, C17; U4 graders through the registry; U3 C10, C11. **Produces:** `SessionOrchestrator`, `FeedSink`, `RunQueue`, `mayShow`, `nextRecoveryStep`, `LearningRecord`, `LearningEvent`, the `rules.ts` functions, `summarizeForAgent`, `SessionSummary`, `SessionMetrics`.

### U2 Builder Pairing and Setup

- **Components:** C5 Hook Server, C6 Hook Installer (+ `resources/pi-hook.mjs`, runtime file), C7 Setup Checks (+ `src/main/env.ts`).
- **Files owned:** `src/main/hook-server/`, `src/main/hook-installer/`, `src/main/setup/`, `src/main/env.ts`, `resources/pi-hook.mjs`.
- **Stories:** US-01, US-03, US-04, US-05, US-06, US-07.
- **AC (fakes):**
  - US-01: `.env.example` lists `ANTHROPIC_API_KEY` with no value and `.env` is gitignored; `readEnv` reports a missing or empty key by name; no key and no demo mode → Pi says so and doesn't teach; the key stays in main.
  - US-03: `chooseRepo` stores the path in app-data; events with `cwd` outside are ignored and logged; a vanished folder fails the repo step.
  - US-04: `preview()` shows the exact PostToolUse, Stop and UserPromptSubmit entries and writes nothing; `install(true)` adds only Pi's entries (property test on random settings); invalid JSON writes nothing and names the problem; cancel leaves the file byte-for-byte unchanged; the runtime file holds `{ port, token, pid }` with mode `0600`, a new token each launch, and the token is never in `settings.json`; no repo file is touched. **All against a temp `settingsPath`.**
  - US-05: remove deletes only Pi's entries; install then remove gives back the identical file (property round-trip); later user edits survive; no Pi entries → "no Pi hooks found", nothing changes.
  - US-06: server binds `127.0.0.1` only; valid-token events become triggers; missing or wrong token → 401, logged; bad schema → 400, logged (property test with random payloads); `202` sent before any teaching work.
  - US-07: `pi-hook.mjs` with no runtime file, or with nothing listening, exits 0 with no output within 200 ms; hooks never wait for the agent; a Builder failure doesn't stop the loop.
- **Property tests:** `mergePiHooks` / `removePiHooks` (merge leaves other keys untouched; merge-then-remove round-trips; remove is idempotent; `isPiEntry` matches only Pi's entries).
- **App check:** the real `pi-hook.mjs` (run as a child process in a test) posts a fixture to C5 and it reaches C9 through C8.
- **Consumes:** U1a C2, `SpawnFn`, `FileSystem`; U1b C8, C17; U3 `PiTutorModel` (API key step, faked here); U5 C9. **Produces:** `HookServer`, `HookInstaller`, `HookEntryPreview`, `InstallerError`, `mergePiHooks`, `removePiHooks`, `isPiEntry`, `SetupChecks`, `SetupStep`, `StepResult`, `readEnv`.

### U6 Desktop Shell and UI

- **Components:** C18 Window Shell and IPC Gateway, C19 Preload API, C20 Renderer App; demo mode wiring in C22.
- **Files owned:** `src/main/window/`, `src/main/ipc/`, `src/preload/`, `src/renderer/`; demo fakes (see Deviations, planned); `test/e2e/` for the one Playwright test.
- **Stories:** US-02, US-10.
- **AC (fakes):**
  - US-02: first launch shows four setup steps in order (repo, hooks, Claude Code, API key) with pass/fail; all pass → feed opens; Claude Code missing or not logged in → fail with fix hint and retry; rejected key → fail with hint, key never shown; setup reopens from settings; no video checks.
  - US-10: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP (`default-src 'self'`, no remote origins), navigation and `window.open` blocked; preload exposes only `window.pi` with the typed API; model HTML or script renders as text.
  - Closes later checks: US-13 feed in order with no free-text box to Pi; US-16 in-window badge only, no OS notification, normal movable window; US-17 preparing indicator; US-23 "code changed" note; US-28 model notice; US-29 actual-result field; US-31 summary is the only record view; US-32 log failure reported once; US-01 missing-key message; US-03 chosen path shown; US-04 exact entries shown; US-05 Remove Pi hooks button. No video toggle (U7 not in the build, reading R7).
  - **Focus deck UI:** top bar with "Pi" (Bricolage Grotesque 700), progress segments (done `#4B32E0`, current `#15122B`, waiting `#BDB5E6`), **End session** link; one white card (radius 24px, padding 24px) filling the window; footer "Earlier cards (n)" opens the drawer, plus "n waiting · Haiku $x of $cap" (cap from config, not the mock-up's $0.50); per-card layouts as in the mock-up (tag pill, meta line, H3 24/30 Bricolage, "View the code" peek, A–D option rows with right/wrong states, big dark button, link row, quick-time countdown ring, prediction number tiles, partly/solid/none pills, summary two-up stats).
- **e2e (Playwright Electron, fakes):** launch in demo mode with a temp app-data dir, a fixture hook event leads to a quiz card, answer, feedback. Close the app at the end.
- **Demo mode (`PI_FAKE_MODEL=1`):** composition root wires a scripted `TutorModel` and `BuilderBridge`, a bundled demo repo (a small WebSocket chat server as read-only fixture files), a sandboxed `settingsPath` in app-data, and a scripted sequence of Builder events pushed through the real C8 → C9 path, so every card type, a wrong answer with drill-down, a skip, a dispute, End session, the "after" prediction and the summary can all be seen without a key.
- **Consumes:** U1a C2; U1b C3 renderer half; U4 `Card.tsx`; U2 C6, C7; U5 C9, `FeedSink`. **Produces:** `createMainWindow`, `IpcGateway` (real `FeedSink`), `PiApi`, `App`, `SetupScreen`, `Feed`, `StatusBar`, `SettingsPanel`, `useFeed`.

### U7 Video: out of scope

Seams kept, nothing built: `ComponentRegistry.unregister`, `AgentToolSet.add/remove`, `CardAction` keeps `"accept-video"`, `config.video` with `enabledByDefault: false`, `CapKind` keeps `"videos"`. No `src/plugins/video/`, no `VideoRunner`, no `videoRunner` in `AppOverrides`, no settings toggle.

## Cross-unit contracts that must stay stable

Changing any of these after its owning unit is done needs a "Deviations" entry and a fix in every consumer.

| Contract | Owner | Consumers |
|---|---|---|
| `Result<T, E>` and the `check()` helper | U1a | all |
| `PiConfig` / `CONFIG` / `validateConfig` | U1a | all |
| C2 types: `CardId`, `ConceptId`, `CodeRef`, `CodeSnapshot`, `Grade`, `MasteryLabel`, `CapKind`, `BuilderEvent`, `TestRun`, `Trigger`, `HookPayload`, `RuntimeFile` | U1a | all main units |
| IPC: `IpcRequest`, `IpcEvent`, channel names (`feed:getSnapshot`, `card:respond`, `card:act`, `card:addActualResult`, `session:end`, `setup:*`, `hooks:*`, `settings:*`; events `card:added`, `card:updated`, `status:changed`, `setup:changed`), `CardView`, `CardPatch`, `StatusView`, `FeedSnapshot`, `CardAction`, `PiApi` | U1a (types), U6 (impl) | U5, U6 |
| `TutorModel` (`generateJson`, `runAgent`), `TokenUsage`, `ModelError`, `AgentTool`, `ToolCallLog` | U1a | U4, U3, U5, U2 |
| `BuilderBridge`, `VerificationReceipt`, `BridgeError` | U1a | U3, U5 |
| `FileSystem`, `SpawnFn`, `Clock` | U1a | U1b, U3, U2, U6 |
| `RecordSummaryForAgent` | U1a (type), U5 (`summarizeForAgent`) | U3, U5 |
| `ComponentTypeDefinition`, `MainComponentType`, `GradeInput`, `ComponentRegistry`, `CardRegistry`, `CardProps` | U1b | U4, U3, U5, U6 |
| `BudgetLedger`, `Reservation`, `BudgetSnapshot` | U1b | U3, U5 |
| `EventLog`, `AgentRunLog` | U1b | U3, U5, U2, U6 |
| Hook fixtures in `test/fixtures/hooks/` | U1b | U3, U5, U2, U6 |
| Component field and response schemas per type | U4 | U3 (union), U5, U6 |
| `AgentRunContext`, `RunOutcome`, `AgentToolSet`, `ProposedComponent`, `CardRecord`, `DropReason` | U3 | U5 |
| `LearningEvent`, `SessionSummary`, `SessionMetrics`, `PredictionPair` | U5 | U4 (session-summary fields), U6 |
| `FeedSink` | U5 (interface), U6 (`IpcGateway`) | U5 |
| `createApp(overrides)`, `App`, `AppOverrides`, `StartupError` | U1a, extended by each unit | tests, e2e |

`AgentTool` is Pi's own provider-neutral tool shape (`name`, `description`, `parameters: TSchema`, `execute(params, signal) → Promise<{ text, endsRun?, details? }>`). `PiTutorModel` maps it to pi's `ToolDefinition` (`endsRun` → `terminate`). Nothing outside the adapter sees pi types.

## Rules left to Functional Design, with proposed defaults

These are the ten rules component-methods.md leaves to Functional Design. The spike uses the defaults below. Each tunable goes in `src/shared/config.ts`. When a unit implements one, it copies the entry to "Defaults standing in for Functional Design" with the config key.

| # | Rule | Owner | Proposed default |
|---|---|---|---|
| 1 | Mastery label thresholds beyond "solid needs two exercise types" | C15 | Counted events: graded exercises on the concept, excluding skipped and disputed ones; predictions don't count (they feed the before/after metric). **not-yet-shown:** no counted event. **solid:** correct answers in ≥ 2 distinct exercise types (`config.mastery.solidMinTypes = 2`) and the most recent counted grade is correct. **shaky:** anything else. "Correct" = right-wrong `correct`, checklist `got-it`. "partly" counts as not correct |
| 2 | Next-lesson hint and "already asked" rules | C15 | `diagnose-first` if no question was asked on the concept yet; `explain-first` if the latest counted grade on it was wrong / not-yet and no `explained` event came after it; else `practice`. "Already asked": a question key (`hashAnswerKey` of normalized question text: trimmed, lower-cased, whitespace collapsed) was asked or skipped this session |
| 3 | Prediction judging | C4 prediction | Option predictions: if the actual result text matches one option's text (trimmed, case-insensitive), compare deterministically. Otherwise (free text, or no exact match) one `generateJson` judge call returning `right` / `wrong` (prompt in config). No actual result by summary time → `no-result` |
| 4 | Checklist grading prompt and verdict thresholds | C4 written-response | One `generateJson` call returns `{ hit: string[], missed: string[] }` drawn only from the card's checklist. Verdict: all hit → `got-it`; hit ratio ≥ `config.grading.partlyMinRatio = 0.5` and at least one hit → `partly`; else `not-yet`. Prompt in config |
| 5 | Cadence rules, incl. "significant file" | C9 | Exercises only after `Stop`, ≤ `config.cadence.exercisesPerTurn = 2`; display-only cards any time; ≤ `config.cadence.liveExplanationsPerTurn = 2` live explanations per turn. Cards from student-response and end-session runs don't count toward the per-turn limit. Turn counters reset on `prompt-sent`. **Significant file:** extension in `config.cadence.significantExtensions` (`.ts .tsx .js .jsx .mjs .cjs`), not under `node_modules/ dist/ build/ .git/`, not a lockfile, not `*.test.*` / `*.spec.*` |
| 6 | Recovery steps after "partly" and "not yet" | C9 | Wrong right-wrong or `not-yet` → offer Show me the answer / Drill down. Show me the answer → `reveal-answer`, `done`. Drill down → `agent-drill-question` up to `config.recovery.maxFollowUps = 2` times (each answered, skipped or wrong moves on), then `agent-retest` once, then `reveal-answer`, `done`. `partly` → one `agent-follow-up`, then `done`. Any cap reached mid-way → `reveal-answer`, `done` |
| 7 | Haiku reservation estimate | C16, C12 | Fixed reservation per call kind from config: `config.budget.reserveUsd.agentRun = 0.01`, `generateJson = 0.003`. Reserve before the call, settle to the actual `usage.usd` after, release on failure. A reservation that would cross the cap fails as `cap-reached` |
| 8 | When removal restores the byte-exact backup | C6 | At install, store the backup bytes and the SHA-256 of the file Pi wrote. On remove: if the current file's hash equals that stored hash, restore the backup bytes exactly; otherwise remove Pi's entries structurally and keep the user's edits |
| 9 | Exact hook entry command text, incl. missing script | C6 | One entry per event (`PostToolUse` matcher `Edit\|Write\|MultiEdit`; `Stop`; `UserPromptSubmit`), each a `command` hook: `test -f '<appData>/pi-hook.mjs' && node '<appData>/pi-hook.mjs' <EventName>; exit 0` with `timeout: 1`. `isPiEntry` matches commands containing the marker `pi-hook.mjs`. Paths single-quoted. `MultiEdit` maps to `toolName: "Edit"` in C8 |
| 10 | Metric formulas | C15 | Interruption: **median** card open time (ms); skipped count; cards per turn = cards shown ÷ max(1, turns ended). Comprehension: (got-it + partly) ÷ teach-backs, 0 when none. Prediction: before-right and after-right counts over concepts. **Prediction gain** = after-right rate − before-right rate over pairs where both halves have a right/wrong result; 0 when there are none |

Other tunables the spike needs (NFR Design territory, also in config): agent step limit 8 tool calls; agent run timeout 30 s; `generateJson` timeout 15 s; model retries 2 with backoff 500 ms then 1500 ms; Builder call timeout 45 s; latency limits 15 s and 60 s; quick-time countdown 20 s; hook server port 4780; hook script timeout 150 ms; event log file `events.jsonl`; debug off by default.

## Risks

| Risk | Effect | Mitigation |
|---|---|---|
| **pi SDK API unknown in practice.** Types read, but never run (no key). Session start may still touch the network or files in ways the types don't show (`allowModelNetwork`, catalogs, `agentDir`) | `PiTutorModel` may fail on first live run | Adapter is the only pi importer, loaded lazily. All units run on `FakeTutorModel`. Live suite written for the team to run once a key exists. Use in-memory managers and a custom `ResourceLoader` |
| pi built-in grep/find need ripgrep/fd and **download them from GitHub** | Hidden network call and binary download inside Pi | Own read/grep/find/ls tools over `FileSystem`; built-ins off |
| No `maxSteps` in pi 1.4.0 | Step limit must be enforced by Pi | Count tool calls in a `tool_call` handler; block with `terminate`, or `abort()` |
| pi is ESM-only with native/wasm deps | Vite main bundle may break | Mark `@earendil-works/*` external; dynamic `import()` in the adapter only |
| **No API key** | No live check of prompts, grading or AC-4 | Fakes everywhere; demo mode; `test:live` written, not run |
| **Hook payload shapes** not recorded (recording needs editing `~/.claude/settings.json`, which the spike may not do) | Fixtures may differ from real Claude Code 2.1.x payloads (e.g. `tool_response`, `transcript_path`, `stop_hook_active`, `permission_mode`) | **Done in U1b:** real 2.1.332 payloads and a transcript recorded with a project-level hook in a throwaway repo, scrubbed, in `test/fixtures/hooks/recorded/`. Schemas still require only the fields Pi uses and allow extra properties |
| Transcript format for `readTurnDetails` | End-of-turn message and test runs may parse wrong | Parse the JSONL defensively (last assistant text; Bash tool uses whose command looks like a test runner, with exit code from the result); synthetic transcript fixture |
| Electron binary not downloaded under `npm ci --ignore-scripts` | `npm start` / e2e fail on a fresh clone | Document `node node_modules/electron/install.js` (or an explicit setup script) in the README; record in Deviations if a script is needed |
| Electron's bundled Node vs pi's `>=22.19` | pi could fail inside Electron main | Check `process.versions.node` of the pinned Electron in U1a |
| TypeBox 1.x API differs from 0.3x docs most examples use | Schema code may not compile | Follow pi's `typebox@1.3.27`; `Value`/`Compile` subpath imports |
| Real `~/.claude/settings.json` touched by a test or demo run | Breaks the user's Claude Code | `settingsPath` always injected; tests use temp dirs; demo mode uses an app-data sandbox file; a guard test asserts no test resolves to the real path |
| Mermaid in a sandboxed renderer with strict CSP | Mermaid may need `unsafe-eval` or inline styles | Bundle mermaid locally; allow only `style-src 'self' 'unsafe-inline'` if needed and record it; fallback to the code block |
| Playwright Electron on this machine | e2e may be flaky or slow | One test only, temp app-data, always closes the app |

## Deviations

Planned, to be confirmed by the unit that hits them:

- **D-1 (U3, planned):** C13 implements its own `read`, `grep`, `find`, `ls` instead of pi's built-ins, because pi's grep/find download ripgrep/fd. The guard also runs as a `tool_call` handler as the design says.
- **D-2 (U6, planned):** demo mode needs a scripted `TutorModel`, `BuilderBridge` and Builder-event driver inside the app bundle. The design puts fakes only in `test/fakes/`. Smallest change: `src/main/demo/` (main-only, imported only by the composition root when `PI_FAKE_MODEL=1`), plus a bundled read-only demo repo under `resources/demo-repo/`.
- **D-3 (U6, planned):** the mock-up footer shows "Haiku $0.06 of $0.50". The window shows the configured cap ($0.25, NFR-1.1).

Confirmed in U1a:

- **D-4 (U1a):** `AppOverrides` gains `config?: PiConfig`, so a test can start the app with an invalid value (US-33, third criterion). The design's `AppOverrides` has no config field. `start()` validates whichever config it gets.
- **D-5 (U1a):** `StartupError` gains `{ kind: "app-data-unavailable"; path }` (the app-data folder can't be created; a crash otherwise) and `{ kind: "stopped" }` (start after stop). The design lists three kinds.
- **D-6 (U1a):** `App` has only `start()` and `stop()`. `orchestrator` joins when U5 builds C9. `resolvePorts(overrides)` is exported so each unit builds from the same ports.
- **D-7 (U1a):** `RunAgentResult` gains `finalText`, the model's last text, which carries the "nothing to teach" reason (US-11, services.md S3 step 4). `AgentToolResult` adds `isError` beside `text`, `endsRun` and `details`. `ToolCallLog` is `{ name, params, ok, ms, endedRun, details? }`.
- **D-8 (U1a):** so `npm start` opens a hardened window now, U1a wrote minimal files in U6's folders: `src/main/window/window-options.ts` (pure options, CSP builder, navigation guard, CSP injection; tested), `src/main/window/create-main-window.ts`, an empty `src/preload/preload.ts`, `src/renderer/{main.tsx,Shell.tsx,styles.css}`, and the root `index.html`. Plus `src/main/electron-main.ts`, the Electron entry, which the design's layout doesn't name. `createMainWindow` takes an extra `entry` (dev-server URL or built file). U6 owns all of these and replaces the shell.
- **D-9 (U1a):** C2 also holds the IPC payload types that later units produce, because `IpcRequest` and `IpcEvent` carry them: `SetupStep`, `StepResult`, `HookEntryPreview`, `InstallerError`, `ResponseError`, `ActionError`, `SettingsView`, `CardState`, `ActualResult`, and the `PiApi` interface. `PiApi.settings.setVideos` is left out (U7). `CardView` adds `isExercise` and `state` (`phase`, `grade?`, `disputed`, `offeredActions`, `revealed?`, `actualResult?`, `notice?: "grading-will-retry"`). `CardPatch` replaces `state` whole. `StatusView` is `{ preparing, waiting, modelUnavailable, capsReached, budget{haikuUsd,builderCalls,videos}{used,limit}, sessionEnded, logWriteFailed }`. U5 and U6 own what they mean; changing a shape needs a Deviations entry.
- **D-10 (U1a):** the real port adapters (`NodeFileSystem`, `nodeSpawn`, `systemClock`, plus helpers `sleepOn` and `timeoutSignal`) sit in `src/main/ports.ts` beside the interfaces, so no new file was needed. `FileSystem` methods reject with a Node-style `code` (`FileSystemError`, `isFileSystemError`, `isNotFound`) instead of returning Results, because the port mirrors node:fs and each caller turns the codes it expects into Results. `realpath` is synchronous, as `guardPath` needs. `SpawnFn` never rejects (`exited`, `killed`, `timeout`, `aborted`, `not-found`, `failed`), has no shell option at all, and `env` replaces the whole environment when given (so the key can be left out).
- **D-11 (U1a):** model and Builder output schemas sit in C2 (`ChecklistJudgement`, `PredictionJudgement`, `BuilderVerdict`, `ApiKeyCheckReply`, in `schemas/model-output.ts`), matching the config prompts. `RuntimeFile.token` must be lowercase hex of at least `2 × runtimeFile.tokenBytes` characters, so U2 should write `randomBytes(tokenBytes).toString("hex")`.
- **D-12 (U1a, CSP under `npm start`):** Vite's dev server injects `<style>` tags and uses an HMR socket. So only while `npm start` serves the window, the CSP adds `style-src 'unsafe-inline'` and `connect-src ws://localhost:*` (`config.window.devServerCspAdditions`). The built window gets the strict policy, which the e2e test asserts. `@vitejs/plugin-react` isn't used, because its fast-refresh preamble is an inline script; JSX goes through Vite's own Oxc transform.
- **D-13 (U1a):** a smoke e2e test, `test/e2e/hardened-window.e2e.ts`, was added now; the design gives `test/e2e/` to U6 and Build and Test. `npm run test:e2e` runs `electron-forge package` first, then Playwright launches `electron .` against the built `.vite/` output.
- **D-14 (U1a, tooling):** npm 11.4.2 crashes (`Cannot read properties of null (reading 'edgesOut')`) resolving vitest 5's optional peer set. vitest was installed once with `--legacy-peer-deps`. A plain `npm ci --ignore-scripts` from the committed lockfile works; checked twice in a clean folder. The README tells later units to use the same flag if they hit it.
- **D-15 (U1a):** TypeScript is pinned at 5.9.3, not 7.x: tech-env says 5.x, and typescript-eslint needs `<6.1`.
- **D-16 (U1a verification):** `PiConfig` gains a `paths` section (`appDataDirName: ".pi-sidecar"`, `claudeSettingsFile: [".claude", "settings.json"]`). Both names were literals in `app.ts`; `defaultAppDataDir(config?)` and `defaultSettingsPath(config?)` now read them. The design's `PiConfig` summary doesn't list this group.
- **D-17 (U1a verification):** lint now lets only `src/main/ports.ts` import `child_process` (any form), so every subprocess goes through `SpawnFn`. The old rule banned only the named imports `exec`/`execSync`, which a namespace or default import (`cp.exec(...)`) got around. Tests under `test/` may still use `child_process` directly.

Confirmed in U1b:

- **D-18 (U1b, C8 signatures):** `toBuilderEvent(payload, repoRoot, at, config?)`. The design's `(payload, repoRoot)` is pure but `BuilderEvent` needs an `at`, and a pure function has no clock, so the caller passes the receive time. For `Stop` it returns `turn-ended` with the end message from the payload's `last_assistant_message` and `testRuns: []`; the intake (D-19) adds the test runs from `readTurnDetails`. `readTurnDetails(path, fs, config?)` gains the optional config (test-command patterns and limits) and a pure `parseTurnDetails(text, config?)`. Helpers `isInsideRepo`, `repoRelativePath` and `isTestCommand` are exported. `file-changed.filePath` is **repo-relative** (the repo tools take repo-relative paths); a changed file outside the repo is `outside-repo` even when `cwd` is inside.
- **D-19 (U1b):** new `src/main/builder-events/hook-intake.ts` (`HookIntake`): the S5 step-5 path between C5 and C9 that services.md describes but component-methods.md doesn't name. `accept(raw)` checks `HookPayload`, applies the repo filter, reads the transcript for `Stop`, logs every ignore as metadata, and calls `onEvent` listeners. Its outcome adds two ignore reasons beyond C8's: `no-repo` (nothing chosen yet) and `invalid-payload`. It compares **real paths** (`fs.realpath` on repo root, `cwd` and the changed file), because Claude Code reports real paths (macOS `/tmp` is `/private/tmp`); `toBuilderEvent` itself stays lexical.
- **D-20 (U1b, C22):** `App` gains `core: SharedCore` (`registry`, `ledger`, `log`, `hookIntake`), built inside `start()` after `validateConfig`, so no component is built from an unchecked value (a negative cap would make `BudgetLedger` throw). Reading `core` before a successful start throws (programmer error). `AppOverrides` gains `repoRoot?: string` until U2's `chooseRepo` supplies the stored choice. `stop()` flushes the log. The ledger's `onCapReached` is wired to `log.logEvent("cap-reached", { cap })`.
- **D-21 (U1b, C17):** `AgentRunLog` gains optional `componentType` and `cardId` (US-32 names "the component shown"; the design's type has no field for it). `outcome` is typed as a local `RunOutcomeKind` (the six kinds of the design's `RunOutcome`), because `RunOutcome` is U3's; U3 must keep its kinds within it. `EventLog` adds `flush()` (for Quit) and public `filePath`/`debugFilePath`. Debug content goes to a **separate file** (`eventLog.debugFileName`), so the metadata log never holds content and can be shared as is.
- **D-22 (U1b, C2):** `StopPayload` gains optional `last_assistant_message` (seen in the real Claude Code 2.1.332 payload). Compatible: older payloads without it still pass.
- **D-23 (U1b, C3 files):** the registry is three files: `definition.ts` (the process-neutral `ComponentTypeDefinition`, `AnswerKey`, `assertUsableDefinition`; `schema.ts` files may import it), `component-registry.ts` (main: `MainComponentType`, `GradeInput`, `GradeError`, `ComponentRegistry`) and `CardRegistry.tsx` (renderer: `CardProps`, `CardRegistry`, `FallbackCard`). `GradeError` wasn't defined by the design; it is `model-failed` (keeps the answer, US-19) or `invalid-response`. `register` also throws on an exercise without a response schema and on a grader without one. `CardRegistry.list()` is extra. `showComponentSchema()` is a union of `{ type: Literal, concept: ConceptId, fields }` objects with no other keys; with no types registered it accepts nothing.
- **D-24 (U1b):** the renderer lint rule is now an **allowlist** in effect: from `src/components/` the window may import only `*/schema.ts`, `*/Card.tsx`, `registry/definition.ts` and `registry/CardRegistry.tsx` (main, preload and the video plug-in were already closed). Main may not import `CardRegistry`; shared code, `schema.ts` and preload may not import `component-registry.ts`. Not covered: a `Card.tsx` importing a sibling folder's helper by a relative path without `components/` in it.
- **D-25 (U1b, U6 file):** `src/renderer/styles.css` gains the mock-up's `.tag`, `pre` and `.big` rules (plus a `--pi-code-bg` token), used by the fallback card and reusable by U4's cards. U6 still owns the file.
- **D-26 (U1b, U1a folder):** `test/fakes/test-component-type.ts` adds the test-only component types US-13 asks for (`testFlashcardType`, `testNoteType`), exported from `test/fakes/index.ts`.

Confirmed in the U1b verification:

- **D-27 (U1b verification, lint):** the D-24 gap is closed for sibling folders. `src/components/**/Card.tsx` and `CardRegistry.tsx` may not import `../<other-type>/<anything but schema or Card>` or `../registry/<anything but definition or CardRegistry>`. A card's **own** folder (`./helpers`) stays allowed, as the type folder's private code (owned by the same unit); `./grader` is still blocked by the grader rule.
- **D-28 (U1b verification, C8):** `HookIntake.accept` handles payloads one at a time, in arrival order, and takes `at` when `accept` is called. Before, a `Stop` awaiting its transcript let a later `UserPromptSubmit` reach listeners first, so C9 would have seen `prompt-sent` before the `turn-ended` it follows.

## Defaults standing in for Functional Design

Filled in by each unit as it implements a rule from the table above: rule #, config key, value, unit.

| Rule | Config key | Value | Unit |
|---|---|---|---|
| 1 | `mastery.solidMinTypes` | 2 | key added by U1a; rule built by U5 |
| 3 | `prompts.predictionJudgeSystem`, `prompts.predictionJudgeUser`, `maxTokens.predictionJudge` | prompts in config; 100 | key added by U1a; rule built by U4 |
| 4 | `grading.partlyMinRatio`, `prompts.checklistGradingSystem`, `prompts.checklistGradingUser`, `maxTokens.checklistGrading` | 0.5; prompts in config; 400 | key added by U1a; rule built by U4 |
| 5 | `cadence.exercisesPerTurn`, `cadence.liveExplanationsPerTurn`, `cadence.significantExtensions`, `cadence.ignoredDirectories`, `cadence.ignoredFileNames` | 2; 2; `.ts .tsx .js .jsx .mjs .cjs`; `node_modules/ dist/ build/ .git/`; lockfiles, `*.test.*`, `*.spec.*` | key added by U1a; rule built by U5 |
| 6 | `recovery.maxFollowUps`, `recovery.maxRetests` | 2; 1 (validation refuses more than 1) | key added by U1a; rule built by U5 |
| 7 | `budget.reserveUsd.agentRun`, `budget.reserveUsd.generateJson` | 0.01; 0.003 (validation refuses more than `caps.haikuUsd`) | key added by U1a; rule built by U3 and U1b |
| 9 | `hookInstaller.scriptFileName`, `hookInstaller.entryMarker`, `hookInstaller.postToolUseMatcher`, `hookInstaller.entryTimeoutSeconds` | `pi-hook.mjs`; `pi-hook.mjs`; `Edit\|Write\|MultiEdit`; 1 | key added by U1a; rule built by U2 |
| 7 (ledger side) | none (logic) | Amounts kept in integer units (Haiku in micro-dollars). `tryReserve` fails exactly when used + pending + amount > cap. An actual above its reservation is still charged; the cap then counts as reached. A non-finite or negative actual is charged at the reserved amount. `reached` is sticky and `onCapReached` fires once per cap: on the first refused reservation, or when settled use reaches the cap. **Once reached, every later reservation on that cap is refused, even one that would still fit** (U1b verification; US-27 "no more Haiku" after the notice). A settle or release with an unknown id or a different cap is ignored. The ledger copies its limits at construction; an unknown cap kind throws | U1b |
| none (C8) | `builderEvents.testCommandPatterns`, `builderEvents.maxEndMessageChars`, `builderEvents.maxTestOutputChars`, `builderEvents.maxTestRunsPerTurn`, `builderEvents.maxTranscriptBytes` | npm/pnpm/yarn/bun test, npx vitest/jest/mocha/playwright test, bare vitest/jest/mocha/pytest/tox, `node … --test`, `python -m pytest/unittest`, go/cargo/dotnet/mvn/gradle test; 4 000 chars; 4 000 chars (the tail is kept); last 10 runs; 50 MB | U1b |
| none (C17) | `eventLog.debugFileName`, `eventLog.maxMetaStringChars` | `debug-content.jsonl`; 200 chars | U1b |
| none (C3 renderer) | `cards.fallbackFieldsMaxChars` | 2 000 chars | U1b |
| 2, 8, 10 | none needed (logic only) | see the rules table | U5, U2, U5 |
| none (paths) | `paths.appDataDirName`, `paths.claudeSettingsFile` | `.pi-sidecar`; `.claude/settings.json` | U1a verification |
| NFR tunables | `agent.stepLimit`, `agent.runTimeoutMs`, `timeouts.generateJsonMs`, `retry.maxRetries`, `retry.backoffMs`, `timeouts.builderCallMs`, `latency.cardReadyMs`, `latency.builderCheckedCardReadyMs`, `cadence.quickTimeCountdownSeconds`, `hookServer.port`, `timeouts.hookScriptMs`, `eventLog.fileName`, `eventLog.debugByDefault` | 8; 30 000 ms; 15 000 ms; 2; 500, 1 500 ms; 45 000 ms; 15 000 ms; 60 000 ms; 20 s; 4780; 150 ms; `events.jsonl`; false | U1a |

## Progress log

- 2026-11-29 (Setup): Read every planning document listed above in full, plus the Focus deck mock-up. Checked the toolchain (node 24.4.1, npm 11.4.2, Claude Code 2.1.332). Confirmed `@earendil-works/pi-coding-agent@1.4.0` is on npm; unpacked it with `pi-agent-core` and `pi-ai` 1.4.0 and read the `.d.ts` files and SDK docs. 1.4.0 has what the adapter needs (`ModelRuntime`, `completeSimple`, `createAgentSession` with custom tools, `terminate`, `tool_call` blocking, session stats with cost), so the pin stays. Found three adapter constraints (no step limit, built-in grep/find download binaries, ESM-only). Wrote this brief. No code yet.
- 2026-11-29 (U1a Project Skeleton and Contracts): built test-first. Each module's tests were written and seen failing before the code.
  - **Toolchain:** `package.json` with exact pins (above) and scripts `setup`, `start`, `typecheck`, `lint`, `test`, `test:live`, `test:e2e`. Electron Forge 8 + Vite 8 (`forge.config.ts`, `vite.{main,preload,renderer}.config.ts`). One tsconfig per process: `tsconfig.main.json` (no DOM, no JSX, so importing a `Card.tsx` from main fails to compile), `tsconfig.preload.json`, `tsconfig.renderer.json` (no Node types), and `tsconfig.test.json`. Vitest with two projects (`node` for `*.test.ts`, `dom`/jsdom for `*.test.tsx`), plus a setup file that gives every test worker a throwaway `HOME`, so no test can reach the real `~/.claude/settings.json`. `vitest.live.config.ts` covers `test/live/**/*.live.test.ts` and loads `.env`; it has no tests yet and was not run. `.env.example`, `.gitignore` entries (`.vite/`, `out/`, test output), README "Run the spike".
  - **ESLint (`eslint.config.mjs`):** dependency rule 2 (renderer can't import main, preload, graders, Node or Electron; main can't import `Card.tsx`, React or renderer code; shared code and `schema.ts` files are process-neutral; preload stays apart). Only `pi-tutor-model.ts` may import `@earendil-works/*`. Only `app.ts` may import `src/plugins/video/`. Every tech-env §6 library is blocked, as are `@sinclair/typebox`, `exec` and `execSync`, `shell: true`, `dangerouslySetInnerHTML` and `innerHTML`/`outerHTML` writes. `test/support/lint-rules.test.ts` proves each rule fires (32 cases).
  - **C1 Config (`src/shared/config.ts`):** caps, timeouts, retries, step limit, cadence, latency, grading, mastery, recovery, budget reservations, hook server, runtime file, installer, event log, Builder argv flags, repo-tool limits, spawn limit, video, window size, palette and CSP, 20 WebSocket-chat concepts, all 11 prompts, and the placeholders each prompt may use. It is deep-frozen. `validateConfig` combines a strict TypeBox schema (unknown keys rejected) with cross-field rules: Builder-checked latency ≥ plain latency, one backoff delay per retry, reservation ≤ cap, at most one retest, unique concept ids, and no prompt placeholder that its caller doesn't fill. Every problem is named by its dotted path.
  - **US-33 leak check:** `test/support/config-leaks.ts` walks the TypeScript AST of every `src/` file except config. It flags any numeric literal equal to a config tunable (integers 0 to 3 excepted; a `config-ok: <reason>` comment opts out a coincidence) and any string or template literal containing a sentence of a prompt. On its first run it caught a real leak: the runtime-file token length (32) was duplicated in a schema. That length is now derived from config.
  - **C2 Schemas (`src/shared/schemas/`):** `common`, `builder` (BuilderEvent, TestRun, Trigger), `hook-payload` (extra fields allowed; Stop requires `transcript_path`), `runtime-file`, `ipc` (channel lists, CardView/CardPatch/StatusView/FeedSnapshot, setup and installer types, `PiApi`), `model-output`, and `check()`. `check()` returns dotted-path errors and reports missing or unknown keys at their own path. Property tests (fast-check, shared arbitraries in `test/support/arbitraries.ts`) for 14 schemas: valid values pass, a JSON + `check()` pass returns the value unchanged, TypeBox encode → JSON → decode round-trips, `check` never throws on any input, and an unknown discriminator fails.
  - **Finding (affects U3, U4, U2, U6):** TypeBox 1.3.27's `Value.Encode`, `Value.Decode` (and so `Parse`) silently drop keys named `constructor`, `prototype` and `__proto__` (a pollution guard); a property test found it. Pi must check boundary values with `check()` (`Value.Check`, which doesn't transform), never `Decode` or `Parse`, or model output can change shape without an error. TypeBox also falls back from eval to dynamic checking by itself under the window's CSP, so `check()` is safe in the renderer.
  - **Contracts:** `src/main/ports.ts` (`FileSystem`, `SpawnFn`, `Clock`, real adapters), `src/main/tutor/tutor-model.ts`, `src/main/builder-bridge/builder-bridge.ts`, `src/main/learning-record/agent-summary.ts`.
  - **Fakes (`test/fakes/`):** `InMemoryFileSystem` (symlinks, failure injection with `failNext`, a `writes` record) passes the same 18-case contract suite as `NodeFileSystem`. `RecordedSpawns`. `FakeClock`, whose `advance` fires timers in order and lets promise chains settle between them. `FakeTutorModel`: scripted JSON is checked against the schema (bad-output otherwise); scripted tool calls run through the real tools, with parameter checks, `endsRun` and `maxSteps` enforced; it throws when the script runs out. `FakeBuilderBridge`: real receipts, an injectable `hashAnswerKey`, scripted errors. `nodeSpawn` is tested for real against `node`: shell metacharacters pass through literally, env replacement, timeout, abort, not-found, and the output cap.
  - **C22 skeleton (`src/main/app.ts`):** `createApp(overrides)` → `start()` validates config (naming every bad value) before any work, creates the app-data folder, and is idempotent. `stop()` is safe at any time. `describeStartupError` gives the dialog text. `src/main/electron-main.ts` calls it, then opens the hardened window (single-instance lock, `app.enableSandbox()`, every web contents denies `window.open` and webviews, navigation is blocked except a reload, permission requests are denied). The window is the Focus deck frame: "Pi" top bar, a progress segment, one white card, an "Earlier cards (0)" footer, and bundled @fontsource fonts.
  - **Observed checks (2026-11-29):** `npm run typecheck` exit 0 (4 projects). `npm run lint` exit 0 with `--max-warnings 0`. `npm test` exit 0, 17 files, 267 tests passed. `npm run test:e2e` 1 passed: strict CSP with no `unsafe-*` or remote origin, `require` and `process` undefined in the page, `window.open` and remote `fetch` blocked, navigation blocked, sandboxed web preferences, both bundled fonts loaded. `npm start` (30 s timed run): main and preload built, the window loaded from the Vite dev server, React mounted, no CSP violation logged. No Electron process was left after either run. `npm ci --ignore-scripts` from the lockfile succeeds in a clean folder.
  - **Notes for later units:**
    - U1b: `tsconfig.main.json` includes `src/components/registry/**/*.ts`. Put the renderer-half `CardRegistry` in a `.tsx` file and add it to `tsconfig.renderer.json`, or adjust both includes.
    - U1b, U3: hook fixtures must satisfy `HookPayload` (Stop needs `transcript_path`).
    - U3: pass the real `hashAnswerKey` to `FakeBuilderBridge`. The main bundle is CJS (`.vite/build/electron-main.cjs`) with `@earendil-works/*` marked external; check that the adapter's dynamic `import()` survives bundling.
    - U5: `RecordSummaryForAgent.alreadyAsked` carries `question` and `questionKey`, so the `question-asked` LearningEvent needs those fields (a Deviations entry for U5).
    - U2: `resources/pi-hook.mjs` can't import config. Its 150 ms abort must still equal `timeouts.hookScriptMs`: copy it, or write it into the runtime file as a deviation. (Since the U1a verification, the leak scan covers `resources/` too, so a copied 150 is flagged unless it carries a `config-ok:` reason and a test that checks it equals config.)
    - U6: the frameless-window requirement below goes into `mainWindowOptions` (`window-options.ts`) and the shell. Mermaid may need `style-src 'unsafe-inline'` in the built CSP; if so, record it.
    - Vite prints a harmless `configLoader: 'native'` notice about extensionless imports in `vite.renderer.config.ts`.
- 2026-11-29 (U1a independent verification): re-ran the checks, read the unit against unit-of-work.md, components.md, component-methods.md, component-dependency.md, US-33 and tech-env §6 and §7, and tried to break it. Each fix below started as a failing test (18 red at first, all for the expected reason).
  - **Baseline re-run (observed before any change):** `npm run typecheck` exit 0; `npm run lint` exit 0; `npm test` 17 files, 267 passed. The builder's report matched.
  - **Config (C1, US-33):**
    - Timeouts had no upper bound. A value above 2^31 − 1 ms makes `setTimeout` fire at once, so every call would time out. `PositiveMs` now caps at that limit (`timeouts.*`, `retry.backoffMs.*`, `agent.runTimeoutMs`, `latency.*`).
    - New cross-field rules: `hookInstaller.scriptFileName` must contain `entryMarker` (or `isPiEntry` never finds Pi's entries); `timeouts.hookScriptMs` must be shorter than `entryTimeoutSeconds` (US-07); `window.minWidth/minHeight` ≤ `width/height`.
    - `.pi-sidecar` and `.claude/settings.json` moved from `app.ts` into `config.paths` (D-16).
    - New property-style test: setting **any** numeric tunable to −1 makes `validateConfig` refuse and name that exact path (US-33, third criterion, over all 40+ numbers, not just the caps). `validateConfig` never throws on `fc.anything()`.
  - **US-33 leak scan:** integers 1 to 3 were never guarded, so `if (exercisesThisTurn >= 2)` (the exercise limit the story names) passed silently. Now a small literal is flagged when it is compared with, or declared as, a name containing a stem of a small tunable's key (`exercise`, `turn`, `retr`, `follow`, `retest`, `solid`, `video`, …). `parts.length > 1` is still fine. The scan also covers `resources/` (for U2's `pi-hook.mjs`) and `.js`/`.cjs` files. A new test pins `window.backgroundColor` to the stylesheet's `--pi-surface`.
  - **Template:** `fillTemplate("{{constructor}}", {})` returned `Object.prototype.constructor`'s source text instead of throwing. It now reads own properties only.
  - **Ports:** `NodeFileSystem.writeFile(path, data, { mode })` wrote first and narrowed the mode after, so a new runtime token sat briefly under the old file mode. It now narrows an existing file first (shown by overwriting a 0444 file). `timeoutSignal` left its clock timer pending after the parent aborted; it now clears it, and sets none when the parent is already aborted. New test: a child that ignores SIGTERM is SIGKILLed after the grace period.
  - **Fakes:** `InMemoryFileSystem.realpath` normalized `..` lexically before resolving symlinks, unlike realpath(3): `/repo/link/../secret` came out inside the repo when the OS puts it outside. That is the exact case `guardPath` (U3) must catch, so U3's property tests on the fake would have passed against a wrong model of the OS. Fixed, with a contract test that runs on both adapters (the Node adapter already passed it). `remove` and `rename` didn't resolve a symlinked parent directory; fixed with a second contract test. `FakeClock.setTimeout(NaN)` set `now()` to NaN while firing; NaN and negative delays now count as 0, and `advance(-1)` throws.
  - **Lint (tech-env §6, §7):** `child_process` is allowed only in `ports.ts` (D-17). `shell` is blocked as a quoted key and with a string value (a shell path also starts a shell); only a literal `false` passes. `dangerouslySetInnerHTML` is blocked as an object property too (`createElement("div", { dangerouslySetInnerHTML })`).
  - **Other:** `EMPTY_RECORD_SUMMARY`'s arrays are now frozen too. `.gitignore` gains `.pi-sidecar/` (tech-env §7).
  - **Observed after the fixes:** `npm run typecheck` exit 0 (4 projects); `npm run lint` exit 0; `npm test` 18 files, 296 passed; `npm run test:e2e` 1 passed; no Electron process left.
  - **Left open (not fixed here, see the verification report):** `nodeSpawn` passes the whole `process.env` when no `env` is given, so `claude -p` would inherit `ANTHROPIC_API_KEY` if U2 puts the key in `process.env`. Claude Code then bills that key instead of the student's login. U3's `ClaudeCliBuilderBridge` must pass an `env` without it. `CodeRef` doesn't enforce `endLine ≥ startLine` (C10/U3 should). `FakeTutorModel` lets a throwing tool reject `runAgent`, while pi reports a tool error to the model; U3 should decide which the adapter does and make the fake match. The renderer lint rule is a denylist, but dependency rule 2 is an allowlist; U1b should turn it into one once `CardRegistry`'s file name is fixed. Window-open is denied but external links don't open in the system browser yet (tech-env §7; U6).

- 2026-11-29 (U1b Shared Core): built test-first. Each module's tests were written and run red (missing module) before the code; the config tests were written before the config change but the change landed before they were run, so their red step wasn't observed.
  - **Hook fixtures (recorded, M4):** one `claude -p` run (Haiku, about $0.007 on the student-style login, `ANTHROPIC_API_KEY` unset in its env) in a throwaway git repo under the scratchpad, with a temporary project-level `.claude/settings.json` hook appending stdin to a file and `--setting-sources project`. 7 payloads (UserPromptSubmit, 3 Write, Edit, Bash, Stop) and the transcript were captured, scrubbed by a one-off script (repo becomes `/home/student/chat-app`, account ids, request shapes and thinking text removed; a grep for the user name and temp paths finds nothing) and committed to `test/fixtures/hooks/recorded/` with a README and a loader (`test/fixtures/hooks/index.ts`, plus `synthetic.*` variants). The throwaway repo was deleted. Claude Code also kept its own copy of that session's transcript under `~/.claude/projects/-private-tmp-…-hookrec-repo/`; left there (Claude Code's session store, not config).
  - **What the recording changed:** the Stop payload carries `last_assistant_message` (D-22), so the end message no longer depends on the transcript being flushed. A failing Bash fires no PostToolUse, so test runs must come from the transcript. A failed command's `tool_result` starts `Exit code N`; a refused one has `is_error` with no exit code and isn't a test run. The transcript repeats tool calls in `api-request-blob` lines, so only `user`/`assistant` lines count.
  - **C3 Component Registry** (`src/components/registry/`): `definition.ts`, `component-registry.ts` (main), `CardRegistry.tsx` (renderer) (D-23). Registration, validation of fields and responses, `showComponentSchema()` rebuilt on every call, `unregister` for the video seam. The fallback card renders unknown types as plain text in the Focus-deck look (tag pill, meta line, H3, `<pre>`, big dark "Next card" button that sends `close`). Property tests: a component passes the union exactly when its type is registered and its fields pass that type's schema; `list()` after any add/remove sequence; field round-trip; validation never throws.
  - **C8 Builder Events** (`src/main/builder-events/`): `toBuilderEvent`, `mergeActivity`, `readTurnDetails`/`parseTurnDetails`, and `HookIntake` (D-18, D-19). Property tests: the translator never throws on `fc.anything()` or on payload-shaped random objects, and every event it returns passes the `BuilderEvent` schema; the repo filter equals an independent segment-based reference on random absolute paths with `.`, `..` and empty segments; relative paths never start with `/` or `..`; merge keeps first-seen file order, keeps prompts and test runs in order, counts each file once however often the events repeat, and always passes the `Trigger` schema; `parseTurnDetails` never throws and returns schema-valid test runs on random lines.
  - **C16 Budget Ledger** (`src/main/budget/`): reserve, settle, release, snapshot, `onCapReached`, in integer units (see the Defaults table). Property tests against an independent model: reserve fails exactly when over; never over a cap when actual ≤ reserved; settle or release after settle or release changes nothing; `onCapReached` fires at most once per cap and exactly for the caps listed as reached. Caps read from config ($0.25, 15, 3).
  - **C17 Event Log** (`src/main/event-log/`): metadata JSONL through the injected `FileSystem` and `Clock`, one ordered write queue, strings cut to `eventLog.maxMetaStringChars`, non-primitive meta dropped, `at`/`kind` can't be overwritten, content only in debug mode and only in the debug file, first write failure reported once (late subscribers told once too), writes resume when the disk recovers (D-21).
  - **Config (C1):** new keys `eventLog.debugFileName`, `eventLog.maxMetaStringChars`, `builderEvents.*`, `cards.fallbackFieldsMaxChars`; new cross-field rules: each test-command pattern must compile (named by index), and the debug file must differ from the metadata file. The leak scan found nothing new.
  - **C22 wiring** (`src/main/app.ts`): `App.core` (D-20). App tests: every recorded fixture plus one outside-repo variant goes through C8 to a typed event or a logged ignore; no repo chosen ignores everything; the ledger gets the config caps and a reached cap is logged; the registry starts empty and takes a test-only type; the log writes only inside app-data; stop flushes; debug content stays off by default.
  - **Lint:** the renderer allowlist (D-24), with 3 new lint-rule tests (15 assertions).
  - **Observed checks (2026-11-29):** `npm run typecheck` exit 0 (4 projects). `npm run lint` exit 0 (`--max-warnings 0`). `npm test` exit 0: 25 files, 434 tests passed (was 18 files, 296). `npm run test:e2e` 1 passed (packaged app still opens the hardened window). No Electron process left after the e2e run.
  - **Notes for later units:**
    - U4: each type folder's `schema.ts` can export a `ComponentTypeDefinition` (import the type from `../registry/definition`); `grader.ts` builds the `MainComponentType` with `grade`. Register in both halves. Cards can use the `.tag`, `pre` and `.big` styles.
    - U3: `show_component` parameters are `registry.showComponentSchema()` (`{ type, concept, fields }`), so `ProposedComponent.codeRef` and `needsBuilderVerification` live inside `fields` for the types that have them, or U3 widens the variant. `RunOutcome["kind"]` must stay within `RunOutcomeKind`. `BudgetedTutorModel` should cap `maxTokens` so an actual stays at or under its reservation; the ledger records overspend but can't prevent it.
    - U2: C5 calls `app.core.hookIntake.accept(payload)` after replying 202, off the request path. `chooseRepo`'s stored path replaces `AppOverrides.repoRoot`.
    - U5: subscribe to `hookIntake.onEvent` and merge with `mergeActivity`; `FileChanged` goes to `markCodeChanged` (path is repo-relative). The end message isn't in the trigger yet (Open questions).
    - U6: `log.onWriteFailure` feeds `StatusView.logWriteFailed`; the debug setting replaces `config.eventLog.debugByDefault` in `buildCore`. `CardRegistry` + `FallbackCard` render the feed.

- 2026-11-29 (U1b independent verification): re-ran the checks, read the unit against unit-of-work.md, components.md, component-methods.md (C3, C8, C16, C17, C22), component-dependency.md rules 2, 3 and 7, US-13, US-27, US-32 and tech-env §7, and tried to break it. Each fix started as a failing test, seen red for the expected reason.
  - **Baseline re-run (observed before any change):** `npm run typecheck` exit 0; `npm run lint` exit 0; `npm test` 25 files, 434 passed. The builder's report matched. Fixtures scanned: no user name, `/Users/`, `/private` or temp paths, account ids or thinking text.
  - **C8 transcript:** a passing test run whose output starts with "Exit code N" was recorded with exit code N. The exit code is now read only from a failed (`is_error`) result. A failed result with an exit code too large for a safe integer (e.g. 400 digits) produced `exitCode: Infinity`, which fails the `TestRun` schema (the property test now generates it); such a result is skipped.
  - **C8 intake (D-28):** events reached listeners out of arrival order while a Stop read its transcript. Fixed with a per-intake queue; two new tests (ordering, and ordering with a failed read and an invalid payload mixed in).
  - **C16:** after the Haiku cap was announced (an agent run's $0.01 reservation refused at $0.245), a grading call's $0.003 reservation still succeeded, so Pi could keep spending after the cap notice (US-27). Reached caps are now closed; the property model was updated. The ledger also kept the caller's limits object by reference (a later change showed in `snapshot()` but not in the accounting), and an untracked cap kind passed as `any` was granted without limit (NaN compare). Both fixed.
  - **Lint (D-27):** the sibling-folder gap from D-24 is closed (7 assertions).
  - **New guard tests:** every tool in `config.hookInstaller.postToolUseMatcher` maps to `file-changed` (so C8's tool list and the installer's matcher can't drift apart); a write through an in-repo symlink pointing outside the repo is ignored as `outside-repo` (already correct).
  - **Checked and fine:** registry union and fallback card (plain text, cut to config length, cycles handled); metadata-only intake logging; debug content only in its own file; write failure reported once; config leak scan clean (no new prompt or tunable outside `src/shared/config.ts`; `.jsonl`, the `Exit code` format and micro-dollar units are format constants, not tunables).
  - **Observed after the fixes:** `npm run typecheck` exit 0 (4 projects); `npm run lint` exit 0; `npm test` exit 0, 25 files, 445 passed. `npm run test:e2e` not re-run (no window, preload or renderer code changed).
  - **Left open:** see Open questions (U3 run-log reason text, U2 app-data inside the repo, long transcripts).

## Open questions

- `design/` (the Focus deck mock-up) is untracked in this worktree. Should the spike commit it so the branch is self-contained? Left untracked for now.
- ~~Hook fixtures are synthetic~~: resolved in U1b. Real Claude Code 2.1.332 payloads and a transcript were recorded with a temporary **project-level** hook in a throwaway repo (`--setting-sources project`, so `~/.claude/settings.json` was never touched), then scrubbed. See `test/fixtures/hooks/README.md`. A few variants are still synthetic and named so.
- `Trigger` `builder-activity` has no field for Claude's end-of-turn message, so `mergeActivity` drops it and the agent never sees it (FR-1.5 says it should). Adding `endMessages: string[]` changes a U1a contract and the `triggerBuilderActivity` placeholders; left for U3 to decide.
- **U3 (from the U1b verification):** `AgentRunLog.reason` goes to the metadata log. If U3 puts the model's `finalText` ("nothing to teach" reason) there, model output lands in the metadata log outside debug mode (NFR-4.2). U3 should log a fixed reason kind in `reason` and send `finalText` through `logContent`.
- **U2 (from the U1b verification):** if the student picks a repo that contains Pi's app-data folder (for example their home folder, with app-data at `~/.pi-sidecar`), C17 would write inside the watched repo (US-32, dependency rule 7). `chooseRepo` should refuse such a folder.
- **C8 limit:** a transcript above `builderEvents.maxTranscriptBytes` (50 MB) yields no test runs at all for that turn. Reading only the file's tail would keep long sessions working; left as is for the spike.
- ~~Exact Electron pin~~: resolved in U1a. 45.3.2 (2026-11-13) is pinned, because 45.4.1 (2026-11-19) is under two weeks old. Its bundled Node is 24.22.2.

## Out of scope

- U7 video (all of C21, US-V1 to US-V3, AC-5's second half, J2 step 5).
- Any live model call, any live `claude -p` call, AC-4's hand review, every `[review]` criterion.
- AC-1 / AC-2 live demo, AC-6 clean install on a teammate's machine, J1 and J2 as manual journeys.
- Packaging an installer (tech-env §3: runs from source).
- Editing `aidlc-docs/aidlc-state.md`, `aidlc-docs/audit.md`, the root `CLAUDE.md` or `.aidlc-rule-details/`; any global config; pushing.

## User requirement added mid-build (2026-11-29): modern, frameless window

Binding for U6 (Desktop Shell and UI), every reviewer and the final check. If U6 is already built, the next agent that reads this applies it.

- **No macOS title bar.** The window must not show the standard OS header bar. Create the BrowserWindow with `titleBarStyle: 'hiddenInset'` (macOS) and a `trafficLightPosition` that centres the controls vertically in Pi's own top bar. On other platforms use `frame: false` with in-app controls.
- **Close, minimise and expand sit inside the app.** They appear in Pi's own top bar, left of the "Pi" logo, as part of the Focus deck design. Leave room for them so they never overlap the logo or progress segments. If custom-drawn controls are used anywhere, they go through the typed preload API (`window.pi`) with schema-checked IPC, never `@electron/remote`.
- **The top bar is the drag region** (`-webkit-app-region: drag`), and every button, link and input inside it is `no-drag`.
- **Modern look.** Keep the Focus deck palette, type and layout from `design/03-focus-deck.png`, and finish it to a current standard: rounded window content, soft layered shadows, consistent 4/8 px spacing, smooth 120–200 ms transitions for card changes, the drawer and answer states (respect `prefers-reduced-motion`), clear hover, focus-visible and pressed states, no default browser chrome (no default button styles, focus rings replaced with a designed one, styled scrollbars).
- **Security stays as designed:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP. A frameless window changes none of that.
- **Check it:** the Playwright Electron test asserts the window options (no title bar) and the screenshots in `design/actual/` show the in-app controls.
