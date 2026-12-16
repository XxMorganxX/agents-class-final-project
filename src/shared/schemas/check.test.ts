import fc from "fast-check";
import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import { check, firstFailingField } from "./check";

const Point = Type.Object({ x: Type.Integer({ minimum: 0 }), label: Type.Optional(Type.String()) });

describe("check", () => {
  it("returns the value when it matches the schema", () => {
    const result = check(Point, { x: 3 });
    expect(result).toEqual({ ok: true, value: { x: 3 } });
  });

  it("returns errors with a dotted path and a message when it does not match", () => {
    const result = check(Point, { x: -1, label: 7 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const paths = result.error.map((e) => e.path);
    expect(paths).toContain("x");
    expect(paths).toContain("label");
    for (const error of result.error) expect(error.message.length).toBeGreaterThan(0);
  });

  it("uses an empty path for a problem with the whole value", () => {
    const result = check(Point, "not an object");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error[0]?.path).toBe("");
  });

  it("never throws, whatever it is given", () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        const result = check(Point, value);
        expect(typeof result.ok).toBe("boolean");
      }),
    );
  });
});

describe("firstFailingField", () => {
  const Answer = Type.Object({ cardId: Type.String(), result: Type.Object({ text: Type.String({ maxLength: 5 }) }) });
  const problems = (value: unknown) => {
    const result = check(Answer, value);
    return result.ok ? [] : result.error;
  };

  it("names the field that failed, so a rejected message can be traced", () => {
    expect(firstFailingField(problems({ cardId: "c1", result: { text: "too long" } }))).toBe("result.text");
  });

  it("never contains the rejected value, which may be the student's answer", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 6 }).map((text) => `secret-${text}`), (text) => {
        expect(firstFailingField(problems({ cardId: "c1", result: { text } }))).toBe("result.text");
      }),
    );
  });

  it("hides an unknown field's name, because the sender chose it", () => {
    const Strict = Type.Object({ cardId: Type.String() }, { additionalProperties: false });
    const result = check(Strict, { cardId: "c1", "my private answer": 1 });
    expect(result.ok).toBe(false);
    expect(firstFailingField(result.ok ? [] : result.error)).toBe("(unknown field)");
  });

  it("says when the whole message is wrong", () => {
    expect(firstFailingField(problems(42))).toBe("(whole message)");
    expect(firstFailingField([])).toBe("(whole message)");
  });
});
