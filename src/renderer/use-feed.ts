/**
 * useFeed (C20): subscribes to main's push events, then asks for a snapshot (Q10 C). Events heard
 * while the snapshot is on its way are replayed on top of it, so nothing is lost or applied twice
 * (`feed-state.ts`). Asking for the snapshot also tells main the feed is open.
 */
import { useEffect, useState } from "react";
import type { CardView, PiApi, StatusView } from "../shared/schemas";
import { applyFeedEvent, EMPTY_FEED, fromSnapshot, type FeedEvent, type FeedState } from "./feed-state";

export interface Feed {
  readonly cards: readonly CardView[];
  readonly status: StatusView | undefined;
  readonly loaded: boolean;
}

export function useFeed(api: PiApi): Feed {
  const [state, setState] = useState<FeedState>(EMPTY_FEED);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    let pending: FeedEvent[] | undefined = [];
    const apply = (event: FeedEvent) => {
      if (pending !== undefined) pending.push(event);
      else setState((current) => applyFeedEvent(current, event));
    };
    const unsubscribe = [
      api.onCardAdded((card) => apply({ kind: "card-added", card })),
      api.onCardUpdated((patch) => apply({ kind: "card-updated", patch })),
      api.onStatus((status) => apply({ kind: "status", status })),
    ];
    const settle = (base: FeedState) => {
      if (!alive) return;
      const heard = pending ?? [];
      pending = undefined;
      setState(heard.reduce(applyFeedEvent, base));
      setLoaded(true);
    };
    api.getSnapshot().then(
      (snapshot) => settle(fromSnapshot(snapshot)),
      () => settle(EMPTY_FEED),
    );
    return () => {
      alive = false;
      for (const off of unsubscribe) off();
    };
  }, [api]);

  return { cards: state.cards, status: state.status, loaded };
}
