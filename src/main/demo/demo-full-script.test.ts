/**
 * U6 verification: the whole demo script, through the real app and the window's IPC, with a student
 * who sets every exercise aside and closes every card. The demo must never stall (D-80: the next
 * turn waits for the student), must reach the card types the demo lessons hold, and End session
 * must still bring the summary.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeIpcMain, FakeWindowContents } from "../../../test/fakes";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { CardView, FeedSnapshot } from "../../shared/schemas";
import { createApp } from "../app";
import { connectWindow } from "../ipc/connect-window";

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

describe("demo mode, the whole script (D-80)", () => {
  it("plays every turn to the end for a student who skips and closes every card, then End session brings the summary", async () => {
    const appDataDir = mkdtempSync(join(tmpdir(), "pi-demo-full-"));
    const app = createApp({ demoMode: true, appRoot: process.cwd(), appDataDir, config: quickDemoConfig() });
    expect((await app.start()).ok).toBe(true);
    const ipcMain = new FakeIpcMain();
    const contents = new FakeWindowContents();
    const connection = connectWindow(app, { ipcMain, contents, pickFolder: async () => undefined, controlWindow: () => undefined });
    cleanups.push(() => rmSync(appDataDir, { recursive: true, force: true }));
    cleanups.push(() => app.stop());
    cleanups.push(() => connection.disconnect());
    const invoke = (channel: string, fields: Record<string, unknown> = {}) => ipcMain.invoke(channel, contents.id, { channel, ...fields });

    const seen = new Set<string>();
    const handled = new Set<string>();
    const studentPass = async () => {
      const snapshot = (await invoke("feed:getSnapshot")) as FeedSnapshot;
      for (const card of snapshot.cards as CardView[]) {
        seen.add(card.type);
        if (card.state.phase === "closed" || handled.has(card.cardId)) continue;
        if (card.state.phase === "grading") continue;
        if (card.isExercise && card.state.phase === "open" && card.state.response === undefined && card.state.grade === undefined) {
          await invoke("card:act", { cardId: card.cardId, action: "skip" });
        }
        await invoke("card:act", { cardId: card.cardId, action: "close" });
        handled.add(card.cardId);
      }
    };

    const driver = app.core.ui.demoDriver;
    expect(driver).toBeDefined();
    await invoke("feed:getSnapshot"); // the window opens its feed: the script starts
    let end: string | undefined;
    void driver?.finished().then((how) => (end = how));
    const deadline = Date.now() + 20_000;
    while (end === undefined) {
      if (Date.now() > deadline) throw new Error(`the demo stalled; card types so far: ${[...seen].join(", ")}`);
      await studentPass();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(end).toBe("script-done");
    await app.orchestrator.idle();
    await studentPass();
    expect([...seen].sort()).toEqual(
      ["data-graphic", "explanation", "multiple-choice", "prediction", "quick-time", "system-design-graph", "written-response"].sort(),
    );

    await invoke("session:end");
    const summaryDeadline = Date.now() + 10_000;
    for (;;) {
      await studentPass();
      if (seen.has("session-summary")) break;
      if (Date.now() > summaryDeadline) throw new Error("no summary after End session");
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }, 40_000);
});
