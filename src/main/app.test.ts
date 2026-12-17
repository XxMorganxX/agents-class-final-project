import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { FakeBuilderBridge, FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns, RecordingFeedSink, type FakeAgentStep } from "../../test/fakes";
import { testFlashcardType } from "../../test/fakes/test-component-type";
import { FIXTURE_REPO_ROOT, recordedSession, recordedTranscript, recordedTranscriptPath, synthetic } from "../../test/fixtures/hooks";
import { CORE_COMPONENT_TYPE_NAMES } from "../components/core-types";
import { CONFIG, type PiConfig } from "../shared/config";
import { ApiKeyCheckReply, type BuilderEvent, type Trigger } from "../shared/schemas";
import { createApp, defaultAppDataDir, defaultSettingsPath, describeStartupError, resolvePorts, type AppOverrides } from "./app";
import { mergeActivity } from "./builder-events/to-builder-event";
import { NodeFileSystem, nodeSpawn, systemClock } from "./ports";
import type { RunAgentRequest } from "./tutor/tutor-model";

function fakes(overrides: Omit<AppOverrides, "fs" | "spawn"> = {}): AppOverrides & { fs: InMemoryFileSystem; spawns: RecordedSpawns } {
  const fs = new InMemoryFileSystem();
  const spawns = new RecordedSpawns();
  return {
    fs,
    spawns,
    spawn: spawns.spawn,
    clock: new FakeClock(),
    model: new FakeTutorModel({}),
    builder: new FakeBuilderBridge(),
    appDataDir: "/appdata/Pi",
    settingsPath: "/home/student/.claude/settings.json",
    // No real socket unless a test asks for one (U2): parallel test files would fight over the port.
    hookServerPort: "off",
    ...overrides,
  };
}

function invalidConfig(mutate: (config: PiConfig) => void): PiConfig {
  const copy = structuredClone(CONFIG) as PiConfig;
  mutate(copy);
  return copy;
}

describe("createApp", () => {
  it("starts with the default config and fakes", async () => {
    const app = createApp(fakes());
    expect(await app.start()).toEqual({ ok: true, value: undefined });
    await app.stop();
  });

  it("refuses to start when a config value is invalid, and names the value (US-33)", async () => {
    const app = createApp(fakes({ config: invalidConfig((c) => (c.caps.haikuUsd = -1)) }));
    const result = await app.start();
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe("config-invalid");
    expect(result.error.kind === "config-invalid" && result.error.problems.join("\n")).toMatch(/caps\.haikuUsd/);
  });

  it("names every invalid value, not just the first", async () => {
    const app = createApp(
      fakes({
        config: invalidConfig((c) => {
          c.caps.builderCalls = -3;
          c.agent.stepLimit = 0;
        }),
      }),
    );
    const result = await app.start();
    const problems = !result.ok && result.error.kind === "config-invalid" ? result.error.problems.join("\n") : "";
    expect(problems).toMatch(/caps\.builderCalls/);
    expect(problems).toMatch(/agent\.stepLimit/);
  });

  it("does no work at all when the config is invalid", async () => {
    const options = fakes({ config: invalidConfig((c) => (c.latency.cardReadyMs = 0)) });
    await createApp(options).start();
    expect(options.fs.writes).toEqual([]);
    expect(options.spawns.calls).toEqual([]);
  });

  it("creates Pi's app-data folder on start and writes only its log", async () => {
    const options = fakes();
    const app = createApp(options);
    await app.start();
    await app.core.log.flush();
    expect(await options.fs.stat("/appdata/Pi")).toMatchObject({ kind: "directory" });
    expect([...new Set(options.fs.writes.map((w) => w.path))]).toEqual(["/appdata/Pi", `/appdata/Pi/${CONFIG.eventLog.fileName}`]);
  });

  it("reports an app-data folder it can't create instead of crashing", async () => {
    const options = fakes();
    options.fs.failNext("mkdir", "EACCES");
    expect(await createApp(options).start()).toEqual({ ok: false, error: { kind: "app-data-unavailable", path: "/appdata/Pi" } });
  });

  it("starts only once; a second start is a no-op", async () => {
    const options = fakes();
    const app = createApp(options);
    await app.start();
    await app.core.log.flush();
    const writes = options.fs.writes.length;
    expect(await app.start()).toEqual({ ok: true, value: undefined });
    await app.core.log.flush();
    expect(options.fs.writes).toHaveLength(writes);
  });

  it("can be stopped before it starts, and stopped twice", async () => {
    const app = createApp(fakes());
    await app.stop();
    await app.start();
    await app.stop();
    await app.stop();
  });

  it("can't be started again once stopped", async () => {
    const app = createApp(fakes());
    await app.start();
    await app.stop();
    expect(await app.start()).toEqual({ ok: false, error: { kind: "stopped" } });
  });
});

