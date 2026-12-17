/**
 * fast-check arbitraries for the eight C4 lesson component types (U4): valid fields and responses
 * per type. U3 (pipeline validation) and U5 (orchestrator) reuse them.
 */
import fc from "fast-check";
import { CONFIG } from "../../src/shared/config";
import type { ChartFields, DataGraphicFields, TableFields } from "../../src/components/data-graphic/schema";
import type { ExplanationFields } from "../../src/components/explanation/schema";
import { OPTION_LETTERS, type ChoiceResponse, type MultipleChoiceFields } from "../../src/components/multiple-choice/schema";
import type { PredictionFields, PredictionResponse } from "../../src/components/prediction/schema";
import type { QuickTimeFields, QuickTimeResponse } from "../../src/components/quick-time/schema";
import type { PairResult, SessionSummary } from "../../src/components/session-summary/schema";
import type { SystemDesignGraphFields } from "../../src/components/system-design-graph/schema";
import type { WrittenResponse, WrittenResponseFields } from "../../src/components/written-response/schema";
import { arbCardId, arbCodeRef, arbComponentType, arbConceptId, arbNonEmptyText } from "./arbitraries";

const noNegativeZero = (n: number) => n + 0;
const optionCount = OPTION_LETTERS.length;

export const arbChoiceIndex = fc.integer({ min: 0, max: optionCount - 1 });
// Options are unique (the schemas say uniqueItems), so a repeat of the right option can't be graded wrong.
const arbOptions = fc.uniqueArray(arbNonEmptyText, { minLength: optionCount, maxLength: optionCount });

const choiceRequired = ["question", "options", "correctIndex", "explanation", "needsBuilderVerification", "codeRef"] as const;

export const arbQuickTimeFields: fc.Arbitrary<QuickTimeFields> = fc.record(
  {
    question: arbNonEmptyText,
    options: arbOptions,
    correctIndex: arbChoiceIndex,
    explanation: arbNonEmptyText,
    needsBuilderVerification: fc.boolean(),
    verificationReceiptId: arbNonEmptyText,
    codeRef: arbCodeRef,
  },
  { requiredKeys: [...choiceRequired] },
);

export const arbMultipleChoiceFields: fc.Arbitrary<MultipleChoiceFields> = fc.record(
  {
    question: arbNonEmptyText,
    options: arbOptions,
    correctIndex: arbChoiceIndex,
    explanation: arbNonEmptyText,
    needsBuilderVerification: fc.boolean(),
    verificationReceiptId: arbNonEmptyText,
    codeRef: arbCodeRef,
    architectureCompare: fc.record({ claudeBuilt: arbNonEmptyText }),
  },
  { requiredKeys: [...choiceRequired] },
);

export const arbChoiceResponse: fc.Arbitrary<ChoiceResponse> = fc.record({ choice: arbChoiceIndex });

export const arbQuickTimeResponse: fc.Arbitrary<QuickTimeResponse> = fc.oneof(
  arbChoiceResponse,
  fc.constant({ timedOut: true as const }),
);

export const arbExplanationFields: fc.Arbitrary<ExplanationFields> = fc.record({
  title: arbNonEmptyText,
  text: arbNonEmptyText,
  codeRef: arbCodeRef,
  terms: fc.array(fc.record({ term: arbNonEmptyText, definition: arbNonEmptyText }), { maxLength: 3 }),
});

export const arbWrittenResponseFields: fc.Arbitrary<WrittenResponseFields> = fc.record({
  prompt: arbNonEmptyText,
  checklist: fc.uniqueArray(arbNonEmptyText, { minLength: 1, maxLength: CONFIG.cards.checklistMaxPoints }),
  codeRef: arbCodeRef,
});

export const arbWrittenResponse: fc.Arbitrary<WrittenResponse> = fc.record({
  text: fc.string({ minLength: 1, maxLength: 80 }),
});

export const arbSystemDesignGraphFields: fc.Arbitrary<SystemDesignGraphFields> = fc.record(
  { title: arbNonEmptyText, mermaid: arbNonEmptyText, caption: arbNonEmptyText },
  { requiredKeys: ["title", "mermaid"] },
);

const arbNumber = fc.double({ min: -1e6, max: 1e6, noNaN: true, noDefaultInfinity: true }).map(noNegativeZero);
const maxRows = CONFIG.cards.dataGraphicMaxRows;
const maxColumns = CONFIG.cards.dataTableMaxColumns;

export const arbChartFields: fc.Arbitrary<ChartFields> = fc.record(
  {
    kind: fc.constantFrom("bar" as const, "line" as const),
    title: arbNonEmptyText,
    valueLabel: arbNonEmptyText,
    points: fc.array(fc.record({ label: arbNonEmptyText, value: arbNumber }), { minLength: 1, maxLength: maxRows }),
    caption: arbNonEmptyText,
  },
  { requiredKeys: ["kind", "title", "points"] },
);

