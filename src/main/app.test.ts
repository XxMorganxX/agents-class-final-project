import { userInfo } from "node:os";
import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns } from "../../test/fakes";
import { testFlashcardType } from "../../test/fakes/test-component-type";
import { FIXTURE_REPO_ROOT, recordedSession, recordedTranscript, recordedTranscriptPath, synthetic } from "../../test/fixtures/hooks";
import { CORE_COMPONENT_TYPE_NAMES } from "../components/core-types";
import { CONFIG, type PiConfig } from "../shared/config";
import { createApp, defaultAppDataDir, defaultSettingsPath, describeStartupError, resolvePorts, type AppOverrides } from "./app";
import { NodeFileSystem, nodeSpawn, systemClock } from "./ports";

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

  it("creates Pi's app-data folder on start and writes nothing else", async () => {
    const options = fakes();
    await createApp(options).start();
    expect(await options.fs.stat("/appdata/Pi")).toMatchObject({ kind: "directory" });
    expect(options.fs.writes.map((w) => w.path)).toEqual(["/appdata/Pi"]);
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
    expect(await app.start()).toEqual({ ok: true, value: undefined });
    expect(options.fs.writes).toHaveLength(1);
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
    const model = new FakeTutorModel({ json: [{ value: { hit: ["a"], missed: ["b"] } }] });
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

  it("keeps debug content off by default", async () => {
    const { app, options } = await started();
    app.core.log.logContent("student-answer", "a secret answer");
    await app.stop();
    expect(await options.fs.stat(`/appdata/Pi/${CONFIG.eventLog.debugFileName}`)).toBeUndefined();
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
