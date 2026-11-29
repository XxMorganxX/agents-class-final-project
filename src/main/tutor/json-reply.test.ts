import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseJsonReply } from "./json-reply";

describe("parseJsonReply", () => {
  it("parses a bare JSON object", () => {
    expect(parseJsonReply('{"verdict":"agrees"}')).toEqual({ ok: true, value: { verdict: "agrees" } });
  });

  it("parses JSON inside a fenced code block, as models often reply", () => {
    expect(parseJsonReply('Here you go:\n```json\n{"hit": ["a"], "missed": []}\n```\n')).toEqual({ ok: true, value: { hit: ["a"], missed: [] } });
  });

  it("parses the object when there is text around it", () => {
    expect(parseJsonReply('The answer is {"outcome": "right"} as far as I can tell.')).toEqual({ ok: true, value: { outcome: "right" } });
  });

  it("fails on text with no JSON object", () => {
    expect(parseJsonReply("I can't tell.").ok).toBe(false);
    expect(parseJsonReply("").ok).toBe(false);
    expect(parseJsonReply("{ not json }").ok).toBe(false);
  });

  it("never throws", () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        expect(typeof parseJsonReply(text).ok).toBe("boolean");
      }),
    );
  });

  it("round-trips any JSON object it is given", () => {
    fc.assert(
      fc.property(fc.dictionary(fc.string(), fc.jsonValue()), (value) => {
        const parsed = parseJsonReply(JSON.stringify(value));
        expect(parsed).toEqual({ ok: true, value: JSON.parse(JSON.stringify(value)) });
      }),
    );
  });
});
