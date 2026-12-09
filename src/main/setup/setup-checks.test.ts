import { describe, expect, it } from "vitest";
import { FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns } from "../../../test/fakes";
import { CONFIG } from "../../shared/config";
import { ApiKeyCheckReply, SETUP_STEPS } from "../../shared/schemas";
import { EventLog } from "../event-log/event-log";
import type { HookStatus } from "../hook-installer/hook-entries";
import type { TutorModel } from "../tutor/tutor-model";
import { AppDataStore } from "./app-data-store";
import { SetupChecks } from "./setup-checks";

const APP_DATA = "/home/sam/.pi-sidecar";
const SETTINGS = "/home/sam/.claude/settings.json";
const REPO = "/home/sam/code/chat-app";
const KEY = "sk-ant-secret-value-123";
const LOGGED_IN = JSON.stringify({ loggedIn: true, authMethod: "claude.ai" });

interface Options {
  key?: string | undefined;
  model?: TutorModel;
  hooks?: HookStatus | "settings-not-json";
  spawns?: RecordedSpawns;
  fs?: InMemoryFileSystem;
}

function harness(options: Options = {}) {
  const fs = options.fs ?? new InMemoryFileSystem({ [`${APP_DATA}/.keep`]: "", [`${REPO}/package.json`]: "{}", [SETTINGS]: "{}" });
  const log = new EventLog({ dir: APP_DATA, debug: () => false, fs, clock: new FakeClock() });
  const spawns = options.spawns ?? new RecordedSpawns({ kind: "exited", exitCode: 0, stdout: LOGGED_IN, stderr: "" });
  const model = options.model ?? new FakeTutorModel({ json: [{ value: { ok: true } }] });
  const key = "key" in options ? options.key : KEY;
  const make = () =>
    new SetupChecks({
      env: key === undefined ? undefined : { provider: "anthropic", apiKey: key },
      installer: { inspect: async () => options.hooks ?? "installed" },
      model,
      spawn: spawns.spawn,
      spawnEnv: { PATH: "/usr/bin", HOME: "/home/sam" },
      store: new AppDataStore({ fs, appDataDir: APP_DATA }),
      fs,
      appDataDir: APP_DATA,
      settingsPath: SETTINGS,
      log,
    });
  return { fs, spawns, model, make, setup: make() };
}

async function chosen(options: Options = {}) {
  const h = harness(options);
  await h.setup.load();
  expect(await h.setup.chooseRepo(REPO)).toEqual({ step: "repo", status: "pass" });
  return h;
}

describe("SetupChecks repo step (US-03)", () => {
  it("fails, asking for a folder, until one is chosen", async () => {
    const { setup } = harness();
    await setup.load();
    expect(await setup.runStep("repo")).toEqual({ step: "repo", status: "fail", ...CONFIG.setupText.repoNotChosen });
    expect(setup.currentRepo()).toBeUndefined();
  });

  it("stores the chosen folder in app-data, and a new launch reads it back", async () => {
    const { make, setup, fs } = await chosen();
    expect(setup.currentRepo()).toBe(REPO);
    expect(JSON.parse(await fs.readText(`${APP_DATA}/${CONFIG.setup.storeFileName}`))).toEqual({ repoRoot: REPO });
    const next = make();
    await next.load();
    expect(next.currentRepo()).toBe(REPO);
    expect(await next.runStep("repo")).toEqual({ step: "repo", status: "pass" });
  });

  it("stores the folder's real path, so `..` and symlinks can't hide where it is", async () => {
    const { fs, setup } = harness();
    fs.symlink(REPO, "/home/sam/link-to-chat");
    await setup.load();
    expect((await setup.chooseRepo("/home/sam/code/../link-to-chat")).status).toBe("pass");
    expect(setup.currentRepo()).toBe(REPO);
  });

  it("fails the repo step and asks for a new folder when the chosen one is gone at a later launch", async () => {
    const { fs, make } = await chosen();
    const nextLaunch = make();
    await nextLaunch.load();
    expect(await removeFolderAndCheck(fs, nextLaunch)).toEqual({
      step: "repo",
      status: "fail",
      missing: `the folder ${REPO}`,
      fixHint: CONFIG.setupText.repoGone.fixHint,
    });
  });

  it("refuses a folder that holds Pi's app-data folder (it would write inside the watched repo)", async () => {
    const { setup } = harness();
    await setup.load();
    const result = await setup.chooseRepo("/home/sam");
    expect(result).toMatchObject({ step: "repo", status: "fail", missing: CONFIG.setupText.repoHoldsPiFiles.missing });
    expect(setup.currentRepo()).toBeUndefined();
  });

  it("refuses a path that isn't a folder", async () => {
    const { setup } = harness();
    await setup.load();
    expect(await setup.chooseRepo(`${REPO}/package.json`)).toMatchObject({ status: "fail", missing: `a folder at ${REPO}/package.json` });
  });

  it("refuses a folder that doesn't exist", async () => {
    const { setup } = harness();
    await setup.load();
    expect(await setup.chooseRepo("/nowhere")).toMatchObject({ status: "fail", missing: "the folder /nowhere" });
  });

  it("says so when the choice can't be saved, and keeps the earlier one", async () => {
    const { setup, fs } = await chosen();
    fs.failNext("writeFile", "ENOSPC");
    expect(await setup.chooseRepo(`${REPO}/..`)).toMatchObject({ status: "fail", ...CONFIG.setupText.repoNotSaved });
    expect(setup.currentRepo()).toBe(REPO);
  });
});

