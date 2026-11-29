/**
 * C4 prediction: the student predicts what code will do, then the actual result is added and both
 * show side by side (FR-2.7, FR-5, US-21, US-29). "before" is the diagnostic question for a new
 * concept; "after" is asked at End session.
 */
import { Type, type Static } from "typebox";
import { CONFIG } from "../../shared/config";
import { CodeRef } from "../../shared/schemas";
import type { ComponentTypeDefinition } from "../registry/definition";
import { ChoiceIndex, OPTION_LETTERS } from "../multiple-choice/schema";

export const PREDICTION = "prediction";

const Text = Type.String({ minLength: 1 });

export const PredictionPhase = Type.Union([Type.Literal("before"), Type.Literal("after")]);
export type PredictionPhase = Static<typeof PredictionPhase>;

export const PredictionFields = Type.Object(
  {
    phase: PredictionPhase,
    situation: Text,
    /** Without options the student writes a short prediction. */
    options: Type.Optional(Type.Array(Text, { minItems: 2, maxItems: OPTION_LETTERS.length, uniqueItems: true })),
    codeRef: CodeRef,
  },
  { additionalProperties: false },
);
export type PredictionFields = Static<typeof PredictionFields>;

export const PredictionResponse = Type.Union([
  Type.Object({ choice: ChoiceIndex }, { additionalProperties: false }),
  Type.Object({ text: Type.String({ minLength: 1, maxLength: CONFIG.cards.predictionTextMaxChars }) }, { additionalProperties: false }),
]);
export type PredictionResponse = Static<typeof PredictionResponse>;

/** The predicted text: the chosen option, or the student's own words. Undefined for a choice with no such option. */
export function predictionText(fields: Pick<PredictionFields, "options">, prediction: PredictionResponse): string | undefined {
  return "choice" in prediction ? fields.options?.[prediction.choice] : prediction.text;
}

export const predictionDefinition: ComponentTypeDefinition<PredictionFields, PredictionResponse> = {
  type: PREDICTION,
  fields: PredictionFields,
  response: PredictionResponse,
  isExercise: true,
  refersToCode: true,
  // A prediction has no answer key until the actual result arrives; the question identifies it
  // for "already asked" (FD rule 2).
  answerKey: (fields) => ({ question: [fields.situation, ...(fields.options ?? [])].join("\n"), key: "" }),
};
