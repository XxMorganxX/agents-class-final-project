import { describe, expect, it } from "vitest";
import { FakeClock, FakeIpcMain, FakeWindowContents, InMemoryFileSystem } from "../../../test/fakes";
import { cardView } from "../../../test/support/card-view";
import { CONFIG } from "../../shared/config";
import { check, IPC_REQUEST_CHANNELS, IpcEvent, type StatusView } from "../../shared/schemas";
import { EventLog } from "../event-log/event-log";
import { IpcGateway } from "./ipc-gateway";

const STATUS: StatusView = {
  preparing: true,
  waiting: 1,
  modelUnavailable: false,
  capsReached: [],
  budget: { haikuUsd: { used: 0.01, limit: 0.25 }, builderCalls: { used: 0, limit: 15 }, videos: { used: 0, limit: 3 } },
  sessionEnded: false,
  logWriteFailed: false,
  modelName: "Haiku",
};

function harness() {
  const ipcMain = new FakeIpcMain();
  const contents = new FakeWindowContents();
  const handled: { channel: string; payload: unknown }[] = [];
  const log = new EventLog({ dir: "/app-data", debug: () => false, fs: new InMemoryFileSystem(), clock: new FakeClock(), config: CONFIG });
  const gateway = new IpcGateway({
    ipcMain,
    contents,
    handler: async (channel, payload) => {
      handled.push({ channel, payload });
      return "handled";
    },
    log,
  });
  return { ipcMain, contents, handled, gateway };
}

describe("IpcGateway (C18)", () => {
  it("registers a handler for every request channel the contract names", () => {
    const { ipcMain, gateway } = harness();
    gateway.register();
    expect([...ipcMain.handlers.keys()].sort()).toEqual([...IPC_REQUEST_CHANNELS].sort());
  });

  it("passes a request from Pi's own window to the request handler", async () => {
    const { ipcMain, gateway, handled } = harness();
    gateway.register();
    expect(await ipcMain.invoke("card:act", 7, { channel: "card:act", cardId: "c1", action: "skip" })).toBe("handled");
    expect(handled).toEqual([{ channel: "card:act", payload: { channel: "card:act", cardId: "c1", action: "skip" } }]);
  });

  it("refuses a request from any other web contents before the handler sees it", async () => {
    const { ipcMain, gateway, handled } = harness();
    gateway.register();
    await expect(ipcMain.invoke("feed:getSnapshot", 99, { channel: "feed:getSnapshot" })).rejects.toThrow();
    expect(handled).toEqual([]);
  });

  it("is the window's FeedSink: each call becomes a schema-valid push event on its channel (Q10 C)", () => {
    const { contents, gateway } = harness();
    const card = cardView("explanation", { title: "t", body: "b", terms: [] });
    gateway.cardAdded(card);
    gateway.cardUpdated({ cardId: card.cardId, codeChanged: true });
    gateway.statusChanged(STATUS);
    gateway.setupChanged([{ step: "repo", status: "pass" }]);
    gateway.feedReset();
    expect(contents.sent.map((s) => s.channel)).toEqual(["card:added", "card:updated", "status:changed", "setup:changed", "feed:reset"]);
    for (const { channel, payload } of contents.sent) {
      expect(payload).toMatchObject({ channel });
      expect(check(IpcEvent, payload).ok).toBe(true);
    }
  });

  it("sends nothing once the window is gone, and never throws into the orchestrator", () => {
    const { contents, gateway } = harness();
    contents.destroyed = true;
    expect(() => gateway.statusChanged(STATUS)).not.toThrow();
    expect(contents.sent).toEqual([]);
  });

  it("removes its handlers on dispose, so a new window can register again", () => {
    const { ipcMain, gateway } = harness();
    gateway.register();
    gateway.dispose();
    expect(ipcMain.handlers.size).toBe(0);
    expect(() => gateway.register()).not.toThrow();
  });
});
