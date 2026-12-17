import { describe, expect, it } from "vitest";
import { registerCoreComponentTypes } from "../core-types";
import { ComponentRegistry } from "../registry/component-registry";
import { CONFIG } from "../../shared/config";

describe("options that differ only in spaces at the ends (GRD-11)", () => {
  const registry = new ComponentRegistry();
  registerCoreComponentTypes(registry, CONFIG);
  const fields = (options: string[]) => ({ question: "What does add(1, 2) return?", options, correctIndex: 0, explanation: "e", needsBuilderVerification: false, codeRef: { filePath: "add.js", startLine: 1, endLine: 1 } });

  it.each(["multiple-choice", "quick-time"])("%s refuses them, and says what is wrong", (type) => {
    expect(registry.validateFields(type, fields(["3", "12", "4", "NaN"])).ok).toBe(true);
    expect(registry.validateFields(type, fields(["3", "12", "3 ", "NaN"]))).toMatchObject({ ok: false, error: [{ path: "options" }] });
  });

  it("tells the model in the same run", () => {
    expect(registry.componentProblems({ type: "quick-time", concept: "broadcast", fields: fields(["3", "12", " 3", "NaN"]) })).toMatchObject([{ path: "fields.options" }]);
  });
});
