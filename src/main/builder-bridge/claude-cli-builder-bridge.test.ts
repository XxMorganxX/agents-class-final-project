import { describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem, RecordedSpawns } from "../../../test/fakes";
import { CONFIG, type PiConfig } from "../../shared/config";
import { BudgetLedger } from "../budget/budget-ledger";
import { EventLog } from "../event-log/event-log";
import type { SpawnFn, SpawnResult } from "../ports";
import { hashAnswerKey } from "./answer-key";
import { builderEnvironment, ClaudeCliBuilderBridge } from "./claude-cli-builder-bridge";

const REQUEST = { question: "What does broadcast skip?\nA. Nobody\nB. The sender", key: "B. The sender", filePaths: ["src/hub.js"] };

/** What `claude -p --output-format json` prints on success. */
function cliReply(result: string, extra: Record<string, unknown> = {}): SpawnResult {
  return { kind: "exited", exitCode: 0, stdout: JSON.stringify({ type: "result", subtype: "success", is_error: false, result, ...extra }), stderr: "" };
}

function setup(options: { config?: PiConfig; env?: Record<string, string>; spawn?: SpawnFn; recorded?: RecordedSpawns } = {}) {
  const config = options.config ?? (CONFIG as PiConfig);
  const recorded = options.recorded ?? new RecordedSpawns(cliReply('{"verdict":"agrees","builderAnswer":"It skips the sender."}'));
  const fs = new InMemoryFileSystem();
  const clock = new FakeClock();
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock, config });
  const budget = new BudgetLedger(config.caps);
  const bridge = new ClaudeCliBuilderBridge({
    repoRoot: "/home/student/chat-app",
    spawn: options.spawn ?? recorded.spawn,
    budget,
    config,
    log,
    clock,
    env: options.env ?? { PATH: "/usr/bin", HOME: "/home/student" },
  });
  const events = async () => {
    await log.flush();
    return (await fs.readText("/appdata/events.jsonl").catch(() => "")).trim().split("\n").filter(Boolean);
  };
  return { bridge, recorded, budget, events, clock };
}

const signal = () => new AbortController().signal;

