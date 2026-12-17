/**
 * C12 TutorModel contract (NFR-7.1, Q5 A): the only way Pi reaches a model.
 *
 * Implementations: PiTutorModel (pi ModelRuntime, Haiku 5.5; U3), BudgetedTutorModel (decorator that
 * reserves and settles the Haiku cap; U3), FakeTutorModel (test/fakes). Nothing outside the pi adapter
 * sees pi types: AgentTool is Pi's own provider-neutral tool shape.
 */
import type { Static, TSchema } from "typebox";
import type { Result } from "../../shared/result";
import type { SchemaError } from "../../shared/schemas";

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly usd: number;
}

export type ModelErrorKind = "network" | "rate-limit" | "server" | "timeout" | "bad-output" | "cap-reached";

export interface ModelError {
  readonly kind: ModelErrorKind;
  readonly retriable: boolean;
  readonly message: string;
  /**
   * What the call had already spent when it failed (a run that timed out after some turns, a reply
   * that wasn't the schema's JSON). BudgetedTutorModel charges it, so failures count toward the
   * Haiku cap (US-27; U3 verification). Absent when nothing was spent or it isn't known.
   */
  readonly usage?: TokenUsage;
}

export interface AgentToolResult {
  /** What the model sees as the tool's result. */
  readonly text: string;
  /** Ends the run after this call (pi: `terminate`). `show_component` sets it when a card is shown. */
  readonly endsRun?: boolean;
  /** Structured data for Pi itself (for example the CardRecord); never sent to the model. */
  readonly details?: unknown;
  /** The call failed; the model sees `text` as an error. */
  readonly isError?: boolean;
}

export interface AgentTool<S extends TSchema = TSchema> {
  readonly name: string;
  readonly description: string;
  /** Checked by the adapter before `execute` runs. */
  readonly parameters: S;
  /**
   * What is wrong with parameters that don't fit the schema, when the schema's own errors would
   * mislead: for `show_component`, only the problems of the type the model picked (REG-7).
   */
  explainInvalid?(params: unknown): SchemaError[];
  execute(params: Static<S>, signal: AbortSignal): Promise<AgentToolResult>;
}

/** One tool call in a run, as the adapter observed it. */
export interface ToolCallLog {
  readonly name: string;
  readonly params: unknown;
  readonly ok: boolean;
  readonly ms: number;
  readonly endedRun: boolean;
  readonly details?: unknown;
}

export interface GenerateJsonRequest {
  readonly system: string;
  readonly user: string;
  readonly maxTokens: number;
}

export interface RunAgentRequest {
  readonly system: string;
  readonly message: string;
  readonly tools: readonly AgentTool[];
  /** Tool calls allowed in the run (config.agent.stepLimit). */
  readonly maxSteps: number;
  readonly timeoutMs: number;
}

export type AgentStopReason = "tool-ended" | "no-action" | "step-limit";

export interface RunAgentResult {
  readonly stopReason: AgentStopReason;
  readonly toolCalls: readonly ToolCallLog[];
  readonly usage: TokenUsage;
  /** The model's last text. With "no-action" it is the "nothing to teach" reason (US-11). */
  readonly finalText: string;
}

export interface TutorModel {
  generateJson<S extends TSchema>(
    schema: S,
    request: GenerateJsonRequest,
    signal: AbortSignal,
  ): Promise<Result<{ value: Static<S>; usage: TokenUsage }, ModelError>>;

  runAgent(request: RunAgentRequest, signal: AbortSignal): Promise<Result<RunAgentResult, ModelError>>;
}

/** Brief retries before a typed failure (NFR-3.1). Values come from config.retry. */
export interface RetryPolicy {
  readonly maxRetries: number;
  readonly backoffMs: readonly number[];
}

export const ZERO_USAGE: TokenUsage = Object.freeze({ inputTokens: 0, outputTokens: 0, usd: 0 });

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return { inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, usd: a.usd + b.usd };
}
