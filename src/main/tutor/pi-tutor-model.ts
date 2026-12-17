/**
 * PiTutorModel (C12, FR-0.1, NFR-7.1): the TutorModel on the pi agent harness
 * (`@earendil-works/pi-coding-agent` 1.4.0) with Claude Haiku 5.5, or (spike/openai) OpenAI's
 * gpt-6-luna: pi speaks both providers, so only the provider and model ID passed in change. The only
 * file that imports pi (tech-env §6); nothing outside it sees a pi type.
 *
 * - pi is ESM-only with native and wasm dependencies, so it is loaded with a dynamic `import()` on
 *   first use and kept out of the Vite main bundle. Tests and demo mode never load it.
 * - The runtime keeps the API key in an in-memory credential store and never refreshes model
 *   catalogs over the network (`allowModelNetwork: false`). Its only file is a model cache under
 *   Pi's app-data folder (`workDir`), never the student's repo.
 * - `generateJson`: one `completeSimple` call, the reply's JSON checked with `check()` against the
 *   schema, brief retries for retriable failures (NFR-3.1), a per-call timeout from config.
 * - `runAgent`: a fresh in-memory agent session per run, with no discovery at all (a ResourceLoader
 *   that returns no extensions, skills, prompts, themes or AGENTS files, so nothing is read from
 *   `~/.pi` or the repo's `.pi/`), pi's built-in tools off, and only Pi's AgentTools, wrapped as pi
 *   tools. pi 1.4.0 has no step limit, so the wrapper counts every call (`tool_execution_start`) and
 *   refuses and ends the run past `maxSteps`; a timer aborts the session at `timeoutMs`. pi retries
 *   provider errors inside the run with config's retry policy. A tool that throws is reported to the
 *   model as an error and the run goes on, as pi itself does; FakeTutorModel matches.
 * - The session's cwd is the app-data work folder, not the repo: Pi's tools take repo paths
 *   themselves, and pi then has no reason to look at the repo.
 */
