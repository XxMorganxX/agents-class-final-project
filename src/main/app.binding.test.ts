import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns } from "../../test/fakes";
import { CONFIG } from "../shared/config";
import { createApp, type AppOverrides } from "./app";

const REPO = "/work/chat-app";
const PAIRING = "/home/student/.pi-sidecar/runtime.json";

async function startedBound(overrides: Partial<AppOverrides> = {}) {
  const fs = new InMemoryFileSystem();
  await fs.mkdir(REPO);
  await fs.mkdir("/work/other-app");
  const app = createApp({
    fs,
    spawn: new RecordedSpawns().spawn,
    clock: new FakeClock(),
    model: new FakeTutorModel({}),
    builder: new FakeBuilderBridge(),
    appDataDir: "/appdata/Pi",
    settingsPath: "/home/student/.claude/settings.json",
    pairingFilePath: PAIRING,
    hookServerPort: 0,
    bindEnv: { [CONFIG.plugin.bindSessionEnvVar]: "session-a", [CONFIG.plugin.bindRepoEnvVar]: REPO },
    ...overrides,
  });
  const result = await app.start();
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const runtime = JSON.parse(await fs.readText(PAIRING)) as { port: number; token: string };
  return { app, fs, runtime };
}

const prompt = (session_id: string, cwd = REPO) => ({ hook_event_name: "UserPromptSubmit", session_id, cwd, prompt: "add a broadcast" });

describe("createApp started by /pi (spike/slash-pi)", () => {
  it("follows the session and folder /pi named, with no hook install needed", async () => {
    const { app } = await startedBound();
    expect(app.core.ui.setup.currentRepo()).toBe(REPO);
    expect(await app.core.ui.setup.runStep("hooks")).toEqual({ step: "hooks", status: "pass" });
    expect((await app.core.hookIntake.accept(prompt("session-a"))).kind).toBe("event");
    expect(await app.core.hookIntake.accept(prompt("session-b"))).toEqual({ kind: "ignored", reason: "other-session" });
    await app.stop();
  });

  it("writes the pairing file the plugin reads, owner-only, and removes it at quit", async () => {
    const { app, fs, runtime } = await startedBound();
    expect(runtime.port).toBe(app.core.pairing.hookServer?.address()?.port);
    expect(((await fs.stat(PAIRING))?.mode ?? 0) & 0o777).toBe(0o600);
    await app.stop();
    expect(await fs.stat(PAIRING)).toBeUndefined();
  });

  it("ends Pi's session when the bound Claude Code session ends", async () => {
    const { app } = await startedBound();
    const ending = app.core.hookIntake.accept({ hook_event_name: "SessionEnd", session_id: "session-a", cwd: REPO, reason: "prompt_input_exit" });
    expect(await ending).toEqual({ kind: "session-ended", sessionId: "session-a" });
    await app.stop();
  });

  it("a running Pi switches to the session a later /pi names (POST /bind with the token)", async () => {
    const { app, runtime } = await startedBound();
    const status = await fetch(`http://127.0.0.1:${runtime.port}${CONFIG.plugin.bindPath}`, {
      method: "POST",
      headers: { "content-type": "application/json", [CONFIG.hookServer.tokenHeader]: runtime.token },
      body: JSON.stringify({ sessionId: "session-b", repoRoot: "/work/other-app" }),
    }).then((r) => r.status);
    expect(status).toBe(200);
    expect(app.core.ui.setup.currentRepo()).toBe("/work/other-app");
    expect((await app.core.hookIntake.accept(prompt("session-b", "/work/other-app"))).kind).toBe("event");
    expect(await app.core.hookIntake.accept(prompt("session-a", "/work/other-app"))).toEqual({ kind: "ignored", reason: "other-session" });
    await app.stop();
  });

  it("refuses a folder that doesn't exist and stays unbound", async () => {
    const { app } = await startedBound({ bindEnv: { [CONFIG.plugin.bindSessionEnvVar]: "session-a", [CONFIG.plugin.bindRepoEnvVar]: "/work/missing" } });
    expect(app.core.ui.setup.currentRepo()).toBeUndefined();
    expect(await app.core.hookIntake.accept(prompt("session-b"))).toEqual({ kind: "ignored", reason: "no-repo" });
    await app.stop();
  });

  it("ignores bind variables in demo mode", async () => {
    const fs = new InMemoryFileSystem();
    const app = createApp({ fs, clock: new FakeClock(), demoMode: true, appRoot: "/opt/pi", appDataDir: "/appdata/Pi", hookServerPort: "off", bindEnv: { [CONFIG.plugin.bindSessionEnvVar]: "session-a", [CONFIG.plugin.bindRepoEnvVar]: REPO } });
    expect((await app.start()).ok).toBe(true);
    expect(await app.core.hookIntake.accept(prompt("session-z", "/opt/pi/resources/demo-repo"))).not.toEqual({ kind: "ignored", reason: "other-session" });
    await app.stop();
  });
});

describe("the demo's marker file (U2 BND-7)", () => {
  it("is there while the demo is open and gone after, and holds only the process id", async () => {
    const fs = new InMemoryFileSystem();
    const app = createApp({ fs, clock: new FakeClock(), demoMode: true, appRoot: "/opt/pi", appDataDir: "/appdata/Pi", hookServerPort: "off" });
    expect((await app.start()).ok).toBe(true);
    const path = `/appdata/Pi/${CONFIG.plugin.demoFileName}`;
    expect(JSON.parse(await fs.readText(path))).toEqual({ pid: process.pid });
    await app.stop();
    expect(await fs.stat(path)).toBeUndefined();
  });
});
