import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arbCardView } from "../../test/support/arbitraries";
import { cardView } from "../../test/support/card-view";
import type { CardView } from "../shared/schemas";
import { deckView } from "./deck-view";

const card = (id: string, phase: CardView["state"]["phase"]) => cardView("explanation", {}, { cardId: id, state: { phase } });

/** Cards with unique ids, as the orchestrator makes them. */
const arbCards = fc.array(arbCardView, { maxLength: 30 }).map((cards) => cards.map((c, i) => ({ ...c, cardId: `card-${i}` })));

describe("deckView (Focus deck: one card fills the window)", () => {
  it("shows the first card that isn't closed; closed cards are earlier, the rest wait", () => {
    const view = deckView([card("a", "closed"), card("b", "answered"), card("c", "open"), card("d", "closed")], new Set(), 12);
    expect(view.current?.cardId).toBe("b");
    expect(view.earlier.map((c) => c.cardId)).toEqual(["a", "d"]);
    expect(view.queued.map((c) => c.cardId)).toEqual(["c"]);
    expect(view.segments).toEqual(["done", "current", "waiting", "done"]);
  });

  it("treats a card the student closed while it was still grading as done", () => {
    const view = deckView([card("a", "grading"), card("b", "open")], new Set(["a"]), 12);
    expect(view.current?.cardId).toBe("b");
    expect(view.earlier.map((c) => c.cardId)).toEqual(["a"]);
  });

  it("treats a closed card main is grading as done, also after the window is reopened", () => {
    const grading = cardView("prediction", {}, { cardId: "a", state: { phase: "grading", closed: true } });
    const view = deckView([grading, card("b", "open")], new Set(), 12);
    expect(view.current?.cardId).toBe("b");
    expect(view.earlier.map((c) => c.cardId)).toEqual(["a"]);
  });

  it("has no current card when every card is closed, or there are none", () => {
    expect(deckView([], new Set(), 12)).toEqual({ current: undefined, earlier: [], queued: [], segments: [] });
    expect(deckView([card("a", "closed")], new Set(), 12).current).toBeUndefined();
  });

  it("property: every card is exactly one of earlier, current or waiting, in feed order", () => {
    fc.assert(
      fc.property(arbCards, fc.array(fc.nat(40)), (cards, dismissedIdx) => {
        const dismissed = new Set(dismissedIdx.map((i) => `card-${i}`));
        const view = deckView(cards, dismissed, 12);
        const ids = [...view.earlier, ...(view.current ? [view.current] : []), ...view.queued].map((c) => c.cardId).sort();
        expect(ids).toEqual(cards.map((c) => c.cardId).sort());
        const done = (c: CardView) => c.state.phase === "closed" || dismissed.has(c.cardId);
        expect(view.current?.cardId).toBe(cards.find((c) => !done(c))?.cardId);
        expect(view.earlier.every(done)).toBe(true);
        expect(view.queued.every((c) => !done(c))).toBe(true);
        const order = (list: CardView[]) => list.map((c) => cards.indexOf(c));
        expect(order(view.earlier)).toEqual([...order(view.earlier)].sort((a, b) => a - b));
        expect(order(view.queued)).toEqual([...order(view.queued)].sort((a, b) => a - b));
      }),
    );
  });

  it("property: at most maxSegments segments show, and the current card's segment is always among them", () => {
    fc.assert(
      fc.property(arbCards, fc.integer({ min: 1, max: 15 }), (cards, max) => {
        const view = deckView(cards, new Set(), max);
        expect(view.segments.length).toBe(Math.min(cards.length, max));
        expect(view.segments.filter((s) => s === "current").length).toBe(view.current === undefined ? 0 : 1);
      }),
    );
  });
});