import { join } from "node:path";
import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import type * as PiAiModule from "@earendil-works/pi-ai";
import type * as PiSdkModule from "@earendil-works/pi-coding-agent";
import type { ModelRuntime, ResourceLoader, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { Static, TSchema } from "typebox";
import { CONFIG, type ModelProvider, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { check } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import { timeoutSignal, type Clock } from "../ports";
import { parseJsonReply } from "./json-reply";
import { withRetries } from "./retry";
import {
  ZERO_USAGE,
  addUsage,
  type AgentStopReason,
  type AgentTool,
  type GenerateJsonRequest,
  type ModelError,
  type RetryPolicy,
  type RunAgentRequest,
  type RunAgentResult,
  type TokenUsage,
  type ToolCallLog,
  type TutorModel,
} from "./tutor-model";

/** A ready pi runtime and the model to call. Tests pass one built on pi's faux provider. */
export interface PiRuntimeHandle {
  readonly runtime: ModelRuntime;
  readonly model: Model<Api>;
}

export interface PiTutorModelDeps {
  readonly apiKey: string;
  /** Which provider the key belongs to (spike/openai). */
  readonly provider: ModelProvider;
  readonly modelId: string;
  readonly retry: RetryPolicy;
  /** Pi's own folder for the pi SDK, inside app-data (`paths.piWorkDirName`). */
  readonly workDir: string;
  readonly clock: Clock;
  readonly config?: Readonly<PiConfig>;
  /** Test seam: replaces the real runtime (and the dynamic import of pi) with a prepared one. */
  readonly runtime?: () => Promise<PiRuntimeHandle>;
}

type PiSdk = typeof PiSdkModule;
type ValidateToolArguments = typeof PiAiModule.validateToolArguments;

/** Pure: a provider error message as the contract's typed ModelError. */
export function classifyModelError(message: string | undefined): ModelError {
  const text = message ?? "";
  if (/\b429\b|rate.?limit/i.test(text)) return { kind: "rate-limit", retriable: true, message: text };
  if (/\babort|timed? ?out\b/i.test(text)) return { kind: "timeout", retriable: false, message: text };
  if (/\b401\b|\b403\b|authentication|api.?key|permission/i.test(text)) return { kind: "server", retriable: false, message: text };
  if (/\b5\d\d\b|overloaded|server error|internal error|unavailable/i.test(text)) return { kind: "server", retriable: true, message: text };
  if (/network|fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket|connection/i.test(text)) return { kind: "network", retriable: true, message: text };
  return { kind: "server", retriable: false, message: text };
}

function usageOf(message: AssistantMessage): TokenUsage {
  const usage = message.usage;
  return {
    inputTokens: (usage?.input ?? 0) + (usage?.cacheRead ?? 0) + (usage?.cacheWrite ?? 0),
    outputTokens: usage?.output ?? 0,
    usd: usage?.cost?.total ?? 0,
  };
}

function textOf(message: AssistantMessage): string {
  return message.content
    .filter((part): part is Extract<AssistantMessage["content"][number], { type: "text" }> => part.type === "text")
    .map((part) => part.text)
    .join("");
}

/** No discovery: no extensions, skills, prompt templates, themes or AGENTS files; Pi's own system prompt. */
function emptyResourceLoader(sdk: PiSdk, systemPrompt: string): ResourceLoader {
  return {
    getExtensions: () => ({ extensions: [], errors: [], runtime: sdk.createExtensionRuntime() }),
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => systemPrompt,
    getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => [],
    getAppendSystemPromptSources: () => [],
    extendResources: () => undefined,
    reload: async () => undefined,
  };
}

const NO_KEY: ModelError = { kind: "server", retriable: false, message: "No API key is set, so Pi can't call the model." };

export class PiTutorModel implements TutorModel {
  private readonly config: Readonly<PiConfig>;
  private handle: Promise<Result<PiRuntimeHandle, ModelError>> | undefined;
  private sdk: Promise<PiSdk> | undefined;

  constructor(private readonly deps: PiTutorModelDeps) {
    this.config = deps.config ?? CONFIG;
  }

  async generateJson<S extends TSchema>(schema: S, request: GenerateJsonRequest, signal: AbortSignal): Promise<Result<{ value: Static<S>; usage: TokenUsage }, ModelError>> {
    const handle = await this.ready();
    if (!handle.ok) return handle;
    const { runtime, model } = handle.value;
    const clock = this.deps.clock;
    return withRetries(
      async () => {
        const limit = timeoutSignal(clock, this.config.timeouts.generateJsonMs, signal);
        let reply: AssistantMessage;
        try {
          reply = await runtime.completeSimple(
            model,
            { systemPrompt: request.system, messages: [{ role: "user", content: request.user, timestamp: clock.now() }] },
            { maxTokens: request.maxTokens, signal: limit.signal },
          );
        } catch (cause) {
          return err(limit.signal.aborted ? this.abortedError(signal) : classifyModelError(cause instanceof Error ? cause.message : String(cause)));
        } finally {
          limit.cancel();
        }
        // A failed reply still cost what it used, and the budget charges it (ModelError.usage).
        const usage = usageOf(reply);
        const failed = (error: ModelError) => err({ ...error, usage });
        if (reply.stopReason === "aborted" || (reply.stopReason === "error" && limit.signal.aborted)) return failed(this.abortedError(signal));
        if (reply.stopReason === "error") return failed(classifyModelError(reply.errorMessage));
        if (reply.stopReason === "length") return failed({ kind: "bad-output", retriable: false, message: "the reply was cut off at maxTokens" });
        const parsed = parseJsonReply(textOf(reply), schema);
        if (!parsed.ok) return failed({ kind: "bad-output", retriable: false, message: parsed.error });
        const checked = check(schema, parsed.value);
        if (!checked.ok) return failed({ kind: "bad-output", retriable: false, message: checked.error.map((e) => `${e.path}: ${e.message}`).join("; ") });
        return ok({ value: checked.value, usage });
      },
      this.deps.retry,
      clock,
      signal,
    );
  }

  async runAgent(request: RunAgentRequest, signal: AbortSignal): Promise<Result<RunAgentResult, ModelError>> {
    const handle = await this.ready();
    if (!handle.ok) return handle;
    if (signal.aborted) return err(this.abortedError(signal));
    let sdk: PiSdk;
    let validateToolArguments: ValidateToolArguments;
    try {
      sdk = await this.loadSdk();
      ({ validateToolArguments } = await import("@earendil-works/pi-ai"));
    } catch (cause) {
      return err({ kind: "server", retriable: false, message: `pi SDK failed to load: ${cause instanceof Error ? cause.message : String(cause)}` });
    }
    const { runtime, model } = handle.value;
    const clock = this.deps.clock;

    const logs: { log: { name: string; params: unknown; ok: boolean; ms: number; endedRun: boolean; details?: unknown }; startedAt: number }[] = [];
    const byCallId = new Map<string, number>();
    let steps = 0;
    let stepLimitHit = false;
    let ended = false;
    let timedOut = false;

    const customTools: ToolDefinition[] = request.tools.map((tool) => this.wrapTool(tool, validateToolArguments, {
      steps: () => steps,
      ended: () => ended,
      maxSteps: request.maxSteps,
      onStepLimit: () => {
        stepLimitHit = true;
      },
      onResult: (toolCallId, ok, endedRun, details) => {
        const index = byCallId.get(toolCallId);
        const entry = index === undefined ? undefined : logs[index];
        if (entry === undefined) return;
        entry.log.ok = ok;
        entry.log.endedRun = endedRun;
        if (details !== undefined) entry.log.details = details;
        if (endedRun) {
          // pi stops on `terminate` only when the whole batch asks for it; Pi stops at the first.
          ended = true;
          stop();
        }
      },
    }));

    let session: Awaited<ReturnType<PiSdk["createAgentSession"]>>["session"];
    try {
      const retry = this.deps.retry;
      ({ session } = await sdk.createAgentSession({
        cwd: this.deps.workDir,
        agentDir: this.deps.workDir,
        model,
        thinkingLevel: "off",
        modelRuntime: runtime,
        resourceLoader: emptyResourceLoader(sdk, request.system),
        sessionManager: sdk.SessionManager.inMemory(this.deps.workDir),
        settingsManager: sdk.SettingsManager.inMemory({
          compaction: { enabled: false },
          retry: { enabled: retry.maxRetries > 0, maxRetries: retry.maxRetries, baseDelayMs: retry.backoffMs[0] ?? 0 },
        }),
        noTools: "builtin",
        tools: request.tools.map((tool) => tool.name),
        customTools,
      }));
    } catch (cause) {
      return err(classifyModelError(cause instanceof Error ? cause.message : String(cause)));
    }

    // pi has no setting for this, so the limit goes into each request it sends.
    const send = session.agent.streamFunction;
    session.agent.streamFunction = (to, context, options) => send(to, context, { ...options, maxTokens: this.config.maxTokens.agentRun });

    const stop = () => {
      void session.abort().catch(() => undefined);
    };
    const unsubscribe = session.subscribe((event) => {
      if (event.type === "tool_execution_start") {
        steps += 1;
        byCallId.set(event.toolCallId, logs.length);
        logs.push({ log: { name: event.toolName, params: event.args, ok: false, ms: 0, endedRun: false }, startedAt: clock.now() });
        // A call past the limit that pi rejects before our wrapper runs (bad arguments) still counts.
        if (steps > request.maxSteps + 1) {
          stepLimitHit = true;
          stop();
        }
      } else if (event.type === "tool_execution_end") {
        const index = byCallId.get(event.toolCallId);
        const entry = index === undefined ? undefined : logs[index];
        if (entry !== undefined) {
          entry.log.ms = clock.now() - entry.startedAt;
          if (event.isError) entry.log.ok = false;
        }
      }
    });
    const timer = clock.setTimeout(() => {
      timedOut = true;
      stop();
    }, request.timeoutMs);
    signal.addEventListener("abort", stop, { once: true });

    let thrown: unknown;
    try {
      await session.prompt(request.message, { expandPromptTemplates: false });
    } catch (cause) {
      thrown = cause;
    } finally {
      clock.clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      unsubscribe();
    }

    const stats = session.getSessionStats();
    const usage: TokenUsage = addUsage(ZERO_USAGE, {
      inputTokens: stats.tokens.input + stats.tokens.cacheRead + stats.tokens.cacheWrite,
      outputTokens: stats.tokens.output,
      usd: stats.cost,
    });
    const assistant = session.messages.filter((m): m is AssistantMessage => (m as { role?: string }).role === "assistant").at(-1);
    const finalText = session.getLastAssistantText() ?? "";
    session.dispose();

    const toolCalls: ToolCallLog[] = logs.map(({ log }) => Object.freeze({ ...log }));
    const done = (stopReason: AgentStopReason) => ok({ stopReason, toolCalls, usage, finalText: stopReason === "no-action" ? finalText : "" });
    // A failed run was still billed for its turns, and the budget charges them (ModelError.usage).
    const failed = (error: ModelError) => err({ ...error, usage });
    if (ended) return done("tool-ended");
    if (stepLimitHit) return done("step-limit");
    if (timedOut) return failed({ kind: "timeout", retriable: false, message: `the agent run passed its ${request.timeoutMs} ms limit` });
    if (signal.aborted) return failed(this.abortedError(signal));
    if (thrown !== undefined) return failed(classifyModelError(thrown instanceof Error ? thrown.message : String(thrown)));
    if (assistant?.stopReason === "error" || assistant?.stopReason === "aborted") return failed(classifyModelError(assistant.errorMessage));
    // RUN-7: a reply cut off at the token limit isn't the model deciding there is nothing to teach.
    if (assistant?.stopReason === "length") return failed({ kind: "bad-output", retriable: false, message: "the reply was cut off at maxTokens" });
    return done("no-action");
  }

  /** An AgentTool as a pi tool: step counting, parameter check, errors as results, endsRun as terminate. */
  private wrapTool(
    tool: AgentTool,
    validateToolArguments: ValidateToolArguments,
    run: {
      steps(): number;
      ended(): boolean;
      readonly maxSteps: number;
      onStepLimit(): void;
      onResult(toolCallId: string, ok: boolean, endedRun: boolean, details: unknown): void;
    },
  ): ToolDefinition {
    return {
      name: tool.name,
      label: tool.name,
      description: tool.description,
      parameters: tool.parameters,
      executionMode: "sequential",
      // pi checks the arguments before `execute`; what is thrown here is what the model reads instead.
      prepareArguments: (args: unknown) => {
        if (tool.explainInvalid === undefined) return args as never;
        try {
          validateToolArguments({ name: tool.name, description: tool.description, parameters: tool.parameters }, { type: "toolCall", id: tool.name, name: tool.name, arguments: args as PiAiModule.ToolCall["arguments"] });
        } catch (cause) {
          const problems = tool.explainInvalid(args);
          if (problems.length === 0) throw cause;
          throw new Error(fillTemplate(this.config.toolMessages.invalidComponent, { problems: problems.map((p) => `- ${p.path}: ${p.message}`).join("\n") }), { cause });
        }
        return args as never;
      },
      execute: async (toolCallId, params, toolSignal) => {
        const messages = this.config.toolMessages;
        if (run.ended()) {
          run.onResult(toolCallId, false, false, undefined);
          return { content: [{ type: "text", text: messages.runEnded }], details: undefined, isError: true, terminate: true };
        }
        if (run.steps() > run.maxSteps) {
          run.onStepLimit();
          run.onResult(toolCallId, false, false, undefined);
          return { content: [{ type: "text", text: messages.stepLimit }], details: undefined, isError: true, terminate: true };
        }
        const checked = check(tool.parameters, params);
        if (!checked.ok) {
          run.onResult(toolCallId, false, false, undefined);
          return { content: [{ type: "text", text: messages.invalidParameters }], details: undefined, isError: true };
        }
        try {
          const result = await tool.execute(checked.value, toolSignal ?? new AbortController().signal);
          const endsRun = result.endsRun === true;
          run.onResult(toolCallId, result.isError !== true, endsRun, result.details);
          return {
            content: [{ type: "text", text: result.text }],
            details: undefined,
            ...(result.isError === true ? { isError: true } : {}),
            ...(endsRun ? { terminate: true } : {}),
          };
        } catch {
          run.onResult(toolCallId, false, false, undefined);
          return { content: [{ type: "text", text: this.config.toolMessages.toolFailed }], details: undefined, isError: true };
        }
      },
    };
  }

  private abortedError(signal: AbortSignal): ModelError {
    return { kind: "timeout", retriable: false, message: signal.aborted ? "the caller aborted the call" : "the call passed its time limit" };
  }

  private loadSdk(): Promise<PiSdk> {
    this.sdk ??= import("@earendil-works/pi-coding-agent");
    return this.sdk;
  }

  private ready(): Promise<Result<PiRuntimeHandle, ModelError>> {
    this.handle ??= this.createHandle();
    return this.handle;
  }

  private async createHandle(): Promise<Result<PiRuntimeHandle, ModelError>> {
    try {
      if (this.deps.runtime !== undefined) return ok(await this.deps.runtime());
      if (this.deps.apiKey.trim() === "") return err(NO_KEY);
      const sdk = await this.loadSdk();
      const { InMemoryCredentialStore } = await import("@earendil-works/pi-ai");
      const runtime = await sdk.ModelRuntime.create({
        credentials: new InMemoryCredentialStore(),
        modelsPath: null,
        modelsStorePath: join(this.deps.workDir, "models-store.json"),
        allowModelNetwork: false,
        refreshOnCreate: false,
      });
      const { provider, modelId } = this.deps;
      await runtime.setRuntimeApiKey(provider, this.deps.apiKey);
      const model = runtime.getModel(provider, modelId);
      if (model === undefined) return err({ kind: "server", retriable: false, message: `pi has no model ${provider}/${modelId}` });
      return ok({ runtime, model });
    } catch (cause) {
      this.handle = undefined;
      return err({ kind: "server", retriable: false, message: `pi runtime failed to start: ${cause instanceof Error ? cause.message : String(cause)}` });
    }
  }
}
