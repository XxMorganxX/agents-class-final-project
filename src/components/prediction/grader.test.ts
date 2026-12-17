import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeTutorModel } from "../../../test/fakes";
import { arbNonEmptyText } from "../../../test/support/arbitraries";
import { CONFIG } from "../../shared/config";
import { PredictionJudgement } from "../../shared/schemas";
import { judgePrediction, type ActualResult } from "./grader";
import type { PredictionFields } from "./schema";

const withOptions: PredictionFields = {
  phase: "before",
  situation: 'Ana and Sam join #general, and Sam has two tabs open. Ana sends "hi". How many sockets receive it?',
  options: ["1", "2", "3", "4"],
  codeRef: { filePath: "server/rooms.js", startLine: 4, endLine: 19 },
};
const freeText: PredictionFields = { ...withOptions, options: undefined };
const fromTests = (text: string): ActualResult => ({ text, source: "builder-test-run" });
const signal = () => new AbortController().signal;

describe("judgePrediction (FD rule 3, US-21, US-29)", () => {
  it("judges an option prediction without a model when the actual result names one of the options", async () => {
    const model = new FakeTutorModel({});
    expect(await judgePrediction({ fields: withOptions, prediction: { choice: 2 }, actual: fromTests(" 3 "), model, signal: signal() })).toEqual({
      ok: true,
      value: { kind: "prediction", outcome: "right" },
    });
    expect(await judgePrediction({ fields: withOptions, prediction: { choice: 1 }, actual: fromTests("3"), model, signal: signal() })).toEqual({
      ok: true,
      value: { kind: "prediction", outcome: "wrong" },
    });
    expect(model.requests).toEqual([]);
  });

  it("is right exactly when the matching option is the one picked (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(arbNonEmptyText.filter((s) => s.trim() !== ""), { minLength: 2, maxLength: 4, selector: (s) => s.trim().toLowerCase() }), fc.nat(), fc.nat(), async (options, pick, actualIndex) => {
        const fields = { ...withOptions, options };
        const choice = pick % options.length;
        const actual = options[actualIndex % options.length]!;
        const result = await judgePrediction({ fields, prediction: { choice }, actual: fromTests(actual.toUpperCase()), model: new FakeTutorModel({}), signal: signal() });
        expect(result).toEqual({ ok: true, value: { kind: "prediction", outcome: choice === actualIndex % options.length ? "right" : "wrong" } });
      }),
    );
  });

  it("asks the model to judge a free-text prediction, with the config prompts", async () => {
    const model = new FakeTutorModel({ json: [{ value: { outcome: "right" } }] });
    const result = await judgePrediction({
      fields: freeText,
      prediction: { text: "Three: Ana's tab and both of Sam's" },
      actual: { text: "3 sockets got the message", source: "student" },
      model,
      signal: signal(),
    });
    expect(result).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
    const request = model.lastRequest;
    if (request?.method !== "generateJson") throw new Error("expected a generateJson call");
    expect(request.schema).toBe(PredictionJudgement);
    expect(request.request.system).toBe(CONFIG.prompts.predictionJudgeSystem);
    expect(request.request.maxTokens).toBe(CONFIG.maxTokens.predictionJudge);
    for (const part of [freeText.situation, "Three: Ana's tab and both of Sam's", "3 sockets got the message"]) expect(request.request.user).toContain(part);
  });

  it("has the model compare the prediction with the result before it picks an outcome (GRD-9)", () => {
    const system = CONFIG.prompts.predictionJudgeSystem;
    const reply = system.slice(system.indexOf("Reply with JSON only"));
    expect(reply.indexOf('"comparison"')).toBeGreaterThan(-1);
    expect(reply.indexOf('"comparison"')).toBeLessThan(reply.indexOf('"outcome"'));
    expect(Object.keys(PredictionJudgement.properties)).toEqual(["comparison", "outcome"]);
  });

  it("keeps only the outcome: the comparison can repeat the student's answer (GRD-9, NFR-4.2)", async () => {
    const model = new FakeTutorModel({ json: [{ value: { comparison: "The student said three and three got it.", outcome: "right" } }] });
    const result = await judgePrediction({ fields: freeText, prediction: { text: "Three" }, actual: fromTests("3 sockets"), model, signal: signal() });
    expect(result).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
  });

  it("asks the model about an option prediction when the result matches no option", async () => {
    const model = new FakeTutorModel({ json: [{ value: { outcome: "wrong" } }] });
    const result = await judgePrediction({ fields: withOptions, prediction: { choice: 0 }, actual: fromTests("three sockets"), model, signal: signal() });
    expect(result).toEqual({ ok: true, value: { kind: "prediction", outcome: "wrong" } });
    if (model.lastRequest?.method !== "generateJson") throw new Error("expected a generateJson call");
    expect(model.lastRequest.request.user).toContain("Student's prediction: 1");
  });

  it("calls a free-text prediction identical to the result right without a model call", async () => {
    const model = new FakeTutorModel({});
    const result = await judgePrediction({ fields: freeText, prediction: { text: "It Throws" }, actual: fromTests("  it   throws "), model, signal: signal() });
    expect(result).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
  });

  it("gives 'no result' for an empty actual result, never right or wrong", async () => {
    const result = await judgePrediction({ fields: withOptions, prediction: { choice: 0 }, actual: fromTests("  "), model: new FakeTutorModel({}), signal: signal() });
    expect(result).toEqual({ ok: true, value: { kind: "prediction", outcome: "no-result" } });
  });

  it("returns model-failed when the judge call fails", async () => {
    const error = { kind: "timeout" as const, retriable: false, message: "slow" };
    const result = await judgePrediction({ fields: freeText, prediction: { text: "two" }, actual: fromTests("three"), model: new FakeTutorModel({ json: [{ error }] }), signal: signal() });
    expect(result).toEqual({ ok: false, error: { kind: "model-failed", error } });
  });

  it("refuses a choice the card doesn't offer", async () => {
    const cases: [PredictionFields, unknown][] = [
      [withOptions, { choice: 3 + 1 }],
      [{ ...withOptions, options: ["yes", "no"] }, { choice: 2 }],
      [freeText, { choice: 0 }],
    ];
    for (const [fields, prediction] of cases) {
      const result = await judgePrediction({ fields, prediction: prediction as never, actual: fromTests("1"), model: new FakeTutorModel({}), signal: signal() });
      expect(result, JSON.stringify(prediction)).toMatchObject({ ok: false, error: { kind: "invalid-response" } });
    }
  });
});

