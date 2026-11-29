/**
 * C11 Tutor Agent (S3; FR-0, US-11, US-12): one teaching run per trigger, on the pi harness through
 * the TutorModel contract.
 *
 * A run: build the request (system prompt and concept list from config, the trigger message, the
 * learning record summary, the turn state), give the model the tools (read, grep, find, ls,
 * ask_builder, show_component), and map how it ended to a RunOutcome:
 * - `shown`: show_component turned a component into a card through C10 (the run ends there);
 * - `dropped`: C10 dropped the component (the run ends there too, so one run makes one attempt);
 * - `nothing-to-teach`: the model called no showing tool and said why;
 * - `step-limit`: the step limit was reached first; nothing half-finished is shown;
 * - `cap-reached`: the Haiku cap (BudgetedTutorModel) refused the run;
 * - `failed`: the model failed after its retries (US-28).
 *
 * `show_component` applies the fixed teaching-order rules (lesson-order.ts) before C10, so the model
 * can choose again in the same run. Every run is logged as metadata (FR-0.6); the model's own words
 * go only to the debug log (NFR-4.2), and the metadata `reason` is a fixed kind.
 */
import type { Static, TSchema } from "typebox";
import type { ComponentRegistry } from "../../components/registry/component-registry";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { ComponentType, ConceptId, Iso, SchemaError, Trigger } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import type { CapKind } from "../../shared/schemas";
import type { EventLog } from "../event-log/event-log";
import type { RecordSummaryForAgent } from "../learning-record/agent-summary";
import type { Clock } from "../ports";
import { proposalFrom, type CardPipeline, type CardRecord, type DropReason, type ProposedComponent } from "../session/card-pipeline";
import type { AgentToolSet } from "./agent-tools";
import { lessonOrderProblem } from "./lesson-order";
import { agentSystemPrompt, buildTriggerMessage } from "./trigger-message";
import { ZERO_USAGE, type AgentTool, type ModelError, type RunAgentResult, type TutorModel } from "./tutor-model";

/**
 * What the agent needs of C9's turn state (FR-3.3). U5's TurnState carries more; C9 maps it here.
 * For student-response and end-session runs C9 passes exercisesAllowed: true.
 */
export interface AgentTurnState {
  readonly exercisesAllowed: boolean;
  readonly exercisesLeft: number;
}

export interface AgentRunContext {
  readonly trigger: Trigger;
  /** Per-concept labels and next-lesson hints, and the questions already asked or skipped (U5's summarizeForAgent). */
  readonly recordSummary: RecordSummaryForAgent;
  readonly turn: AgentTurnState;
  /** Always false while U7 is out. */
  readonly videosAvailable: boolean;
  /** When C9 received the trigger; the latency limits count from here. Defaults to the run's start. */
  readonly triggerAt?: Iso;
  /** For a student-response trigger: the card that was answered. */
  readonly respondingTo?: { readonly cardId: string; readonly type: ComponentType; readonly concept: ConceptId; readonly fields: unknown };
  /** For an end-session trigger: the "before" situation of the concept, so the "after" one differs. */
  readonly beforeSituation?: string;
}

export type RunOutcome =
  | { readonly kind: "shown"; readonly card: CardRecord }
  | { readonly kind: "nothing-to-teach"; readonly reason: string }
  | { readonly kind: "step-limit" }
  | { readonly kind: "cap-reached"; readonly cap: CapKind }
  | { readonly kind: "dropped"; readonly reason: DropReason }
  | { readonly kind: "failed"; readonly error: ModelError };

export interface TutorAgentDeps {
  readonly model: TutorModel;
  readonly tools: AgentToolSet;
  readonly pipeline: CardPipeline;
  readonly registry: ComponentRegistry;
  readonly log: EventLog;
  readonly clock: Clock;
  readonly config?: Readonly<PiConfig>;
}

/** What show_component reports to Pi itself (AgentToolResult.details; never sent to the model). */
type ShowDetails = { readonly kind: "shown"; readonly card: CardRecord } | { readonly kind: "dropped"; readonly reason: DropReason };

export const SHOW_COMPONENT = "show_component";

export class TutorAgent {
  private readonly config: Readonly<PiConfig>;
  private nextRun = 1;

  constructor(private readonly deps: TutorAgentDeps) {
    this.config = deps.config ?? CONFIG;
  }

  async run(ctx: AgentRunContext, signal: AbortSignal): Promise<RunOutcome> {
    const runId = `run-${this.nextRun++}`;
    const started = this.deps.clock.now();
    const triggerAt = ctx.triggerAt ?? this.deps.clock.nowIso();
    const system = agentSystemPrompt(this.config);
    const message = buildTriggerMessage(ctx, this.config);
    this.deps.log.logContent("prompt", message);

    const tools = [...this.deps.tools.list(), this.showComponentTool(ctx, triggerAt, signal)];
    let result: Awaited<ReturnType<TutorModel["runAgent"]>>;
    try {
      result = await this.deps.model.runAgent(
        { system, message, tools, maxSteps: this.config.agent.stepLimit, timeoutMs: this.config.agent.runTimeoutMs },
        signal,
      );
    } catch (cause) {
      result = { ok: false, error: { kind: "server", retriable: false, message: cause instanceof Error ? cause.message : String(cause) } };
    }

    const outcome = this.outcomeOf(result);
    const run = result.ok ? result.value : undefined;
    if (run !== undefined && run.finalText !== "") this.deps.log.logContent("model-output", run.finalText);
    this.deps.log.logRun({
      runId,
      trigger: ctx.trigger.kind,
      toolCalls: (run?.toolCalls ?? []).map((call) => ({ name: call.name, ms: call.ms, ok: call.ok })),
      outcome: outcome.kind,
      ...this.reasonOf(outcome),
      ...(outcome.kind === "shown" ? { componentType: outcome.card.type, cardId: outcome.card.cardId } : {}),
      ms: this.deps.clock.now() - started,
      usage: run?.usage ?? ZERO_USAGE,
    });
    return outcome;
  }