describe("createApp shared core (U1b wiring)", () => {
  async function started(overrides: Omit<AppOverrides, "fs" | "spawn"> = {}) {
    const options = fakes({ repoRoot: FIXTURE_REPO_ROOT, ...overrides });
    await options.fs.mkdir("/home/student/.claude/projects/-home-student-chat-app");
    await options.fs.writeFile(recordedTranscriptPath(), recordedTranscript());
    await options.fs.mkdir(FIXTURE_REPO_ROOT);
    const seededWrites = options.fs.writes.length;
    const app = createApp(options);
    expect((await app.start()).ok).toBe(true);
    const lines = async () => {
      await app.core.log.flush();
      return (await options.fs.readText(`/appdata/Pi/${CONFIG.eventLog.fileName}`)).trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    };
    return { app, options, lines, appWrites: () => options.fs.writes.slice(seededWrites).map((w) => w.path) };
  }

  it("isn't available before start, so nothing is built from an unchecked config", () => {
    expect(() => createApp(fakes()).core).toThrow(/start/);
  });

  it("builds no core when the config is invalid", async () => {
    const app = createApp(fakes({ config: invalidConfig((c) => (c.caps.haikuUsd = -1)) }));
    await app.start();
    expect(() => app.core).toThrow(/start/);
  });

  it("every recorded fixture goes through C8 to a typed event or a logged ignore", async () => {
    const { app, lines } = await started();
    const seen: string[] = [];
    app.core.hookIntake.onEvent((event) => seen.push(event.kind));
    for (const payload of [...recordedSession(), synthetic.promptFromOtherRepo()]) await app.core.hookIntake.accept(payload);
    expect(seen).toEqual(["prompt-sent", "file-changed", "file-changed", "file-changed", "file-changed", "turn-ended"]);
    const logged = await lines();
    expect(logged.filter((l) => l.kind === "hook-ignored").map((l) => l.reason)).toEqual(["irrelevant-tool", "outside-repo"]);
    for (const line of logged) expect(line.at).toBe("2026-11-29T12:00:00.000Z");
  });

  it("ignores hook events until a repo is chosen", async () => {
    const { app } = await started({ repoRoot: undefined });
    const [first] = recordedSession();
    expect(await app.core.hookIntake.accept(first)).toEqual({ kind: "ignored", reason: "no-repo" });
  });

  it("gives the ledger the config caps and logs a cap the moment it is reached", async () => {
    const { app, lines } = await started({ config: invalidConfig((c) => (c.caps.videos = 0)) });
    expect(app.core.ledger.snapshot().limits).toEqual({ haikuUsd: 0.25, builderCalls: 15, videos: 0 });
    expect(app.core.ledger.tryReserve("videos", 1).ok).toBe(false);
    expect((await lines()).filter((l) => l.kind === "cap-reached")).toEqual([{ at: "2026-11-29T12:00:00.000Z", kind: "cap-reached", cap: "videos" }]);
  });

  it("registers the eight core lesson component types, and still takes a test-only type (U4, US-13)", async () => {
    const { app } = await started();
    expect(app.core.registry.list()).toEqual([...CORE_COMPONENT_TYPE_NAMES]);
    app.core.registry.register(testFlashcardType());
    expect(app.core.registry.list()).toEqual([...CORE_COMPONENT_TYPE_NAMES, "test-flashcard"]);
  });

  it("grades written responses with the validated config the app was started with (U4)", async () => {
    const { app } = await started({ config: invalidConfig((c) => (c.grading.partlyMinRatio = 1)) });
    const model = new FakeTutorModel({ json: [{ value: { hit: [1] } }] });
    const grade = await app.core.registry.get("written-response")!.grade!({
      fields: { prompt: "Why?", checklist: ["a", "b"], codeRef: { filePath: "server/hub.js", startLine: 1, endLine: 2 } },
      response: { text: "a" },
      model,
      signal: new AbortController().signal,
    });
    expect(grade).toEqual({ ok: true, value: { kind: "checklist", verdict: "not-yet", hit: ["a"], missed: ["b"] } });
  });

  it("writes the log only inside the app-data folder, never in the repo", async () => {
    const { app, appWrites } = await started();
    for (const payload of recordedSession()) await app.core.hookIntake.accept(payload);
    await app.stop();
    expect(appWrites().length).toBeGreaterThan(1);
    for (const path of appWrites()) expect(path === "/appdata/Pi" || path.startsWith("/appdata/Pi/"), path).toBe(true);
  });

  it("flushes the log on stop", async () => {
    const { app, options } = await started();
    app.core.log.logEvent("before-stop", {});
    await app.stop();
    expect(await options.fs.readText(`/appdata/Pi/${CONFIG.eventLog.fileName}`)).toMatch(/before-stop/);
  });

  it("starts each launch's log with Pi's version, the provider and whether it is demo mode (LOG-7)", async () => {
    const { lines } = await started({ version: "1.0.0", apiKey: "test-key" });
    expect((await lines())[0]).toMatchObject({ kind: "pi-started", version: "1.0.0", provider: "anthropic", demo: false });
  });

  it("marks a demo launch, so it can be left out when measuring Pi (LOG-7)", async () => {
    const { lines } = await started({ version: "1.0.0", demoMode: true });
    expect((await lines())[0]).toMatchObject({ kind: "pi-started", provider: "none", demo: true });
  });

  it("deletes the last launch's debug content, even with debug off (LOG-5)", async () => {
    const options = fakes();
    const debugFile = `/appdata/Pi/${CONFIG.eventLog.debugFileName}`;
    await options.fs.mkdir("/appdata/Pi");
    await options.fs.writeFile(debugFile, "an old answer");
    expect((await createApp(options).start()).ok).toBe(true);
    expect(await options.fs.stat(debugFile)).toBeUndefined();
  });

  it("still starts when the old debug content can't be deleted (LOG-6)", async () => {
    const options = fakes();
    options.fs.failNext("remove", "EPERM");
    const app = createApp(options);
    expect((await app.start()).ok).toBe(true);
    const reported: Error[] = [];
    app.core.log.onWriteFailure((error) => reported.push(error));
    expect(reported).toHaveLength(1);
  });

  it("keeps debug content off by default", async () => {
    const { app, options } = await started();
    app.core.log.logContent("student-answer", "a secret answer");
    await app.stop();
    expect(await options.fs.stat(`/appdata/Pi/${CONFIG.eventLog.debugFileName}`)).toBeUndefined();
  });
});