async function removeFolderAndCheck(fs: InMemoryFileSystem, setup: SetupChecks) {
  // The fake filesystem can't remove a folder; a missing stat is what a deleted one looks like.
  const original = fs.stat.bind(fs);
  fs.stat = async (path: string) => (path === REPO ? undefined : original(path));
  return setup.runStep("repo");
}

describe("SetupChecks hooks step (US-04)", () => {
  it("passes when Pi's hooks are installed", async () => {
    const { setup } = await chosen({ hooks: "installed" });
    expect(await setup.runStep("hooks")).toEqual({ step: "hooks", status: "pass" });
  });

  it.each([
    ["not-installed", CONFIG.setupText.hooksNotInstalled],
    ["partial", CONFIG.setupText.hooksPartial],
    ["settings-not-json", CONFIG.setupText.hooksSettingsInvalid],
  ] as const)("fails and names what is missing when the hooks are %s", async (hooks, text) => {
    const { setup } = await chosen({ hooks });
    expect(await setup.runStep("hooks")).toEqual({ step: "hooks", status: "fail", ...text });
  });
});

describe("SetupChecks Claude Code step (US-02)", () => {
  it("runs `claude auth status` with an argument array, no shell, and without Pi's key in the environment", async () => {
    const { setup, spawns } = await chosen();
    expect(await setup.runStep("claude-code")).toEqual({ step: "claude-code", status: "pass" });
    expect(spawns.calls).toHaveLength(1);
    expect(spawns.calls[0]).toMatchObject({ command: CONFIG.builder.command, args: CONFIG.setup.claudeAuthArgs, options: { timeoutMs: CONFIG.timeouts.claudeAuthStatusMs } });
    expect(JSON.stringify(spawns.calls[0]?.options.env)).not.toContain(KEY);
  });

  it.each([
    ["not installed", { kind: "not-found" } as const, CONFIG.setupText.claudeMissing],
    ["not logged in", { kind: "exited", exitCode: 1, stdout: JSON.stringify({ loggedIn: false }), stderr: "" } as const, CONFIG.setupText.claudeNotLoggedIn],
    ["silent", { kind: "timeout", stdout: "", stderr: "" } as const, CONFIG.setupText.claudeNoAnswer],
  ])("fails with a fix hint when Claude Code is %s, and passes on retry once fixed", async (_name, failure, text) => {
    const spawns = new RecordedSpawns({ kind: "exited", exitCode: 0, stdout: LOGGED_IN, stderr: "" }).respondWith(failure);
    const { setup } = await chosen({ spawns });
    expect(await setup.runStep("claude-code")).toEqual({ step: "claude-code", status: "fail", ...text });
    expect(await setup.runStep("claude-code")).toEqual({ step: "claude-code", status: "pass" });
  });

  it("reads loggedIn from the JSON, not the exit code", async () => {
    const spawns = new RecordedSpawns({ kind: "exited", exitCode: 0, stdout: JSON.stringify({ loggedIn: false }), stderr: "" });
    const { setup } = await chosen({ spawns });
    expect((await setup.runStep("claude-code")).status).toBe("fail");
  });
});

describe("SetupChecks API key step (US-01, US-02)", () => {
  it("checks the key with one tiny model call", async () => {
    const model = new FakeTutorModel({ json: [{ value: { ok: true } }] });
    const { setup } = await chosen({ model });
    expect(await setup.runStep("api-key")).toEqual({ step: "api-key", status: "pass" });
    expect(model.requests).toHaveLength(1);
    expect(model.lastRequest).toMatchObject({ method: "generateJson", schema: ApiKeyCheckReply, request: { system: CONFIG.prompts.apiKeyCheckSystem } });
  });

  it("names ANTHROPIC_API_KEY when there is no key, and calls no model", async () => {
    const model = new FakeTutorModel({});
    const { setup } = await chosen({ key: undefined, model });
    expect(await setup.runStep("api-key")).toEqual({ step: "api-key", status: "fail", ...CONFIG.setupText.keyMissing });
    expect(model.requests).toEqual([]);
  });

  it.each([
    ["rejected", { kind: "server", retriable: false, message: `401 invalid x-api-key ${KEY}` } as const, CONFIG.setupText.keyRejected],
    ["unreachable", { kind: "network", retriable: true, message: "ECONNREFUSED" } as const, CONFIG.setupText.keyUnreachable],
    ["over the cap", { kind: "cap-reached", retriable: false, message: "cap" } as const, CONFIG.setupText.keyCapReached],
  ])("fails with a fix hint when the key is %s, and never shows the key", async (_name, error, text) => {
    const model = new FakeTutorModel({ json: [{ error }] });
    const { setup } = await chosen({ model });
    const result = await setup.runStep("api-key");
    expect(result).toEqual({ step: "api-key", status: "fail", ...text });
    expect(JSON.stringify(result)).not.toContain(KEY);
  });
});

describe("SetupChecks runAll (FR-8.2)", () => {
  it("runs the four steps in order: repo, hooks, claude-code, api-key", async () => {
    const { setup } = await chosen();
    expect((await setup.runAll()).map((r) => [r.step, r.status])).toEqual(SETUP_STEPS.map((step) => [step, "pass"]));
  });
});
