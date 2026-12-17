/**
 * C4 multiple-choice: four options, one right (FR-2.7, FR-4.1, US-18). Process-neutral: the window
 * reads these types, main validates and grades with them.
 *
 * `codeRef` and `needsBuilderVerification` live inside `fields`, because `show_component`'s
 * parameters are `{ type, concept, fields }` (C3, D-23).
 */
import { Type, type Static } from "typebox";
import { CodeRef, type SchemaError } from "../../shared/schemas";
import type { AnswerKey, ComponentTypeDefinition } from "../registry/definition";

export const MULTIPLE_CHOICE = "multiple-choice";

/** The mock-up's option letters. Their count is the option count, fixed by the design ("options[4]"). */
export const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

const Text = Type.String({ minLength: 1 });

export const ChoiceIndex = Type.Integer({ minimum: 0, maximum: OPTION_LETTERS.length - 1 });

/** The fields multiple-choice and quick-time share (quick-time is "multiple choice with a time limit"). */
export const choiceQuestionProperties = {
  question: Text,
  /** Unique: a repeat of the right option would be graded wrong when picked. */
  options: Type.Array(Text, { minItems: OPTION_LETTERS.length, maxItems: OPTION_LETTERS.length, uniqueItems: true }),
  correctIndex: ChoiceIndex,
  /** Why the right option is right; shown after a right answer or "Show me the answer". */
  explanation: Text,
  /** The answer key depends on run-time behaviour; C10 holds the card until the Builder agrees (US-24). */
  needsBuilderVerification: Type.Boolean(),
  /** A receipt from `ask_builder` that already covers this question and key. */
  verificationReceiptId: Type.Optional(Text),
  codeRef: CodeRef,
};

/**
 * "Which approach would you have picked?" (US-18). `correctIndex` is the option Claude actually
 * built, and `claudeBuilt` says what it built; the card shows it beside the student's pick.
 */
export const ArchitectureCompare = Type.Object({ claudeBuilt: Text }, { additionalProperties: false });

export const MultipleChoiceFields = Type.Object(
  { ...choiceQuestionProperties, architectureCompare: Type.Optional(ArchitectureCompare) },
  { additionalProperties: false },
);
export type MultipleChoiceFields = Static<typeof MultipleChoiceFields>;

export const ChoiceResponse = Type.Object({ choice: ChoiceIndex }, { additionalProperties: false });
export type ChoiceResponse = Static<typeof ChoiceResponse>;

export interface ChoiceQuestion {
  readonly question: string;
  readonly options: readonly string[];
  readonly correctIndex: number;
}

/** GRD-11: options that differ only in spaces at the ends look the same, and picking the copy would be graded wrong. */
export function repeatedOptions(fields: ChoiceQuestion): SchemaError[] {
  const options = fields.options.map((option) => option.trim());
  return new Set(options).size === options.length ? [] : [{ path: "options", message: "must all be different, ignoring spaces at the ends" }];
}

/** The question with its lettered options, and the right option, for receipt hashes and "already asked". */
export function choiceAnswerKey(fields: ChoiceQuestion): AnswerKey {
  const lines = fields.options.map((option, index) => `${OPTION_LETTERS[index] ?? "?"}. ${option}`);
  const letter = OPTION_LETTERS[fields.correctIndex] ?? "?";
  return { question: [fields.question, ...lines].join("\n"), key: `${letter}. ${fields.options[fields.correctIndex] ?? ""}` };
}

export const multipleChoiceDefinition: ComponentTypeDefinition<MultipleChoiceFields, ChoiceResponse> = {
  type: MULTIPLE_CHOICE,
  fields: MultipleChoiceFields,
  response: ChoiceResponse,
  isExercise: true,
  refersToCode: true,
  fieldProblems: repeatedOptions,
  answerKey: choiceAnswerKey,
};