describe("createApp tutor (U3 wiring)", () => {
  const HELLO = "function add(a,b){return a+b}\nmodule.exports = { add };\n";
  const DEMO_REPO = fileURLToPath(new URL("../../resources/demo-repo", import.meta.url));

  async function seeded(overrides: Omit<AppOverrides, "fs" | "spawn"> = {}, files: Record<string, string> = { [`${FIXTURE_REPO_ROOT}/add.js`]: HELLO }) {
    const options = fakes({ repoRoot: FIXTURE_REPO_ROOT, ...overrides });
    await options.fs.mkdir("/home/student/.claude/projects/-home-student-chat-app");
    await options.fs.writeFile(recordedTranscriptPath(), recordedTranscript());
    await options.fs.mkdir(FIXTURE_REPO_ROOT);
    for (const [path, text] of Object.entries(files)) {
      await options.fs.mkdir(path.slice(0, path.lastIndexOf("/")));
      await options.fs.writeFile(path, text);
    }
    const seededWrites = options.fs.writes.length;
    const app = createApp(options);
    expect((await app.start()).ok).toBe(true);
    return { app, options, appWrites: () => options.fs.writes.slice(seededWrites) };
  }

  /**
   * The recorded session through C8, merged into one builder-activity trigger. These U3 checks drive
   * the agent by hand, so the orchestrator (U5) is stopped first and doesn't run the agent itself;
   * U5's full-app check below goes through the orchestrator.
   */
  async function recordedTrigger(app: Awaited<ReturnType<typeof seeded>>["app"]) {
    app.orchestrator.dispose();
    const events: BuilderEvent[] = [];
    app.core.hookIntake.onEvent((event) => events.push(event));
    for (const payload of recordedSession()) await app.core.hookIntake.accept(payload);
    return mergeActivity(events);
  }

  const context = (trigger: Trigger) => ({
    trigger,
    recordSummary: { concepts: [{ concept: "testing-async-code", label: "shaky" as const, nextLessonHint: "practice" as const }], alreadyAsked: [] },
    turn: { exercisesAllowed: true, exercisesLeft: 2 },
    videosAvailable: false,
  });

  it("builds the agent with exactly the six tools, wrapped in the Haiku budget", async () => {
    const model = new FakeTutorModel({ agent: [{ toolCalls: [], finalText: "n", usage: { usd: 0.003 } }] });
    const { app } = await seeded({ model });
    const outcome = await app.core.tutor.agent.run(context({ kind: "builder-activity", fileChanges: [], prompts: [], turnEnded: false, testRuns: [] }), new AbortController().signal);
    expect(outcome.kind).toBe("nothing-to-teach");
    const request = model.requests[0];
    expect(request?.method === "runAgent" && request.request.tools.map((t) => t.name)).toEqual(["read", "grep", "find", "ls", "ask_builder", "show_component"]);
    expect(app.core.ledger.snapshot().used.haikuUsd).toBeCloseTo(0.003, 6);
  });

  it("nearest-entry check: a recorded hook fixture goes through C8 into the agent and the pipeline, and a card comes out", async () => {
    const model = new FakeTutorModel({
      agent: [
        {
          toolCalls: [
            { name: "read", params: { path: "add.js" } },
            {
              name: "show_component",
              params: {
                type: "explanation",
                concept: "testing-async-code",
                fields: { title: "A test for add", text: "The test calls add and checks the sum.", codeRef: { filePath: "add.js", startLine: 1, endLine: 1 }, terms: [] },
              },
            },
          ],
        },
      ],
    });
    const { app, appWrites } = await seeded({ model });
    const trigger = await recordedTrigger(app);
    expect(trigger).toMatchObject({ kind: "builder-activity", turnEnded: true });
    expect(trigger.fileChanges).toContain("add.js");
    const outcome = await app.core.tutor.agent.run(context(trigger), new AbortController().signal);
    expect(outcome.kind).toBe("shown");
    if (outcome.kind !== "shown") return;
    expect(outcome.card.snapshot).toMatchObject({ filePath: "add.js", snippet: "function add(a,b){return a+b}" });
    const request = model.requests[0];
    expect(request?.method === "runAgent" && request.request.message).toContain("add.js");
    expect(app.core.tutor.pipeline.markCodeChanged("add.js")).toEqual([{ cardId: outcome.card.cardId, codeChanged: true }]);
    expect(appWrites().filter((w) => w.path.startsWith(FIXTURE_REPO_ROOT))).toEqual([]);
  });

  it("gives claude -p an environment without Pi's API key (the real Builder Bridge)", async () => {
    const previous = process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_API_KEY = "sk-pi-only";
    try {
      const options = fakes({ repoRoot: FIXTURE_REPO_ROOT, builder: undefined });
      const app = createApp(options);
      await app.start();
      await app.core.tutor.builder.checkAnswerKey({ question: "q", key: "k", filePaths: [] }, new AbortController().signal);
      expect(options.spawns.calls).toHaveLength(1);
      expect(options.spawns.calls[0]?.options.env).not.toHaveProperty("ANTHROPIC_API_KEY");
      expect(options.spawns.calls[0]?.options.cwd).toBe(FIXTURE_REPO_ROOT);
      expect(app.core.ledger.snapshot().used.builderCalls).toBe(1);
    } finally {
      if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = previous;
    }
  });

  it("uses the pi adapter when no model is given, which refuses without a key and loads nothing", async () => {
    const options = fakes({ model: undefined, apiKey: "" });
    const app = createApp(options);
    await app.start();
    expect(app.core.tutor.demoMode).toBe(false);
    const result = await app.core.tutor.model.generateJson(ApiKeyCheckReply, { system: "s", user: "u", maxTokens: 5 }, new AbortController().signal);
    expect(result).toEqual({ ok: false, error: expect.objectContaining({ retriable: false }) });
  });

  it("demo mode: a recorded hook fixture yields cards from the scripted model, without a key or a Builder login", async () => {
    const config = invalidConfig((c) => {
      c.demo.agentDelayMs = 0;
      c.demo.builderDelayMs = 0;
    });
    const repoFiles: Record<string, string> = {};
    for (const name of ["src/hub.js", "src/server.js", "src/messages.js", "src/heartbeat.js"]) repoFiles[`${FIXTURE_REPO_ROOT}/${name}`] = readFileSync(`${DEMO_REPO}/${name}`, "utf8");
    const { app, options } = await seeded({ config, demoMode: true, model: undefined, builder: undefined }, repoFiles);
    expect(app.core.tutor.demoMode).toBe(true);
    const trigger = await recordedTrigger(app);
    const types: string[] = [];
    const concepts = new Map<string, "practice">();
    for (let i = 0; i < 12; i++) {
      const outcome = await app.core.tutor.agent.run(
        { trigger, recordSummary: { concepts: [...concepts.keys()].map((concept) => ({ concept, label: "shaky", nextLessonHint: "practice" })), alreadyAsked: [] }, turn: { exercisesAllowed: true, exercisesLeft: 2 }, videosAvailable: false },
        new AbortController().signal,
      );
      if (outcome.kind === "shown") {
        types.push(outcome.card.type);
        concepts.set(outcome.card.concept, "practice");
      }
    }
    expect(new Set(types)).toEqual(new Set(["prediction", "explanation", "multiple-choice", "system-design-graph", "written-response", "data-graphic", "quick-time"]));
    expect(options.spawns.calls).toEqual([]);
    expect(app.core.ledger.snapshot().used.haikuUsd).toBeGreaterThan(0);
    expect(app.core.ledger.snapshot().used.builderCalls).toBeGreaterThan(0);
  });

  it("demo mode watches the bundled demo repo when no repo is given", async () => {
    const app = createApp(fakes({ demoMode: true, model: undefined, builder: undefined, appRoot: "/opt/pi" }));
    await app.start();
    expect(app.core.tutor.repoRoot()).toBe("/opt/pi/resources/demo-repo");
  });
});

