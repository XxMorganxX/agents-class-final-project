/**
 * ClaudeCliTutorModel (spike/cli-tutor): a TutorModel whose one-shot JSON calls (grading, prediction
 * judging, the setup key check, regeneration) run through headless `claude -p` on the student's own
 * Claude Code login, so they cost the student's subscription, not Pi's API key. Card-writing runs
 * (`runAgent`) go to `agentModel` unchanged: Pi's tools live in this process and `claude -p` can't
 * call them without an MCP bridge, which this spike leaves out.
 *
 * - Isolation: `claudeCliTutor.fixedArgs` turn off built-in tools, every settings file (so no hooks,
 *   permissions or CLAUDE.md from them), MCP servers and session history; `--settings` turns hooks
 *   off again. Without that, Pi's own hook would report every grading call as the student's turn.
 * - The run's cwd is Pi's app-data folder, never the repo. The environment comes from
 *   `builderEnvironment`, which leaves Pi's API key out, so Claude Code uses its own login.
 * - `usd` is reported as 0: the Haiku cap guards Pi's API key, and these calls don't touch it.
 *   The cost Claude Code reports goes to the event log as `reportedUsd`.
 * - `maxTokens` is not passed: `claude -p` has no flag for it.
 * - Never throws: every failure is a typed ModelError; retriable ones go through `withRetries`.
 */
import type { Static, TSchema } from "typebox";
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { check } from "../../shared/schemas";
import type { EventLog } from "../event-log/event-log";
import type { Clock, SpawnFn, SpawnResult } from "../ports";
import { parseJsonReply } from "./json-reply";
import { classifyModelError } from "./pi-tutor-model";
import { withRetries } from "./retry";
import type { GenerateJsonRequest, ModelError, RetryPolicy, RunAgentRequest, RunAgentResult, TokenUsage, TutorModel } from "./tutor-model";

export interface ClaudeCliTutorModelDeps {
  readonly spawn: SpawnFn;
  /** Pi's app-data folder: no project settings or CLAUDE.md, and not the student's repo. */
  readonly cwd: string;
  /** The whole environment `claude -p` gets. Build it with `builderEnvironment`. */
  readonly env: Readonly<Record<string, string>>;
  /** Runs the card-writing agent. */
  readonly agentModel: TutorModel;
  readonly retry: RetryPolicy;
  readonly log: EventLog;
  readonly clock: Clock;
  readonly config?: Readonly<PiConfig>;
}

export function isClaudeCliJsonMode(env: Readonly<Record<string, string | undefined>>, config: Readonly<PiConfig> = CONFIG): boolean {
  return env[config.claudeCliTutor.envFlag] === "1";
}

interface Envelope {
  readonly text: string;
  readonly isError: boolean;
  readonly usage: TokenUsage;
  readonly reportedUsd: number;
}

function numberOr0(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** The parts of `claude -p --output-format json` Pi uses, or undefined when it isn't that JSON. */
function readEnvelope(stdout: string): Envelope | undefined {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return undefined;
  }
  if (value === null || typeof value !== "object") return undefined;
  const envelope = value as { result?: unknown; is_error?: unknown; subtype?: unknown; total_cost_usd?: unknown; usage?: unknown };
  const usage = (envelope.usage ?? {}) as Record<string, unknown>;
  return {
    text: typeof envelope.result === "string" ? envelope.result : "",
    isError: envelope.is_error === true || (typeof envelope.subtype === "string" && envelope.subtype !== "success"),
    usage: {
      inputTokens: numberOr0(usage.input_tokens) + numberOr0(usage.cache_read_input_tokens) + numberOr0(usage.cache_creation_input_tokens),
      outputTokens: numberOr0(usage.output_tokens),
      usd: 0,
    },
    reportedUsd: numberOr0(envelope.total_cost_usd),
  };
}

export class ClaudeCliTutorModel implements TutorModel {
  private readonly config: Readonly<PiConfig>;

  constructor(private readonly deps: ClaudeCliTutorModelDeps) {
    this.config = deps.config ?? CONFIG;
  }

  runAgent(request: RunAgentRequest, signal: AbortSignal): Promise<Result<RunAgentResult, ModelError>> {
    return this.deps.agentModel.runAgent(request, signal);
  }

