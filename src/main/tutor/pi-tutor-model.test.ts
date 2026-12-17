/**
 * PiTutorModel against the real pi SDK 1.4.0, with pi's own faux provider in place of Anthropic.
 * No network call is made (a test checks `fetch` is never used) and no API key is needed.
 */
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall, InMemoryCredentialStore, type FauxResponseStep } from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerCoreComponentTypes } from "../../components/core-types";
import { ComponentRegistry } from "../../components/registry/component-registry";
import { CONFIG, type PiConfig } from "../../shared/config";
import { systemClock } from "../ports";
import { PiTutorModel, classifyModelError, type PiRuntimeHandle } from "./pi-tutor-model";
import type { AgentTool, RunAgentRequest } from "./tutor-model";

const Judgement = Type.Object({ hit: Type.Array(Type.String()), missed: Type.Array(Type.String()) }, { additionalProperties: false });
const fastRetry = { maxRetries: 2, backoffMs: [1, 1] };

async function fauxModel(responses: FauxResponseStep[], options: { retry?: typeof fastRetry; config?: PiConfig } = {}) {
  const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, allowModelNetwork: false, refreshOnCreate: false });
  const faux = fauxProvider({ provider: "pi-faux", models: [{ id: "claude-haiku-5-5", cost: { input: 0.1, output: 0.5, cacheRead: 0, cacheWrite: 0 } }] });
  runtime.registerNativeProvider(faux.provider);
  await runtime.setRuntimeApiKey("pi-faux", "sk-faux-not-real");
  const model = runtime.getModel("pi-faux", "claude-haiku-5-5");
  if (model === undefined) throw new Error("faux model missing");
  faux.setResponses(responses);
  const handle: PiRuntimeHandle = { runtime, model };
  const pi = new PiTutorModel({
    apiKey: "unused-with-a-runtime",
    provider: "anthropic", modelId: "claude-haiku-5-5",
    retry: options.retry ?? fastRetry,
    workDir: "/nonexistent/pi-sdk",
    clock: systemClock,
    runtime: async () => handle,
    ...(options.config === undefined ? {} : { config: options.config }),
  });
  return { pi, faux };
}

function tool(name: string, run: (params: unknown) => Promise<{ text: string; endsRun?: boolean; isError?: boolean; details?: unknown }>): AgentTool & { seen: unknown[] } {
  const seen: unknown[] = [];
  return {
    name,
    description: `${name} tool`,
    parameters: Type.Object({ path: Type.String() }, { additionalProperties: false }),
    seen,
    async execute(params) {
      seen.push(params);
      return run(params);
    },
  };
}

const agentRequest = (tools: AgentTool[], overrides: Partial<RunAgentRequest> = {}): RunAgentRequest => ({
  system: "You are Pi (test system prompt).",
  message: "The Builder has been working.",
  tools,
  maxSteps: 4,
  timeoutMs: 10_000,
  ...overrides,
});

const signal = () => new AbortController().signal;

let fetchSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network is off in tests"));
});
afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
  fetchSpy.mockRestore();
});