describe("createApp session (U5 wiring)", () => {
  const HELLO = "function add(a,b){return a+b}\nmodule.exports = { add };\n";
  const CONCEPT = "testing-async-code";
  const CODE = { filePath: "add.js", startLine: 1, endLine: 1 };
  const prediction = (phase: "before" | "after", situation: string): FakeAgentStep => ({
    toolCalls: [
      { name: "read", params: { path: "add.js" } },
      { name: "show_component", params: { type: "prediction", concept: CONCEPT, fields: { phase, situation, options: ["3", "12"], codeRef: CODE } } },
    ],
  });
  /** A small scripted agent: nothing while Claude works, a "before" prediction after Stop, an "after" one at End session. */
  const scriptedAgent = (request: RunAgentRequest): FakeAgentStep => {
    if (request.message.startsWith(CONFIG.prompts.triggerEndSession.split("{{")[0] ?? "")) return prediction("after", "What does add(1, 11) return?");
    if (request.message.includes(CONFIG.agentText.exercisesNotAllowed)) return { toolCalls: [], finalText: "Wait for the turn to end." };
    return prediction("before", "What does add(1, 2) return?");
  };

  async function started(overrides: Omit<AppOverrides, "fs" | "spawn"> = {}) {
    const options = fakes({ repoRoot: FIXTURE_REPO_ROOT, ...overrides });
    await options.fs.mkdir("/home/student/.claude/projects/-home-student-chat-app");
    await options.fs.writeFile(recordedTranscriptPath(), recordedTranscript());
    await options.fs.mkdir(FIXTURE_REPO_ROOT);
    await options.fs.writeFile(`${FIXTURE_REPO_ROOT}/add.js`, HELLO);
    const seededWrites = options.fs.writes.length;
    const app = createApp(options);
    expect((await app.start()).ok).toBe(true);
    return { app, options, appWrites: () => options.fs.writes.slice(seededWrites) };
  }

  it("isn't available before start", () => {
    expect(() => createApp(fakes()).orchestrator).toThrow(/start/);
  });

  it("full-app check for U4 and U3: recorded hook fixtures go through C8, C9, C11 and C10 back to C9 and out to a recording FeedSink", async () => {
    const feed = new RecordingFeedSink();
    const model = new FakeTutorModel({ agent: Array.from({ length: 12 }, () => scriptedAgent), json: [{ value: { outcome: "right" } }, { value: { outcome: "right" } }] });
    const { app, appWrites } = await started({ model, feed });

    for (const payload of recordedSession()) await app.core.hookIntake.accept(payload);
    await app.orchestrator.idle();

    // C8 -> C9 -> C11 (fake model) -> C10 -> C9 -> FeedSink: one "before" prediction, after Stop.
    const [card, ...rest] = feed.cards();
    expect(rest).toEqual([]);
    expect(card).toMatchObject({ type: "prediction", concept: CONCEPT, isExercise: true, snapshot: { filePath: "add.js", snippet: "function add(a,b){return a+b}" } });
    expect(feed.lastStatus()).toMatchObject({ preparing: false, waiting: 0, modelUnavailable: false, sessionEnded: false });
    const messages = model.requests.flatMap((r) => (r.method === "runAgent" ? [r.request.message] : []));
    expect(messages.some((m) => m.includes("add.js"))).toBe(true);
    if (card === undefined) return;

    // The student answers; the test Claude ran in this turn is the actual result (U5 TST-2); the U4 judge grades it.
    expect((await app.orchestrator.handleResponse(card.cardId, { choice: 0 })).ok).toBe(true);
    await app.orchestrator.idle();
    expect(feed.card(card.cardId)?.state).toMatchObject({ actualResult: { source: "builder-test-run" }, grade: { kind: "prediction", outcome: "right" } });

    // Claude Code edits the file again: the card says the code changed.
    const edit = recordedSession().find((p) => p.hook_event_name === "PostToolUse" && (p as { tool_name?: string }).tool_name === "Edit");
    await app.core.hookIntake.accept({ ...edit, tool_use_id: "toolu_later_edit" });
    await app.orchestrator.idle();
    expect(feed.card(card.cardId)?.codeChanged).toBe(true);

    // End session: one "after" prediction, then the summary from the record.
    await app.orchestrator.endSession();
    const afterCard = feed.cards().at(-1);
    expect(afterCard).toMatchObject({ type: "prediction", fields: { phase: "after" } });
    if (afterCard === undefined) return;
    await app.orchestrator.handleResponse(afterCard.cardId, { choice: 1 });
    await app.orchestrator.idle();
    const summary = feed.cards().at(-1);
    expect(summary?.type).toBe("session-summary");
    expect(summary?.fields).toMatchObject({ concepts: [{ concept: CONCEPT, before: "right", after: "right" }], metrics: { prediction: { pairs: 1, beforeRight: 1, afterRight: 1 } } });
    expect(app.core.registry.validateFields("session-summary", summary?.fields).ok).toBe(true);

    expect(app.core.session.record.events()).toContainEqual(expect.objectContaining({ kind: "turn-ended" }));
    expect(appWrites().filter((w) => w.path.startsWith(FIXTURE_REPO_ROOT))).toEqual([]);
    await app.stop();
  });

  it("starts as many model runs when both hook scripts send each event as when one does (SRV-5)", async () => {
    const runs = async (payloads: readonly unknown[]) => {
      const model = new FakeTutorModel({ agent: Array.from({ length: 24 }, () => scriptedAgent) });
      const { app } = await started({ model });
      for (const payload of payloads) {
        await app.core.hookIntake.accept(payload);
        await app.orchestrator.idle();
      }
      await app.stop();
      return model.requests.filter((r) => r.method === "runAgent").length;
    };
    const once = await runs(recordedSession());
    expect(once).toBeGreaterThan(0);
    expect(await runs(recordedSession().flatMap((payload) => [payload, payload]))).toBe(once);
  });

  it("two edits to one file within the window, equal but for their id, both reach the session (SRV-5a)", async () => {
    const { app } = await started({ model: new FakeTutorModel({ agent: Array.from({ length: 4 }, () => scriptedAgent) }) });
    const handled = vi.spyOn(app.orchestrator, "handleBuilderEvent");
    const edit = recordedSession().find((p) => p.hook_event_name === "PostToolUse" && (p as { tool_name?: string }).tool_name === "Edit");
    await app.core.hookIntake.accept(edit);
    await app.core.hookIntake.accept({ ...edit, tool_use_id: "toolu_second_edit" });
    await app.orchestrator.idle();
    expect(handled.mock.calls.map(([event]) => event.kind)).toEqual(["file-changed", "file-changed"]);
    await app.stop();
  });

  it("US-13: a test-only type registered after start goes through the agent, the feed, grading and the record with no other change", async () => {
    const feed = new RecordingFeedSink();
    const flashcard: FakeAgentStep = {
      toolCalls: [{ name: "show_component", params: { type: "test-flashcard", concept: CONCEPT, fields: { front: "What does add return?", back: "The sum of a and b" } } }],
    };
    const { app } = await started({ model: new FakeTutorModel({ agent: [prediction("before", "What does add(1, 2) return?"), flashcard] }), feed });
    app.core.registry.register(testFlashcardType());
    await app.core.hookIntake.accept(recordedSession().find((p) => p.hook_event_name === "Stop"));
    await app.orchestrator.idle();
    const card = feed.cards().find((c) => c.type === "test-flashcard");
    expect(card).toMatchObject({ concept: CONCEPT, isExercise: true, fields: { front: "What does add return?" } });
    if (card === undefined) return;
    expect(await app.orchestrator.handleResponse(card.cardId, { knewIt: true })).toEqual({ ok: true, value: expect.objectContaining({ kind: "right-wrong", correct: true }) });
    expect(feed.card(card.cardId)?.state.grade).toMatchObject({ kind: "right-wrong", correct: true });
    expect(app.core.session.record.events()).toContainEqual(expect.objectContaining({ kind: "graded", cardId: card.cardId }));
    await app.stop();
  });

  it("a new app starts with an empty learning record and feed (FR-6.4)", async () => {
    const first = await started({ model: new FakeTutorModel({ agent: Array.from({ length: 12 }, () => scriptedAgent) }) });
    for (const payload of recordedSession()) await first.app.core.hookIntake.accept(payload);
    await first.app.orchestrator.idle();
    expect(first.app.core.session.record.events().length).toBeGreaterThan(0);
    await first.app.stop();
    const second = await started();
    expect(second.app.core.session.record.events()).toEqual([]);
    expect(second.app.orchestrator.snapshot().cards).toEqual([]);
  });

  it("stops the orchestrator on stop: later hook events start no run", async () => {
    const model = new FakeTutorModel({ agent: [] });
    const { app } = await started({ model });
    await app.stop();
    app.orchestrator.handleBuilderEvent({ kind: "turn-ended", endMessage: "", testRuns: [], at: new Date().toISOString() });
    await app.orchestrator.idle();
    expect(model.requests).toEqual([]);
  });
});