  generateJson<S extends TSchema>(schema: S, request: GenerateJsonRequest, signal: AbortSignal): Promise<Result<{ value: Static<S>; usage: TokenUsage }, ModelError>> {
    return withRetries(() => this.attempt(schema, request, signal), this.deps.retry, this.deps.clock, signal);
  }

  private async attempt<S extends TSchema>(schema: S, request: GenerateJsonRequest, signal: AbortSignal): Promise<Result<{ value: Static<S>; usage: TokenUsage }, ModelError>> {
    const started = this.now();
    const cli = this.config.claudeCliTutor;
    this.deps.log.logContent("prompt", request.user);
    let result: SpawnResult;
    try {
      result = await this.deps.spawn(
        this.config.builder.command,
        [
          "-p",
          request.user,
          cli.modelFlag,
          this.config.model.providers.anthropic.id,
          cli.systemPromptFlag,
          request.system,
          cli.settingsFlag,
          JSON.stringify({ disableAllHooks: cli.disableAllHooks }),
          ...cli.fixedArgs,
        ],
        {
          cwd: this.deps.cwd,
          env: this.deps.env,
          timeoutMs: cli.callTimeoutMs,
          signal,
          maxOutputBytes: this.config.spawn.maxOutputBytes,
          killGraceMs: this.config.timeouts.spawnKillGraceMs,
        },
      );
    } catch (cause) {
      result = { kind: "failed", message: cause instanceof Error ? cause.message : String(cause) };
    }
    const outcome = this.read(schema, result);
    this.deps.log.logEvent("claude-cli-json", {
      outcome: outcome.result.ok ? "ok" : outcome.result.error.kind,
      ms: this.now() - started,
      reportedUsd: outcome.reportedUsd,
    });
    return outcome.result;
  }

  private read<S extends TSchema>(schema: S, result: SpawnResult): { result: Result<{ value: Static<S>; usage: TokenUsage }, ModelError>; reportedUsd: number } {
    const fail = (error: ModelError, reportedUsd = 0) => ({ result: err(error), reportedUsd });
    switch (result.kind) {
      case "not-found":
        return fail({ kind: "server", retriable: false, message: "Claude Code is not installed, so Pi can't grade through it." });
      case "failed":
        return fail({ kind: "server", retriable: false, message: result.message });
      case "timeout":
      case "aborted":
        return fail({ kind: "timeout", retriable: false, message: `claude -p ${result.kind === "timeout" ? "timed out" : "was aborted"}` });
      case "killed":
        return fail({ kind: "server", retriable: false, message: `claude -p was killed (${result.signal})` });
      case "exited":
        break;
    }
    const envelope = readEnvelope(result.stdout);
    if (envelope === undefined || envelope.isError || result.exitCode !== 0) {
      const text = `${envelope?.text ?? ""}\n${result.stdout}\n${result.stderr}`;
      const lower = text.toLowerCase();
      if (this.config.builder.notLoggedInPatterns.some((pattern) => lower.includes(pattern.toLowerCase()))) {
        return fail({ kind: "server", retriable: false, message: "Claude Code is not logged in. Run `claude` and log in." }, envelope?.reportedUsd);
      }
      return fail(classifyModelError(envelope?.text || result.stderr || `claude -p exited with code ${result.exitCode}`), envelope?.reportedUsd);
    }
    const usageError = (error: ModelError) => fail({ ...error, usage: envelope.usage }, envelope.reportedUsd);
    this.deps.log.logContent("model-output", envelope.text);
    const parsed = parseJsonReply(envelope.text, schema);
    if (!parsed.ok) return usageError({ kind: "bad-output", retriable: false, message: parsed.error });
    const checked = check(schema, parsed.value);
    if (!checked.ok) return usageError({ kind: "bad-output", retriable: false, message: checked.error.map((e) => `${e.path}: ${e.message}`).join("; ") });
    return { result: ok({ value: checked.value, usage: envelope.usage }), reportedUsd: envelope.reportedUsd };
  }

  private now(): number {
    try {
      return this.deps.clock.now();
    } catch {
      return 0;
    }
  }
}
