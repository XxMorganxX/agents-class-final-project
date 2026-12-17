/**
 * The Focus deck's rule (pure): one card fills the window. The current card is the first card in
 * feed order that isn't done; done means closed, or closed by the student while main was still
 * grading it. Done cards are "earlier" and live in the drawer; the rest wait their turn.
 */
import type { CardId, CardView } from "../shared/schemas";

export type SegmentKind = "done" | "current" | "waiting";

export interface DeckView {
  readonly current: CardView | undefined;
  readonly earlier: CardView[];
  readonly queued: CardView[];
  /** The progress segments, at most `maxSegments`, always including the current card's. */
  readonly segments: SegmentKind[];
}

export function deckView(cards: readonly CardView[], dismissed: ReadonlySet<CardId>, maxSegments: number): DeckView {
  const isDone = (card: CardView) => card.state.phase === "closed" || card.state.closed === true || dismissed.has(card.cardId);
  const currentIndex = cards.findIndex((card) => !isDone(card));
  const current = currentIndex === -1 ? undefined : cards[currentIndex];
  const all: SegmentKind[] = cards.map((card, i) => (isDone(card) ? "done" : i === currentIndex ? "current" : "waiting"));
  const width = Math.min(all.length, Math.max(1, maxSegments));
  const focus = currentIndex === -1 ? all.length - 1 : currentIndex;
  const start = Math.max(0, Math.min(focus - Math.floor(width / 2), all.length - width));
  return {
    current,
    earlier: cards.filter(isDone),
    queued: cards.filter((card, i) => i > currentIndex && currentIndex !== -1 && !isDone(card)),
    segments: all.slice(start, start + width),
  };
}