describe("createApp pairing (U2 wiring, services.md S4)", () => {
  const STOP = () => recordedSession().find((p) => p.hook_event_name === "Stop");

  async function startedApp(overrides: Omit<AppOverrides, "fs" | "spawn"> = {}) {
    const options = fakes({ repoRoot: FIXTURE_REPO_ROOT, hookServerPort: 0, ...overrides });
    await options.fs.mkdir(FIXTURE_REPO_ROOT);
    const app = createApp(options);
    const result = await app.start();
    return { app, options, result };
  }

  const runtimePath = `/appdata/Pi/${CONFIG.runtimeFile.fileName}`;
  const post = (port: number, body: unknown, token?: string) =>
    fetch(`http://127.0.0.1:${port}${CONFIG.hookServer.path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token === undefined ? {} : { [CONFIG.hookServer.tokenHeader]: token }) },
      body: JSON.stringify(body),
    });

  it("refuses to start without an API key in .env outside demo mode, names both key variables, and builds nothing (US-01)", async () => {
    const options = fakes({ model: undefined, appRoot: "/opt/pi" });
    const app = createApp(options);
    expect(await app.start()).toEqual({ ok: false, error: { kind: "missing-env", variable: "ANTHROPIC_API_KEY or OPENAI_API_KEY", envFile: "/opt/pi/.env" } });
    expect(() => app.core).toThrow(/start/);
    expect(describeStartupError({ kind: "missing-env", variable: "ANTHROPIC_API_KEY" })).toMatch(/ANTHROPIC_API_KEY[\s\S]*\.env/);
  });

  it("reads the key from .env in the app folder when there is one", async () => {
    const options = fakes({ model: undefined, appRoot: "/opt/pi" });
    await options.fs.mkdir("/opt/pi");
    await options.fs.writeFile("/opt/pi/.env", "ANTHROPIC_API_KEY=sk-ant-test\n");
    const app = createApp(options);
    expect((await app.start()).ok).toBe(true);
    await app.stop();
  });

  it("reads .env from envDir when one is given, as the installed Mac app does, and names that file when the key is missing", async () => {
    const options = fakes({ model: undefined, appRoot: "/Applications/Pi.app/Contents/Resources/app.asar", envDir: "/Users/sam/Library/Application Support/Pi" });
    const missing = await createApp(options).start();
    expect(missing).toEqual({ ok: false, error: { kind: "missing-env", variable: "ANTHROPIC_API_KEY or OPENAI_API_KEY", envFile: "/Users/sam/Library/Application Support/Pi/.env" } });
    if (!missing.ok) expect(describeStartupError(missing.error)).toContain("/Users/sam/Library/Application Support/Pi/.env");
    await options.fs.mkdir("/Users/sam/Library/Application Support/Pi");
    await options.fs.writeFile("/Users/sam/Library/Application Support/Pi/.env", "OPENAI_API_KEY=sk-proj-test\n");
    const app = createApp(options);
    expect((await app.start()).ok).toBe(true);
    await app.stop();
  });

  it("starts on an OpenAI key alone (spike/openai)", async () => {
    const options = fakes({ model: undefined, appRoot: "/opt/pi" });
    await options.fs.mkdir("/opt/pi");
    await options.fs.writeFile("/opt/pi/.env", "OPENAI_API_KEY=sk-proj-test\n");
    const app = createApp(options);
    expect((await app.start()).ok).toBe(true);
    await app.stop();
  });

  it("the summary and the footer name Haiku, also in demo mode, and say Model on OpenAI (SUM-2, WIN-4)", async () => {
    const summaryModelName = async (overrides: Omit<AppOverrides, "fs" | "spawn">, env?: string) => {
      const feed = new RecordingFeedSink();
      const options = fakes({ feed, appRoot: "/opt/pi", ...overrides });
      await options.fs.mkdir("/opt/pi");
      if (env !== undefined) await options.fs.writeFile("/opt/pi/.env", env);
      const app = createApp(options);
      expect((await app.start()).ok).toBe(true);
      await app.orchestrator.endSession();
      await app.stop();
      const inSummary = (feed.cards().at(-1)?.fields as { modelName?: string } | undefined)?.modelName;
      expect(feed.lastStatus()?.modelName).toBe(inSummary); // The footer (U6 WIN-4).
      return inSummary;
    };
    expect(await summaryModelName({ model: undefined }, "ANTHROPIC_API_KEY=sk-ant-test\n")).toBe("Haiku");
    expect(await summaryModelName({ model: undefined }, "OPENAI_API_KEY=sk-openai-test\n")).toBe("Model");
    expect(await summaryModelName({ model: undefined, builder: undefined, demoMode: true })).toBe("Haiku");
  });

  it("refuses an unknown PI_MODEL_PROVIDER and says which values work (spike/openai)", async () => {
    const options = fakes({ model: undefined, appRoot: "/opt/pi" });
    await options.fs.mkdir("/opt/pi");
    await options.fs.writeFile("/opt/pi/.env", "PI_MODEL_PROVIDER=gemini\nANTHROPIC_API_KEY=sk-ant-test\n");
    const result = await createApp(options).start();
    expect(result).toEqual({ ok: false, error: { kind: "unknown-provider", variable: "PI_MODEL_PROVIDER", value: "gemini", known: ["anthropic", "openai"] } });
    if (!result.ok) expect(describeStartupError(result.error)).toMatch(/PI_MODEL_PROVIDER=gemini[\s\S]*anthropic, openai/);
  });

  it("starts the hook server on 127.0.0.1 and writes the owner-only runtime file with its port (NFR-5.3)", async () => {
    const { app, options, result } = await startedApp();
    expect(result.ok).toBe(true);
    const server = app.core.pairing.hookServer;
    expect(server?.address()).toMatchObject({ address: "127.0.0.1" });
    const runtime = JSON.parse(await options.fs.readText(runtimePath)) as { port: number; token: string };
    expect(runtime.port).toBe(server?.address()?.port);
    expect(((await options.fs.stat(runtimePath))?.mode ?? 0) & 0o777).toBe(0o600);
    expect((await post(runtime.port, STOP())).status).toBe(401);
    await app.stop();
  });

  it("a Stop posted with the runtime file's token reaches the orchestrator through C8 (US-06)", async () => {
    const { app, options } = await startedApp({ model: new FakeTutorModel({ agent: [{ toolCalls: [], finalText: "nothing yet" }] }) });
    const seen: string[] = [];
    app.core.hookIntake.onEvent((event) => seen.push(event.kind));
    const runtime = JSON.parse(await options.fs.readText(runtimePath)) as { port: number; token: string };
    expect((await post(runtime.port, STOP(), runtime.token)).status).toBe(202);
    for (let i = 0; i < 50 && seen.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(seen).toEqual(["turn-ended"]);
    await app.orchestrator.idle();
    expect(app.core.session.record.events()).toContainEqual(expect.objectContaining({ kind: "turn-ended" }));
    await app.stop();
  });

  it("the real pi-hook.mjs, run as Claude Code runs it, carries a Stop through C5 and C8 into the orchestrator (U2 app check)", async () => {
    const { app, options } = await startedApp({ model: new FakeTutorModel({ agent: [{ toolCalls: [], finalText: "nothing yet" }] }) });
    // The app's files live in the in-memory FS; the script needs its runtime file on disk beside it.
    const dir = mkdtempSync(join(tmpdir(), "pi-app-hook-"));
    try {
      copyFileSync(fileURLToPath(new URL("../../resources/pi-hook.mjs", import.meta.url)), join(dir, CONFIG.hookInstaller.scriptFileName));
      writeFileSync(join(dir, CONFIG.runtimeFile.fileName), await options.fs.readText(runtimePath), { mode: 0o600 });
      const seen: string[] = [];
      app.core.hookIntake.onEvent((event) => seen.push(event.kind));
      // Up to three sends: a busy test machine can use up the script's 75 ms.
      for (let attempt = 0; attempt < 3 && seen.length === 0; attempt++) {
        const result = await nodeSpawn(process.execPath, [join(dir, CONFIG.hookInstaller.scriptFileName), "Stop"], {
          cwd: dir,
          timeoutMs: 5_000,
          stdin: JSON.stringify(STOP()),
        });
        expect(result).toEqual({ kind: "exited", exitCode: 0, stdout: "", stderr: "" });
        for (let i = 0; i < 50 && seen.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(seen).toEqual(["turn-ended"]);
      await app.orchestrator.idle();
      expect(app.core.session.record.events()).toContainEqual(expect.objectContaining({ kind: "turn-ended" }));
    } finally {
      rmSync(dir, { recursive: true, force: true });
      await app.stop();
    }
  });

  it("stops the hook server and deletes the runtime file on quit, in that order", async () => {
    const { app, options } = await startedApp();
    const port = app.core.pairing.hookServer?.address()?.port ?? 0;
    await app.stop();
    await expect(post(port, STOP())).rejects.toThrow();
    expect(await options.fs.stat(runtimePath)).toBeUndefined();
    const ops = options.fs.writes.map((w) => `${w.op} ${w.path}`);
    expect(ops.lastIndexOf(`remove ${runtimePath}`)).toBeGreaterThan(ops.lastIndexOf(`writeFile ${runtimePath}`));
  });

  it("reports a hook server port already in use", async () => {
    const first = await startedApp();
    const port = first.app.core.pairing.hookServer?.address()?.port ?? 0;
    const second = await startedApp({ hookServerPort: port, appDataDir: "/appdata/Pi2" });
    expect(second.result).toEqual({ ok: false, error: { kind: "port-in-use" } });
    await first.app.stop();
  });

  it("starts no hook server and writes no runtime file in demo mode (the demo plays its own turns)", async () => {
    const { app, options } = await startedApp({ demoMode: true, model: undefined, builder: undefined, appRoot: "/opt/pi" });
    expect(app.core.pairing.hookServer).toBeUndefined();
    expect(await options.fs.stat(runtimePath)).toBeUndefined();
    await app.stop();
  });

  it("uses the real setup checks and hook installer outside demo mode, on the injected settings path", async () => {
    const { app, options } = await startedApp({ repoRoot: undefined, appRoot: "/opt/pi" });
    await options.fs.mkdir("/opt/pi/resources");
    await options.fs.writeFile("/opt/pi/resources/pi-hook.mjs", "// hook\n");
    expect((await app.core.ui.hooks.install(true)).ok).toBe(true);
    expect(await options.fs.readText(`/appdata/Pi/${CONFIG.hookInstaller.scriptFileName}`)).toBe("// hook\n");
    expect(await options.fs.readText("/home/student/.claude/settings.json")).toContain(CONFIG.hookInstaller.entryMarker);
    expect(await app.core.ui.setup.runStep("hooks")).toEqual({ step: "hooks", status: "pass" });
    await app.stop();
  });

  describe("with hooks installed by an earlier version of Pi (INS-6)", () => {
    const SCRIPT = `/appdata/Pi/${CONFIG.hookInstaller.scriptFileName}`;

    /** Installs the hooks, quits, and swaps in an older script. */
    async function withOldScript() {
      const { app, options } = await startedApp({ appRoot: "/opt/pi" });
      await options.fs.mkdir("/opt/pi/resources");
      await options.fs.writeFile("/opt/pi/resources/pi-hook.mjs", "// new\n");
      expect((await app.core.ui.hooks.install(true)).ok).toBe(true);
      await app.stop();
      await options.fs.writeFile(SCRIPT, "// old\n");
      return options;
    }

    it("replaces the old script at launch", async () => {
      const options = await withOldScript();
      const next = createApp(options);
      expect((await next.start()).ok).toBe(true);
      expect(await options.fs.readText(SCRIPT)).toBe("// new\n");
      await next.stop();
    });

    it("leaves it alone in demo mode", async () => {
      const options = await withOldScript();
      const demo = createApp({ ...options, demoMode: true, model: undefined, builder: undefined });
      expect((await demo.start()).ok).toBe(true);
      expect(await options.fs.readText(SCRIPT)).toBe("// old\n");
      await demo.stop();
    });

    it("still starts when the script can't be replaced, and logs it", async () => {
      const options = await withOldScript();
      options.fs.failNext("rename", "EACCES");
      const next = createApp(options);
      expect((await next.start()).ok).toBe(true);
      await next.core.log.flush();
      expect(await options.fs.readText(`/appdata/Pi/${CONFIG.eventLog.fileName}`)).toContain("hook-script-refresh-failed");
      await next.stop();
    });
  });

  it("watches the folder chosen in setup: the intake and the agent's repo follow the choice (US-03, D-74)", async () => {
    const { app, options } = await startedApp({ repoRoot: undefined });
    const [first] = recordedSession();
    expect(await app.core.hookIntake.accept(first)).toEqual({ kind: "ignored", reason: "no-repo" });
    expect(await app.core.ui.setup.chooseRepo(FIXTURE_REPO_ROOT)).toEqual({ step: "repo", status: "pass" });
    expect(app.core.tutor.repoRoot()).toBe(FIXTURE_REPO_ROOT);
    expect((await app.core.hookIntake.accept(first)).kind).not.toBe("ignored");
    await app.stop();
    // The next launch reads the stored choice back.
    const next = createApp({ ...options, hookServerPort: "off", repoRoot: undefined });
    expect((await next.start()).ok).toBe(true);
    expect(next.core.tutor.repoRoot()).toBe(FIXTURE_REPO_ROOT);
    await next.stop();
  });

  it("follows a setup port passed in, as its chosen repo changes", async () => {
    let current: string | undefined;
    const setup = {
      runStep: async (step: "repo" | "hooks" | "claude-code" | "api-key") => ({ step, status: "pass" as const }),
      runAll: async () => [],
      chooseRepo: async (path: string) => {
        current = path;
        return { step: "repo" as const, status: "pass" as const };
      },
      currentRepo: () => current,
    };
    const { app } = await startedApp({ repoRoot: undefined, setup, hookServerPort: "off" });
    expect(app.core.tutor.repoRoot()).toBeUndefined();
    await setup.chooseRepo(FIXTURE_REPO_ROOT);
    expect(app.core.tutor.repoRoot()).toBe(FIXTURE_REPO_ROOT);
    const [first] = recordedSession();
    expect((await app.core.hookIntake.accept(first)).kind).not.toBe("ignored");
    await app.stop();
  });
});

describe("resolvePorts", () => {
  it("uses the real Node adapters when nothing is overridden", () => {
    const ports = resolvePorts({});
    expect(ports.fs).toBeInstanceOf(NodeFileSystem);
    expect(ports.spawn).toBe(nodeSpawn);
    expect(ports.clock).toBe(systemClock);
  });

  it("uses each override it is given", () => {
    const options = fakes();
    const ports = resolvePorts(options);
    expect(ports.fs).toBe(options.fs);
    expect(ports.spawn).toBe(options.spawn);
    expect(ports.clock).toBe(options.clock);
  });
});

describe("defaultAppDataDir", () => {
  it("is the configured folder under HOME", () => {
    expect(defaultAppDataDir()).toBe(`${process.env["HOME"] ?? ""}/${CONFIG.paths.appDataDirName}`);
  });

  it("follows the config it is given", () => {
    const config = { ...CONFIG, paths: { ...CONFIG.paths, appDataDirName: ".pi-other" } };
    expect(defaultAppDataDir(config)).toBe(`${process.env["HOME"] ?? ""}/.pi-other`);
  });
});

describe("defaultSettingsPath", () => {
  it("is the user-level Claude Code settings file under HOME", () => {
    expect(defaultSettingsPath()).toBe(`${process.env["HOME"] ?? ""}/.claude/settings.json`);
  });

  it("never resolves to the real ~/.claude/settings.json inside the test suite", () => {
    expect(defaultSettingsPath().startsWith(userInfo().homedir + "/.claude")).toBe(false);
  });
});

describe("describeStartupError", () => {
  it("lists every invalid config value", () => {
    const text = describeStartupError({ kind: "config-invalid", problems: ["caps.haikuUsd: must be >= 0", "agent.stepLimit: must be >= 1"] });
    expect(text).toContain("caps.haikuUsd");
    expect(text).toContain("agent.stepLimit");
  });

  it("names a missing environment variable by name only", () => {
    expect(describeStartupError({ kind: "missing-env", variable: "ANTHROPIC_API_KEY" })).toContain("ANTHROPIC_API_KEY");
  });

  it("explains a port in use and an unwritable app-data folder", () => {
    expect(describeStartupError({ kind: "port-in-use" })).toMatch(/port/i);
    expect(describeStartupError({ kind: "app-data-unavailable", path: "/x" })).toContain("/x");
  });
});
