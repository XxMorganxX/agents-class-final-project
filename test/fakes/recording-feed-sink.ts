import type { FeedSink } from "../../src/main/session/feed-sink";
import type { CardPatch, CardView, StatusView } from "../../src/shared/schemas";

export type FeedCall = { kind: "added"; card: CardView<unknown> } | { kind: "updated"; patch: CardPatch } | { kind: "status"; status: StatusView } | { kind: "reset" };

/**
 * A FeedSink that records every call (U5's full-app check, unit-of-work.md). `cards()` replays the
 * calls the way the window would: added cards in order, each patch applied on top.
 */
export class RecordingFeedSink implements FeedSink {
  readonly calls: FeedCall[] = [];

  cardAdded(card: CardView<unknown>): void {
    this.calls.push({ kind: "added", card });
  }

  cardUpdated(patch: CardPatch): void {
    this.calls.push({ kind: "updated", patch });
  }

  statusChanged(status: StatusView): void {
    this.calls.push({ kind: "status", status });
  }

  feedReset(): void {
    this.calls.push({ kind: "reset" });
  }

  cards(): CardView<unknown>[] {
    const views = new Map<string, CardView<unknown>>();
    for (const call of this.calls) {
      if (call.kind === "reset") views.clear();
      else if (call.kind === "added") views.set(call.card.cardId, call.card);
      else if (call.kind === "updated") {
        const view = views.get(call.patch.cardId);
        if (view === undefined) continue;
        views.set(call.patch.cardId, {
          ...view,
          ...(call.patch.codeChanged === undefined ? {} : { codeChanged: call.patch.codeChanged }),
          ...(call.patch.state === undefined ? {} : { state: call.patch.state }),
        });
      }
    }
    return [...views.values()];
  }

  card(cardId: string): CardView<unknown> | undefined {
    return this.cards().find((card) => card.cardId === cardId);
  }

  statuses(): StatusView[] {
    return this.calls.flatMap((call) => (call.kind === "status" ? [call.status] : []));
  }

  lastStatus(): StatusView | undefined {
    return this.statuses().at(-1);
  }
}
