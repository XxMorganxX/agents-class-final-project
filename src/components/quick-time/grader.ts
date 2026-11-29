/**
 * C4 quick-time grader (main only): right or wrong like multiple choice; a countdown that ran out is
 * a skip for timeout, never wrong (FR-3.5, US-20).
 */
import { err, ok } from "../../shared/result";
import { check } from "../../shared/schemas";
import type { MainComponentType } from "../registry/component-registry";
import { gradeChoice } from "../multiple-choice/grader";
import { QuickTimeResponse, quickTimeDefinition, type QuickTimeFields } from "./schema";

export function quickTimeType(): MainComponentType<QuickTimeFields, QuickTimeResponse> {
  return {
    ...quickTimeDefinition,
    grade: async ({ fields, response }) => {
      const checked = check(QuickTimeResponse, response);
      if (!checked.ok) return err({ kind: "invalid-response", problems: checked.error });
      if ("timedOut" in checked.value) return ok({ kind: "skipped", reason: "timeout" });
      return gradeChoice(fields, checked.value);
    },
  };
}
