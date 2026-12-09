import fc from "fast-check";
import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import { check } from "./check";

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