  private outcomeOf(result: Awaited<ReturnType<TutorModel["runAgent"]>>): RunOutcome {
    if (!result.ok) return result.error.kind === "cap-reached" ? { kind: "cap-reached", cap: "haikuUsd" } : { kind: "failed", error: result.error };
    const shown = findShowDetails(result.value);
    if (shown !== undefined) return shown.kind === "shown" ? { kind: "shown", card: shown.card } : { kind: "dropped", reason: shown.reason };
    if (result.value.stopReason === "step-limit") return { kind: "step-limit" };
    const reason = result.value.finalText.trim().slice(0, this.config.agent.maxFinalTextChars);
    return { kind: "nothing-to-teach", reason };
  }

  /** A fixed kind for the metadata log; the model's words never go there (U1b open issue, NFR-4.2). */
  private reasonOf(outcome: RunOutcome): { reason?: string } {
    switch (outcome.kind) {
      case "shown":
        return {};
      case "nothing-to-teach":
        return { reason: "model-declined" };
      case "step-limit":
        return { reason: "step-limit" };
      case "cap-reached":
        return { reason: outcome.cap };
      case "dropped":
        return { reason: outcome.reason };
      case "failed":
        return { reason: outcome.error.kind };
    }
  }

  /** show_component for this run: the registry's union (without excluded types), the order rules, then C10. */
  private showComponentTool(ctx: AgentRunContext, triggerAt: Iso, runSignal: AbortSignal): AgentTool {
    const { registry, pipeline } = this.deps;
    const config = this.config;
    const excluded = new Set(config.agent.excludedComponentTypes);
    const concepts = new Set(config.concepts.map((c) => c.id));
    // One run makes one attempt (US-11): pi ends a run on `terminate` only when every call in the
    // batch asks for it, so a second show_component in the same batch must be refused here.
    let attempted = false;
    const parameters: TSchema = registry.showComponentSchema((type) => !excluded.has(type));
    return {
      name: SHOW_COMPONENT,
      description: config.prompts.toolShowComponent,
      parameters,
      execute: async (params: Static<TSchema>, signal: AbortSignal) => {
        const component = params as { type: string; concept: string; fields: unknown };
        const def = registry.get(component.type);
        // An unknown concept goes straight to C10, which drops it (FR-3.1); the order rules don't apply.
        if (def !== undefined && concepts.has(component.concept)) {
          const phase = (component.fields as { phase?: unknown } | null)?.phase;
          const problem = lessonOrderProblem(
            {
              type: component.type,
              concept: component.concept,
              isExercise: def.isExercise,
              question: safeAnswerKey(def, component.fields)?.question,
              predictionPhase: phase === "before" || phase === "after" ? phase : undefined,
            },
            { summary: ctx.recordSummary, exercisesAllowed: ctx.turn.exercisesAllowed, triggerKind: ctx.trigger.kind },
            config,
          );
          if (problem !== undefined) return { text: problem, isError: true };
        }
        if (attempted) return { text: config.toolMessages.alreadyAttempted, isError: true, endsRun: true };
        attempted = true;
        const proposal = proposalFrom(component);
        const result = await pipeline.propose(proposal, {
          triggerAt,
          signal: signal ?? runSignal,
          regenerate: (errors) => this.regenerate(proposal, errors, signal ?? runSignal),
        });
        const details: ShowDetails = result.ok ? { kind: "shown", card: result.value } : { kind: "dropped", reason: result.error };
        return {
          text: result.ok ? config.toolMessages.componentShown : config.toolMessages.componentDropped,
          endsRun: true,
          details,
        };
      },
    };
  }

  /** C10's one regeneration (FR-2.4): one generateJson call for the same type, with the problems found. */
  private async regenerate(proposal: ProposedComponent, errors: SchemaError[], signal: AbortSignal): Promise<ProposedComponent | null> {
    const config = this.config;
    const schema = this.deps.registry.showComponentSchema((type) => type === proposal.type);
    const user = fillTemplate(config.prompts.regenerateComponentUser, {
      type: proposal.type,
      component: JSON.stringify({ type: proposal.type, concept: proposal.concept, fields: proposal.fields }),
      problems: errors.map((e) => `- ${e.path || "component"}: ${e.message}`).join("\n"),
    });
    try {
      const fixed = await this.deps.model.generateJson(schema, { system: config.prompts.regenerateComponentSystem, user, maxTokens: config.maxTokens.regenerateComponent }, signal);
      if (!fixed.ok) return null;
      return proposalFrom(fixed.value.value as { type: string; concept: string; fields: unknown });
    } catch {
      return null;
    }
  }
}

function findShowDetails(run: RunAgentResult): ShowDetails | undefined {
  for (const call of run.toolCalls) {
    if (call.name !== SHOW_COMPONENT || !call.endedRun) continue;
    const details = call.details as ShowDetails | undefined;
    if (details?.kind === "shown" || details?.kind === "dropped") return details;
  }
  return undefined;
}

function safeAnswerKey(def: { answerKey?: (fields: unknown) => { question: string; key: string } }, fields: unknown): { question: string; key: string } | undefined {
  try {
    return def.answerKey?.(fields);
  } catch {
    return undefined;
  }
}
