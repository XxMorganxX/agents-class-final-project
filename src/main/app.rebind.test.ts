/** What happens to work in progress when `/pi:start` moves Pi (found by a second reviewer, 2026-12-17). */
import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns, RecordingFeedSink } from "../../test/fakes";
import { CONFIG } from "../shared/config";
import { createApp } from "./app";
const A = "/work/chat-app", B = "/work/other-app", PAIRING = "/home/student/.pi-sidecar/runtime.json";
const mc = { toolCalls: [{ name: "show_component", params: { type: "multiple-choice", concept: "event-handlers", fields: { question: "Which value comes back from add(1, 2)?", options: ["3", "12", "nothing", "an error"], correctIndex: 0, explanation: "It adds a and b.", needsBuilderVerification: true, codeRef: { filePath: "add.js", startLine: 1, endLine: 1 } } } }] };
const pred = (c: string) => ({ toolCalls: [{ name: "show_component", params: { type: "prediction", concept: c, fields: { phase: "before", situation: `What does add(1, 2) return? (${c})`, options: ["3", "12"], codeRef: { filePath: "add.js", startLine: 1, endLine: 1 } } } }] });
const nothing = { toolCalls: [] };
function gate() { let open!: () => void; const p = new Promise<void>((r) => (open = r)); return { p, open }; }
const tick = async (n = 40) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
async function setup(agent: unknown[], opts: { slowBuilder?: boolean } = {}) {
  const fs = new InMemoryFileSystem();
  for (const d of [A, B]) await fs.mkdir(d);
  await fs.writeFile(`${A}/add.js`, "function add(a,b){return a+b}\n");
  await fs.writeFile(`${B}/add.js`, "const add = (x, y) => x + y;\n");
  const feed = new RecordingFeedSink(), model = new FakeTutorModel({ agent: agent as never }), g = gate(), started = gate();
  const inner = new FakeBuilderBridge({ verdicts: () => ({ verdict: "agrees" }) });
  const builder = { calls: inner.calls, getReceipt: (id: string) => inner.getReceipt(id), isAvailable: () => inner.isAvailable(),
    checkAnswerKey: async (r: never, s: AbortSignal) => { started.open(); if (opts.slowBuilder) await g.p; return inner.checkAnswerKey(r, s); } };
  const app = createApp({ fs, feed, spawn: new RecordedSpawns().spawn, clock: new FakeClock(), builder: builder as never, model, appDataDir: "/appdata/Pi",
    settingsPath: "/home/student/.claude/settings.json", pairingFilePath: PAIRING, hookServerPort: 0,
    bindEnv: { [CONFIG.plugin.bindSessionEnvVar]: "session-a", [CONFIG.plugin.bindRepoEnvVar]: A }, config: { ...structuredClone(CONFIG), cadence: { ...CONFIG.cadence, secondRunAfterStop: false } } });
  const s = await app.start(); if (!s.ok) throw new Error(JSON.stringify(s.error));
  const rt = JSON.parse(await fs.readText(PAIRING)) as { port: number; token: string };
  const stop = (id: string, cwd: string, t = "/none.jsonl") => app.core.hookIntake.accept({ hook_event_name: "Stop", session_id: id, cwd, transcript_path: t, last_assistant_message: `Done ${id}` });
  const bind = async (sessionId: string, repoRoot: string) => (await fetch(`http://127.0.0.1:${rt.port}${CONFIG.plugin.bindPath}`, { method: "POST", headers: { "content-type": "application/json", [CONFIG.hookServer.tokenHeader]: rt.token }, body: JSON.stringify({ sessionId, repoRoot }) })).status;
  // The concept was diagnosed already, so a multiple-choice card is allowed.
  const at = "2026-11-29T11:00:00.000Z", cardId = "seed";
  if (opts.slowBuilder) {
    app.core.session.record.append({ kind: "question-asked", cardId, concept: "event-handlers", type: "prediction", question: "q", questionKey: "q", phase: "before", at });
    app.core.session.record.append({ kind: "answered", cardId, at });
    app.core.session.record.append({ kind: "graded", cardId, grade: { kind: "prediction", outcome: "right", explanation: "" } as never, at });
  }
  return { app, fs, feed, model, g, started, stop, bind };
}
describe("moving to another session while work is going on (U2 BND-3 to BND-8)", () => {
  it("a slow check, no move: card is unchanged", async () => {
    const x = await setup([mc], { slowBuilder: true });
    await x.stop("session-a", A); await x.started.p; x.g.open(); await x.app.orchestrator.idle();
    const c = x.feed.cards(); await x.app.stop();
    expect(c.map((k) => k.codeChanged)).toEqual([false]);
  });
  it("a card being checked while /pi:start moves to another folder isn't marked changed", async () => {
    const x = await setup([mc], { slowBuilder: true });
    await x.stop("session-a", A); await x.started.p;
    expect(await x.bind("session-b", B)).toBe(200);
    x.g.open(); await x.app.orchestrator.idle();
    const c = x.feed.cards(); await x.app.stop();
    expect(c.map((k) => k.codeChanged)).toEqual([false]);
  });
  it("a queued run from folder A doesn't snapshot folder B's code", async () => {
    const g = gate();
    const x = await setup([async () => { await g.p; return nothing; }, pred("broadcast")]);
    await x.stop("session-a", A); await tick(); await x.stop("session-a", A); await tick();
    expect(await x.bind("session-b", B)).toBe(200);
    g.open(); await x.app.orchestrator.idle();
    const c = x.feed.cards(); await x.app.stop();
    expect(c.map((k) => k.snapshot?.snippet)).not.toContain("const add = (x, y) => x + y;");
  });
  it("ended while busy, then fresh: the old card never lands", async () => {
    const x = await setup([mc, pred("broadcast")], { slowBuilder: true });
    await x.stop("session-a", A); await x.started.p;
    void x.app.orchestrator.endSession();
    expect(await x.bind("session-b", B)).toBe(200);
    expect(await x.bind("session-b", B)).toBe(200);
    x.g.open(); await tick(); await x.app.orchestrator.idle();
    const n = x.feed.cards().length; await x.stop("session-b", B); await x.app.orchestrator.idle();
    const c = x.feed.cards(); await x.app.stop();
    expect(n).toBe(0); expect(c.map((k) => [k.type, k.codeChanged])).toEqual([["prediction", false]]);
  });
  it("an old Stop still reading its transcript doesn't teach in the fresh session", async () => {
    const x = await setup([pred("broadcast")]);
    await x.fs.writeFile("/t.jsonl", "{}\n");
    const g = gate(), read = x.fs.readText.bind(x.fs), reading = gate();
    x.fs.readText = async (p: string) => { if (p === "/t.jsonl") { reading.open(); await g.p; } return read(p); };
    const s = x.stop("session-a", A, "/t.jsonl"); await reading.p;
    await x.app.orchestrator.endSession();
    expect(await x.bind("session-b", B)).toBe(200);
    g.open(); await s; await x.app.orchestrator.idle();
    const c = x.feed.cards(); await x.app.stop();
    expect(c).toEqual([]);
  });
  it("two quick binds to different folders after the end agree on session and folder", async () => {
    const x = await setup([pred("broadcast")]);
    await x.app.orchestrator.endSession();
    await Promise.all([x.bind("session-b", B), x.bind("session-c", A)]);
    const root = x.app.core.tutor.repoRoot(); const resets = x.feed.calls.filter((c) => c.kind === "reset").length;
    const b = await x.stop("session-b", root!), c = await x.stop("session-c", root!);
    await x.app.orchestrator.idle(); await x.app.stop();
    expect(resets).toBe(1);
    expect(root === B ? b.kind : c.kind).toBe("event");
  });
  it("a cap reached before the rebind shows in the fresh session and starts no run", async () => {
    const x = await setup([]);
    const r = x.app.core.ledger.tryReserve("haikuUsd", CONFIG.caps.haikuUsd); if (r.ok) x.app.core.ledger.settle(r.value, CONFIG.caps.haikuUsd);
    await x.app.orchestrator.endSession(); await x.bind("session-b", B);
    await x.stop("session-b", B); await x.app.orchestrator.idle();
    const st = x.app.orchestrator.snapshot().status; const n = x.model.requests.length;
    await x.app.orchestrator.endSession(); const c = x.feed.cards(); await x.app.stop();
    expect(st.capsReached).toContain("haikuUsd"); expect(n).toBe(0); expect(c.map((k) => k.type)).toEqual(["session-summary"]);
  });
  it("a run that hadn't proposed its card when /pi:start moved to another folder shows nothing", async () => {
    const g = gate();
    const x = await setup([async () => { await g.p; return pred("broadcast"); }]);
    await x.stop("session-a", A); await tick();
    expect(await x.bind("session-b", B)).toBe(200);
    g.open(); await x.app.orchestrator.idle();
    const c = x.feed.cards(); await x.app.core.log.flush();
    const log = await x.fs.readText(x.app.core.log.filePath); await x.app.stop();
    expect(c).toEqual([]);
    expect(log).toContain('"reason":"project-changed"');
  });
});
