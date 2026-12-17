/**
 * C4 written-response ("Explain it back"): the student explains code in their own words and is
 * graded against a checklist drafted in the same call that wrote the question (FR-4.2, US-19).
 */
import { Type, type Static } from "typebox";
import { CONFIG } from "../../shared/config";
import { CodeRef } from "../../shared/schemas";
import type { ComponentTypeDefinition } from "../registry/definition";

export const WRITTEN_RESPONSE = "written-response";

const Text = Type.String({ minLength: 1 });

export const WrittenResponseFields = Type.Object(
  {
    prompt: Text,
    checklist: Type.Array(Text, { minItems: 1, maxItems: CONFIG.cards.checklistMaxPoints, uniqueItems: true }),
    codeRef: CodeRef,
    /** As on multiple choice. The checklist is checked either way (PIP-5), so a receipt saves a second check. */
    needsBuilderVerification: Type.Optional(Type.Boolean()),
    verificationReceiptId: Type.Optional(Text),
  },
  { additionalProperties: false },
);
export type WrittenResponseFields = Static<typeof WrittenResponseFields>;

export const WrittenResponse = Type.Object(
  { text: Type.String({ minLength: 1, maxLength: CONFIG.cards.writtenAnswerMaxChars }) },
  { additionalProperties: false },
);
export type WrittenResponse = Static<typeof WrittenResponse>;

export const writtenResponseDefinition: ComponentTypeDefinition<WrittenResponseFields, WrittenResponse> = {
  type: WRITTEN_RESPONSE,
  fields: WrittenResponseFields,
  response: WrittenResponse,
  isExercise: true,
  refersToCode: true,
  answerKey: (fields) => ({ question: fields.prompt, key: fields.checklist.join("\n") }),
};
