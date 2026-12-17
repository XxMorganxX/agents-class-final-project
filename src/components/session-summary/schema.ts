/**
 * C4 session-summary: what the student showed this session, built by C15 from the learning record,
 * never by the model (FR-6.3, US-31). Display-only.
 *
 * U4 owns the field schema; U5's `buildSummary` returns a value of this type (D-33). Concept titles
 * aren't stored: the card looks them up in config.
 */
import { Type, type Static } from "typebox";
import { CardId, ComponentType, ConceptId, MasteryLabel } from "../../shared/schemas";
import type { ComponentTypeDefinition } from "../registry/definition";

export const SESSION_SUMMARY = "session-summary";

const Count = Type.Integer({ minimum: 0 });
const NonNegative = Type.Number({ minimum: 0 });

/** One half of a concept's before-and-after check (C15 `PredictionPair`). */
export const PairResult = Type.Union([
  Type.Literal("right"),
  Type.Literal("wrong"),
  Type.Literal("no-result"),
  Type.Literal("skipped"),
  Type.Literal("not-asked"),
]);
export type PairResult = Static<typeof PairResult>;

export const PredictionPair = Type.Object({ concept: ConceptId, before: PairResult, after: PairResult }, { additionalProperties: false });
export type PredictionPair = Static<typeof PredictionPair>;

/** The four metrics of US-31 (C15 `SessionMetrics`; formulas are FD rule 10). */
export const SessionMetrics = Type.Object(
  {
    prediction: Type.Object({ beforeRight: Count, afterRight: Count, pairs: Count }, { additionalProperties: false }),
    comprehension: Type.Object({ teachBacks: Count, gotItOrPartly: Count }, { additionalProperties: false }),
    interruption: Type.Object({ medianOpenMs: NonNegative, skipped: Count, cardsPerTurn: NonNegative }, { additionalProperties: false }),
    efficiency: Type.Object(
      { haikuUsd: NonNegative, builderCalls: Count, videos: Count, predictionGain: Type.Number({ minimum: -1, maximum: 1 }) },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);
export type SessionMetrics = Static<typeof SessionMetrics>;

export const SummaryConcept = Type.Object(
  { concept: ConceptId, label: MasteryLabel, before: PairResult, after: PairResult },
  { additionalProperties: false },
);
export type SummaryConcept = Static<typeof SummaryConcept>;

export const DisputedGrade = Type.Object({ cardId: CardId, concept: ConceptId, type: ComponentType }, { additionalProperties: false });
export type DisputedGrade = Static<typeof DisputedGrade>;

export const SessionSummary = Type.Object(
  {
    /** The mock-up's "38 min". */
    durationMs: NonNegative,
    /** Concepts covered, with label and before-and-after results. */
    concepts: Type.Array(SummaryConcept),
    /** Covered concepts still not solid. */
    stillWeak: Type.Array(ConceptId),
    /** US-26: the summary lists disputed grades. */
    disputes: Type.Array(DisputedGrade),
    /** Exercises answered (not skipped); the mock-up's "9 cards answered, 2 skipped". */
    cardsAnswered: Count,
    /** The name beside the model cost: "Haiku", or "Model" on OpenAI (SUM-2). */
    modelName: Type.String({ minLength: 1 }),
    metrics: SessionMetrics,
  },
  { additionalProperties: false },
);
export type SessionSummary = Static<typeof SessionSummary>;

export const sessionSummaryDefinition: ComponentTypeDefinition<SessionSummary, never> = {
  type: SESSION_SUMMARY,
  fields: SessionSummary,
  response: null,
  isExercise: false,
  refersToCode: false,
};
