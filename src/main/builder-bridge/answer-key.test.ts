import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { VerificationReceipt } from "./builder-bridge";
import { hashAnswerKey, normalizeAnswerText, questionKeyOf, receiptCovers } from "./answer-key";

const key = { question: "What does broadcast skip?\nA. Nobody\nB. The sender", key: "B. The sender" };

function receipt(overrides: Partial<VerificationReceipt> = {}): VerificationReceipt {
  return { receiptId: "r-1", verdict: "agrees", answerKeyHash: hashAnswerKey(key), builderAnswer: "the sender", at: "2026-11-29T12:00:00.000Z", ...overrides };
}

const text = fc.string({ maxLength: 40 });
const answerKey = fc.record({ question: text, key: text });

describe("hashAnswerKey", () => {
  it("is deterministic", () => {
    fc.assert(
      fc.property(answerKey, (k) => {
        expect(hashAnswerKey(k)).toBe(hashAnswerKey({ ...k }));
      }),
    );
  });

  it("ignores case and spacing, the way the agent may re-type the same question", () => {
    expect(hashAnswerKey({ question: "  What does BROADCAST skip?\nA.  Nobody\nB. The sender ", key: "b. the sender" })).toBe(hashAnswerKey(key));
  });

  it("changes when the question or the key changes in any way that survives normalising", () => {
    fc.assert(
      fc.property(answerKey, answerKey, (a, b) => {
        fc.pre(normalizeAnswerText(a.question) !== normalizeAnswerText(b.question) || normalizeAnswerText(a.key) !== normalizeAnswerText(b.key));
        expect(hashAnswerKey(a)).not.toBe(hashAnswerKey(b));
      }),
    );
  });

  it("keeps question and key apart, so text can't move from one to the other", () => {
    expect(hashAnswerKey({ question: "ab", key: "c" })).not.toBe(hashAnswerKey({ question: "a", key: "bc" }));
  });
});

describe("receiptCovers", () => {
  it("covers the same question and key when the Builder agreed", () => {
    expect(receiptCovers(receipt(), key)).toBe(true);
  });

  it("never covers when the Builder disagreed", () => {
    fc.assert(
      fc.property(answerKey, (k) => {
        expect(receiptCovers(receipt({ verdict: "disagrees", answerKeyHash: hashAnswerKey(k) }), k)).toBe(false);
      }),
    );
  });

  it("stops covering once the question or the key has changed", () => {
    fc.assert(
      fc.property(answerKey, answerKey, (checked, shown) => {
        fc.pre(hashAnswerKey(checked) !== hashAnswerKey(shown));
        expect(receiptCovers(receipt({ answerKeyHash: hashAnswerKey(checked) }), shown)).toBe(false);
      }),
    );
  });

  it("covers exactly when the verdict agrees and the hash matches", () => {
    fc.assert(
      fc.property(answerKey, answerKey, fc.constantFrom<"agrees" | "disagrees">("agrees", "disagrees"), (checked, shown, verdict) => {
        const covers = receiptCovers(receipt({ verdict, answerKeyHash: hashAnswerKey(checked) }), shown);
        expect(covers).toBe(verdict === "agrees" && hashAnswerKey(checked) === hashAnswerKey(shown));
      }),
    );
  });
});

describe("questionKeyOf", () => {
  it("is the same for the same question however it is spaced or cased (FD rule 2)", () => {
    expect(questionKeyOf("Who does  broadcast SKIP?")).toBe(questionKeyOf(" who does broadcast skip? "));
  });

  it("differs for different questions and ignores the key", () => {
    expect(questionKeyOf("Who does broadcast skip?")).not.toBe(questionKeyOf("Who does broadcast reach?"));
    expect(questionKeyOf("q")).toBe(hashAnswerKey({ question: "q", key: "" }));
  });
});
