import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../../shared/config";
import { CAP_KINDS, type CapKind } from "../../shared/schemas";
import { BudgetLedger, type Reservation } from "./budget-ledger";

const LIMITS = { haikuUsd: 0.25, builderCalls: 15, videos: 3 };

describe("BudgetLedger caps (US-27)", () => {
  it("takes its caps from config: $0.25 of Haiku, 15 Builder calls, 3 videos", () => {
    expect(new BudgetLedger(CONFIG.caps).snapshot().limits).toEqual({ haikuUsd: 0.25, builderCalls: 15, videos: 3 });
  });

  it("starts with nothing used and no cap reached", () => {
    expect(new BudgetLedger(LIMITS).snapshot()).toEqual({ used: { haikuUsd: 0, builderCalls: 0, videos: 0 }, limits: LIMITS, reached: [] });
  });

  it("refuses limits that aren't finite non-negative numbers (programmer error)", () => {
    expect(() => new BudgetLedger({ ...LIMITS, haikuUsd: -1 })).toThrow(/haikuUsd/);
    expect(() => new BudgetLedger({ ...LIMITS, videos: Number.NaN })).toThrow(/videos/);
  });
});

describe("BudgetLedger limits are fixed at construction", () => {
  it("keeps its own copy of the limits, so a caller changing its object later changes neither the snapshot nor the accounting", () => {
    const limits = { ...LIMITS, videos: 1 };
    const ledger = new BudgetLedger(limits);
    limits.videos = 99;
    expect(ledger.snapshot().limits.videos).toBe(1);
    expect(ledger.tryReserve("videos", 1).ok).toBe(true);
    expect(ledger.tryReserve("videos", 1).ok).toBe(false);
  });

  it("refuses a cap kind it doesn't track (programmer error), instead of granting an unbounded reservation", () => {
    const ledger = new BudgetLedger(LIMITS);
    expect(() => ledger.tryReserve("tokens" as CapKind, 1)).toThrow(/tokens/);
  });
});

describe("BudgetLedger reserve and settle", () => {
  it("allows exactly 15 Builder calls, then refuses the 16th", () => {
    const ledger = new BudgetLedger(LIMITS);
    for (let i = 0; i < 15; i++) {
      const r = ledger.tryReserve("builderCalls", 1);
      expect(r.ok).toBe(true);
      if (r.ok) ledger.settle(r.value, 1);
    }
    expect(ledger.tryReserve("builderCalls", 1)).toEqual({ ok: false, error: { capReached: "builderCalls" } });
    expect(ledger.snapshot().used.builderCalls).toBe(15);
  });

  it("counts a pending reservation against the cap before it settles", () => {
    const ledger = new BudgetLedger({ ...LIMITS, videos: 1 });
    expect(ledger.tryReserve("videos", 1).ok).toBe(true);
    expect(ledger.tryReserve("videos", 1).ok).toBe(false);
  });

  it("frees the room again when a reservation is released (the call failed)", () => {
    const ledger = new BudgetLedger({ ...LIMITS, videos: 1 });
    const r = ledger.tryReserve("videos", 1);
    if (r.ok) ledger.release(r.value);
    expect(ledger.tryReserve("videos", 1).ok).toBe(true);
    expect(ledger.snapshot().used.videos).toBe(0);
  });

  it("charges the actual Haiku cost, not the reservation", () => {
    const ledger = new BudgetLedger(LIMITS);
    const r = ledger.tryReserve("haikuUsd", 0.01);
    if (r.ok) ledger.settle(r.value, 0.0042);
    expect(ledger.snapshot().used.haikuUsd).toBeCloseTo(0.0042, 9);
  });

  it("adds small dollar amounts without floating-point drift", () => {
    const ledger = new BudgetLedger({ ...LIMITS, haikuUsd: 0.3 });
    for (const amount of [0.1, 0.2]) {
      const r = ledger.tryReserve("haikuUsd", amount);
      if (r.ok) ledger.settle(r.value, amount);
    }
    // 0.1 + 0.2 is 0.30000000000000004 in floating point; the ledger still fits it under a 0.3 cap.
    expect(ledger.snapshot().used.haikuUsd).toBe(0.3);
    expect(ledger.snapshot().reached).toEqual(["haikuUsd"]);
  });

  it("never counts one call twice: a second settle or a release after settle is ignored", () => {
    const ledger = new BudgetLedger(LIMITS);
    const r = ledger.tryReserve("builderCalls", 1);
    if (!r.ok) throw new Error("reserve failed");
    ledger.settle(r.value, 1);
    ledger.settle(r.value, 1);
    ledger.release(r.value);
    expect(ledger.snapshot().used.builderCalls).toBe(1);
  });

  it("ignores a reservation it didn't issue, or one with a changed amount", () => {
    const ledger = new BudgetLedger(LIMITS);
    ledger.settle({ id: "forged", cap: "videos", amount: 1 }, 1);
    const r = ledger.tryReserve("haikuUsd", 0.01);
    if (!r.ok) throw new Error("reserve failed");
    ledger.release({ ...r.value, cap: "videos" });
    expect(ledger.snapshot().used.videos).toBe(0);
    ledger.settle({ ...r.value, amount: 0 }, Number.NaN);
    // A non-finite actual is charged at the reserved amount, the safe side.
    expect(ledger.snapshot().used.haikuUsd).toBeCloseTo(0.01, 9);
  });

  it("refuses a negative or non-finite amount, and a fractional count (programmer errors)", () => {
    const ledger = new BudgetLedger(LIMITS);
    expect(() => ledger.tryReserve("haikuUsd", -0.01)).toThrow();
    expect(() => ledger.tryReserve("haikuUsd", Number.POSITIVE_INFINITY)).toThrow();
    expect(() => ledger.tryReserve("builderCalls", 0.5)).toThrow();
  });

  it("records an actual cost above its reservation, and then the cap counts as reached", () => {
    const ledger = new BudgetLedger(LIMITS);
    const r = ledger.tryReserve("haikuUsd", 0.24);
    if (r.ok) ledger.settle(r.value, 0.26);
    expect(ledger.snapshot()).toMatchObject({ used: { haikuUsd: 0.26 }, reached: ["haikuUsd"] });
    // Already over, so even a zero reservation would end above the cap.
    expect(ledger.tryReserve("haikuUsd", 0).ok).toBe(false);
  });
});

