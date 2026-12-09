/**
 * A test-only lesson component type (US-13: "adding a test-only component type needs no change to the
 * agent loop, feed, grading flow or session record"). It registers through the same C3 registry as the
 * eight core types and grades deterministically without a model.
 */
import { Type, type Static } from "typebox";
import type { MainComponentType } from "../../src/components/registry/component-registry";
import { ok } from "../../src/shared/result";

export const TestFlashcardFields = Type.Object(
  {
    front: Type.String({ minLength: 1 }),
    back: Type.String({ minLength: 1 }),
  },
  { additionalProperties: false },
);
export type TestFlashcardFields = Static<typeof TestFlashcardFields>;

export const TestFlashcardResponse = Type.Object({ knewIt: Type.Boolean() }, { additionalProperties: false });
export type TestFlashcardResponse = Static<typeof TestFlashcardResponse>;

export function testFlashcardType(type = "test-flashcard"): MainComponentType<TestFlashcardFields, TestFlashcardResponse> {
  return {
    type,
    fields: TestFlashcardFields,
    response: TestFlashcardResponse,
    isExercise: true,
    refersToCode: false,
    answerKey: (fields) => ({ question: fields.front, key: fields.back }),
    grade: async ({ fields, response }) =>
      ok({ kind: "right-wrong", correct: response.knewIt, correctAnswer: fields.back, explanation: "Self-graded flashcard." }),
  };
}

/** A display-only test type: no response, no grader. */
export function testNoteType(type = "test-note"): MainComponentType<{ text: string }, never> {
  return {
    type,
    fields: Type.Object({ text: Type.String() }, { additionalProperties: false }),
    response: null,
    isExercise: false,
    refersToCode: false,
  };
}
