/**
 * Edge cases found while independently verifying U4 (tasks/spike-prototype.md, "U4 verification").
 */
import { describe, expect, it } from "vitest";
import { CONFIG } from "../shared/config";
import { registerCoreComponentTypes } from "./core-types";
import { ComponentRegistry } from "./registry/component-registry";

const registry = new ComponentRegistry();
registerCoreComponentTypes(registry);

const codeRef = { filePath: "server/hub.js", startLine: 1, endLine: 2 };
const choice = {
  question: "What does it hold?",
  options: ["A Set", "A Set", "A Map", "Nothing"],
  correctIndex: 0,
  explanation: "Because.",
  needsBuilderVerification: false,
  codeRef,
};

describe("option lists can't repeat an option (a repeat of the right answer would be graded wrong)", () => {
  it.each(["multiple-choice", "quick-time"])("%s rejects repeated options", (type) => {
    expect(registry.validateFields(type, choice).ok).toBe(false);
    expect(registry.validateFields(type, { ...choice, options: ["A Set", "Two Sets", "A Map", "Nothing"] }).ok).toBe(true);
  });

  it("prediction rejects repeated options", () => {
    const fields = { phase: "before", situation: "How many?", options: ["1", "1"], codeRef };
    expect(registry.validateFields("prediction", fields).ok).toBe(false);
    expect(registry.validateFields("prediction", { ...fields, options: ["1", "2"] }).ok).toBe(true);
  });
});

describe("data-graphic numbers", () => {
  it("rejects values JSON can't carry (Infinity, NaN)", () => {
    for (const value of [Number.POSITIVE_INFINITY, Number.NaN]) {
      expect(registry.validateFields("data-graphic", { kind: "bar", title: "t", points: [{ label: "a", value }] }).ok).toBe(false);
    }
  });

  it("rejects more rows than the configured limit", () => {
    const points = Array.from({ length: CONFIG.cards.dataGraphicMaxRows + 1 }, (_, i) => ({ label: `p${i}`, value: i }));
    expect(registry.validateFields("data-graphic", { kind: "line", title: "t", points }).ok).toBe(false);
  });
});

describe("responses at their limits", () => {
  it("written-response refuses an answer longer than the configured limit", () => {
    expect(registry.validateResponse("written-response", { text: "x".repeat(CONFIG.cards.writtenAnswerMaxChars) }).ok).toBe(true);
    expect(registry.validateResponse("written-response", { text: "x".repeat(CONFIG.cards.writtenAnswerMaxChars + 1) }).ok).toBe(false);
  });

  it("prediction refuses a free-text prediction longer than the configured limit", () => {
    expect(registry.validateResponse("prediction", { text: "x".repeat(CONFIG.cards.predictionTextMaxChars + 1) }).ok).toBe(false);
  });

  it("quick-time refuses timedOut: false and a choice together with timedOut", () => {
    expect(registry.validateResponse("quick-time", { timedOut: false }).ok).toBe(false);
    expect(registry.validateResponse("quick-time", { timedOut: true, choice: 1 }).ok).toBe(false);
  });
});