describe("PiTutorModel.generateJson", () => {
  it("parses the model's JSON, checks it against the schema, and reports usage", async () => {
    const { pi, faux } = await fauxModel([fauxAssistantMessage('```json\n{"hit": ["a"], "missed": ["b"]}\n```')]);
    const result = await pi.generateJson(Judgement, { system: "grade", user: "answer", maxTokens: 50 }, signal());
    expect(result.ok && result.value.value).toEqual({ hit: ["a"], missed: ["b"] });
    expect(result.ok && result.value.usage.inputTokens).toBeGreaterThan(0);
    expect(faux.state.callCount).toBe(1);
  });

  it("returns bad-output for a reply that isn't the schema's JSON, without retrying", async () => {
    const { pi, faux } = await fauxModel([fauxAssistantMessage("I think they got it."), fauxAssistantMessage('{"hit":[],"missed":[]}')]);
    const result = await pi.generateJson(Judgement, { system: "s", user: "u", maxTokens: 50 }, signal());
    expect(result).toEqual({ ok: false, error: expect.objectContaining({ kind: "bad-output", retriable: false }) });
    expect(faux.state.callCount).toBe(1);
  });

  it("retries a rate limit briefly, then succeeds (US-28)", async () => {
    const { pi, faux } = await fauxModel([fauxAssistantMessage("", { stopReason: "error", errorMessage: "429 rate_limit_error" }), fauxAssistantMessage('{"hit":[],"missed":["x"]}')]);
    const result = await pi.generateJson(Judgement, { system: "s", user: "u", maxTokens: 50 }, signal());
    expect(result.ok).toBe(true);
    expect(faux.state.callCount).toBe(2);
  });

  it("returns a typed error once the retries run out", async () => {
    const overloaded = () => fauxAssistantMessage("", { stopReason: "error", errorMessage: "529 overloaded_error" });
    const { pi, faux } = await fauxModel([overloaded(), overloaded(), overloaded(), overloaded()]);
    const result = await pi.generateJson(Judgement, { system: "s", user: "u", maxTokens: 50 }, signal());
    expect(result).toEqual({ ok: false, error: expect.objectContaining({ kind: "server", retriable: true }) });
    expect(faux.state.callCount).toBe(1 + fastRetry.maxRetries);
  });

  it("times out a call that takes too long", async () => {
    const slow: FauxResponseStep = async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return fauxAssistantMessage('{"hit":[],"missed":[]}');
    };
    const config = structuredClone(CONFIG) as PiConfig;
    config.timeouts.generateJsonMs = 30;
    const { pi } = await fauxModel([slow], { config, retry: { maxRetries: 0, backoffMs: [] } });
    const result = await pi.generateJson(Judgement, { system: "s", user: "u", maxTokens: 50 }, signal());
    expect(result).toEqual({ ok: false, error: expect.objectContaining({ kind: "timeout" }) });
  });
});

