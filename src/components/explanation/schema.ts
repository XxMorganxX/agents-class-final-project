/**
 * C4 explanation: short text tied to the exact lines (FR-2.7, US-14). Display-only. The snippet
 * itself comes from C10's CodeSnapshot (`CardView.snapshot`), not from the model.
 */
import { Type, type Static } from "typebox";
import { CodeRef } from "../../shared/schemas";
import type { ComponentTypeDefinition } from "../registry/definition";

export const EXPLANATION = "explanation";

const Text = Type.String({ minLength: 1 });

export const Term = Type.Object({ term: Text, definition: Text }, { additionalProperties: false });
export type Term = Static<typeof Term>;

export const ExplanationFields = Type.Object(
  {
    /** The card's heading (the mock-up's "Why a Map of Sets"). */
    title: Text,
    text: Text,
    codeRef: CodeRef,
    /** Technical terms defined on first use in the session (US-14). */
    terms: Type.Array(Term),
  },
  { additionalProperties: false },
);
export type ExplanationFields = Static<typeof ExplanationFields>;

export const explanationDefinition: ComponentTypeDefinition<ExplanationFields, never> = {
  type: EXPLANATION,
  fields: ExplanationFields,
  response: null,
  isExercise: false,
  refersToCode: true,
};
