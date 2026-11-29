import { describe, expect, it } from "vitest";
import { err, isErr, isOk, ok } from "./result";

describe("Result", () => {
  it("ok wraps a value and reports success", () => {
    const result = ok(42);
    expect(result).toEqual({ ok: true, value: 42 });
    expect(isOk(result)).toBe(true);
    expect(isErr(result)).toBe(false);
  });

  it("err wraps an error and reports failure", () => {
    const result = err("cap-reached");
    expect(result).toEqual({ ok: false, error: "cap-reached" });
    expect(isOk(result)).toBe(false);
    expect(isErr(result)).toBe(true);
  });
});
