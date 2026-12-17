import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arbIpcRequest } from "../../../test/support/arbitraries";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { CONFIG } from "../../shared/config";
import { err, ok } from "../../shared/result";
import { check, IpcRequest, type FeedSnapshot, type StepResult, type WindowControl } from "../../shared/schemas";
import { EventLog } from "../event-log/event-log";
import { createIpcRequestHandler, IpcRequestRejected, type IpcServices } from "./ipc-handler";
import { SettingsStore, type HookInstallerPort, type SetupChecksPort } from "./shell-ports";

const SNAPSHOT: FeedSnapshot = {
  cards: [],
  status: {
    preparing: false,
    waiting: 0,
    modelUnavailable: false,
    capsReached: [],
    budget: { haikuUsd: { used: 0, limit: 0.25 }, builderCalls: { used: 0, limit: 15 }, videos: { used: 0, limit: 3 } },
    sessionEnded: false,
    logWriteFailed: false,
    modelName: "Haiku",
  },
};

const pass = (step: StepResult["step"]): StepResult => ({ step, status: "pass" });

function harness(overrides: { picked?: string | undefined } = {}) {
  const calls: string[] = [];
  const pushed: StepResult[][] = [];
  const controls: WindowControl[] = [];
  const fs = new InMemoryFileSystem();
  const log = new EventLog({ dir: "/app-data", debug: () => false, fs, clock: new FakeClock(), config: CONFIG });
  const settings = new SettingsStore();
  const setup: SetupChecksPort = {
    runStep: async (step) => (calls.push(`runStep:${step}`), pass(step)),
    runAll: async () => (calls.push("runAll"), [pass("repo"), pass("hooks"), pass("claude-code"), pass("api-key")]),
    chooseRepo: async (path) => (calls.push(`chooseRepo:${path}`), { step: "repo", status: "pass" }),
    currentRepo: () => "/home/student/chat-app",
  };
  const hooks: HookInstallerPort = {
    preview: async () => (calls.push("preview"), ok([{ event: "Stop", command: "node pi-hook.mjs Stop; exit 0" }])),
    install: async (confirmed) => (calls.push(`install:${confirmed}`), ok({ backupPath: "/app-data/backup.json" })),
    remove: async () => (calls.push("remove"), ok({ removed: 3, restoredFromBackup: true })),
    status: async () => "installed",
  };
  const services: IpcServices = {
    orchestrator: {
      snapshot: () => (calls.push("snapshot"), SNAPSHOT),
      handleResponse: async (cardId, response) => (calls.push(`respond:${cardId}:${JSON.stringify(response)}`), ok({ kind: "right-wrong", correct: true, correctAnswer: "B", explanation: "e" })),
      handleCardAction: async (cardId, action) => (calls.push(`act:${cardId}:${action}`), ok(undefined)),
      addActualResult: async (cardId, result) => (calls.push(`actual:${cardId}:${result.text}`), err("invalid-response")),
      endSession: () => (calls.push("endSession"), new Promise<void>(() => undefined)),
    },
    setup,
    hooks,
    settings,
    log,
    pickFolder: async () => (calls.push("pickFolder"), "picked" in overrides ? overrides.picked : "/home/student/chat-app"),
    controlWindow: (action) => controls.push(action),
    feedOpened: () => calls.push("feedOpened"),
    setupChanged: (results) => pushed.push(results),
  };
  return { handle: createIpcRequestHandler(services), calls, pushed, controls, settings, log, fs };
}

