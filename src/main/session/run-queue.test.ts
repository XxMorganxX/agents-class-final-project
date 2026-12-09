import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RunQueue } from "./run-queue";

type Item = { kind: "builder"; events: number[] } | { kind: "student"; id: number } | { kind: "end"; id: number };

const mergeable = (item: Item) => item.kind === "builder";
const merge = (a: Item, b: Item): Item => (a.kind === "builder" && b.kind === "builder" ? { kind: "builder", events: [...a.events, ...b.events] } : b);

/** A runner whose runs finish only when the test says so. */
function gatedRunner() {
  const ran: Item[] = [];
  const gates: (() => void)[] = [];
  let active = 0;
  let maxActive = 0;
  const run = (item: Item) =>
    new Promise<void>((resolve) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      ran.push(item);
      gates.push(() => {
        active -= 1;
        resolve();
      });
    });
  const finishNext = async () => {
    await Promise.resolve();
    gates.shift()?.();
    await new Promise((r) => setImmediate(r));
  };
  return { run, ran, finishNext, maxActive: () => maxActive, pending: () => gates.length };
}

describe("RunQueue (Q8 A)", () => {
  it("runs one item at a time, in order", async () => {
    const runner = gatedRunner();
    const queue = new RunQueue<Item>({ run: runner.run, mergeable, merge });
    queue.enqueue({ kind: "student", id: 1 });
    queue.enqueue({ kind: "student", id: 2 });
    await runner.finishNext();
    await runner.finishNext();
    await queue.onIdle();
    expect(runner.ran).toEqual([{ kind: "student", id: 1 }, { kind: "student", id: 2 }]);
    expect(runner.maxActive()).toBe(1);
  });

  it("merges Builder activity that piles up while a run is busy", async () => {
    const runner = gatedRunner();
    const queue = new RunQueue<Item>({ run: runner.run, mergeable, merge });
    queue.enqueue({ kind: "builder", events: [1] });
    await Promise.resolve();
    queue.enqueue({ kind: "builder", events: [2] });
    queue.enqueue({ kind: "builder", events: [3] });
    expect(queue.waiting).toBe(1);
    await runner.finishNext();
    await runner.finishNext();
    await queue.onIdle();
    expect(runner.ran).toEqual([{ kind: "builder", events: [1] }, { kind: "builder", events: [2, 3] }]);
  });

  it("puts student responses and End session before merged Builder activity, never merging them", async () => {
    const runner = gatedRunner();
    const queue = new RunQueue<Item>({ run: runner.run, mergeable, merge });
    queue.enqueue({ kind: "builder", events: [1] });
    await Promise.resolve();
    queue.enqueue({ kind: "builder", events: [2] });
    queue.enqueue({ kind: "student", id: 7 });
    queue.enqueue({ kind: "end", id: 8 });
    queue.enqueue({ kind: "student", id: 9 });
    for (let i = 0; i < 5; i++) await runner.finishNext();
    await queue.onIdle();
    expect(runner.ran).toEqual([
      { kind: "builder", events: [1] },
      { kind: "student", id: 7 },
      { kind: "end", id: 8 },
      { kind: "student", id: 9 },
      { kind: "builder", events: [2] },
    ]);
  });

  it("clears waiting items that match, and reports busy and waiting", async () => {
    const changes: number[] = [];
    const runner = gatedRunner();
    const queue = new RunQueue<Item>({ run: runner.run, mergeable, merge, onChange: () => changes.push(queue.waiting) });
    queue.enqueue({ kind: "student", id: 1 });
    queue.enqueue({ kind: "builder", events: [1] });
    queue.enqueue({ kind: "student", id: 2 });
    await Promise.resolve();
    expect(queue.busy).toBe(true);
    queue.clear((item) => item.kind === "builder");
    expect(queue.waiting).toBe(1);
    await runner.finishNext();
    await runner.finishNext();
    await queue.onIdle();
    expect(runner.ran.map((i) => i.kind)).toEqual(["student", "student"]);
    expect(queue.busy).toBe(false);
    expect(changes.length).toBeGreaterThan(0);
  });

  it("keeps going when a run throws", async () => {
    const ran: number[] = [];
    const queue = new RunQueue<Item>({
      run: async (item) => {
        if (item.kind === "student" && item.id === 1) throw new Error("boom");
        if (item.kind === "student") ran.push(item.id);
      },
      mergeable,
      merge,
    });
    queue.enqueue({ kind: "student", id: 1 });
    queue.enqueue({ kind: "student", id: 2 });
    await queue.onIdle();
    expect(ran).toEqual([2]);
  });

  it("onIdle waits for an item enqueued by the status callback as the loop ends", async () => {
    const ran: Item[] = [];
    let enqueuedLate = false;
    const queue: RunQueue<Item> = new RunQueue<Item>({
      run: async (item) => {
        ran.push(item);
        await new Promise((r) => setImmediate(r));
      },
      mergeable,
      merge,
      onChange: () => {
        // The first time the queue goes idle, a listener queues one more item.
        if (ran.length === 1 && !queue.busy && !enqueuedLate) {
          enqueuedLate = true;
          queue.enqueue({ kind: "student", id: 2 });
        }
      },
    });
    queue.enqueue({ kind: "student", id: 1 });
    await queue.onIdle();
    expect(ran).toEqual([
      { kind: "student", id: 1 },
      { kind: "student", id: 2 },
    ]);
    expect(queue.busy).toBe(false);
  });

  it("onIdle resolves at once when nothing is queued", async () => {
    const queue = new RunQueue<Item>({ run: async () => undefined, mergeable, merge });
    await expect(queue.onIdle()).resolves.toBeUndefined();
  });

  it("property: one run at a time; every student item runs once, in order; every Builder event runs once, in order", async () => {
    const arbItem: fc.Arbitrary<{ item: Item; finishBefore: boolean }> = fc.record({
      item: fc.oneof(fc.nat({ max: 99 }).map((n) => ({ kind: "builder" as const, events: [n] })), fc.nat({ max: 99 }).map((id) => ({ kind: "student" as const, id }))),
      finishBefore: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(arbItem, { maxLength: 20 }), async (plan) => {
        const runner = gatedRunner();
        const queue = new RunQueue<Item>({ run: runner.run, mergeable, merge });
        plan.forEach((step, index) => {
          const item = step.item.kind === "builder" ? { kind: "builder" as const, events: [index] } : { kind: "student" as const, id: index };
          queue.enqueue(item);
        });
        for (const step of plan) if (step.finishBefore) await runner.finishNext();
        while (runner.pending() > 0 || queue.waiting > 0) await runner.finishNext();
        await queue.onIdle();
        expect(runner.maxActive()).toBeLessThanOrEqual(1);
        const studentIds = runner.ran.flatMap((i) => (i.kind === "student" ? [i.id] : []));
        const builderEvents = runner.ran.flatMap((i) => (i.kind === "builder" ? i.events : []));
        expect(studentIds).toEqual(plan.flatMap((s, i) => (s.item.kind === "student" ? [i] : [])));
        expect(builderEvents).toEqual(plan.flatMap((s, i) => (s.item.kind === "builder" ? [i] : [])));
      }),
      { numRuns: 60 },
    );
  });
});
