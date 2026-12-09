/**
 * What the window knows of the feed, and how a pushed event changes it (pure, used by `useFeed`).
 * Every event sets values rather than adding to them, so events heard while the snapshot was on its
 * way can be replayed on top of it safely (Q10 C).
 */
import type { CardPatch, CardView, FeedSnapshot, StatusView } from "../shared/schemas";

export interface FeedState {
  readonly cards: readonly CardView[];
  readonly status: StatusView | undefined;
}

export type FeedEvent =
  | { readonly kind: "card-added"; readonly card: CardView }
  | { readonly kind: "card-updated"; readonly patch: CardPatch }
  | { readonly kind: "status"; readonly status: StatusView };

export const EMPTY_FEED: FeedState = { cards: [], status: undefined };

export function fromSnapshot(snapshot: FeedSnapshot): FeedState {
  return { cards: snapshot.cards as CardView[], status: snapshot.status };
}

export function applyFeedEvent(state: FeedState, event: FeedEvent): FeedState {
  switch (event.kind) {
    case "card-added": {
      const index = state.cards.findIndex((card) => card.cardId === event.card.cardId);
      if (index === -1) return { ...state, cards: [...state.cards, event.card] };
      return { ...state, cards: state.cards.map((card, i) => (i === index ? event.card : card)) };
    }
    case "card-updated": {
      const { patch } = event;
      if (!state.cards.some((card) => card.cardId === patch.cardId)) return state;
      return {
        ...state,
        cards: state.cards.map((card) =>
          card.cardId !== patch.cardId
            ? card
            : { ...card, ...(patch.codeChanged === undefined ? {} : { codeChanged: patch.codeChanged }), ...(patch.state === undefined ? {} : { state: patch.state }) },
        ),
      };
    }
    case "status":
      return { ...state, status: event.status };
  }
}
