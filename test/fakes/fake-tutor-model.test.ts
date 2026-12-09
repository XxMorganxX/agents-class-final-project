import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import type { AgentTool } from "../../src/main/tutor/tutor-model";
import { FakeTutorModel } from "./fake-tutor-model";

const Verdict = Type.Object({ hit: Type.Array(Type.String()), missed: Type.Array(Type.String()) });
const jsonRequest = { system: "sys", user: "user", maxTokens: 100 };
const signal = new AbortController().signal;

function recordingTool(name: string, options: { endsRun?: boolean } = {}): AgentTool & { seen: unknown[] } {
  const seen: unknown[] = [];
  return {
    name,
    description: `${name} tool`,
    parameters: Type.Object({ path: Type.String() }),
    seen,
    async execute(params) {
      seen.push(params);
      return { text: `${name} ran`, ...(options.endsRun ? { endsRun: true } : {}) };
    },
  };
}

const agentRequest = (tools: AgentTool[], maxSteps = 8) => ({ system: "sys", message: "go", tools, maxSteps, timeoutMs: 1_000 });

describe("FakeTutorModel.generateJson", () => {
  it("returns scripted values in order with their usage", async () => {
    const model = new FakeTutorModel({
      json: [{ value: { hit: ["a"], missed: [] }, usage: { inputTokens: 10, outputTokens: 5, usd: 0.001 } }, { value: { hit: [], missed: ["b"] } }],
    });
    const first = await model.generateJson(Verdict, jsonRequest, signal);
    const second = await model.generateJson(Verdict, jsonRequest, signal);
    expect(first).toEqual({ ok: true, value: { value: { hit: ["a"], missed: [] }, usage: { inputTokens: 10, outputTokens: 5, usd: 0.001 } } });
    expect(second.ok && second.value.value).toEqual({ hit: [], missed: ["b"] });
  });

  it("turns a scripted value that doesn't match the schema into bad-output, like the real adapter", async () => {
    const model = new FakeTutorModel({ json: [{ value: { hit: "not an array" } }] });
    const result = await model.generateJson(Verdict, jsonRequest, signal);
    expect(result).toMatchObject({ ok: false, error: { kind: "bad-output", retriable: false } });
  });

  it("returns a scripted model error", async () => {
    const model = new FakeTutorModel({ json: [{ error: { kind: "rate-limit", retriable: true, message: "slow down" } }] });
    expect(await model.generateJson(Verdict, jsonRequest, signal)).toEqual({
      ok: false,
      error: { kind: "rate-limit", retriable: true, message: "slow down" },
    });
  });

  it("records every request", async () => {
    const model = new FakeTutorModel({ json: [{ value: { hit: [], missed: [] } }] });
    await model.generateJson(Verdict, jsonRequest, signal);
    expect(model.requests).toEqual([{ method: "generateJson", schema: Verdict, request: jsonRequest }]);
    expect(model.lastRequest).toEqual(model.requests[0]);
  });

  it("returns a timeout error without consuming the script when the signal is already aborted", async () => {
    const model = new FakeTutorModel({ json: [{ value: { hit: [], missed: [] } }] });
    const controller = new AbortController();
    controller.abort();
    expect((await model.generateJson(Verdict, jsonRequest, controller.signal)).ok).toBe(false);
    expect((await model.generateJson(Verdict, jsonRequest, signal)).ok).toBe(true);
  });

  it("throws when the script runs out, because that is a broken test", async () => {
    const model = new FakeTutorModel({});
    await expect(model.generateJson(Verdict, jsonRequest, signal)).rejects.toThrow(/script/);
  });
});

