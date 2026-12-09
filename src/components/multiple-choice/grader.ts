/**
 * C4 multiple-choice grader (main only): right or wrong, no model call (FR-4.1, US-18). Only the
 * first response is graded; C9 enforces that.
 */
import { err, ok, type Result } from "../../shared/result";
import { check, type Grade } from "../../shared/schemas";
import type { GradeError, MainComponentType } from "../registry/component-registry";
import { ChoiceResponse, multipleChoiceDefinition, type ChoiceQuestion, type MultipleChoiceFields } from "./schema";

type RightWrong = Extract<Grade, { kind: "right-wrong" }>;

/** Pure. Correct exactly when the choice is `correctIndex`. A response that isn't an offered option is refused. */
export function gradeChoice(fields: ChoiceQuestion & { readonly explanation: string }, response: unknown): Result<RightWrong, GradeError> {
  const checked = check(ChoiceResponse, response);
  if (!checked.ok) return err({ kind: "invalid-response", problems: checked.error });
  if (checked.value.choice >= fields.options.length) {
    return err({ kind: "invalid-response", problems: [{ path: "choice", message: "is not one of the card's options" }] });
  }
  return ok({
    kind: "right-wrong",
    correct: checked.value.choice === fields.correctIndex,
    correctAnswer: fields.options[fields.correctIndex] ?? "",
    explanation: fields.explanation,
  });
}

export function multipleChoiceType(): MainComponentType<MultipleChoiceFields, ChoiceResponse> {
  return {
    ...multipleChoiceDefinition,
    grade: async ({ fields, response }) => gradeChoice(fields, response),
  };
}
