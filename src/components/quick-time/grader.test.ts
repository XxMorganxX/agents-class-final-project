import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeTutorModel } from "../../../test/fakes";
import { arbChoiceIndex, arbQuickTimeFields } from "../../../test/support/component-arbitraries";
import { quickTimeType } from "./grader";
import type { QuickTimeFields } from "./schema";

const fields: QuickTimeFields = {
  question: "One socket in the room just closed. What happens when broadcast() calls ws.send() on it?",
  options: ["send() throws, the loop stops.", "Message waits for a reconnect.", "Socket is skipped quietly.", "Everyone gets it twice."],
  correctIndex: 2,
  explanation: "broadcast() checks readyState first.",
  needsBuilderVerification: false,
  codeRef: { filePath: "server/hub.js", startLine: 30, endLine: 38 },
};
const grade = (f: QuickTimeFields, response: unknown) =>
  quickTimeType().grade!({ fields: f, response: response as never, model: new FakeTutorModel({}), signal: new AbortController().signal });

describe("quick-time grading (US-20)", () => {
  it("grades an option picked before the countdown ends right or wrong", async () => {
    expect((await grade(fields, { choice: 2 })).ok && (await grade(fields, { choice: 2 }))).toMatchObject({ value: { kind: "right-wrong", correct: true } });
    expect(await grade(fields, { choice: 0 })).toMatchObject({ ok: true, value: { kind: "right-wrong", correct: false } });
  });

  it("records a countdown that ran out as skipped for timeout, never as wrong", async () => {
    expect(await grade(fields, { timedOut: true })).toEqual({ ok: true, value: { kind: "skipped", reason: "timeout" } });
  });

  it("is correct exactly when the choice equals correctIndex (property)", async () => {
    await fc.assert(
      fc.asyncProperty(arbQuickTimeFields, arbChoiceIndex, async (f, choice) => {
        const result = await grade(f, { choice });
        expect(result.ok && result.value).toMatchObject({ kind: "right-wrong", correct: choice === f.correctIndex });
      }),
    );
  });

  it("refuses a response that is neither an option nor a timeout", async () => {
    for (const response of [{ timedOut: false }, { choice: 9 }, { choice: 1, timedOut: true }]) {
      expect(await grade(fields, response), JSON.stringify(response)).toMatchObject({ ok: false, error: { kind: "invalid-response" } });
    }
  });
});