describe("PiTutorModel.runAgent", () => {
  it("runs Pi's tools for real and ends the run when a tool ends it", async () => {
    const read = tool("read", async () => ({ text: "1\texport const hub = new Map();" }));
    const show = tool("show_component", async () => ({ text: "Shown.", endsRun: true, details: { kind: "shown", cardId: "card-1" } }));
    const { pi, faux } = await fauxModel([
      fauxAssistantMessage([fauxText("Let me read it."), fauxToolCall("read", { path: "src/hub.js" })]),
      fauxAssistantMessage([fauxToolCall("show_component", { path: "card" })]),
      fauxAssistantMessage("this should never be asked for"),
    ]);
    const result = await pi.runAgent(agentRequest([read, show]), signal());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.stopReason).toBe("tool-ended");
    expect(read.seen).toEqual([{ path: "src/hub.js" }]);
    expect(result.value.toolCalls.map((c) => [c.name, c.ok, c.endedRun])).toEqual([
      ["read", true, false],
      ["show_component", true, true],
    ]);
    expect(result.value.toolCalls[1]?.details).toEqual({ kind: "shown", cardId: "card-1" });
    expect(faux.getPendingResponseCount()).toBe(1);
  });

  it("ends the run as soon as a tool ends it, even when the model batched another call with it", async () => {
    const read = tool("read", async () => ({ text: "x" }));
    const show = tool("show_component", async () => ({ text: "Shown.", endsRun: true, details: { kind: "shown" } }));
    const { pi, faux } = await fauxModel([
      fauxAssistantMessage([fauxToolCall("show_component", { path: "card" }), fauxToolCall("read", { path: "a" })]),
      fauxAssistantMessage([fauxToolCall("show_component", { path: "second" })]),
    ]);
    const result = await pi.runAgent(agentRequest([read, show]), signal());
    expect(result.ok && result.value.stopReason).toBe("tool-ended");
    expect(show.seen).toEqual([{ path: "card" }]);
    expect(faux.getPendingResponseCount()).toBe(1);
  });

  it("declares only Pi's own tools, with Pi's system prompt, to the model", async () => {
    let seen = "";
    const read = tool("read", async () => ({ text: "x" }));
    const { pi } = await fauxModel([
      (context) => {
        seen = JSON.stringify(context);
        return fauxAssistantMessage("Nothing to teach.");
      },
    ]);
    await pi.runAgent(agentRequest([read]), signal());
    expect(seen).toContain("You are Pi (test system prompt).");
    expect(seen).toContain('"name":"read"');
    for (const builtin of ["bash", "edit", "write"]) expect(seen).not.toContain(`"name":"${builtin}"`);
  });

  it("returns no-action with the model's last words when it calls no tool (US-11)", async () => {
    const { pi } = await fauxModel([fauxAssistantMessage("Only a comment changed, so nothing to teach.")]);
    const result = await pi.runAgent(agentRequest([]), signal());
    expect(result.ok && result.value).toMatchObject({ stopReason: "no-action", finalText: "Only a comment changed, so nothing to teach.", toolCalls: [] });
  });

  it("stops at the step limit without running the call past it (pi 1.4.0 has no maxSteps option)", async () => {
    const read = tool("read", async () => ({ text: "again" }));
    const { pi } = await fauxModel(Array.from({ length: 10 }, () => fauxAssistantMessage([fauxToolCall("read", { path: "a" })])));
    const result = await pi.runAgent(agentRequest([read], { maxSteps: 3 }), signal());
    expect(result.ok && result.value.stopReason).toBe("step-limit");
    expect(read.seen).toHaveLength(3);
  });

  it("reports a tool that throws to the model as an error and goes on, like the fake (U1a open issue)", async () => {
    const boom = tool("boom", async () => {
      throw new Error("kaboom");
    });
    const { pi } = await fauxModel([fauxAssistantMessage([fauxToolCall("boom", { path: "a" })]), fauxAssistantMessage("Done.")]);
    const result = await pi.runAgent(agentRequest([boom]), signal());
    expect(result.ok && result.value.stopReason).toBe("no-action");
    expect(result.ok && result.value.toolCalls.map((c) => [c.name, c.ok])).toEqual([["boom", false]]);
  });

  it("doesn't run a call with invalid parameters, and logs it as failed", async () => {
    // pi 1.4.0 coerces what it can before validating ({ path: 42 } becomes { path: "42" }), so use
    // arguments it can't coerce: a missing required key.
    const read = tool("read", async () => ({ text: "x" }));
    const { pi } = await fauxModel([fauxAssistantMessage([fauxToolCall("read", { file: "a" })]), fauxAssistantMessage("Giving up.")]);
    const result = await pi.runAgent(agentRequest([read]), signal());
    expect(read.seen).toEqual([]);
    expect(result.ok && result.value.toolCalls.map((c) => [c.name, c.ok])).toEqual([["read", false]]);
  });

  it("returns a typed error for a model failure that isn't retriable", async () => {
    const { pi } = await fauxModel([fauxAssistantMessage("", { stopReason: "error", errorMessage: "400 invalid_request_error: bad" })]);
    expect(await pi.runAgent(agentRequest([]), signal())).toEqual({ ok: false, error: expect.objectContaining({ kind: "server", retriable: false }) });
  });

  it("retries a server error inside the run, then carries on (US-28)", async () => {
    const { pi } = await fauxModel([fauxAssistantMessage("", { stopReason: "error", errorMessage: "529 overloaded_error" }), fauxAssistantMessage("Nothing to teach.")]);
    const result = await pi.runAgent(agentRequest([]), signal());
    expect(result.ok && result.value.finalText).toBe("Nothing to teach.");
  });

  it("aborts a run that passes its time limit", async () => {
    const slow: FauxResponseStep = async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return fauxAssistantMessage("late");
    };
    const { pi } = await fauxModel([slow]);
    expect(await pi.runAgent(agentRequest([], { timeoutMs: 40 }), signal())).toEqual({ ok: false, error: expect.objectContaining({ kind: "timeout", retriable: false }) });
  });

  it("aborts when the caller aborts", async () => {
    const slow: FauxResponseStep = async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return fauxAssistantMessage("late");
    };
    const { pi } = await fauxModel([slow]);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    expect(await pi.runAgent(agentRequest([]), controller.signal)).toEqual({ ok: false, error: expect.objectContaining({ kind: "timeout" }) });
  });
});