describe("BudgetLedger once a cap is reached (US-27)", () => {
  it("refuses every later reservation on that cap, even one that would still fit, so no more Haiku is spent after the notice", () => {
    const ledger = new BudgetLedger(LIMITS);
    const big = ledger.tryReserve("haikuUsd", 0.245);
    if (big.ok) ledger.settle(big.value, 0.245);
    // An agent run's reservation no longer fits: the cap is reached and announced.
    expect(ledger.tryReserve("haikuUsd", CONFIG.budget.reserveUsd.agentRun).ok).toBe(false);
    // A grading call's smaller reservation would fit under $0.25, but the cap has been announced.
    expect(ledger.tryReserve("haikuUsd", CONFIG.budget.reserveUsd.generateJson)).toEqual({ ok: false, error: { capReached: "haikuUsd" } });
    expect(ledger.snapshot().used.haikuUsd).toBeCloseTo(0.245, 9);
  });

  it("leaves the other caps open", () => {
    const ledger = new BudgetLedger({ ...LIMITS, videos: 0 });
    expect(ledger.tryReserve("videos", 1).ok).toBe(false);
    expect(ledger.tryReserve("builderCalls", 1).ok).toBe(true);
  });
});

describe("BudgetLedger.onCapReached", () => {
  it("fires once when a reservation is refused, and not again", () => {
    const ledger = new BudgetLedger({ ...LIMITS, videos: 0 });
    const fired: CapKind[] = [];
    ledger.onCapReached((cap) => fired.push(cap));
    ledger.tryReserve("videos", 1);
    ledger.tryReserve("videos", 1);
    expect(fired).toEqual(["videos"]);
    expect(ledger.snapshot().reached).toEqual(["videos"]);
  });

  it("fires when settled use reaches the cap, before anyone tries to go over", () => {
    const ledger = new BudgetLedger({ ...LIMITS, builderCalls: 2 });
    const fired: CapKind[] = [];
    ledger.onCapReached((cap) => fired.push(cap));
    for (let i = 0; i < 2; i++) {
      const r = ledger.tryReserve("builderCalls", 1);
      if (r.ok) ledger.settle(r.value, 1);
    }
    expect(fired).toEqual(["builderCalls"]);
  });

  it("stops calling a listener once it unsubscribes, and survives a listener that throws", () => {
    const ledger = new BudgetLedger({ ...LIMITS, videos: 0, builderCalls: 0 });
    const fired: CapKind[] = [];
    const off = ledger.onCapReached((cap) => fired.push(cap));
    ledger.onCapReached(() => {
      throw new Error("listener broke");
    });
    expect(ledger.tryReserve("videos", 1).ok).toBe(false);
    off();
    ledger.tryReserve("builderCalls", 1);
    expect(fired).toEqual(["videos"]);
  });
});