/** A table whose rows have at most `cells` cells each, whatever the number of columns. */
const arbTableWith = (columns: number, cells: number): fc.Arbitrary<TableFields> =>
  fc.record(
    {
      kind: fc.constant("table" as const),
      title: arbNonEmptyText,
      columns: fc.array(arbNonEmptyText, { minLength: columns, maxLength: columns }),
      rows: fc.array(fc.array(fc.oneof(fc.string({ maxLength: 12 }), arbNumber), { minLength: 1, maxLength: cells }), { minLength: 1, maxLength: maxRows }),
      caption: arbNonEmptyText,
    },
    { requiredKeys: ["kind", "title", "columns", "rows"] },
  );
const arbColumnCount = fc.integer({ min: 2, max: maxColumns });

export const arbTableFields: fc.Arbitrary<TableFields> = arbColumnCount.chain((columns) => arbTableWith(columns, columns));
/** Like a table, but its rows may be longer than its columns (not valid then, DAT-2). */
export const arbTableShaped: fc.Arbitrary<TableFields> = arbColumnCount.chain((columns) => arbTableWith(columns, maxColumns));

export const arbDataGraphicFields: fc.Arbitrary<DataGraphicFields> = fc.oneof(arbChartFields, arbTableFields);

export const arbPredictionFields: fc.Arbitrary<PredictionFields> = fc.record(
  {
    phase: fc.constantFrom("before" as const, "after" as const),
    situation: arbNonEmptyText,
    options: fc.uniqueArray(arbNonEmptyText, { minLength: 2, maxLength: optionCount }),
    codeRef: arbCodeRef,
  },
  { requiredKeys: ["phase", "situation", "codeRef"] },
);

export const arbPredictionResponse: fc.Arbitrary<PredictionResponse> = fc.oneof(
  fc.record({ choice: arbChoiceIndex }),
  fc.record({ text: fc.string({ minLength: 1, maxLength: CONFIG.cards.predictionTextMaxChars }) }),
);

const arbPairResult: fc.Arbitrary<PairResult> = fc.constantFrom("right", "wrong", "no-result", "skipped", "not-asked");
const arbCount = fc.nat({ max: 50 });
const arbNonNegative = fc.double({ min: 0, max: 1e6, noNaN: true }).map(noNegativeZero);

export const arbSessionSummary: fc.Arbitrary<SessionSummary> = fc.record({
  durationMs: arbNonNegative,
  concepts: fc.array(
    fc.record({
      concept: arbConceptId,
      label: fc.constantFrom("not-yet-shown" as const, "shaky" as const, "solid" as const),
      before: arbPairResult,
      after: arbPairResult,
    }),
    { maxLength: 5 },
  ),
  stillWeak: fc.array(arbConceptId, { maxLength: 3 }),
  disputes: fc.array(fc.record({ cardId: arbCardId, concept: arbConceptId, type: arbComponentType }), { maxLength: 3 }),
  cardsAnswered: arbCount,
  modelName: fc.constantFrom("Haiku", "Model"),
  metrics: fc.record({
    prediction: fc.record({ beforeRight: arbCount, afterRight: arbCount, pairs: arbCount }),
    comprehension: fc.record({ teachBacks: arbCount, gotItOrPartly: arbCount }),
    interruption: fc.record({ medianOpenMs: arbNonNegative, skipped: arbCount, cardsPerTurn: arbNonNegative }),
    efficiency: fc.record({
      haikuUsd: fc.double({ min: 0, max: 5, noNaN: true }).map(noNegativeZero),
      builderCalls: arbCount,
      videos: arbCount,
      predictionGain: fc.double({ min: -1, max: 1, noNaN: true }).map(noNegativeZero),
    }),
  }),
});

/** Valid fields and (for answered types) a valid response, per core type name. */
export const CORE_TYPE_ARBITRARIES: Readonly<Record<string, { fields: fc.Arbitrary<unknown>; response?: fc.Arbitrary<unknown> }>> = {
  explanation: { fields: arbExplanationFields },
  "multiple-choice": { fields: arbMultipleChoiceFields, response: arbChoiceResponse },
  "written-response": { fields: arbWrittenResponseFields, response: arbWrittenResponse },
  "quick-time": { fields: arbQuickTimeFields, response: arbQuickTimeResponse },
  "system-design-graph": { fields: arbSystemDesignGraphFields },
  "data-graphic": { fields: arbDataGraphicFields },
  prediction: { fields: arbPredictionFields, response: arbPredictionResponse },
  "session-summary": { fields: arbSessionSummary },
};
