/** Builds CardViews for card tests (U4 cards, U6 feed). */
import type { CardState, CardView, CodeSnapshot } from "../../src/shared/schemas";

export const SHOWN_AT = "2026-11-29T12:00:00.000Z";

export function cardView<F>(type: string, fields: F, overrides: Partial<Omit<CardView<F>, "fields" | "state">> & { state?: Partial<CardState> } = {}): CardView<F> {
  const { state, ...rest } = overrides;
  return {
    cardId: "card-1",
    type,
    concept: "connection-registry",
    fields,
    codeChanged: false,
    isExercise: false,
    shownAt: SHOWN_AT,
    ...rest,
    state: { phase: "open", disputed: false, offeredActions: [], ...state },
  };
}

export function snapshotOf(filePath: string, startLine: number, endLine: number, snippet: string): CodeSnapshot {
  return { filePath, startLine, endLine, snippet, fileHash: "b".repeat(64), takenAt: SHOWN_AT };
}
