import { describe, expect, it } from "vitest";
import { FakeBuilderBridge } from "./fake-builder-bridge";
import { FakeClock } from "./fake-clock";

const signal = new AbortController().signal;
const request = { question: "What does broadcast send?", key: "Every other client", filePaths: ["/repo/server.ts"] };

describe("FakeBuilderBridge", () => {
  it("returns a receipt with the scripted verdict and keeps it for lookup", async () => {
    const bridge = new FakeBuilderBridge({ verdicts: [{ verdict: "agrees", builderAnswer: "All clients except the sender" }], clock: new FakeClock(0) });
    const result = await bridge.checkAnswerKey(request, signal);
    expect(result).toMatchObject({ ok: true, value: { verdict: "agrees", builderAnswer: "All clients except the sender", at: "1970-01-01T00:00:00.000Z" } });
    if (!result.ok) return;
    expect(bridge.getReceipt(result.value.receiptId)).toEqual(result.value);
  });

  it("hashes the question and key into the receipt, deterministically", async () => {
    const bridge = new FakeBuilderBridge({ verdicts: [{ verdict: "agrees" }, { verdict: "agrees" }, { verdict: "agrees" }] });
    const a = await bridge.checkAnswerKey(request, signal);
    const b = await bridge.checkAnswerKey(request, signal);
    const c = await bridge.checkAnswerKey({ ...request, key: "Only the sender" }, signal);
    expect(a.ok && b.ok && a.value.answerKeyHash === b.value.answerKeyHash).toBe(true);
    expect(a.ok && c.ok && a.value.answerKeyHash !== c.value.answerKeyHash).toBe(true);
  });

  it("uses an injected hash function, so U3's hashAnswerKey can be the one under test", async () => {
    const bridge = new FakeBuilderBridge({ verdicts: [{ verdict: "disagrees" }], hashAnswerKey: ({ question, key }) => `${question}|${key}` });
    const result = await bridge.checkAnswerKey(request, signal);
    expect(result.ok && result.value.answerKeyHash).toBe("What does broadcast send?|Every other client");
  });

  it("returns a scripted bridge error and records the call", async () => {
    const bridge = new FakeBuilderBridge({ verdicts: [{ error: "cap-reached" }] });
    expect(await bridge.checkAnswerKey(request, signal)).toEqual({ ok: false, error: "cap-reached" });
    expect(bridge.calls).toEqual([request]);
  });

  it("returns timeout when the signal is already aborted", async () => {
    const bridge = new FakeBuilderBridge({ verdicts: [{ verdict: "agrees" }] });
    const controller = new AbortController();
    controller.abort();
    expect(await bridge.checkAnswerKey(request, controller.signal)).toEqual({ ok: false, error: "timeout" });
  });

  it("reports availability as configured", async () => {
    expect(await new FakeBuilderBridge({ available: false }).isAvailable()).toBe(false);
    expect(await new FakeBuilderBridge().isAvailable()).toBe(true);
  });

  it("knows no receipt it didn't issue", () => {
    expect(new FakeBuilderBridge().getReceipt("nope")).toBeUndefined();
  });
});
