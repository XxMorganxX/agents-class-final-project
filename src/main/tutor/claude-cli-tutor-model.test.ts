import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import { FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns } from "../../../test/fakes";
import { CONFIG, type PiConfig } from "../../shared/config";
import { EventLog } from "../event-log/event-log";
import type { SpawnResult } from "../ports";
import { ClaudeCliTutorModel, isClaudeCliJsonMode } from "./claude-cli-tutor-model";

const Grade = Type.Object({ verdict: Type.Union([Type.Literal("right"), Type.Literal("wrong")]) });
const REQUEST = { system: "You grade answers. Reply with JSON only.", user: "Student said: a Set of two sockets.", maxTokens: 400 };

/** What `claude -p --output-format json` prints. */
function cliReply(result: string, extra: Record<string, unknown> = {}): SpawnResult {
  return {
    kind: "exited",
    exitCode: 0,
    stdout: JSON.stringify({ type: "result", subtype: "success", is_error: false, result, total_cost_usd: 0.0003, usage: { input_tokens: 2, cache_read_input_tokens: 700, cache_creation_input_tokens: 30, output_tokens: 40 }, ...extra }),
    stderr: "",
  };
}

function setup(options: { recorded?: RecordedSpawns; agentModel?: FakeTutorModel } = {}) {
  const config = CONFIG as PiConfig;
  const recorded = options.recorded ?? new RecordedSpawns(cliReply('{"verdict":"right"}'));
  const fs = new InMemoryFileSystem();
  const clock = new FakeClock();
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock, config });
  const agentModel = options.agentModel ?? new FakeTutorModel({});
  const model = new ClaudeCliTutorModel({
    spawn: recorded.spawn,
    cwd: "/appdata",
    env: { PATH: "/usr/bin", HOME: "/home/student" },
    agentModel,
    retry: { maxRetries: 2, backoffMs: [0, 0] },
    log,
    clock,
    config,
  });
  const events = async () => {
    await log.flush();
    return (await fs.readText("/appdata/events.jsonl").catch(() => "")).trim().split("\n").filter(Boolean);
  };
  return { model, recorded, agentModel, events, clock };
}

const signal = () => new AbortController().signal;

describe("isClaudeCliJsonMode", () => {
  it("is on only when the flag equals 1", () => {
    expect(isClaudeCliJsonMode({ PI_JSON_VIA_CLAUDE_CLI: "1" })).toBe(true);
    expect(isClaudeCliJsonMode({ PI_JSON_VIA_CLAUDE_CLI: "true" })).toBe(false);
    expect(isClaudeCliJsonMode({})).toBe(false);
  });
});

describe("ClaudeCliTutorModel.generateJson", () => {
  it("runs claude -p isolated from the student's settings, hooks, tools and MCP servers, outside the repo", async () => {
    const { model, recorded } = setup();
    await model.generateJson(Grade, REQUEST, signal());
    const call = recorded.calls[0];
    expect(call?.command).toBe("claude");
    expect(call?.args).toEqual([
      "-p",
      REQUEST.user,
      "--model",
      "claude-haiku-5-5",
      "--system-prompt",
      REQUEST.system,
      "--settings",
      JSON.stringify({ disableAllHooks: true }),
      "--tools",
      "",
      "--setting-sources",
      "",
      "--strict-mcp-config",
      // PRV-1: the prompt holds the student's answer, so Claude Code must not keep the session.
      "--no-session-persistence",
      "--output-format",
      "json",
    ]);
    expect(call?.options.cwd).toBe("/appdata");
    expect(call?.options.env).toEqual({ PATH: "/usr/bin", HOME: "/home/student" });
    expect(call?.options.timeoutMs).toBe(CONFIG.claudeCliTutor.callTimeoutMs);
  });

  it("returns the schema-checked value with tokens counted and no dollars charged to the Haiku cap", async () => {
    const { model } = setup();
    const result = await model.generateJson(Grade, REQUEST, signal());
    expect(result).toEqual({ ok: true, value: { value: { verdict: "right" }, usage: { inputTokens: 732, outputTokens: 40, usd: 0 } } });
  });

  it("reads JSON wrapped in a code fence", async () => {
    const { model } = setup({ recorded: new RecordedSpawns(cliReply('Here:\n```json\n{"verdict":"wrong"}\n```')) });
    const result = await model.generateJson(Grade, REQUEST, signal());
    expect(result.ok && result.value.value).toEqual({ verdict: "wrong" });
  });

  it("reports a reply that fails the schema as bad-output, without retrying", async () => {
    const { model, recorded } = setup({ recorded: new RecordedSpawns(cliReply('{"verdict":"maybe"}')) });
    const result = await model.generateJson(Grade, REQUEST, signal());
    expect(result.ok ? undefined : result.error.kind).toBe("bad-output");
    expect(recorded.calls).toHaveLength(1);
  });

  it("says when Claude Code is not installed", async () => {
    const { model } = setup({ recorded: new RecordedSpawns({ kind: "not-found" }) });
    const result = await model.generateJson(Grade, REQUEST, signal());
    expect(result.ok ? undefined : result.error).toMatchObject({ kind: "server", retriable: false, message: expect.stringMatching(/not installed/i) });
  });

  it("says when Claude Code is not logged in", async () => {
    const reply: SpawnResult = { kind: "exited", exitCode: 1, stdout: JSON.stringify({ is_error: true, result: "Not logged in · Please run /login" }), stderr: "" };
    const { model } = setup({ recorded: new RecordedSpawns(reply) });
    const result = await model.generateJson(Grade, REQUEST, signal());
    expect(result.ok ? undefined : result.error).toMatchObject({ kind: "server", retriable: false, message: expect.stringMatching(/logged in/i) });
  });

  it("retries a usage-limit reply, then succeeds", async () => {
    const limited: SpawnResult = { kind: "exited", exitCode: 1, stdout: JSON.stringify({ is_error: true, result: "API Error: 429 rate_limit_error" }), stderr: "" };
    const recorded = new RecordedSpawns(cliReply('{"verdict":"right"}')).respondWith(limited);
    const { model, clock } = setup({ recorded });
    const running = model.generateJson(Grade, REQUEST, signal());
    await clock.advance(0);
    const result = await running;
    expect(result.ok).toBe(true);
    expect(recorded.calls).toHaveLength(2);
  });

  it("reports a timeout as a timeout", async () => {
    const { model } = setup({ recorded: new RecordedSpawns({ kind: "timeout", stdout: "", stderr: "" }) });
    const result = await model.generateJson(Grade, REQUEST, signal());
    expect(result.ok ? undefined : result.error.kind).toBe("timeout");
  });

  it("logs each call's outcome and the notional cost Claude Code reported", async () => {
    const { model, events } = setup();
    await model.generateJson(Grade, REQUEST, signal());
    const lines = (await events()).map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines).toContainEqual(expect.objectContaining({ kind: "claude-cli-json", outcome: "ok", reportedUsd: 0.0003 }));
  });
});

describe("ClaudeCliTutorModel.runAgent", () => {
  it("hands card-writing runs to the agent model unchanged and starts no process", async () => {
    const agentModel = new FakeTutorModel({ agent: [{ toolCalls: [], finalText: "nothing to teach" }] });
    const { model, recorded } = setup({ agentModel });
    const result = await model.runAgent({ system: "s", message: "m", tools: [], maxSteps: 8, timeoutMs: 60_000 }, signal());
    expect(result.ok && result.value.stopReason).toBe("no-action");
    expect(recorded.calls).toHaveLength(0);
  });
});