describe("createIpcRequestHandler (C18)", () => {
  it("refuses a request that fails the IpcRequest schema, and calls nothing (NFR-5.6)", async () => {
    const { handle, calls } = harness();
    await expect(handle("card:act", { channel: "card:act", cardId: "c1", action: "delete-everything" })).rejects.toBeInstanceOf(IpcRequestRejected);
    await expect(handle("card:respond", { channel: "card:respond", cardId: "c1", response: 1, extra: true })).rejects.toBeInstanceOf(IpcRequestRejected);
    await expect(handle("nope:nope", { channel: "nope:nope" })).rejects.toBeInstanceOf(IpcRequestRejected);
    await expect(handle("feed:getSnapshot", undefined)).rejects.toBeInstanceOf(IpcRequestRejected);
    expect(calls).toEqual([]);
  });

  it("refuses a payload whose channel differs from the channel it came in on", async () => {
    const { handle, calls } = harness();
    await expect(handle("feed:getSnapshot", { channel: "session:end" })).rejects.toBeInstanceOf(IpcRequestRejected);
    expect(calls).toEqual([]);
  });

  it("logs a refused message by a name Pi knows and the field that failed, never a value (WIN-5, property)", async () => {
    const secret = fc.string({ minLength: 4 }).map((text) => `secret-${text.replace(/[^a-z]/gi, "x")}`);
    await fc.assert(
      fc.asyncProperty(secret, fc.boolean(), async (text, knownChannel) => {
        const { handle, log, fs } = harness();
        const channel = knownChannel ? "card:addActualResult" : text;
        await expect(handle(channel, { channel, cardId: "c1", result: { text: 1, [text]: text }, [text]: text })).rejects.toBeInstanceOf(IpcRequestRejected);
        await log.flush();
        const written = await fs.readText(log.filePath);
        expect(written).not.toContain("secret-");
        const logged = JSON.parse(written.trim().split("\n").at(-1) ?? "{}") as Record<string, unknown>;
        expect(logged).toMatchObject({ kind: "ipc-rejected", channel: knownChannel ? channel : "unknown", reason: "schema", field: expect.any(String) });
      }),
    );
  });

  it("logs a refusal as metadata: the channel only, never the payload", async () => {
    const { handle, log, fs } = harness();
    await expect(handle("card:respond", { channel: "card:respond", cardId: "c1", response: "my secret answer", extra: 1 })).rejects.toThrow();
    await log.flush();
    const text = await fs.readText(log.filePath);
    expect(text).toContain("ipc-rejected");
    expect(text).toContain("card:respond");
    expect(text).not.toContain("my secret answer");
  });

  it("routes card requests to the orchestrator and returns its Result", async () => {
    const { handle, calls } = harness();
    expect(await handle("card:respond", { channel: "card:respond", cardId: "c1", response: { choice: 1 } })).toEqual({
      ok: true,
      value: { kind: "right-wrong", correct: true, correctAnswer: "B", explanation: "e" },
    });
    expect(await handle("card:act", { channel: "card:act", cardId: "c1", action: "skip" })).toEqual({ ok: true, value: undefined });
    expect(await handle("card:addActualResult", { channel: "card:addActualResult", cardId: "c1", result: { text: "3" } })).toEqual({ ok: false, error: "invalid-response" });
    expect(calls).toEqual(['respond:c1:{"choice":1}', "act:c1:skip", "actual:c1:3"]);
  });

  it("answers feed:getSnapshot from the orchestrator and tells the app the feed is open", async () => {
    const { handle, calls } = harness();
    expect(await handle("feed:getSnapshot", { channel: "feed:getSnapshot" })).toEqual(SNAPSHOT);
    expect(calls).toEqual(["feedOpened", "snapshot"]);
  });

  it("starts End session without waiting for its runs to finish", async () => {
    const { handle, calls } = harness();
    expect(await handle("session:end", { channel: "session:end" })).toBeUndefined();
    expect(calls).toEqual(["endSession"]);
  });

  it("runs setup steps and pushes the results to the window (setup:changed)", async () => {
    const { handle, pushed } = harness();
    const all = await handle("setup:runAll", { channel: "setup:runAll" });
    expect(all).toEqual([pass("repo"), pass("hooks"), pass("claude-code"), pass("api-key")]);
    expect(await handle("setup:runStep", { channel: "setup:runStep", step: "hooks" })).toEqual(pass("hooks"));
    expect(pushed).toEqual([all, [pass("hooks")]]);
  });

  it("asks main for a folder, then hands it to chooseRepo (US-03)", async () => {
    const { handle, calls } = harness();
    expect(await handle("setup:chooseRepo", { channel: "setup:chooseRepo" })).toEqual({ step: "repo", status: "pass" });
    expect(calls).toEqual(["pickFolder", "chooseRepo:/home/student/chat-app"]);
  });

  it("re-checks the repo step when the folder dialog is cancelled", async () => {
    const { handle, calls } = harness({ picked: undefined });
    expect(await handle("setup:chooseRepo", { channel: "setup:chooseRepo" })).toEqual(pass("repo"));
    expect(calls).toEqual(["pickFolder", "runStep:repo"]);
  });

  it("installs only with the student's confirmation and doesn't send the backup path to the window", async () => {
    const { handle, calls } = harness();
    expect(await handle("hooks:preview", { channel: "hooks:preview" })).toEqual({ ok: true, value: [{ event: "Stop", command: "node pi-hook.mjs Stop; exit 0" }] });
    expect(await handle("hooks:install", { channel: "hooks:install" })).toEqual({ ok: true, value: undefined });
    expect(await handle("hooks:remove", { channel: "hooks:remove" })).toEqual({ ok: true, value: { removed: 3 } });
    expect(calls).toEqual(["preview", "install:true", "remove"]);
  });

  it("builds the settings view from main's settings, the chosen repo and the hooks' status, with no video toggle (R7)", async () => {
    const { handle } = harness();
    expect(await handle("settings:get", { channel: "settings:get" })).toEqual({ debug: false, repoPath: "/home/student/chat-app", hooks: "installed", videosInBuild: false });
    expect(await handle("settings:setDebug", { channel: "settings:setDebug", on: true })).toBeUndefined();
    expect(await handle("settings:get", { channel: "settings:get" })).toMatchObject({ debug: true });
  });

  it("passes the frameless window's own buttons to main", async () => {
    const { handle, controls } = harness();
    await handle("window:control", { channel: "window:control", action: "minimize" });
    await handle("window:control", { channel: "window:control", action: "close" });
    expect(controls).toEqual(["minimize", "close"]);
  });

  it("property: a payload is dispatched exactly when it passes IpcRequest on its own channel", async () => {
    const payload = fc.oneof(
      arbIpcRequest.map((r) => r as unknown),
      fc.anything(),
      arbIpcRequest.chain((r) => fc.record({ ...Object.fromEntries(Object.keys(r).map((k) => [k, fc.constant((r as Record<string, unknown>)[k])])), junk: fc.anything() })),
    );
    await fc.assert(
      fc.asyncProperty(fc.constantFrom("feed:getSnapshot", "card:respond", "card:act", "setup:runAll", "window:control", "other"), payload, async (channel, body) => {
        const { handle, calls, controls } = harness();
        const valid = check(IpcRequest, body).ok && (body as { channel?: unknown }).channel === channel;
        let rejected = false;
        try {
          await handle(channel, body);
        } catch (cause) {
          expect(cause).toBeInstanceOf(IpcRequestRejected);
          rejected = true;
        }
        expect(rejected).toBe(!valid);
        if (!valid) expect([calls, controls]).toEqual([[], []]);
      }),
      { numRuns: 300 },
    );
  });
});
