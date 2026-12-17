import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { arbCardPatch, arbCardView, arbStatusView } from "../../test/support/arbitraries";
import { cardView } from "../../test/support/card-view";
import type { CardView } from "../shared/schemas";
import { applyFeedEvent, EMPTY_FEED, fromSnapshot, type FeedEvent, type FeedState } from "./feed-state";

const ids = ["c0", "c1", "c2", "c3"];
const arbEvent: fc.Arbitrary<FeedEvent> = fc.oneof(
  arbCardView.chain((c) => fc.constantFrom(...ids).map((cardId): FeedEvent => ({ kind: "card-added", card: { ...c, cardId } }))),
  arbCardPatch.chain((p) => fc.constantFrom(...ids).map((cardId): FeedEvent => ({ kind: "card-updated", patch: { ...p, cardId } }))),
  arbStatusView.map((status): FeedEvent => ({ kind: "status", status })),
);
const fold = (events: readonly FeedEvent[], from: FeedState = EMPTY_FEED) => events.reduce(applyFeedEvent, from);

describe("applyFeedEvent (useFeed's reducer)", () => {
  it("adds cards in order, patches the code-changed flag and replaces state whole (CardPatch)", () => {
    const a = cardView("explanation", {}, { cardId: "a" });
    let state = fold([{ kind: "card-added", card: a }, { kind: "card-added", card: { ...a, cardId: "b" } }]);
    state = applyFeedEvent(state, { kind: "card-updated", patch: { cardId: "a", codeChanged: true } });
    state = applyFeedEvent(state, { kind: "card-updated", patch: { cardId: "a", state: { phase: "closed", disputed: false, offeredActions: [] } } });
    expect(state.cards.map((c) => c.cardId)).toEqual(["a", "b"]);
    expect(state.cards[0]).toMatchObject({ codeChanged: true, state: { phase: "closed" } });
  });

  it("ignores a patch for a card it doesn't have", () => {
    expect(applyFeedEvent(EMPTY_FEED, { kind: "card-updated", patch: { cardId: "nope", codeChanged: true } })).toEqual(EMPTY_FEED);
  });

  it("property: replaying the events heard since subscribing on top of a later snapshot gives the same feed as hearing them all (Q10 C)", () => {
    fc.assert(
      fc.property(fc.array(arbEvent, { maxLength: 25 }), fc.nat(), fc.nat(), (events, a, b) => {
        const subscribedAt = Math.min(a, b) % (events.length + 1);
        const snapshotAt = Math.max(subscribedAt, Math.max(a, b) % (events.length + 1));
        const snapshot = fold(events.slice(0, snapshotAt));
        const replayed = fold(events.slice(subscribedAt), fromSnapshot({ cards: snapshot.cards as CardView[], status: snapshot.status ?? EMPTY_STATUS_FOR_TEST }));
        const direct = fold(events);
        expect(replayed.cards).toEqual(direct.cards);
        if (direct.status !== undefined && events.slice(subscribedAt).some((e) => e.kind === "status")) expect(replayed.status).toEqual(direct.status);
      }),
    );
  });
});

const EMPTY_STATUS_FOR_TEST = {
  preparing: false,
  waiting: 0,
  modelUnavailable: false,
  capsReached: [],
  budget: { haikuUsd: { used: 0, limit: 0 }, builderCalls: { used: 0, limit: 0 }, videos: { used: 0, limit: 0 } },
  sessionEnded: false,
  logWriteFailed: false,
  modelName: "Haiku",
};
