import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../test/fakes";
import { err, ok } from "../../shared/result";
import { withRetries } from "./retry";
import type { ModelError } from "./tutor-model";

const policy = { maxRetries: 2, backoffMs: [500, 1_500] };
const retriable: ModelError = { kind: "rate-limit", retriable: true, message: "429" };
const fatal: ModelError = { kind: "bad-output", retriable: false, message: "not json" };

describe("withRetries", () => {
  it("returns the first success without waiting", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const result = await withRetries(async () => (calls++, ok("yes")), policy, clock, new AbortController().signal);
    expect(result).toEqual(ok("yes"));
    expect(calls).toBe(1);
  });

  it("retries a retriable failure after each configured wait, then returns the typed error (US-28)", async () => {
    const clock = new FakeClock();
    const startedAt: number[] = [];
    const running = withRetries(async () => (startedAt.push(clock.now()), err(retriable)), policy, clock, new AbortController().signal);
    await clock.advance(500);
    await clock.advance(1_500);
    expect(await running).toEqual(err(retriable));
    const start = startedAt[0] ?? 0;
    expect(startedAt.map((t) => t - start)).toEqual([0, 500, 2_000]);
  });

  it("recovers when a retry succeeds", async () => {
    const clock = new FakeClock();
    const answers = [err(retriable), ok(42)];
    const running = withRetries(async () => answers.shift() ?? err(fatal), policy, clock, new AbortController().signal);
    await clock.advance(500);
    expect(await running).toEqual(ok(42));
  });

  it("doesn't retry a failure that isn't retriable", async () => {
    const clock = new FakeClock();
    let calls = 0;
    expect(await withRetries(async () => (calls++, err(fatal)), policy, clock, new AbortController().signal)).toEqual(err(fatal));
    expect(calls).toBe(1);
  });

  it("stops waiting when the caller aborts", async () => {
    const clock = new FakeClock();
    const controller = new AbortController();
    let calls = 0;
    const running = withRetries(async () => (calls++, err(retriable)), policy, clock, controller.signal);
    controller.abort();
    expect(await running).toEqual(err(retriable));
    expect(calls).toBe(1);
  });
});