describe("PiTutorModel without a key", () => {
  it("refuses every call with a typed error and makes no network call", async () => {
    const pi = new PiTutorModel({ apiKey: "", provider: "anthropic", modelId: "claude-haiku-5-5", retry: fastRetry, workDir: "/nonexistent", clock: systemClock });
    expect(await pi.generateJson(Judgement, { system: "s", user: "u", maxTokens: 5 }, signal())).toEqual({ ok: false, error: expect.objectContaining({ retriable: false }) });
    expect((await pi.runAgent(agentRequest([]), signal())).ok).toBe(false);
  });
});

describe("classifyModelError", () => {
  it("sorts provider errors into the contract's kinds", () => {
    expect(classifyModelError("429 rate_limit_error")).toMatchObject({ kind: "rate-limit", retriable: true });
    expect(classifyModelError("529 overloaded_error")).toMatchObject({ kind: "server", retriable: true });
    expect(classifyModelError("500 Internal server error")).toMatchObject({ kind: "server", retriable: true });
    expect(classifyModelError("fetch failed: ECONNRESET")).toMatchObject({ kind: "network", retriable: true });
    expect(classifyModelError("401 authentication_error: invalid x-api-key")).toMatchObject({ kind: "server", retriable: false });
    expect(classifyModelError("Request was aborted")).toMatchObject({ kind: "timeout", retriable: false });
    expect(classifyModelError("")).toMatchObject({ kind: "server", retriable: false });
  });
});

describe("PiTutorModel reports what a failed call spent (U3 verification, US-27)", () => {
  it("a reply that isn't the schema's JSON still cost its tokens", async () => {
    const { pi } = await fauxModel([fauxAssistantMessage("I think they got it.")]);
    const result = await pi.generateJson(Judgement, { system: "s", user: "u", maxTokens: 50 }, signal());
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.usage?.outputTokens).toBeGreaterThan(0);
  });

  it("a run that times out after a turn reports that turn's tokens", async () => {
    const read = tool("read", async () => ({ text: "1\texport const hub = new Map();" }));
    const slow: FauxResponseStep = async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      return fauxAssistantMessage("late");
    };
    const { pi } = await fauxModel([fauxAssistantMessage([fauxText("Let me read it."), fauxToolCall("read", { path: "src/hub.js" })]), slow]);
    const result = await pi.runAgent(agentRequest([read], { timeoutMs: 150 }), signal());
    expect(result).toEqual({ ok: false, error: expect.objectContaining({ kind: "timeout" }) });
    expect(!result.ok && result.error.usage?.inputTokens).toBeGreaterThan(0);
  });
});

/**
 * The faux provider never turns tools into a provider's request, which is how a show_component with no
 * inputs got past every test (found in the first live session, 2026-12-16). These build the real request.
 */
describe("show_component in the request pi builds (REG-6)", () => {
  const registry = new ComponentRegistry();
  registerCoreComponentTypes(registry);
  const parameters = registry.showComponentSchema();
  const context = { messages: [{ role: "user" as const, content: "hi", timestamp: 0 }], tools: [{ name: "show_component", description: "d", parameters }] };

  /** The request pi built for a provider, taken just before it would be sent. */
  async function toolSentTo(provider: "anthropic" | "openai"): Promise<Record<string, unknown> | undefined> {
    const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, allowModelNetwork: false, refreshOnCreate: false });
    await runtime.setRuntimeApiKey(provider, "not-a-key");
    const model = runtime.getModel(provider, CONFIG.model.providers[provider].id);
    if (model === undefined) throw new Error(`pi has no ${provider} model`);
    type Tools = { tools?: Record<string, unknown>[] };
    let request: Tools & { input?: Tools[] } = {};
    await runtime.completeSimple(model, context, {
      onPayload: (payload: unknown) => {
        request = JSON.parse(JSON.stringify(payload)) as typeof request;
        throw new Error("stop before sending");
      },
    });
    // pi sends some OpenAI models their tools inside `input`.
    return [request, ...(request.input ?? [])].flatMap((part) => part.tools ?? [])[0];
  }
  const inputs = { type: "object", required: ["type", "concept", "fields"], properties: { type: expect.anything(), concept: expect.anything(), fields: expect.anything() } };

  it("tells Claude about type, concept and fields", async () => {
    expect((await toolSentTo("anthropic"))?.input_schema).toMatchObject(inputs);
  });

  it("tells OpenAI the same", async () => {
    expect((await toolSentTo("openai"))?.parameters).toMatchObject(inputs);
  });
});

