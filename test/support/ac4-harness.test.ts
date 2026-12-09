import { describe, expect, it } from "vitest";
import { registerCoreComponentTypes } from "../../src/components/core-types";
import { ComponentRegistry } from "../../src/components/registry/component-registry";
import type { CardRecord } from "../../src/main/session/card-pipeline";
import { recordedSession } from "../fixtures/hooks";
import { ac4Score, keyedExercise, materializeRecordedRepo, reviewSheet } from "../live/ac4-harness";

const registry = new ComponentRegistry();
registerCoreComponentTypes(registry);

const card = (type: string, fields: unknown, extra: Partial<CardRecord> = {}): CardRecord => ({
  cardId: "card-1",
  type,
  concept: "broadcast",
  fields,
  codeChanged: false,
  shownAt: "2026-11-29T12:00:00.000Z",
  builderChecked: false,
  ...extra,
});

describe("AC-4 harness (runs without a key)", () => {
  it("rebuilds the recorded session's repo from its Write and Edit payloads", () => {
    const files = materializeRecordedRepo(recordedSession());
    expect(Object.keys(files).sort()).toEqual(["add.js", "add.test.js", "fail.test.js"]);
    expect(files["add.js"]).toContain("// Adds two numbers and returns the sum.");
    expect(files["add.js"]).toContain("function add(a,b){return a+b}");
  });

  it("keeps only exercises that have an answer key to review, with their question and key", () => {
    const mc = card("multiple-choice", {
      question: "Who does broadcast skip?",
      options: ["Nobody", "The sender", "Everyone", "The last user"],
      correctIndex: 1,
      explanation: "e",
      needsBuilderVerification: false,
      codeRef: { filePath: "src/hub.js", startLine: 1, endLine: 2 },
    });
    expect(keyedExercise(mc, registry)).toMatchObject({ type: "multiple-choice", key: "B. The sender", question: expect.stringContaining("A. Nobody") });
    const prediction = card("prediction", { phase: "before", situation: "s", codeRef: { filePath: "a", startLine: 1, endLine: 1 } });
    expect(keyedExercise(prediction, registry)).toBeUndefined();
    expect(keyedExercise(card("explanation", { title: "t", text: "x", codeRef: { filePath: "a", startLine: 1, endLine: 1 }, terms: [] }), registry)).toBeUndefined();
  });

  it("writes a review sheet with a blank verdict column for each exercise", () => {
    const exercise = keyedExercise(
      card("quick-time", {
        question: "Q?",
        options: ["a", "b", "c", "d"],
        correctIndex: 0,
        explanation: "e",
        needsBuilderVerification: true,
        codeRef: { filePath: "src/hub.js", startLine: 1, endLine: 1 },
      }, { snapshot: { filePath: "src/hub.js", startLine: 1, endLine: 1, snippet: "const x = 1;", fileHash: "h", takenAt: "2026-11-29T12:00:00.000Z" }, builderChecked: true }),
      registry,
    );
    const sheet = reviewSheet(exercise === undefined ? [] : [exercise], { generatedAt: "2026-11-29T12:00:00.000Z", runs: 3, usd: 0.01 });
    expect(sheet).toContain("| 1 | quick-time | broadcast |");
    expect(sheet).toContain("const x = 1;");
    expect(sheet).toMatch(/Key correct\?/);
  });

  it("scores the hand review against the 90% bar", () => {
    expect(ac4Score(["y", "y", "n", "y", "y", "y", "y", "y", "y", "y"])).toEqual({ correct: 9, total: 10, ratio: 0.9, passes: true });
    expect(ac4Score(["y", "n"])).toMatchObject({ passes: false });
    expect(ac4Score([])).toMatchObject({ passes: false, ratio: 0 });
  });
});
