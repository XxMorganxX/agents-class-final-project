import { userInfo } from "node:os";
import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns } from "../../test/fakes";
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
