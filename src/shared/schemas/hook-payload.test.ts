import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arbJson, arbText } from "../../../test/support/arbitraries";
import { check, firstFailingField } from "./check";
import { checkHookPayload, hookEventLabel, HookPayload } from "./hook-payload";

const COMMON = { session_id: "s1", cwd: "/repo", transcript_path: "/t.jsonl" };
const NAMES = ["PostToolUse", "Stop", "UserPromptSubmit", "SessionEnd"] as const;

function failingField(value: unknown): string {
  const checked = checkHookPayload(value);
  return checked.ok ? "(accepted)" : firstFailingField(checked.error);
}

describe("checkHookPayload (EVT-7)", () => {
  it("names the missing prompt of a prompt event, not a field of another kind of event", () => {
    expect(failingField({ ...COMMON, hook_event_name: "UserPromptSubmit" })).toBe("prompt");
  });

  it("names the missing transcript of a finished turn", () => {
    expect(failingField({ session_id: "s1", cwd: "/repo", hook_event_name: "Stop" })).toBe("transcript_path");
  });

  it("names the event name itself when Pi doesn't know the event or it is missing", () => {
    expect(failingField({ ...COMMON, hook_event_name: "PreCompact" })).toBe("hook_event_name");
    expect(failingField(COMMON)).toBe("hook_event_name");
    expect(failingField({ ...COMMON, hook_event_name: "toString" })).toBe("hook_event_name");
  });

  it("rejects a value that isn't an object as a whole", () => {
    expect(failingField("not an object")).toBe("(whole message)");
    expect(failingField(null)).toBe("(whole message)");
  });
});

describe("hookEventLabel (EVT-8)", () => {
  it("gives the names of events Pi knows", () => {
    for (const name of NAMES) expect(hookEventLabel({ hook_event_name: name })).toBe(name);
  });

  it("gives 'unknown' for anything else", () => {
    for (const value of [{ hook_event_name: "my private words" }, { hook_event_name: 4 }, {}, null, "Stop"]) expect(hookEventLabel(value)).toBe("unknown");
  });
});

/** Payload-shaped values: real names and fields, each one sometimes missing or of the wrong type. */
const arbPayloadShaped = fc.record(
  {
    hook_event_name: fc.oneof(fc.constantFrom(...NAMES), arbText),
    session_id: fc.oneof(arbText, fc.integer()),
    cwd: fc.oneof(arbText, fc.constant("/repo")),
    transcript_path: fc.oneof(arbText, fc.constant(null)),
    prompt: fc.oneof(arbText, fc.integer()),
    tool_name: arbText,
    tool_input: fc.oneof(fc.dictionary(arbText, arbJson, { maxKeys: 3 }), arbText),
  },
  { requiredKeys: [] },
);

describe("hook payload properties", () => {
  it("accepts exactly what the combined schema accepts, and never throws", () => {
    fc.assert(
      fc.property(fc.oneof(arbPayloadShaped, arbJson), (value) => {
        expect(checkHookPayload(value).ok).toBe(check(HookPayload, value).ok);
      }),
    );
  });

  it("the label is always a known name or 'unknown', whatever the sender wrote", () => {
    fc.assert(
      fc.property(fc.oneof(arbPayloadShaped, arbJson), (value) => {
        expect([...NAMES, "unknown"]).toContain(hookEventLabel(value));
      }),
    );
  });
});