describe("PiTutorModel: a reply cut off at the limit (RUN-7)", () => {
  it("fails the run instead of calling it nothing to teach, and still reports the cost", async () => {
    const { pi } = await fauxModel([fauxAssistantMessage("The student should look at how", { stopReason: "length" })]);
    const result = await pi.runAgent(agentRequest([]), signal());
    expect(result).toMatchObject({ ok: false, error: { kind: "bad-output", retriable: false } });
    expect(!result.ok && result.error.usage?.outputTokens).toBeGreaterThan(0);
  });
});

describe("PiTutorModel: output limit (RUN-6)", () => {
  it("sends maxTokens.agentRun with each agent turn", async () => {
    let seen: unknown = "none";
    const { pi } = await fauxModel([(_c: unknown, options: unknown) => { seen = (options as { maxTokens?: number })?.maxTokens; return fauxAssistantMessage("Nothing."); }] as never);
    await pi.runAgent(agentRequest([]), signal());
    expect(seen).toBe(CONFIG.maxTokens.agentRun);
  });
});

describe("PiTutorModel: an invalid component names its own mistake (REG-7)", () => {
  const codeRef = { filePath: "src/hub.js", startLine: 1, endLine: 2 };
  const mc = { question: "q", options: ["a", "b", "c", "d"], correctIndex: 1, explanation: "e", needsBuilderVerification: false, codeRef };
  const cases: [string, string, unknown, RegExp][] = [
    ["extra key on multiple-choice", "multiple-choice", { ...mc, whyOthersAreWrong: ["x", "y", "z"] }, /whyOthersAreWrong: /],
    ["five options", "multiple-choice", { ...mc, options: ["a", "b", "c", "d", "e"] }, /options: must not have more than 4/],
    ["repeated option", "multiple-choice", { ...mc, options: ["a", "b", "b", "d"] }, /options: .*(unique|duplicate)/],
    ["six checklist points", "written-response", { prompt: "p", checklist: ["a", "b", "c", "d", "e", "f"], codeRef }, /checklist: must not have more than 5/],
    ["a table row longer than its columns", "data-graphic", { kind: "table", title: "t", columns: ["a", "b"], rows: [["1", "2", "3"]] }, /a row has more cells than there are columns/],
    ["no fields", "explanation", undefined, /fields: /],
    ["five prediction options", "prediction", { phase: "before", situation: "s", options: ["a", "b", "c", "d", "e"], codeRef }, /options: must not have more than 4/],
  ];
  for (const [name, type, fields, expected] of cases)
    it(name, async () => {
      const registry = new ComponentRegistry(); registerCoreComponentTypes(registry);
      let text = "";
      const t: AgentTool = { name: "show_component", description: "d", parameters: registry.showComponentSchema((x) => x !== "session-summary"), explainInvalid: (params) => registry.componentProblems(params), execute: async () => ({ text: "ok", endsRun: true }) };
      const call = () => fauxAssistantMessage([fauxToolCall("show_component", { type, concept: "broadcast", fields } as never)]);
      const again = ((c: { messages: { role: string; content: { text: string }[] }[] }) => { text = c.messages.at(-1)!.content[0]!.text; return call(); }) as never;
      const { pi } = await fauxModel([call(), ...Array.from({ length: 12 }, () => again)]);
      await pi.runAgent(agentRequest([t], { maxSteps: CONFIG.agent.stepLimit }), signal());
      expect(text).toMatch(expected);
      // Only this type's problems: nothing about the fields of types the model didn't pick.
      expect(text.split("\n- ")).toHaveLength(2);
    });
});