// ---------------------------------------------------------------------------------------------
// Properties (C16): checked against an independent model in integer units.
// ---------------------------------------------------------------------------------------------

const SCALE: Record<CapKind, number> = { haikuUsd: 1_000_000, builderCalls: 1, videos: 1 };
const units = (cap: CapKind, amount: number) => Math.round(amount * SCALE[cap]);

type Op =
  | { op: "reserve"; cap: CapKind; amount: number }
  | { op: "settle"; index: number; factor: number }
  | { op: "release"; index: number };

const capArb = fc.constantFrom(...CAP_KINDS);
const opArb: fc.Arbitrary<Op> = fc.oneof(
  capArb.chain((cap) =>
    (cap === "haikuUsd" ? fc.double({ min: 0, max: 0.05, noNaN: true }) : fc.integer({ min: 0, max: 3 })).map((amount) => ({ op: "reserve" as const, cap, amount })),
  ),
  fc.record({ op: fc.constant("settle" as const), index: fc.nat(30), factor: fc.double({ min: 0, max: 1, noNaN: true }) }),
  fc.record({ op: fc.constant("release" as const), index: fc.nat(30) }),
);
const limitsArb = fc.record({ haikuUsd: fc.double({ min: 0, max: 0.3, noNaN: true }), builderCalls: fc.integer({ min: 0, max: 15 }), videos: fc.integer({ min: 0, max: 3 }) });

