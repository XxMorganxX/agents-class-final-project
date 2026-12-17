/**
 * The fixed teaching-order rules `show_component` applies before a component reaches C10 (pure).
 *
 * The agent picks what to teach; these rules only refuse what the requirements forbid, and the model
 * sees the refusal text from config so it can pick again in the same run:
 * - FR-3.3: exercises only when the turn state allows them (C9 still has the last word, `mayShow`),
 *   except a new concept's "before" prediction while Claude works, when the turn says so (D-88).
 * - FR-3.2, FR-5.1, US-12: a concept new this session starts with a "before" prediction, shown
 *   before anything explains it; a missed concept is explained before it is asked again, except by
 *   the recovery of the card just answered (FR-4.3 drill-down and retest, FR-4.2 follow-up).
 * - FR-5: "before" predictions only for new concepts; "after" predictions only at End session, and
 *   End session shows nothing else.
 * - RUN-5: a display-only type is shown once per concept until the student answers a question on it.
 *   It never blocks the explanation a miss asks for, so "explain-first" always has a way on.
 * - FR-3.5, US-22: a question asked or skipped this session isn't asked again (FD rule 2 key).
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import type { ConceptId, Trigger } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import { questionKeyOf } from "../builder-bridge/answer-key";
import type { NextLessonHint, RecordSummaryForAgent } from "../learning-record/agent-summary";

export interface LessonCandidate {
  readonly type: string;
  readonly concept: ConceptId;
  readonly isExercise: boolean;
  /** The question as the card asks it (the type's answer key), when it has one. */
  readonly question: string | undefined;
  /** Set for prediction components. */
  readonly predictionPhase: "before" | "after" | undefined;
}

export interface LessonContext {
  readonly summary: RecordSummaryForAgent;
  readonly exercisesAllowed: boolean;
  /** While Claude works, a "before" prediction on a new concept may show anyway (D-88). */
  readonly liveBeforePrediction?: boolean;
  readonly triggerKind: Trigger["kind"];
  /**
   * For a student-response run: the concept of the card answered. Its follow-up, drill-down question
   * or retest may ask straight after the miss (FR-4.2, FR-4.3); "explain first" (FR-3.2) is for
   * coming back to a missed concept later (US-12), not for the recovery itself (U3 verification).
   */
  readonly followUpConcept?: ConceptId;
}

/** FR-3.2: a concept the record doesn't list yet is new. */
export function nextLessonHintFor(summary: RecordSummaryForAgent, concept: ConceptId): NextLessonHint {
  return summary.concepts.find((entry) => entry.concept === concept)?.nextLessonHint ?? "diagnose-first";
}

function isRecovery(candidate: LessonCandidate, context: LessonContext): boolean {
  return context.triggerKind === "student-response" && context.followUpConcept === candidate.concept;
}

/** The refusal text for the model, or undefined when the component may go on to C10. */
export function lessonOrderProblem(candidate: LessonCandidate, context: LessonContext, config: Readonly<PiConfig> = CONFIG): string | undefined {
  const prompts = config.prompts;
  const isPrediction = candidate.predictionPhase !== undefined;
  const repeat = () => {
    if (candidate.question === undefined) return undefined;
    const key = questionKeyOf(candidate.question);
    return context.summary.alreadyAsked.some((asked) => asked.questionKey === key) ? prompts.refuseRepeat : undefined;
  };

  if (context.triggerKind === "end-session") return isPrediction && candidate.predictionPhase === "after" ? repeat() : prompts.refuseEndSession;
  if (candidate.predictionPhase === "after") return prompts.refuseAfterPhase;
  const liveBefore = candidate.predictionPhase === "before" && context.liveBeforePrediction === true;
  if (candidate.isExercise && !context.exercisesAllowed && !liveBefore) return prompts.refuseExercise;

  const hint = nextLessonHintFor(context.summary, candidate.concept);
  const values = { concept: candidate.concept };
  if (hint === "diagnose-first") {
    if (candidate.predictionPhase !== "before") return fillTemplate(prompts.refuseDiagnoseFirst, values);
  } else if (candidate.predictionPhase === "before") {
    return fillTemplate(prompts.refuseBeforePhase, values);
  } else if (hint === "explain-first" && candidate.isExercise && !isRecovery(candidate, context)) {
    return fillTemplate(prompts.refuseExplainFirst, values);
  }
  if (!candidate.isExercise && hint !== "explain-first") {
    const shown = context.summary.concepts.find((entry) => entry.concept === candidate.concept)?.explainedWith ?? [];
    if (shown.includes(candidate.type)) return fillTemplate(prompts.refuseRepeatExplanation, { ...values, type: candidate.type });
  }
  return repeat();
}
