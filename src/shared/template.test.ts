import { describe, expect, it } from "vitest";
import { fillTemplate, templatePlaceholders } from "./template";

describe("fillTemplate", () => {
  it("replaces every placeholder with its value", () => {
    expect(fillTemplate("Concept {{concept}} in {{file}}; again {{concept}}", { concept: "broadcast", file: "server.ts" })).toBe(
      "Concept broadcast in server.ts; again broadcast",
    );
  });

  it("does not re-expand placeholders that appear inside a value", () => {
    expect(fillTemplate("{{a}}", { a: "{{b}}", b: "x" })).toBe("{{b}}");
  });

  it("throws when a placeholder has no value, naming it", () => {
    expect(() => fillTemplate("Hello {{name}}", {})).toThrow(/name/);
  });

  it("never fills a placeholder from Object.prototype (constructor, toString)", () => {
    expect(() => fillTemplate("{{constructor}}", {})).toThrow(/constructor/);
    expect(() => fillTemplate("{{toString}}", {})).toThrow(/toString/);
  });

  it("inserts a value literally, even one with $& or $1 replacement patterns", () => {
    expect(fillTemplate("[{{a}}]", { a: "$& $1 $$" })).toBe("[$& $1 $$]");
  });
});

describe("templatePlaceholders", () => {
  it("lists each placeholder once, in order of first use", () => {
    expect(templatePlaceholders("{{b}} {{a}} {{b}}")).toEqual(["b", "a"]);
  });
});