describe("judgePrediction, verification of U4", () => {
  it("calls a pick right when its option says the same as the result, even if an earlier option says it too", async () => {
    const fields = { ...withOptions, options: ["3", "2", "3 sockets", " 3 "] };
    const result = await judgePrediction({ fields, prediction: { choice: 3 }, actual: fromTests("3"), model: new FakeTutorModel({}), signal: signal() });
    expect(result).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
  });

  it("sends the judge at most the configured length of the actual result (cost guard)", async () => {
    const model = new FakeTutorModel({ json: [{ value: { outcome: "wrong" } }] });
    const max = CONFIG.cards.actualResultMaxChars;
    const long = `${"x".repeat(max)}TAIL-THAT-MUST-NOT-BE-SENT`;
    await judgePrediction({ fields: freeText, prediction: { text: "two" }, actual: { text: long, source: "student" }, model, signal: signal() });
    if (model.lastRequest?.method !== "generateJson") throw new Error("expected a generateJson call");
    expect(model.lastRequest.request.user).not.toContain("TAIL-THAT-MUST-NOT-BE-SENT");
    expect(model.lastRequest.request.user).toContain("x".repeat(max));
  });
});

describe("judgePrediction, options that look alike (GRD-10)", () => {
  const fields: PredictionFields = { ...withOptions, options: ["hello", "HELLO", "nothing"] };
  const judge = (choice: number, text: string, model = new FakeTutorModel({})) => judgePrediction({ fields, prediction: { choice }, actual: { text, source: "student" }, model, signal: signal() });

  it("tells options that differ only in case apart by the exact text", async () => {
    expect(await judge(0, "HELLO")).toEqual({ ok: true, value: { kind: "prediction", outcome: "wrong" } });
    expect(await judge(1, " HELLO ")).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
  });

  it("asks the judge when the text fits two options only by ignoring case, and is sure when it fits neither of the picked ones", async () => {
    const model = new FakeTutorModel({ json: [{ value: { comparison: "Both fit.", outcome: "no-result" } }] });
    expect(await judge(0, "Hello", model)).toEqual({ ok: true, value: { kind: "prediction", outcome: "no-result" } });
    expect(await judge(2, "Hello")).toEqual({ ok: true, value: { kind: "prediction", outcome: "wrong" } });
  });

  it("shows the judge the options with their letters, so a result typed as a letter can be read", async () => {
    const model = new FakeTutorModel({ json: [{ value: { outcome: "right" } }] });
    await judge(1, "B", model);
    if (model.lastRequest?.method !== "generateJson") throw new Error("expected a generateJson call");
    expect(model.lastRequest.request.user).toContain("A. hello\nB. HELLO\nC. nothing");
  });

  it("says nothing about options for a prediction in the student's own words", async () => {
    const model = new FakeTutorModel({ json: [{ value: { outcome: "right" } }] });
    await judgePrediction({ fields: freeText, prediction: { text: "two" }, actual: fromTests("three"), model, signal: signal() });
    if (model.lastRequest?.method !== "generateJson") throw new Error("expected a generateJson call");
    expect(model.lastRequest.request.user).not.toContain("options");
  });
});
