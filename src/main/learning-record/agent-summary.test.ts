import { describe, expect, it } from "vitest";
import { EMPTY_RECORD_SUMMARY } from "./agent-summary";

describe("EMPTY_RECORD_SUMMARY", () => {
  it("is frozen all the way down, so no run can add to the shared empty summary", () => {
    expect(Object.isFrozen(EMPTY_RECORD_SUMMARY)).toBe(true);
    expect(Object.isFrozen(EMPTY_RECORD_SUMMARY.concepts)).toBe(true);
    expect(Object.isFrozen(EMPTY_RECORD_SUMMARY.alreadyAsked)).toBe(true);
  });
});
