import { describe, expect, it } from "vitest";
import { FakeClock } from "./fake-clock";

describe("FakeClock", () => {
  it("starts at a fixed instant", () => {
    const clock = new FakeClock(Date.parse("2026-11-29T12:00:00.000Z"));
    expect(clock.nowIso()).toBe("2026-11-29T12:00:00.000Z");
  });

  it("only moves when advanced", async () => {
    const clock = new FakeClock(0);
    await clock.advance(1_500);
    expect(clock.now()).toBe(1_500);
  });

  it("fires due timers in time order, at their own time", async () => {
    const clock = new FakeClock(0);
    const fired: [string, number][] = [];
    clock.setTimeout(() => fired.push(["late", clock.now()]), 300);
    clock.setTimeout(() => fired.push(["early", clock.now()]), 100);
    clock.setTimeout(() => fired.push(["never", clock.now()]), 1_000);
    await clock.advance(500);
    expect(fired).toEqual([
      ["early", 100],
      ["late", 300],
    ]);
    expect(clock.pendingTimerCount()).toBe(1);
  });

  it("fires timers with the same due time in the order they were set", async () => {
    const clock = new FakeClock(0);
    const fired: string[] = [];
    clock.setTimeout(() => fired.push("a"), 10);
    clock.setTimeout(() => fired.push("b"), 10);
    await clock.advance(10);
    expect(fired).toEqual(["a", "b"]);
  });

  it("fires a timer set by another timer if it falls inside the advance", async () => {
    const clock = new FakeClock(0);
    const fired: number[] = [];
    clock.setTimeout(() => clock.setTimeout(() => fired.push(clock.now()), 50), 50);
    await clock.advance(200);
    expect(fired).toEqual([100]);
  });

  it("lets promise chains started by a timer settle before the next timer", async () => {
    const clock = new FakeClock(0);
    const order: string[] = [];
    clock.setTimeout(() => {
      void Promise.resolve()
        .then(() => undefined)
        .then(() => order.push("chain from first"));
    }, 10);
    clock.setTimeout(() => order.push("second timer"), 20);
    await clock.advance(30);
    expect(order).toEqual(["chain from first", "second timer"]);
  });

  it("never fires a cleared timer", async () => {
    const clock = new FakeClock(0);
    let fired = false;
    const handle = clock.setTimeout(() => (fired = true), 10);
    clock.clearTimeout(handle);
    await clock.advance(100);
    expect(fired).toBe(false);
  });

  it("treats a NaN or negative delay as zero, like real timers, and keeps telling the time", async () => {
    const clock = new FakeClock(0);
    const fired: [string, number][] = [];
    clock.setTimeout(() => fired.push(["nan", clock.now()]), Number.NaN);
    clock.setTimeout(() => fired.push(["negative", clock.now()]), -5);
    await clock.advance(0);
    expect(fired).toEqual([
      ["nan", 0],
      ["negative", 0],
    ]);
    expect(clock.now()).toBe(0);
  });

  it("refuses to move time backwards", async () => {
    const clock = new FakeClock(1_000);
    await expect(clock.advance(-1)).rejects.toThrow(/backwards/);
    expect(clock.now()).toBe(1_000);
  });

  it("resolves sleep true when time passes and false when aborted", async () => {
    const clock = new FakeClock(0);
    const slept = clock.sleep(100);
    await clock.advance(100);
    expect(await slept).toBe(true);

    const controller = new AbortController();
    const aborted = clock.sleep(100, controller.signal);
    controller.abort();
    expect(await aborted).toBe(false);
  });
});
