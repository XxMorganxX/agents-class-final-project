import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { check, IpcRequest, type CardView, type PiApi } from "../shared/schemas";
import { createPiApi, type IpcRendererLike } from "./pi-api";

type Listener = (event: unknown, payload: unknown) => void;

class FakeIpcRenderer implements IpcRendererLike {
  readonly invoked: { channel: string; payload: unknown }[] = [];
  readonly listeners = new Map<string, Set<Listener>>();
  invoke(channel: string, payload: unknown): Promise<unknown> {
    this.invoked.push({ channel, payload });
    return Promise.resolve(`reply:${channel}`);
  }
  on(channel: string, listener: Listener): void {
    if (!this.listeners.has(channel)) this.listeners.set(channel, new Set());
    this.listeners.get(channel)?.add(listener);
  }
  removeListener(channel: string, listener: Listener): void {
    this.listeners.get(channel)?.delete(listener);
  }
  emit(channel: string, payload: unknown): void {
    for (const listener of this.listeners.get(channel) ?? []) listener({ sender: "the IPC event object" }, payload);
  }
}

const card = { cardId: "c1" } as CardView;

describe("createPiApi (C19)", () => {
  it("exposes exactly the PiApi contract: no ipcRenderer, no Node, no keys (NFR-5.2)", () => {
    const api = createPiApi(new FakeIpcRenderer(), false);
    expect(Object.keys(api).sort()).toEqual(
      ["addActualResult", "act", "endSession", "getSnapshot", "hooks", "onCardAdded", "onCardUpdated", "onFeedReset", "onSetup", "onStatus", "respond", "settings", "setup", "window"].sort(),
    );
    expect(Object.keys(api.setup).sort()).toEqual(["chooseRepo", "runAll", "runStep"]);
    expect(Object.keys(api.hooks).sort()).toEqual(["install", "preview", "remove"]);
    expect(Object.keys(api.settings).sort()).toEqual(["get", "setDebug"]);
    expect(Object.keys(api.window).sort()).toEqual(["control", "drawsOwnControls"]);
  });

  it("sends every request on its own channel with a payload main's IpcRequest schema accepts", async () => {
    const ipc = new FakeIpcRenderer();
    const api: PiApi = createPiApi(ipc, true);
    await api.getSnapshot();
    await api.respond("c1", { choice: 1 });
    await api.act("c1", "skip");
    await api.addActualResult("c1", { text: "3" });
    await api.endSession();
    await api.setup.runAll();
    await api.setup.runStep("hooks");
    await api.setup.chooseRepo();
    await api.hooks.preview();
    await api.hooks.install();
    await api.hooks.remove();
    await api.settings.get();
    await api.settings.setDebug(true);
    await api.window.control("minimize");
    expect(ipc.invoked.map((i) => i.channel)).toEqual([
      "feed:getSnapshot", "card:respond", "card:act", "card:addActualResult", "session:end", "setup:runAll", "setup:runStep",
      "setup:chooseRepo", "hooks:preview", "hooks:install", "hooks:remove", "settings:get", "settings:setDebug", "window:control",
    ]);
    for (const { channel, payload } of ipc.invoked) {
      expect(check(IpcRequest, payload).ok, channel).toBe(true);
      expect((payload as { channel: string }).channel).toBe(channel);
    }
  });

  it("property: any response the window sends reaches main unchanged inside a valid request", async () => {
    await fc.assert(
      fc.asyncProperty(fc.jsonValue(), async (response) => {
        const ipc = new FakeIpcRenderer();
        await createPiApi(ipc, false).respond("card-9", response);
        expect(ipc.invoked[0]?.payload).toEqual({ channel: "card:respond", cardId: "card-9", response });
        expect(check(IpcRequest, ipc.invoked[0]?.payload).ok).toBe(true);
      }),
    );
  });

  it("hands subscribers only the pushed value, never Electron's event object, and unsubscribes", () => {
    const ipc = new FakeIpcRenderer();
    const api = createPiApi(ipc, false);
    const seen: unknown[] = [];
    const off = api.onCardAdded((c) => seen.push(c));
    api.onStatus((s) => seen.push(s));
    api.onCardUpdated((p) => seen.push(p));
    api.onSetup((r) => seen.push(r));
    ipc.emit("card:added", { channel: "card:added", card });
    ipc.emit("status:changed", { channel: "status:changed", status: "S" });
    ipc.emit("card:updated", { channel: "card:updated", patch: "P" });
    ipc.emit("setup:changed", { channel: "setup:changed", results: ["R"] });
    api.onFeedReset(() => seen.push("reset"));
    ipc.emit("feed:reset", { channel: "feed:reset" });
    off();
    ipc.emit("card:added", { channel: "card:added", card });
    expect(seen).toEqual([card, "S", "P", ["R"], "reset"]);
  });

  it("says whether the window draws its own buttons", () => {
    expect(createPiApi(new FakeIpcRenderer(), true).window.drawsOwnControls).toBe(true);
    expect(createPiApi(new FakeIpcRenderer(), false).window.drawsOwnControls).toBe(false);
  });
});
