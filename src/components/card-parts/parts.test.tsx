import { cleanup, render } from "@testing-library/react";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CardState } from "../../shared/schemas";
import { AnsweredControls, lineRange, RichText } from "./parts";

const countTicks = (text: string) => text.split("`").length - 1;

describe("RichText (model text with `code` spans, US-10)", () => {
  it("keeps every character but the paired backticks, and draws one code span per pair (property)", () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom("a", " ", "`", "<", ">", "é") , maxLength: 30 }), (text) => {
        const { container } = render(<RichText text={text} />);
        const pairs = Math.floor(countTicks(text) / 2);
        expect(container.querySelectorAll("code")).toHaveLength(pairs);
        expect(container.textContent?.replaceAll("`", "")).toBe(text.replaceAll("`", ""));
        expect(countTicks(container.textContent ?? "")).toBe(countTicks(text) % 2);
        expect(container.querySelector("script, img, b")).toBeNull();
        cleanup();
      }),
    );
  });
});

describe("lineRange", () => {
  it("names one line or a range", () => {
    expect(lineRange({ startLine: 4, endLine: 4 })).toBe("line 4");
    expect(lineRange({ startLine: 4, endLine: 9 })).toBe("lines 4–9");
  });
});

describe("AnsweredControls (US-25, US-26)", () => {
  const base: CardState = { phase: "answered", disputed: false, offeredActions: [] };
  const labels = (state: CardState) => {
    const { container } = render(<AnsweredControls state={state} act={() => {}} />);
    const names = [...container.querySelectorAll("button")].map((b) => b.textContent);
    cleanup();
    return names;
  };

  it("never offers an action C9 didn't offer, never Show me the answer once revealed, and never Dispute on a skip (property)", () => {
    const actions = fc.subarray(["skip", "dispute", "show-answer", "drill-down", "close"] as const);
    fc.assert(
      fc.property(actions, fc.boolean(), fc.boolean(), fc.boolean(), (offered, revealed, skippedGrade, disputed) => {
        const state: CardState = {
          ...base,
          offeredActions: [...offered],
          disputed,
          grade: skippedGrade ? { kind: "skipped", reason: "student" } : { kind: "right-wrong", correct: false, correctAnswer: "x", explanation: "y" },
          ...(revealed ? { revealed: { correctAnswer: "x", explanation: "y" } } : {}),
        };
        const names = labels(state);
        expect(names.includes("Show me the answer")).toBe(offered.includes("show-answer") && !revealed);
        expect(names.includes("Dispute grade")).toBe(offered.includes("dispute") && !disputed && !skippedGrade);
        expect(names.includes("Drill down")).toBe(offered.includes("drill-down"));
        expect(names.includes("Not now")).toBe(false);
        expect(names).toContain("Next card");
      }),
    );
  });
});
