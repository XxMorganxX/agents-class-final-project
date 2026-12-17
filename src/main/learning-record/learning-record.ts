/**
 * C15 Learning Record, the event store (FR-6, Q13 A): an append-only, in-memory list of what
 * happened to the student this session. It is the agent's only working state (FR-0.5), empty at
 * every launch (FR-6.4), and only the Session Orchestrator appends to it (dependency rule 4).
 *
 * Labels, hints, prediction pairs, metrics and the summary are pure functions over these events
 * (`rules.ts`). Each event is mirrored to the event log as metadata only: kinds, ids, grade kinds and
 * timings, never the question text or the student's answer (NFR-4.2).
 */
import type { CardId, ComponentType, ConceptId, Grade, Iso } from "../../shared/schemas";
import type { EventLog, LogMeta } from "../event-log/event-log";

export type PredictionPhase = "before" | "after";

/**
 * The design's events (component-methods.md, C15), with two additions on `question-asked` (D-61):
 * `question` and `questionKey`, because the agent summary must list the questions already asked and
 * the "already asked" rule matches by key (FD rule 2, D-46); and `phase` for prediction cards, so a
 * skipped "after" card still pairs as "after: skipped" (US-29).
 */
export type LearningEvent =
  | {
      readonly kind: "question-asked";
      readonly cardId: CardId;
      readonly concept: ConceptId;
      readonly type: ComponentType;
      readonly question: string;
      readonly questionKey: string;
      readonly phase?: PredictionPhase;
      readonly at: Iso;
    }
  | { readonly kind: "explained"; readonly cardId: CardId; readonly concept: ConceptId; readonly type: ComponentType; readonly at: Iso }
  /** The answer text itself goes only to the debug log. */
  | { readonly kind: "answered"; readonly cardId: CardId; readonly at: Iso }
  | { readonly kind: "graded"; readonly cardId: CardId; readonly grade: Grade; readonly at: Iso }
  | { readonly kind: "skipped"; readonly cardId: CardId; readonly reason: "student" | "timeout"; readonly at: Iso }
  | { readonly kind: "disputed"; readonly cardId: CardId; readonly at: Iso }
  | { readonly kind: "prediction-made"; readonly cardId: CardId; readonly concept: ConceptId; readonly phase: PredictionPhase; readonly at: Iso }
  | { readonly kind: "actual-result-added"; readonly cardId: CardId; readonly source: "student" | "builder-test-run"; readonly at: Iso }
  | { readonly kind: "card-closed"; readonly cardId: CardId; readonly openMs: number; readonly at: Iso }
  | { readonly kind: "turn-ended"; readonly at: Iso };

export interface LearningRecordDeps {
  readonly log: EventLog;
}

export class LearningRecord {
  private readonly list: LearningEvent[] = [];

  constructor(private readonly deps: LearningRecordDeps) {}

  /**
   * Only the Session Orchestrator calls this. Each event is copied and frozen all the way down as it
   * goes in, so neither the caller's object (a grade also sits on the card) nor a reader can change it.
   */
  append(event: LearningEvent): void {
    this.list.push(deepFreeze(structuredClone(event)));
    this.deps.log.logEvent("learning-event", metadataOf(event));
  }

  /** A copy, so no caller can change the record. */
  events(): readonly LearningEvent[] {
    return [...this.list];
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
}

/** What the metadata log may hold about an event: no question text, no answer, no hit or missed points. */
function metadataOf(event: LearningEvent): LogMeta {
  switch (event.kind) {
    case "question-asked":
      return { event: event.kind, cardId: event.cardId, concept: event.concept, componentType: event.type, ...(event.phase ? { phase: event.phase } : {}) };
    case "explained":
      return { event: event.kind, cardId: event.cardId, concept: event.concept, componentType: event.type };
    case "graded": {
      const grade = event.grade;
      const detail: LogMeta =
        grade.kind === "right-wrong"
          ? { correct: grade.correct }
          : grade.kind === "checklist"
            ? { verdict: grade.verdict }
            : grade.kind === "prediction"
              ? { outcome: grade.outcome }
              : { reason: grade.reason };
      return { event: event.kind, cardId: event.cardId, gradeKind: grade.kind, ...detail };
    }
    case "skipped":
      return { event: event.kind, cardId: event.cardId, reason: event.reason };
    case "prediction-made":
      return { event: event.kind, cardId: event.cardId, concept: event.concept, phase: event.phase };
    case "actual-result-added":
      return { event: event.kind, cardId: event.cardId, source: event.source };
    case "card-closed":
      return { event: event.kind, cardId: event.cardId, openMs: event.openMs };
    case "answered":
    case "disputed":
      return { event: event.kind, cardId: event.cardId };
    case "turn-ended":
      return { event: event.kind };
  }
}