describe("BudgetLedger properties", () => {
  it("reserve fails exactly when used + pending + amount would exceed the limit, or the cap was already reached", () => {
    fc.assert(
      fc.property(limitsArb, fc.array(opArb, { maxLength: 60 }), (limits, ops) => {
        const ledger = new BudgetLedger(limits);
        const issued: Reservation[] = [];
        const model = { used: zero(), pending: new Map<string, { cap: CapKind; units: number }>(), reached: new Set<CapKind>() };
        for (const step of ops) {
          if (step.op === "reserve") {
            const pending = [...model.pending.values()].filter((p) => p.cap === step.cap).reduce((sum, p) => sum + p.units, 0);
            const over = model.used[step.cap] + pending + units(step.cap, step.amount) > units(step.cap, limits[step.cap]);
            const refused = over || model.reached.has(step.cap);
            if (over) model.reached.add(step.cap);
            const result = ledger.tryReserve(step.cap, step.amount);
            expect(result.ok).toBe(!refused);
            if (result.ok) {
              issued.push(result.value);
              model.pending.set(result.value.id, { cap: step.cap, units: units(step.cap, step.amount) });
            }
          } else {
            const reservation = issued[step.index];
            if (reservation === undefined) continue;
            const pending = model.pending.get(reservation.id);
            if (step.op === "settle") {
              const actual = reservation.cap === "haikuUsd" ? reservation.amount * step.factor : reservation.amount;
              ledger.settle(reservation, actual);
              if (pending) {
                model.used[pending.cap] += units(pending.cap, actual);
                if (model.used[pending.cap] >= units(pending.cap, limits[pending.cap])) model.reached.add(pending.cap);
              }
            } else {
              ledger.release(reservation);
            }
            model.pending.delete(reservation.id);
          }
        }
        for (const cap of CAP_KINDS) expect(units(cap, ledger.snapshot().used[cap])).toBe(model.used[cap]);
      }),
    );
  });

  it("never goes over a cap when every call costs at most what it reserved", () => {
    fc.assert(
      fc.property(limitsArb, fc.array(opArb, { maxLength: 60 }), (limits, ops) => {
        const ledger = new BudgetLedger(limits);
        const issued: Reservation[] = [];
        for (const step of ops) {
          if (step.op === "reserve") {
            const r = ledger.tryReserve(step.cap, step.amount);
            if (r.ok) issued.push(r.value);
          } else {
            const reservation = issued[step.index];
            if (reservation === undefined) continue;
            if (step.op === "settle") ledger.settle(reservation, reservation.amount * (reservation.cap === "haikuUsd" ? step.factor : 1));
            else ledger.release(reservation);
          }
          const { used } = ledger.snapshot();
          for (const cap of CAP_KINDS) expect(units(cap, used[cap])).toBeLessThanOrEqual(units(cap, limits[cap]));
        }
      }),
    );
  });

  it("whatever calls really cost, spending passes a cap by no more than the overrun of the calls running when the last one started, and nothing starts afterwards (US-27)", () => {
    // Each step starts a call or ends one; an ended call may cost up to five times its estimate.
    const stepArb = fc.oneof(
      fc.record({ op: fc.constant("start" as const), reserve: fc.double({ min: 0, max: 0.05, noNaN: true }), factor: fc.double({ min: 0, max: 5, noNaN: true }) }),
      fc.record({ op: fc.constant("end" as const), index: fc.nat(10) }),
    );
    fc.assert(
      fc.property(fc.double({ min: 0.01, max: 0.3, noNaN: true }), fc.array(stepArb, { maxLength: 60 }), (limit, steps) => {
        const ledger = new BudgetLedger({ ...LIMITS, haikuUsd: limit });
        const cost = (call: { reserved: number; factor: number }) => call.reserved * call.factor;
        const running: { reservation: Reservation; reserved: number; factor: number }[] = [];
        let trueCost = 0;
        let allowedOverrun = 0;
        for (const step of steps) {
          if (step.op === "start") {
            const before = ledger.snapshot();
            const started = ledger.tryReserve("haikuUsd", step.reserve);
            if (before.used.haikuUsd >= limit || before.reached.includes("haikuUsd")) expect(started.ok).toBe(false);
            if (!started.ok) continue;
            running.push({ reservation: started.value, reserved: step.reserve, factor: step.factor });
            allowedOverrun = running.reduce((sum, call) => sum + Math.max(0, units("haikuUsd", cost(call)) - units("haikuUsd", call.reserved)), 0);
          } else {
            const [call] = running.splice(step.index, 1);
            if (call === undefined) continue;
            ledger.settle(call.reservation, cost(call));
            trueCost += units("haikuUsd", cost(call));
          }
          const used = units("haikuUsd", ledger.snapshot().used.haikuUsd);
          expect(used).toBe(trueCost);
          expect(used).toBeLessThanOrEqual(units("haikuUsd", limit) + allowedOverrun);
        }
      }),
    );
  });

  it("a settle or release after settle or release changes nothing", () => {
    fc.assert(
      fc.property(limitsArb, fc.array(opArb, { maxLength: 40 }), fc.array(fc.tuple(fc.nat(40), fc.boolean()), { maxLength: 10 }), (limits, ops, repeats) => {
        const ledger = new BudgetLedger(limits);
        const finished: Reservation[] = [];
        for (const step of ops) {
          if (step.op !== "reserve") continue;
          const r = ledger.tryReserve(step.cap, step.amount);
          if (!r.ok) continue;
          if (finished.length % 2 === 0) ledger.settle(r.value, r.value.amount);
          else ledger.release(r.value);
          finished.push(r.value);
        }
        const before = ledger.snapshot();
        for (const [index, settle] of repeats) {
          const reservation = finished[index];
          if (reservation === undefined) continue;
          if (settle) ledger.settle(reservation, reservation.amount);
          else ledger.release(reservation);
        }
        expect(ledger.snapshot()).toEqual(before);
      }),
    );
  });

  it("onCapReached fires at most once per cap, and exactly for the caps listed as reached", () => {
    fc.assert(
      fc.property(limitsArb, fc.array(opArb, { maxLength: 60 }), (limits, ops) => {
        const ledger = new BudgetLedger(limits);
        const fired: CapKind[] = [];
        ledger.onCapReached((cap) => fired.push(cap));
        const issued: Reservation[] = [];
        for (const step of ops) {
          if (step.op === "reserve") {
            const r = ledger.tryReserve(step.cap, step.amount);
            if (r.ok) issued.push(r.value);
          } else {
            const reservation = issued[step.index];
            if (reservation === undefined) continue;
            if (step.op === "settle") ledger.settle(reservation, reservation.amount);
            else ledger.release(reservation);
          }
        }
        expect(new Set(fired).size).toBe(fired.length);
        expect([...fired].sort()).toEqual([...ledger.snapshot().reached].sort());
      }),
    );
  });
});

function zero(): Record<CapKind, number> {
  return { haikuUsd: 0, builderCalls: 0, videos: 0 };
}
