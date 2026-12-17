/** End session while a card is being prepared (END-2), and test runs of another session (BND-9). Found 2026-12-17. */
import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns, RecordingFeedSink, type FakeScript } from "../../test/fakes";
import { CONFIG, type PiConfig } from "../shared/config";
import { err } from "../shared/result";
import { createApp, type AppOverrides } from "./app";

const A = "/work/chat-app";
const B = "/work/other-app";
const codeRef = { filePath: "add.js", startLine: 1, endLine: 1 };
const one: PiConfig = { ...structuredClone(CONFIG), cadence: { ...CONFIG.cadence, secondRunAfterStop: false } } as PiConfig;
const prediction = (concept: string) => ({ toolCalls: [{ name: "show_component", params: { type: "prediction", concept, fields: { phase: "before", situation: `What happens? (${concept})`, options: ["3", "12"], codeRef } } }] });
const nothing = { toolCalls: [], finalText: "Nothing here." };

const L = (type: string, content: unknown, extra = {}) => JSON.stringify({ type, message: { role: type, content }, ...extra });
const testTurn = (prompt: string, output: string) => [
  L("user", prompt),
  L("assistant", [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "npm test" } }]),
  L("user", [{ type: "tool_result", tool_use_id: "t1", content: output }]),
  L("assistant", [{ type: "text", text: "All done." }]),
];

async function setup(script: FakeScript, over: Partial<AppOverrides> = {}) {
  const fs = new InMemoryFileSystem();
  for (const dir of [A, B]) {
    await fs.mkdir(dir);
    await fs.writeFile(`${dir}/add.js`, "function add(a,b){return a+b}\n");
  }
  const feed = new RecordingFeedSink();
  const clock = new FakeClock();
  const model = new FakeTutorModel(script);
  const app = createApp({
    fs, feed, spawn: new RecordedSpawns().spawn, clock, builder: new FakeBuilderBridge(), model,
    appDataDir: "/appdata/Pi", settingsPath: "/home/student/.claude/settings.json", pairingFilePath: "/home/student/.pi-sidecar/runtime.json", hookServerPort: 0,
    bindEnv: { [CONFIG.plugin.bindSessionEnvVar]: "session-a", [CONFIG.plugin.bindRepoEnvVar]: A },
    config: one, ...over,
  });
  const started = await app.start();
  if (!started.ok) throw new Error(JSON.stringify(started.error));
  const runtime = JSON.parse(await fs.readText("/home/student/.pi-sidecar/runtime.json")) as { port: number; token: string };
  const prompt = (session_id: string, cwd: string) => app.core.hookIntake.accept({ hook_event_name: "UserPromptSubmit", session_id, cwd, prompt: "go" });
  const stop = async (session_id: string, cwd: string, lines: string[], extra = {}) => {
    const transcript_path = `/t-${session_id}.jsonl`;
    await fs.writeFile(transcript_path, lines.join("\n"));
    return app.core.hookIntake.accept({ hook_event_name: "Stop", session_id, cwd, transcript_path, last_assistant_message: "Done.", ...extra });
  };
  const piStart = async (sessionId: string, repoRoot: string) => {
    const r = await fetch(`http://127.0.0.1:${runtime.port}${CONFIG.plugin.bindPath}`, { method: "POST", headers: { "content-type": "application/json", [CONFIG.hookServer.tokenHeader]: runtime.token }, body: JSON.stringify({ sessionId, repoRoot }) });
    expect(r.status).toBe(200);
  };
  const judged = () => model.requests.flatMap((r) => (r.method === "generateJson" ? [r.request.user] : []));
  const agentMessages = () => model.requests.flatMap((r) => (r.method === "runAgent" ? [r.request.message] : []));
  const log = async () => {
    await app.core.log.flush();
    return (await fs.readText(app.core.log.filePath)).trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  };
  return { app, fs, feed, clock, model, prompt, stop, piStart, judged, agentMessages, log };
}

