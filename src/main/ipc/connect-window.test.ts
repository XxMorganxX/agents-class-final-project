import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeIpcMain, FakeWindowContents } from "../../../test/fakes";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { Result } from "../../shared/result";
import type { CardView, Grade, StepResult } from "../../shared/schemas";
import { createApp, type App } from "../app";
import { connectWindow } from "./connect-window";

/** Demo mode with every scripted pause at zero, so the whole loop runs in real time quickly. */
function quickDemoConfig(): PiConfig {
  const config = structuredClone(CONFIG) as PiConfig;
  config.demo.agentDelayMs = 0;
  config.demo.builderDelayMs = 0;
  config.demo.eventGapMs = 0;
  config.demo.turnGapMs = 0;
  config.demo.pollMs = 5;
  return config;
}

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function demoWindow(overrides: { picked?: string } = {}) {
  const appDataDir = mkdtempSync(join(tmpdir(), "pi-connect-window-"));
  const app: App = createApp({ demoMode: true, appRoot: process.cwd(), appDataDir, config: quickDemoConfig() });
  expect((await app.start()).ok).toBe(true);
  const ipcMain = new FakeIpcMain();
  const contents = new FakeWindowContents();
  const controls: string[] = [];
  const connection = connectWindow(app, {
    ipcMain,
    contents,
    pickFolder: async () => overrides.picked,
    controlWindow: (action) => controls.push(action),
  });
  cleanups.push(() => rmSync(appDataDir, { recursive: true, force: true }));
  cleanups.push(() => app.stop());
  cleanups.push(() => connection.disconnect());
  const invoke = (channel: string, fields: Record<string, unknown> = {}) => ipcMain.invoke(channel, contents.id, { channel, ...fields });
  const pushed = (channel: string) => contents.sent.filter((s) => s.channel === channel).map((s) => s.payload);
  return { app, invoke, pushed, contents, controls, appDataDir, ipcMain };
}

async function until<T>(read: () => T | undefined, what: string, ms = 5_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("connectWindow (U6 app check: the real app with the model and the Builder faked)", () => {
  it("first launch: four steps in order, hooks fail until installed in the sandbox, then all pass (US-02, US-04)", async () => {
    const { invoke, pushed, appDataDir } = await demoWindow();
    const first = (await invoke("setup:runAll")) as StepResult[];
    expect(first.map((r) => r.step)).toEqual(["repo", "hooks", "claude-code", "api-key"]);
    expect(first.map((r) => r.status)).toEqual(["pass", "fail", "pass", "pass"]);
    expect(pushed("setup:changed")).toEqual([{ channel: "setup:changed", results: first }]);

    const preview = (await invoke("hooks:preview")) as Result<{ event: string; command: string }[], string>;
    expect(preview.ok && preview.value.map((e) => e.event)).toEqual(["PostToolUse", "Stop", "UserPromptSubmit"]);
    expect(preview.ok && preview.value.every((e) => e.command.includes(appDataDir))).toBe(true);
    expect(await invoke("hooks:install")).toEqual({ ok: true, value: undefined });
    expect(((await invoke("setup:runAll")) as StepResult[]).every((r) => r.status === "pass")).toBe(true);
    expect(await invoke("settings:get")).toMatchObject({ hooks: "installed", debug: false, videosInBuild: false });
    expect(await invoke("hooks:remove")).toEqual({ ok: true, value: { removed: 3 } });
    expect(await invoke("hooks:remove")).toEqual({ ok: true, value: { removed: 0 } });
  });

  it("opening the feed starts the scripted Claude Code turns: a recorded-shaped hook event leads to a card, an answer and feedback", async () => {
    const { invoke, pushed, app } = await demoWindow();
    const snapshot = (await invoke("feed:getSnapshot")) as { cards: unknown[] };
    expect(snapshot.cards).toEqual([]);

    const card = await until(() => (pushed("card:added")[0] as { card: CardView } | undefined)?.card, "the first card");
    expect(card).toMatchObject({ type: "prediction", concept: "broadcast", isExercise: true, fields: { phase: "before" } });

    expect(await invoke("card:respond", { cardId: card.cardId, response: { choice: 2 } })).toEqual({ ok: true, value: { kind: "prediction", outcome: "no-result" } });
    const judged = (await invoke("card:addActualResult", { cardId: card.cardId, result: { text: "Both" } })) as Result<Grade, string>;
    expect(judged).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
    const updates = pushed("card:updated") as { patch: { cardId: string; state?: { grade?: Grade } } }[];
    expect(updates.some((u) => u.patch.cardId === card.cardId && u.patch.state?.grade?.kind === "prediction")).toBe(true);
    expect(pushed("status:changed").length).toBeGreaterThan(0);

    // The window asking for its feed again (a reload) doesn't start a second script. (The first
    // turn's Stop may bring a second card, D-89; the reload adds none.)
    await app.orchestrator.idle();
    const shown = (pushed("card:added") as unknown[]).length;
    await invoke("feed:getSnapshot");
    await app.orchestrator.idle();
    expect((pushed("card:added") as unknown[]).length).toBe(shown);
  });

  it("End session returns at once; the after predictions and the summary arrive as events (US-29, US-31)", async () => {
    const { invoke, pushed, app } = await demoWindow();
    await invoke("feed:getSnapshot");
    const card = await until(() => (pushed("card:added")[0] as { card: CardView } | undefined)?.card, "the first card");
    await invoke("card:respond", { cardId: card.cardId, response: { choice: 2 } });
    await invoke("card:addActualResult", { cardId: card.cardId, result: { text: "Both" } });
    await invoke("card:act", { cardId: card.cardId, action: "close" });

    expect(await invoke("session:end")).toBeUndefined();
    const after = await until(
      () => (pushed("card:added") as { card: CardView }[]).map((p) => p.card).find((c) => (c.fields as { phase?: string }).phase === "after"),
      "an after prediction",
    );
    await invoke("card:act", { cardId: after.cardId, action: "skip" });
    await app.orchestrator.idle();
    const summary = await until(() => (pushed("card:added") as { card: CardView }[]).map((p) => p.card).find((c) => c.type === "session-summary"), "the summary");
    expect(summary.fields).toMatchObject({ concepts: [{ concept: "broadcast", before: "right", after: "skipped" }] });
  });

  it("turns debug logging on from the window, and the event log then writes content (NFR-4.2)", async () => {
    const { invoke, app } = await demoWindow();
    app.core.log.logContent("student-answer", "hidden-text");
    await invoke("settings:setDebug", { on: true });
    app.core.log.logContent("student-answer", "shown-text");
    await app.core.log.flush();
    const { readFileSync } = await import("node:fs");
    const debug = readFileSync(app.core.log.debugFilePath, "utf8");
    expect(debug).toContain("shown-text");
    expect(debug).not.toContain("hidden-text");
  });

  it("refuses a request from another web contents, and a malformed one, before anything runs", async () => {
    const { ipcMain, contents, controls, invoke } = await demoWindow();
    await expect(ipcMain.invoke("window:control", contents.id + 1, { channel: "window:control", action: "close" })).rejects.toThrow();
    await expect(invoke("window:control", { action: "explode" })).rejects.toThrow();
    expect(controls).toEqual([]);
    await invoke("window:control", { action: "minimize" });
    expect(controls).toEqual(["minimize"]);
  });

  it("stops the scripted turns on Quit", async () => {
    const { invoke, app } = await demoWindow();
    await invoke("feed:getSnapshot");
    await app.stop();
    expect(await app.core.ui.demoDriver?.finished()).toBe("stopped");
  });
});