describe("FakeTutorModel.runAgent", () => {
  it("runs the scripted tool calls through the real tools, in order", async () => {
    const read = recordingTool("read");
    const grep = recordingTool("grep");
    const model = new FakeTutorModel({
      agent: [{ toolCalls: [{ name: "read", params: { path: "a.ts" } }, { name: "grep", params: { path: "b.ts" } }], finalText: "nothing to teach" }],
    });
    const result = await model.runAgent(agentRequest([read, grep]), signal);
    expect(read.seen).toEqual([{ path: "a.ts" }]);
    expect(grep.seen).toEqual([{ path: "b.ts" }]);
    expect(result).toMatchObject({ ok: true, value: { stopReason: "no-action", finalText: "nothing to teach" } });
    expect(result.ok && result.value.toolCalls.map((c) => [c.name, c.ok])).toEqual([
      ["read", true],
      ["grep", true],
    ]);
  });

  it("stops with tool-ended when a tool ends the run, and runs nothing after it", async () => {
    const show = recordingTool("show_component", { endsRun: true });
    const read = recordingTool("read");
    const model = new FakeTutorModel({
      agent: [{ toolCalls: [{ name: "show_component", params: { path: "x" } }, { name: "read", params: { path: "y" } }] }],
    });
    const result = await model.runAgent(agentRequest([show, read]), signal);
    expect(result.ok && result.value.stopReason).toBe("tool-ended");
    expect(read.seen).toEqual([]);
    expect(result.ok && result.value.toolCalls.at(-1)?.endedRun).toBe(true);
  });

  it("stops with step-limit once maxSteps tool calls have run", async () => {
    const read = recordingTool("read");
    const calls = Array.from({ length: 5 }, (_, i) => ({ name: "read", params: { path: `${i}.ts` } }));
    const model = new FakeTutorModel({ agent: [{ toolCalls: calls }] });
    const result = await model.runAgent(agentRequest([read], 3), signal);
    expect(result.ok && result.value.stopReason).toBe("step-limit");
    expect(read.seen).toHaveLength(3);
  });

  it("reports a call to an unknown tool, or with invalid parameters, as a failed call without running it", async () => {
    const read = recordingTool("read");
    const model = new FakeTutorModel({
      agent: [{ toolCalls: [{ name: "write", params: { path: "x" } }, { name: "read", params: { path: 42 } }] }],
    });
    const result = await model.runAgent(agentRequest([read]), signal);
    expect(read.seen).toEqual([]);
    expect(result.ok && result.value.toolCalls.map((c) => c.ok)).toEqual([false, false]);
  });

  it("reports a tool that throws as a failed call and goes on, as pi does (U3 decision)", async () => {
    const boom: AgentTool = {
      name: "boom",
      description: "boom tool",
      parameters: Type.Object({}),
      async execute() {
        throw new Error("kaboom");
      },
    };
    const read = recordingTool("read");
    const model = new FakeTutorModel({ agent: [{ toolCalls: [{ name: "boom", params: {} }, { name: "read", params: { path: "a" } }], finalText: "done" }] });
    const result = await model.runAgent(agentRequest([boom, read]), signal);
    expect(result.ok && result.value.toolCalls.map((c) => [c.name, c.ok])).toEqual([
      ["boom", false],
      ["read", true],
    ]);
    expect(read.seen).toEqual([{ path: "a" }]);
  });

  it("returns a scripted model error", async () => {
    const model = new FakeTutorModel({ agent: [{ error: { kind: "server", retriable: true, message: "500" } }] });
    expect(await model.runAgent(agentRequest([]), signal)).toMatchObject({ ok: false, error: { kind: "server" } });
  });

  it("lets a script step decide from the request, for example to read the tool list", async () => {
    const model = new FakeTutorModel({
      agent: [(request) => ({ toolCalls: [], finalText: request.tools.map((t) => t.name).join(",") })],
    });
    const result = await model.runAgent(agentRequest([recordingTool("read"), recordingTool("ls")]), signal);
    expect(result.ok && result.value.finalText).toBe("read,ls");
  });

  it("sums usage from the script", async () => {
    const model = new FakeTutorModel({ agent: [{ toolCalls: [], usage: { inputTokens: 100, outputTokens: 20, usd: 0.0002 } }] });
    const result = await model.runAgent(agentRequest([]), signal);
    expect(result.ok && result.value.usage).toEqual({ inputTokens: 100, outputTokens: 20, usd: 0.0002 });
  });
});
