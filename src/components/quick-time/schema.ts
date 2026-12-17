/**
 * C4 quick-time: a multiple-choice question with a countdown (FR-2.7, US-20). A timeout is a skip,
 * never a wrong answer.
 *
 * The countdown length isn't a model field: the card reads `cadence.quickTimeCountdownSeconds` from
 * config, so the model can't change it (US-20 "the countdown length is in the config module"; D-32).
 */
import { Type, type Static } from "typebox";
import type { ComponentTypeDefinition } from "../registry/definition";
import { ChoiceIndex, choiceAnswerKey, choiceQuestionProperties, repeatedOptions } from "../multiple-choice/schema";

export const QUICK_TIME = "quick-time";

export const QuickTimeFields = Type.Object({ ...choiceQuestionProperties }, { additionalProperties: false });
export type QuickTimeFields = Static<typeof QuickTimeFields>;

export const QuickTimeResponse = Type.Union([
  Type.Object({ choice: ChoiceIndex }, { additionalProperties: false }),
  Type.Object({ timedOut: Type.Literal(true) }, { additionalProperties: false }),
]);
export type QuickTimeResponse = Static<typeof QuickTimeResponse>;

export const quickTimeDefinition: ComponentTypeDefinition<QuickTimeFields, QuickTimeResponse> = {
  type: QUICK_TIME,
  fields: QuickTimeFields,
  response: QuickTimeResponse,
  isExercise: true,
  refersToCode: true,
  fieldProblems: repeatedOptions,
  answerKey: choiceAnswerKey,
};
