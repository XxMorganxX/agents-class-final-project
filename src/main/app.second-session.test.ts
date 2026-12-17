/** `/pi:start` run more than once in one launch (U2 BND-3 to BND-6). */
import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns, RecordingFeedSink } from "../../test/fakes";
import { CONFIG } from "../shared/config";
import { createApp } from "./app";

const A = "/work/chat-app";
const B = "/work/other-app";
const PAIRING = "/home/student/.pi-sidecar/runtime.json";
const card = (concept: string) => ({
  toolCalls: [{ name: "show_component", params: { type: "prediction", concept, fields: { phase: "before", situation: `What does add(1, 2) return? (${concept})`, options: ["3", "12"], codeRef: { filePath: "add.js", startLine: 1, endLine: 1 } } } }],
});

async function setup() {
  const fs = new InMemoryFileSystem();
  for (const dir of [A, B]) await fs.mkdir(dir);
  await fs.writeFile(`${A}/add.js`, "function add(a,b){return a+b}\n");
  await fs.writeFile(`${B}/add.js`, "const add = (x, y) => x + y;\n");
  const feed = new RecordingFeedSink();
  const app = createApp({
    fs, feed, spawn: new RecordedSpawns().spawn, clock: new FakeClock(), builder: new FakeBuilderBridge(),
    model: new FakeTutorModel({ agent: [card("event-handlers"), card("broadcast"), card("event-handlers"), card("broadcast")] }),
    appDataDir: "/appdata/Pi", settingsPath: "/home/student/.claude/settings.json", pairingFilePath: PAIRING, hookServerPort: 0,
    bindEnv: { [CONFIG.plugin.bindSessionEnvVar]: "session-a", [CONFIG.plugin.bindRepoEnvVar]: A },
    config: { ...structuredClone(CONFIG), cadence: { ...CONFIG.cadence, secondRunAfterStop: false } },
  });
  const started = await app.start();
  if (!started.ok) throw new Error(JSON.stringify(started.error));
  const runtime = JSON.parse(await fs.readText(PAIRING)) as { port: number; token: string };
  const turn = async (session_id: string, cwd: string) => {
    await app.core.hookIntake.accept({ hook_event_name: "UserPromptSubmit", session_id, cwd, prompt: "add it" });
    const stop = await app.core.hookIntake.accept({ hook_event_name: "Stop", session_id, cwd, transcript_path: "/none.jsonl", last_assistant_message: `Done ${session_id}` });
    expect(stop.kind).toBe("event");
    await app.orchestrator.idle();
  };
  // What the /pi:start launcher does when the app is already open (plugin/bin/pi-launch.mjs).
  const piStart = async (sessionId: string, repoRoot: string) =>
    (await fetch(`http://127.0.0.1:${runtime.port}${CONFIG.plugin.bindPath}`, { method: "POST", headers: { "content-type": "application/json", [CONFIG.hookServer.tokenHeader]: runtime.token }, body: JSON.stringify({ sessionId, repoRoot }) })).status;
  const end = async (session_id: string, reason: string) => {
    await app.core.hookIntake.accept({ hook_event_name: "SessionEnd", session_id, cwd: A, reason });
    await app.orchestrator.idle();
  };
  return { app, feed, turn, piStart, end };
}

describe("a second /pi:start in one launch", () => {
  it("after the first Claude Code session ended, starts a fresh session that teaches (BND-4)", async () => {
    const { app, feed, turn, piStart, end } = await setup();
    await turn("session-a", A);
    const old = app.orchestrator;
    const oldId = feed.cards()[0]?.cardId;
    await end("session-a", "prompt_input_exit");
    expect(app.orchestrator.ended).toBe(true);

    expect(await piStart("session-b", A)).toBe(200); // the launcher prints "now following this session"
    expect(feed.calls.map((call) => call.kind)).toContain("reset");
    expect(app.orchestrator.snapshot().cards).toEqual([]);
    expect(app.orchestrator.snapshot().status.sessionEnded).toBe(false);
    expect(app.core.session.record.events()).toEqual([]);

    const before = feed.calls.length;
    old.dispose();
    await old.endSession();
    expect(feed.calls).toHaveLength(before); // the old session writes nothing more

    await turn("session-b", A);
    await app.stop();
    expect(feed.cards()).toHaveLength(1);
    expect(feed.cards()[0]?.cardId).not.toBe(oldId);
  });

  it("after End session was pressed, starts a fresh session too (BND-4)", async () => {
    const { app, feed, turn, piStart } = await setup();
    await turn("session-a", A);
    await app.orchestrator.endSession();
    await app.orchestrator.idle();
    expect(await piStart("session-a", A)).toBe(200);
    await turn("session-a", A);
    await app.stop();
    expect(feed.cards().map((card) => card.type)).toEqual(["prediction"]);
  });

  it("keeps counting toward the same limits (BND-5)", async () => {
    const { app, turn, piStart, end } = await setup();
    await turn("session-a", A);
    const reserved = app.core.ledger.tryReserve("haikuUsd", 0.2);
    if (!reserved.ok) throw new Error("no budget");
    app.core.ledger.settle(reserved.value, 0.2);
    const used = app.core.ledger.snapshot().used.haikuUsd;
    await end("session-a", "other");
    expect(await piStart("session-b", A)).toBe(200);
    const status = app.orchestrator.snapshot().status;
    await app.stop();
    expect(status.budget.haikuUsd.used).toBe(used);
  });

  it("/clear doesn't end Pi's session: the next /pi:start goes on with the same cards (BND-6)", async () => {
    const { app, feed, turn, piStart, end } = await setup();
    await turn("session-a", A);
    await end("session-a", "clear");
    expect(app.orchestrator.ended).toBe(false);
    expect(await piStart("session-b", A)).toBe(200);
    await turn("session-b", A);
    await app.stop();
    expect(feed.calls.map((call) => call.kind)).not.toContain("reset");
    expect(feed.cards()).toHaveLength(2);
  });

  it("before the first session ends, goes on with the same cards (BND-3)", async () => {
    const { app, feed, turn, piStart } = await setup();
    await turn("session-a", A);
    expect(await piStart("session-b", A)).toBe(200);
    await turn("session-b", A);
    const count = feed.cards().length;
    await app.stop();
    expect(count).toBe(2);
  });

  it("doesn't mark the earlier project's cards as changed after moving to another folder (BND-3)", async () => {
    const { app, feed, turn, piStart } = await setup();
    await turn("session-a", A);
    const id = feed.cards()[0]!.cardId;
    expect(feed.card(id)?.codeChanged).toBe(false);
    expect(await piStart("session-b", B)).toBe(200);
    await turn("session-b", B);
    const changed = feed.card(id)?.codeChanged;
    await app.stop();
    expect(changed).toBe(false); // nobody edited /work/chat-app/add.js
  });
});
