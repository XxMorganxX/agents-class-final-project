/**
 * The agent's request text (S3 step 1): the system prompt with the concept list, and one message per
 * trigger kind, filled from the templates in config. Only what the run needs goes in: file names,
 * the student's prompts, test results, the turn state and the learning record summary. Code is never
 * pasted in; the agent reads what it needs with the tools (US-09: only the snippets a call needs).
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import type { Grade } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import type { RecordSummaryForAgent } from "../learning-record/agent-summary";
import type { AgentRunContext, AgentTurnState } from "./tutor-agent";

export function agentSystemPrompt(config: Readonly<PiConfig> = CONFIG): string {
  const conceptList = config.concepts.map((concept) => `- ${concept.id}: ${concept.title}. ${concept.definition}`).join("\n");
  return fillTemplate(config.prompts.agentSystem, { conceptList });
}

/** The turn state in config's words (agentText.exercisesAllowed / exercisesNotAllowed). */
export function describeTurnState(turn: AgentTurnState, config: Readonly<PiConfig> = CONFIG): string {
  const text = config.agentText;
  if (turn.exercisesAllowed) return fillTemplate(text.exercisesAllowed, { left: String(turn.exercisesLeft) });
  // Keeps the "not allowed" words first, so the demo model (messageAllowsExercises) reads it the same.
  return turn.liveBeforePrediction === true ? `${text.exercisesNotAllowed} ${text.liveBeforePredictionAllowed}` : text.exercisesNotAllowed;
}

/** Whether a trigger message says exercises are allowed (used by the demo model, which reads only the message). */
export function messageAllowsExercises(message: string, config: Readonly<PiConfig> = CONFIG): boolean {
  return !message.includes(config.agentText.exercisesNotAllowed);
}

export function describeRecord(summary: RecordSummaryForAgent, config: Readonly<PiConfig> = CONFIG): string {
  const text = config.agentText;
  const explained = (types: readonly string[] = []) => (types.length === 0 ? "" : `, ${fillTemplate(text.alreadyExplained, { types: types.join(", ") })}`);
  const concepts =
    summary.concepts.length === 0
      ? text.noConceptsYet
      : `${text.conceptsSoFar}\n${summary.concepts.map((c) => `- ${c.concept}: ${c.label}, next: ${c.nextLessonHint}${explained(c.explainedWith)}`).join("\n")}`;
  const asked = summary.alreadyAsked.slice(-config.agent.maxAlreadyAskedListed);
  const questions =
    asked.length === 0
      ? text.noQuestionsYet
      : `${text.alreadyAsked}\n${asked.map((q) => `- [${q.concept}]${q.skipped ? " (skipped)" : ""} ${q.question.replace(/\s+/g, " ").trim()}`).join("\n")}`;
  return `${concepts}\n${questions}`;
}

export function describeGrade(grade: Grade, config: Readonly<PiConfig> = CONFIG): string {
  const text = config.agentText;
  switch (grade.kind) {
    case "right-wrong":
      return grade.correct ? text.gradeRight : fillTemplate(text.gradeWrong, { answer: grade.correctAnswer });
    case "checklist":
      return fillTemplate(text.gradeChecklist, { verdict: grade.verdict, hit: grade.hit.join("; ") || text.none, missed: grade.missed.join("; ") || text.none });
    case "prediction":
      return fillTemplate(text.gradePrediction, { outcome: grade.outcome });
    case "skipped":
      return grade.reason === "timeout" ? text.gradeTimedOut : text.gradeSkipped;
  }
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

export function buildTriggerMessage(ctx: AgentRunContext, config: Readonly<PiConfig> = CONFIG): string {
  const prompts = config.prompts;
  const recordSummary = describeRecord(ctx.recordSummary, config);
  const turnState = describeTurnState(ctx.turn, config);
  const none = config.agentText.none;
  const trigger = ctx.trigger;
  switch (trigger.kind) {
    case "builder-activity": {
      const max = config.builderEvents.maxEndMessageChars;
      return fillTemplate(prompts.triggerBuilderActivity, {
        fileChanges: trigger.fileChanges.length === 0 ? none : trigger.fileChanges.join(", "),
        prompts: trigger.prompts.length === 0 ? none : trigger.prompts.map((p) => JSON.stringify(cut(p, max))).join("; "),
        turnEnded: trigger.turnEnded ? "yes" : "no",
        endMessages: (trigger.endMessages ?? []).length === 0 ? none : (trigger.endMessages ?? []).map((m) => JSON.stringify(cut(m, max))).join("; "),
        testRuns:
          trigger.testRuns.length === 0
            ? none
            : trigger.testRuns.map((run) => `\n- ${JSON.stringify(run.command)} exited ${run.exitCode}; last output: ${JSON.stringify(run.output)}`).join(""),
        turnState,
        recordSummary,
      });
    }
    case "student-response": {
      const card = ctx.respondingTo;
      return fillTemplate(prompts.triggerStudentResponse, {
        cardId: trigger.cardId,
        concept: card?.concept ?? "unknown",
        grade: describeGrade(trigger.grade, config),
        nextStep: trigger.nextStep,
        cardFields: card === undefined ? config.agentText.notAvailable : JSON.stringify({ type: card.type, fields: card.fields }),
        turnState,
        recordSummary,
      });
    }
    case "end-session": {
      // One run shows one card, so C9 starts one end-session run per covered concept.
      const concept = trigger.conceptsCovered[0] ?? "";
      return fillTemplate(prompts.triggerEndSession, {
        concept,
        conceptTitle: config.concepts.find((c) => c.id === concept)?.title ?? concept,
        beforeSituation: ctx.beforeSituation ?? config.agentText.noneRecorded,
        turnState,
        recordSummary,
      });
    }
  }
}