describe("ClaudeCliBuilderBridge", () => {
  it("runs claude -p read-only, as an argument array, in the repo (US-09, NFR-5.5, NFR-5.7)", async () => {
    const { bridge, recorded } = setup();
    await bridge.checkAnswerKey(REQUEST, signal());
    expect(recorded.calls).toHaveLength(1);
    const call = recorded.calls[0];
    expect(call?.command).toBe("claude");
    expect(call?.args.slice(0, 8)).toEqual(["-p", expect.any(String), "--allowedTools", "Read,Grep,Glob", "--permission-mode", "dontAsk", "--output-format", "json"]);
    expect(call?.args.slice(8, 9)).toEqual(["--settings"]);
    expect(call?.options.cwd).toBe("/home/student/chat-app");
    expect(call?.options.timeoutMs).toBe(CONFIG.timeouts.builderCallMs);
    expect(call?.options).not.toHaveProperty("shell");
  });

  it("names only the files the question needs, plus the question and the key", async () => {
    const { bridge, recorded } = setup();
    await bridge.checkAnswerKey(REQUEST, signal());
    const prompt = recorded.calls[0]?.args[1] ?? "";
    expect(prompt).toContain("src/hub.js");
    expect(prompt).toContain(REQUEST.question);
    expect(prompt).toContain(REQUEST.key);
  });

  it("passes the question as one argument, so shell characters in it stay text", async () => {
    const { bridge, recorded } = setup();
    await bridge.checkAnswerKey({ ...REQUEST, question: "What does `rm -rf ~; echo $HOME` print?" }, signal());
    expect(recorded.calls[0]?.args[1]).toContain("`rm -rf ~; echo $HOME`");
  });

  it("never gives claude -p Pi's API key, so the Builder uses the student's own login", async () => {
    const env = builderEnvironment({ PATH: "/usr/bin", ANTHROPIC_API_KEY: "sk-pi", HOME: "/h", EMPTY: undefined }, CONFIG);
    expect(env).toEqual({ PATH: "/usr/bin", HOME: "/h" });
    const { bridge, recorded } = setup({ env });
    await bridge.checkAnswerKey(REQUEST, signal());
    expect(recorded.calls[0]?.options.env).toEqual({ PATH: "/usr/bin", HOME: "/h" });
  });

  it("returns a receipt the pipeline can match by hash when the Builder agrees", async () => {
    const { bridge, clock } = setup();
    const result = await bridge.checkAnswerKey(REQUEST, signal());
    expect(result).toEqual({
      ok: true,
      value: { receiptId: expect.any(String), verdict: "agrees", answerKeyHash: hashAnswerKey(REQUEST), builderAnswer: "It skips the sender.", at: clock.nowIso() },
    });
    if (result.ok) expect(bridge.getReceipt(result.value.receiptId)).toEqual(result.value);
  });

  it("returns a disagreeing receipt when the Builder disagrees", async () => {
    const recorded = new RecordedSpawns(cliReply('```json\n{"verdict": "disagrees", "builderAnswer": "It sends to everyone."}\n```'));
    const { bridge } = setup({ recorded });
    const result = await bridge.checkAnswerKey(REQUEST, signal());
    expect(result.ok && result.value.verdict).toBe("disagrees");
  });

  it("reads a disagreement that comes after quoted code (PIP-6)", async () => {
    const reply = 'The loop is:\n```js\nfor (const s of sockets) { s.send(message); }\n```\n```json\n{"verdict": "disagrees", "builderAnswer": "It skips the sender."}\n```';
    const { bridge } = setup({ recorded: new RecordedSpawns(cliReply(reply)) });
    expect(await bridge.checkAnswerKey(REQUEST, signal())).toMatchObject({ ok: true, value: { verdict: "disagrees" } });
  });

  it.each([
    ["a first thought in a fence, then the final verdict", (a: string, d: string) => `\`\`\`json\n${a}\n\`\`\`\nWait, the file says otherwise. Final:\n${d}`],
    ["the verdict, then a note quoting the other one", (a: string, d: string) => `${d}\n\nHad the code used +, I would have replied ${a}.`],
  ])("confirms nothing when the reply holds verdicts that differ: %s (PIP-6)", async (_name, reply) => {
    const { bridge } = setup({ recorded: new RecordedSpawns(cliReply(reply('{"verdict":"agrees","builderAnswer":"3"}', '{"verdict":"disagrees","builderAnswer":"12"}'))) });
    expect(await bridge.checkAnswerKey(REQUEST, signal())).toEqual({ ok: false, error: "conflicting" });
  });

  it("accepts a verdict said twice", async () => {
    const agrees = '{"verdict":"agrees","builderAnswer":"3"}';
    const { bridge } = setup({ recorded: new RecordedSpawns(cliReply(`${agrees}\nTo be clear: ${agrees}`)) });
    expect(await bridge.checkAnswerKey(REQUEST, signal())).toMatchObject({ ok: true, value: { verdict: "agrees" } });
  });

  it("counts each call toward the Builder-call cap (US-24, US-27)", async () => {
    const { bridge, budget } = setup();
    await bridge.checkAnswerKey(REQUEST, signal());
    await bridge.checkAnswerKey(REQUEST, signal());
    expect(budget.snapshot().used.builderCalls).toBe(2);
  });

  it("returns cap-reached without running anything once the cap is used up", async () => {
    const config = structuredClone(CONFIG) as PiConfig;
    config.caps.builderCalls = 1;
    const { bridge, recorded } = setup({ config });
    await bridge.checkAnswerKey(REQUEST, signal());
    expect(await bridge.checkAnswerKey(REQUEST, signal())).toEqual({ ok: false, error: "cap-reached" });
    expect(recorded.calls).toHaveLength(1);
  });

  it("returns cli-missing when claude isn't installed, and gives the call back", async () => {
    const { bridge, budget } = setup({ recorded: new RecordedSpawns({ kind: "not-found" }) });
    expect(await bridge.checkAnswerKey(REQUEST, signal())).toEqual({ ok: false, error: "cli-missing" });
    expect(budget.snapshot().used.builderCalls).toBe(0);
  });

  it("returns timeout when the call takes too long, and still counts it", async () => {
    const { bridge, budget } = setup({ recorded: new RecordedSpawns({ kind: "timeout", stdout: "", stderr: "" }) });
    expect(await bridge.checkAnswerKey(REQUEST, signal())).toEqual({ ok: false, error: "timeout" });
    expect(budget.snapshot().used.builderCalls).toBe(1);
  });

  it("returns not-logged-in when Claude Code says so", async () => {
    const reply: SpawnResult = { kind: "exited", exitCode: 1, stdout: JSON.stringify({ type: "result", is_error: true, result: "Invalid API key · Please run /login" }), stderr: "" };
    const { bridge } = setup({ recorded: new RecordedSpawns(reply) });
    expect(await bridge.checkAnswerKey(REQUEST, signal())).toEqual({ ok: false, error: "not-logged-in" });
  });

  it("returns failed for output it can't read, and for a reply that isn't a verdict", async () => {
    for (const reply of [
      { kind: "exited", exitCode: 0, stdout: "not json", stderr: "" } as SpawnResult,
      cliReply("I think it's fine."),
      cliReply('{"verdict":"maybe","builderAnswer":"?"}'),
      { kind: "exited", exitCode: 2, stdout: "", stderr: "crash" } as SpawnResult,
      { kind: "killed", signal: "SIGKILL", stdout: "", stderr: "" } as SpawnResult,
    ]) {
      const { bridge } = setup({ recorded: new RecordedSpawns(reply) });
      expect(await bridge.checkAnswerKey(REQUEST, signal())).toEqual({ ok: false, error: "failed" });
    }
  });

  it("never throws, even when the spawn function does (NFR-3.2)", async () => {
    const spawn: SpawnFn = async () => {
      throw new Error("boom");
    };
    const { bridge } = setup({ spawn });
    expect(await bridge.checkAnswerKey(REQUEST, signal())).toEqual({ ok: false, error: "failed" });
  });

  it("cuts a long Builder answer to the configured length", async () => {
    const long = "x".repeat(CONFIG.builder.maxAnswerChars + 50);
    const { bridge } = setup({ recorded: new RecordedSpawns(cliReply(JSON.stringify({ verdict: "agrees", builderAnswer: long }))) });
    const result = await bridge.checkAnswerKey(REQUEST, signal());
    expect(result.ok && result.value.builderAnswer.length).toBe(CONFIG.builder.maxAnswerChars);
  });

  it("logs each call as metadata only: outcome and time, never the question or the answer", async () => {
    const { bridge, events } = setup();
    await bridge.checkAnswerKey(REQUEST, signal());
    const lines = await events();
    expect(lines.some((l) => l.includes('"kind":"builder-call"') && l.includes('"outcome":"agrees"'))).toBe(true);
    expect(lines.join("\n")).not.toContain("broadcast");
    expect(lines.join("\n")).not.toContain("skips the sender");
  });

  it("is available when claude --version exits 0", async () => {
    const recorded = new RecordedSpawns({ kind: "exited", exitCode: 0, stdout: "2.1.332 (Claude Code)", stderr: "" });
    const { bridge } = setup({ recorded });
    expect(await bridge.isAvailable()).toBe(true);
    expect(recorded.calls[0]?.args).toEqual(["--version"]);
    const { bridge: missing } = setup({ recorded: new RecordedSpawns({ kind: "not-found" }) });
    expect(await missing.isAvailable()).toBe(false);
  });

  it("fails without running anything when no repo is chosen", async () => {
    const recorded = new RecordedSpawns();
    const fs = new InMemoryFileSystem();
    const clock = new FakeClock();
    const bridge = new ClaudeCliBuilderBridge({
      repoRoot: () => undefined,
      spawn: recorded.spawn,
      budget: new BudgetLedger(CONFIG.caps),
      log: new EventLog({ dir: "/appdata", debug: () => false, fs, clock }),
      clock,
      env: {},
    });
    expect(await bridge.checkAnswerKey(REQUEST, signal())).toEqual({ ok: false, error: "failed" });
    expect(recorded.calls).toEqual([]);
  });
});