describe("End session while a card is being prepared (END-2)", () => {
  it("shows the summary without waiting for a card it will throw away", async () => {
    let calls = 0;
    const clock = new FakeClock();
    const builder = new FakeBuilderBridge({ clock });
    // A `claude -p` check that answers after 40 s (its own limit is 45 s), or stops when aborted.
    builder.checkAnswerKey = async (request, signal) => {
      calls += 1;
      const done = await clock.sleep(40_000, signal);
      return done ? { ok: true, value: { receiptId: "r", verdict: "agrees", answerKeyHash: "h", builderAnswer: request.key, at: clock.nowIso() } } : err("timeout");
    };
    const mc = { toolCalls: [{ name: "show_component", params: { type: "multiple-choice", concept: "broadcast", fields: { question: "Which?", options: ["a", "b", "c", "d"], correctIndex: 0, explanation: "e", needsBuilderVerification: true, codeRef } } }] };
    const diagnosed = prediction("broadcast");
    const h = await setup({ agent: [diagnosed, mc, nothing, nothing] }, { clock, builder });
    await h.prompt("session-a", A);
    await h.stop("session-a", A, []);
    await clock.advance(0);
    await h.app.orchestrator.handleResponse(h.feed.cards()[0]!.cardId, { choice: 0 });
    await h.prompt("session-a", A);
    await h.stop("session-a", A, []);
    await clock.advance(1_000);
    expect(calls).toBe(1);
    const pressedAt = clock.now();
    void h.app.orchestrator.endSession();
    let waited = 0;
    while (!h.agentMessages()[2] && !h.feed.cards().some((c) => c.type === "session-summary") && waited < 70_000) { await clock.advance(1_000); waited = clock.now() - pressedAt; }
    await h.app.stop();
    expect(waited).toBeLessThan(5_000);
  });
});

describe("/pi:start switches sessions (BND-9)", () => {
  const right = { value: { outcome: "right" } };
  it("doesn't judge the new session's prediction with the old session's test run", async () => {
    const h = await setup({ agent: [nothing, prediction("broadcast")], json: [right] });
    await h.prompt("session-a", A);
    await h.stop("session-a", A, testTurn("go", "OLD SESSION TESTS 5 passed"));
    await h.app.orchestrator.idle();
    // The order recorded from real Claude Code (tasks/spike-slash-pi.md): prompt, /bind, Stop.
    expect(await h.prompt("session-b", B)).toMatchObject({ kind: "ignored", reason: "other-session" });
    await h.piStart("session-b", B);
    await h.stop("session-b", B, [L("user", "/pi:start"), L("assistant", [{ type: "text", text: "Following." }])]);
    await h.app.orchestrator.idle();
    const card = h.feed.cards()[0]!;
    await h.app.orchestrator.handleResponse(card.cardId, { choice: 0 });
    await h.app.orchestrator.idle();
    await h.app.stop();
    expect(h.judged().join("\n")).not.toContain("OLD SESSION TESTS");
  });

  it("after a prompt in the new session, the old test run is gone", async () => {
    const h = await setup({ agent: [nothing, nothing, prediction("broadcast")], json: [right] });
    await h.prompt("session-a", A);
    await h.stop("session-a", A, testTurn("go", "OLD SESSION TESTS 5 passed"));
    await h.app.orchestrator.idle();
    await h.piStart("session-b", B);
    await h.stop("session-b", B, []);
    await h.app.orchestrator.idle();
    await h.prompt("session-b", B);
    await h.stop("session-b", B, []);
    await h.app.orchestrator.idle();
    await h.app.orchestrator.handleResponse(h.feed.cards()[0]!.cardId, { choice: 0 });
    await h.app.orchestrator.idle();
    await h.app.stop();
    expect(h.judged()).toEqual([]);
  });

  it("the other way round: the new project's test run doesn't judge the old project's prediction", async () => {
    const h = await setup({ agent: [prediction("broadcast"), nothing, nothing], json: [right] });
    await h.prompt("session-a", A);
    await h.stop("session-a", A, []);
    await h.app.orchestrator.idle();
    const card = h.feed.cards()[0]!;
    await h.app.orchestrator.handleResponse(card.cardId, { choice: 0 });
    await h.piStart("session-b", B);
    await h.prompt("session-b", B);
    await h.stop("session-b", B, testTurn("go", "NEW PROJECT TESTS 9 passed"));
    await h.app.orchestrator.idle();
    await h.app.stop();
    expect(h.judged().join("\n")).not.toContain("NEW PROJECT TESTS");
  });
  it("the same session bound after Pi opened keeps its own test run", async () => {
    const h = await setup({ agent: [prediction("broadcast"), nothing], json: [right] }, { bindEnv: {}, repoRoot: A });
    await h.prompt("session-a", A);
    await h.stop("session-a", A, []);
    await h.app.orchestrator.idle();
    await h.app.orchestrator.handleResponse(h.feed.cards()[0]!.cardId, { choice: 0 });
    await h.piStart("session-a", A);
    await h.prompt("session-a", A);
    await h.stop("session-a", A, testTurn("go", "TESTS 5 passed"));
    await h.app.orchestrator.idle();
    await h.app.stop();
    expect(h.judged().join("\n")).toContain("TESTS 5 passed");
  });
});
