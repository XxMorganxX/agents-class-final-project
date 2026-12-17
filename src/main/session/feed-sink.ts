/**
 * FeedSink (C9 interface, component-methods.md): where the Session Orchestrator sends what the
 * window shows. The orchestrator is the only writer (dependency rule 4); U6's IpcGateway implements
 * the sink and forwards each call to the window as an IPC event.
 *
 * `FeedRelay` (D-62) breaks the construction cycle the design has: the IpcGateway needs the
 * orchestrator, and the orchestrator needs a sink. The composition root gives the orchestrator a
 * relay at start; the gateway connects to it once the window exists, then calls `snapshot()` to
 * catch up (Q10 C). A sink that throws never reaches the orchestrator.
 */
import type { CardPatch, CardView, StatusView } from "../../shared/schemas";

export interface FeedSink {
  cardAdded(card: CardView<unknown>): void;
  cardUpdated(patch: CardPatch): void;
  statusChanged(status: StatusView): void;
  /** A fresh session started (BND-4): every card so far is gone. */
  feedReset(): void;
}

export class FeedRelay implements FeedSink {
  private readonly sinks = new Set<FeedSink>();

  /** Returns a disconnect function. */
  connect(sink: FeedSink): () => void {
    this.sinks.add(sink);
    return () => this.sinks.delete(sink);
  }

  cardAdded(card: CardView<unknown>): void {
    this.each((sink) => sink.cardAdded(card));
  }

  cardUpdated(patch: CardPatch): void {
    this.each((sink) => sink.cardUpdated(patch));
  }

  statusChanged(status: StatusView): void {
    this.each((sink) => sink.statusChanged(status));
  }

  feedReset(): void {
    this.each((sink) => sink.feedReset());
  }

  private each(call: (sink: FeedSink) => void): void {
    for (const sink of this.sinks) {
      try {
        call(sink);
      } catch {
        // The window's side failing must not stop the teaching loop (NFR-3.2).
      }
    }
  }
}
