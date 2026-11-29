import type { Static, TSchema } from "typebox";
import { err, ok, type Result } from "../../src/shared/result";
import { check } from "../../src/shared/schemas";
import {
  ZERO_USAGE,
  type GenerateJsonRequest,
  type ModelError,
  type RunAgentRequest,
  type RunAgentResult,
  type TokenUsage,
  type ToolCallLog,
  type TutorModel,
} from "../../src/main/tutor/tutor-model";

type Step<T, R> = T | ((request: R) => T | Promise<T>);

export type FakeJsonStep = { value: unknown; usage?: Partial<TokenUsage> } | { error: ModelError };
export type FakeAgentStep =
  | { toolCalls: readonly { name: string; params: unknown }[]; finalText?: string; usage?: Partial<TokenUsage> }
  | { error: ModelError };

export interface FakeScript {
  /** One entry per generateJson call, in order. */
  json?: Step<FakeJsonStep, { schema: TSchema; request: GenerateJsonRequest }>[];
  /** One entry per runAgent call, in order. Tool calls run through the request's real tools. */
  agent?: Step<FakeAgentStep, RunAgentRequest>[];
}

export type FakeModelRequest =
  | { method: "generateJson"; schema: TSchema; request: GenerateJsonRequest }
  | { method: "runAgent"; request: RunAgentRequest };

const ABORTED: ModelError = { kind: "timeout", retriable: false, message: "aborted" };

function usageOf(partial: Partial<TokenUsage> | undefined): TokenUsage {
  return { ...ZERO_USAGE, ...partial };
}

/**
 * A TutorModel that makes no network call (NFR-8.2). It answers from a script and behaves like the
 * real adapter where tests depend on it: JSON is checked against the schema (bad-output otherwise),
 * agent tool calls are checked against each tool's parameters and executed for real, a tool with
 * `endsRun` stops the run, a tool that throws is a failed call and the run goes on, and `maxSteps`
 * is enforced.
 */
export class FakeTutorModel implements TutorModel {
  readonly requests: FakeModelRequest[] = [];
  private readonly json: NonNullable<FakeScript["json"]>;
  private readonly agent: NonNullable<FakeScript["agent"]>;

  constructor(script: FakeScript) {
    this.json = [...(script.json ?? [])];
    this.agent = [...(script.agent ?? [])];
  }

  get lastRequest(): FakeModelRequest | undefined {
    return this.requests.at(-1);
  }

  async generateJson<S extends TSchema>(
    schema: S,
    request: GenerateJsonRequest,
    signal: AbortSignal,
  ): Promise<Result<{ value: Static<S>; usage: TokenUsage }, ModelError>> {
    this.requests.push({ method: "generateJson", schema, request });
    if (signal.aborted) return err(ABORTED);
    const next = this.json.shift();
    if (next === undefined) throw new Error("FakeTutorModel: the json script ran out (the test expected fewer calls)");
    const step = typeof next === "function" ? await next({ schema, request }) : next;
    if ("error" in step) return err(step.error);
    const checked = check(schema, step.value);
    if (!checked.ok) {
      return err({ kind: "bad-output", retriable: false, message: checked.error.map((e) => `${e.path}: ${e.message}`).join("; ") });
    }
    return ok({ value: checked.value, usage: usageOf(step.usage) });
  }

  async runAgent(request: RunAgentRequest, signal: AbortSignal): Promise<Result<RunAgentResult, ModelError>> {
    this.requests.push({ method: "runAgent", request });
    if (signal.aborted) return err(ABORTED);
    const next = this.agent.shift();
    if (next === undefined) throw new Error("FakeTutorModel: the agent script ran out (the test expected fewer runs)");
    const step = typeof next === "function" ? await next(request) : next;
    if ("error" in step) return err(step.error);

    const toolCalls: ToolCallLog[] = [];
    for (const call of step.toolCalls) {
      if (toolCalls.length >= request.maxSteps) {
        return ok({ stopReason: "step-limit", toolCalls, usage: usageOf(step.usage), finalText: "" });
      }
      if (signal.aborted) return err(ABORTED);
      const tool = request.tools.find((t) => t.name === call.name);
      if (tool === undefined) {
        toolCalls.push({ name: call.name, params: call.params, ok: false, ms: 0, endedRun: false });
        continue;
      }
      const params = check(tool.parameters, call.params);
      if (!params.ok) {
        toolCalls.push({ name: call.name, params: call.params, ok: false, ms: 0, endedRun: false });
        continue;
      }
      // pi reports a tool that throws back to the model as an error result and the run goes on;
      // the fake does the same (U3 decision on the U1a open issue).
      let result: Awaited<ReturnType<typeof tool.execute>>;
      try {
        result = await tool.execute(params.value, signal);
      } catch {
        toolCalls.push({ name: call.name, params: call.params, ok: false, ms: 0, endedRun: false });
        continue;
      }
      const endedRun = result.endsRun === true;
      toolCalls.push({
        name: call.name,
        params: call.params,
        ok: result.isError !== true,
        ms: 0,
        endedRun,
        ...(result.details === undefined ? {} : { details: result.details }),
      });
      if (endedRun) return ok({ stopReason: "tool-ended", toolCalls, usage: usageOf(step.usage), finalText: "" });
    }
    return ok({ stopReason: "no-action", toolCalls, usage: usageOf(step.usage), finalText: step.finalText ?? "" });
  }
}
