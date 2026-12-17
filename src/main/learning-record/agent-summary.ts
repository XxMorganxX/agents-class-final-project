/**
 * RecordSummaryForAgent (M7): what the Tutor Agent knows about the session, built by U5's
 * `summarizeForAgent(events)` and read by U3's run context. The learning record is the agent's only
 * state (FR-0.5), so this is all the agent sees of the student's history.
 */
import type { ComponentType, ConceptId, MasteryLabel } from "../../shared/schemas";

/** FR-3.2: diagnose a new concept first; explain a missed one first; otherwise practise. */
export type NextLessonHint = "diagnose-first" | "explain-first" | "practice";

export interface ConceptSummaryForAgent {
  readonly concept: ConceptId;
  readonly label: MasteryLabel;
  readonly nextLessonHint: NextLessonHint;
  /** Display-only types shown on it since the student last answered a question on it (RUN-5). */
  readonly explainedWith?: readonly ComponentType[];
}

/** A question the agent must not ask again this session (US-22). */
export interface AlreadyAskedQuestion {
  readonly concept: ConceptId;
  /** hashAnswerKey-style key of the normalised question text (FD rule 2). */
  readonly questionKey: string;
  readonly question: string;
  readonly skipped: boolean;
}

export interface RecordSummaryForAgent {
  /** Only concepts the session has touched; a concept missing here is new (diagnose-first). */
  readonly concepts: readonly ConceptSummaryForAgent[];
  readonly alreadyAsked: readonly AlreadyAskedQuestion[];
}

export const EMPTY_RECORD_SUMMARY: RecordSummaryForAgent = Object.freeze({
  concepts: Object.freeze([]),
  alreadyAsked: Object.freeze([]),
});
