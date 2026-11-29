import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeTutorModel } from "../../../test/fakes";
import { arbChoiceIndex, arbMultipleChoiceFields } from "../../../test/support/component-arbitraries";
import { gradeChoice, multipleChoiceType } from "./grader";
import { choiceAnswerKey, type MultipleChoiceFields } from "./schema";

const fields: MultipleChoiceFields = {
  question: 'Sam opens the chat in two tabs. What does clients.get("sam") hold?',
  options: ["One socket.", "A Set with two sockets, one per tab.", "Two Map entries.", "Nothing yet."],
  correctIndex: 1,
  explanation: "clients.get(id).add(ws) adds each new socket to Sam's existing Set.",
  needsBuilderVerification: false,
  codeRef: { filePath: "server/hub.js", startLine: 12, endLine: 18 },
};

/** A model that fails the test if a grader calls it: right/wrong grading needs no model. */
const noModel = () => new FakeTutorModel({});
const signal = () => new AbortController().signal;

describe("multiple-choice grading (US-18, FR-4.1)", () => {
  it("grades the right option as correct, with the right answer and why", async () => {
    const result = await multipleChoiceType().grade!({ fields, response: { choice: 1 }, model: noModel(), signal: signal() });
    expect(result).toEqual({
      ok: true,
      value: { kind: "right-wrong", correct: true, correctAnswer: "A Set with two sockets, one per tab.", explanation: fields.explanation },
    });
  });

  it("grades any other option as wrong", async () => {
    const result = await multipleChoiceType().grade!({ fields, response: { choice: 0 }, model: noModel(), signal: signal() });
    expect(result.ok && result.value).toMatchObject({ kind: "right-wrong", correct: false });
  });

  it("is correct exactly when the choice equals correctIndex (property)", () => {
    fc.assert(
      fc.property(arbMultipleChoiceFields, arbChoiceIndex, (f, choice) => {
        const result = gradeChoice(f, { choice });
        expect(result.ok && result.value).toEqual({
          kind: "right-wrong",
          correct: choice === f.correctIndex,
          correctAnswer: f.options[f.correctIndex],
          explanation: f.explanation,
        });
      }),
    );
  });

  it("refuses a response that isn't one of the four options, instead of grading it", () => {
    for (const response of [{ choice: 4 }, { choice: -1 }, { choice: 1.5 }, {}, { choice: "B" }, null]) {
      const result = gradeChoice(fields, response);
      expect(result.ok, JSON.stringify(response)).toBe(false);
      expect(!result.ok && result.error.kind).toBe("invalid-response");
    }
  });
});

describe("multiple-choice answer key (US-24 receipts, FD rule 2 'already asked')", () => {
  it("is the question with its lettered options, and the right option", () => {
    expect(choiceAnswerKey(fields)).toEqual({
      question: `${fields.question}\nA. One socket.\nB. A Set with two sockets, one per tab.\nC. Two Map entries.\nD. Nothing yet.`,
      key: "B. A Set with two sockets, one per tab.",
    });
  });

  it("changes when any option or the right answer changes", () => {
    fc.assert(
      fc.property(arbMultipleChoiceFields, arbChoiceIndex, (f, index) => {
        const changed = { ...f, options: f.options.map((o, i) => (i === index ? `${o}!` : o)) };
        expect(choiceAnswerKey(changed).question).not.toBe(choiceAnswerKey(f).question);
        const moved = { ...f, correctIndex: (f.correctIndex + 1) % f.options.length };
        expect(choiceAnswerKey(moved).key).not.toBe(choiceAnswerKey(f).key);
      }),
    );
  });
});
