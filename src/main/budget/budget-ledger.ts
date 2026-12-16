/**
 * C16 Budget Ledger (NFR-1, US-27): the session's three caps, Haiku dollars, Builder calls and
 * videos, with reserve-before-spend accounting.
 *
 * - `tryReserve` fails exactly when settled use + pending reservations + the amount would exceed the
 *   cap, or the cap was already reached. So no call starts once a cap is met, passed or announced, and
 *   spending can pass a cap only by what calls already running cost above their reservations (BUD-3).
 * - `settle` charges the actual amount; `release` frees a reservation whose call never happened. A
 *   reservation the ledger didn't issue, or one already settled or released, is ignored, so one call
 *   is never counted twice. The ledger keeps its own copy of each pending amount.
 * - An actual cost above its reservation is still recorded, because the money was spent (BUD-2). If
 *   that meets or passes the cap, the cap counts as reached.
 * - `onCapReached` fires once per cap: the first time a reservation is refused, or when settled use
 *   reaches the cap.
 *
 * Amounts are kept in integer units (micro-dollars for Haiku), so sums don't drift. No I/O, no clock.
 */
import { err, ok, type Result } from "../../shared/result";
import { CAP_KINDS, type CapKind } from "../../shared/schemas";

export interface Reservation {
  readonly id: string;
  readonly cap: CapKind;
  readonly amount: number;
}

export interface BudgetSnapshot {
  readonly used: Record<CapKind, number>;
  readonly limits: Record<CapKind, number>;
  /** Caps reached this session, in CAP_KINDS order. */
  readonly reached: CapKind[];
}

/** Integer units per unit of each cap. Counts are whole; Haiku is tracked in micro-dollars. */
const UNITS: Readonly<Record<CapKind, number>> = { haikuUsd: 1_000_000, builderCalls: 1, videos: 1 };

export class BudgetLedger {
  private readonly limitUnits: Record<CapKind, number>;
  private readonly usedUnits: Record<CapKind, number> = { haikuUsd: 0, builderCalls: 0, videos: 0 };
  private readonly pending = new Map<string, { cap: CapKind; units: number }>();
  private readonly reached = new Set<CapKind>();
  private readonly listeners = new Set<(cap: CapKind) => void>();
  private nextId = 1;

  private readonly limits: Readonly<Record<CapKind, number>>;

  constructor(limits: Readonly<Record<CapKind, number>>) {
    for (const cap of CAP_KINDS) {
      const limit = limits[cap];
      if (typeof limit !== "number" || !Number.isFinite(limit) || limit < 0) throw new RangeError(`Cap ${cap} must be a finite number >= 0, got ${String(limit)}`);
    }
    // Own copy: a caller changing its object later must not change what the snapshot reports.
    this.limits = Object.freeze({ haikuUsd: limits.haikuUsd, builderCalls: limits.builderCalls, videos: limits.videos });
    this.limitUnits = { haikuUsd: toUnits("haikuUsd", limits.haikuUsd), builderCalls: toUnits("builderCalls", limits.builderCalls), videos: toUnits("videos", limits.videos) };
  }

  /** Throws on a negative or non-finite amount, or a fractional count (programmer errors). */
  tryReserve(cap: CapKind, amount: number): Result<Reservation, { capReached: CapKind }> {
    assertAmount(cap, amount);
    const units = toUnits(cap, amount);
    // Once a cap is reached it stays closed, even for a smaller amount that would still fit, so nothing
    // more is spent after the cap notice (US-27).
    if (this.reached.has(cap) || this.usedUnits[cap] + this.pendingUnits(cap) + units > this.limitUnits[cap]) {
      this.markReached(cap);
      return err({ capReached: cap });
    }
    const reservation: Reservation = Object.freeze({ id: `${cap}-${this.nextId++}`, cap, amount });
    this.pending.set(reservation.id, { cap, units });
    return ok(reservation);
  }

  /** Charges `actual`. A non-finite or negative actual is charged at the reserved amount. */
  settle(reservation: Reservation, actual: number): void {
    const held = this.take(reservation);
    if (held === undefined) return;
    const charged = typeof actual === "number" && Number.isFinite(actual) && actual >= 0 ? toUnits(held.cap, actual) : held.units;
    this.usedUnits[held.cap] += charged;
    if (this.usedUnits[held.cap] >= this.limitUnits[held.cap]) this.markReached(held.cap);
  }

  release(reservation: Reservation): void {
    this.take(reservation);
  }

  snapshot(): BudgetSnapshot {
    return {
      used: { haikuUsd: fromUnits("haikuUsd", this.usedUnits.haikuUsd), builderCalls: this.usedUnits.builderCalls, videos: this.usedUnits.videos },
      limits: { ...this.limits },
      reached: CAP_KINDS.filter((cap) => this.reached.has(cap)),
    };
  }

  /** Fires once per cap. Returns an unsubscribe function. */
  onCapReached(listener: (cap: CapKind) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private take(reservation: Reservation): { cap: CapKind; units: number } | undefined {
    const id = reservation?.id;
    if (typeof id !== "string") return undefined;
    const held = this.pending.get(id);
    if (held === undefined || held.cap !== reservation.cap) return undefined;
    this.pending.delete(id);
    return held;
  }

  private pendingUnits(cap: CapKind): number {
    let sum = 0;
    for (const held of this.pending.values()) if (held.cap === cap) sum += held.units;
    return sum;
  }

  private markReached(cap: CapKind): void {
    if (this.reached.has(cap)) return;
    this.reached.add(cap);
    for (const listener of [...this.listeners]) {
      try {
        listener(cap);
      } catch {
        // A broken listener must not break the accounting.
      }
    }
  }
}

function assertAmount(cap: CapKind, amount: number): void {
  // An untracked cap would compare NaN with NaN, which never refuses.
  if (!CAP_KINDS.includes(cap)) throw new RangeError(`Unknown cap ${String(cap)}`);
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) throw new RangeError(`A ${cap} reservation must be a finite amount >= 0, got ${String(amount)}`);
  if (UNITS[cap] === 1 && !Number.isInteger(amount)) throw new RangeError(`A ${cap} reservation must be a whole number, got ${amount}`);
}

function toUnits(cap: CapKind, amount: number): number {
  return Math.round(amount * UNITS[cap]);
}

function fromUnits(cap: CapKind, units: number): number {
  return units / UNITS[cap];
}
