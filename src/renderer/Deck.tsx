/**
 * The Focus deck (C20, design/03-focus-deck.html): one card fills the window. Answer it or set it
 * aside; earlier cards live in a drawer; progress segments sit in the top bar; the footer shows
 * what is waiting and the Haiku budget. Cards draw themselves through the renderer registry (C3),
 * so a new component type needs no change here (US-13). There is no free-text box to Pi.
 */
import { Component, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { conceptTitle } from "../components/card-parts/parts";
import type { CardRegistry } from "../components/registry/CardRegistry";
import { CONFIG } from "../shared/config";
import type { CardId, CardState, CardView, PiApi, StatusView } from "../shared/schemas";
import { SettingsButton, Sheet, TopBar } from "./chrome";
import { deckView } from "./deck-view";
import { SettingsPanel } from "./SettingsPanel";
import { StatusBar } from "./StatusBar";
import { useFeed } from "./use-feed";

const TYPE_LABEL: Readonly<Record<string, string>> = {
  explanation: "Explanation",
  "multiple-choice": "Multiple choice",
  "written-response": "Explain it back",
  "quick-time": "Quick-time",
  "system-design-graph": "System design",
  "data-graphic": "Data",
  prediction: "Prediction",
  "session-summary": "Session summary",
};

const SUMMARY_TYPE = "session-summary";
const ignore = () => undefined;

interface DeckProps {
  readonly api: PiApi;
  readonly registry: CardRegistry;
  onOpenSetup(): void;
}

/** The deck of the session going on now. A fresh session (BND-4) starts it over, so nothing of the old one stays. */
export function Deck(props: DeckProps) {
  const [session, setSession] = useState(1);
  useEffect(() => props.api.onFeedReset(() => setSession((n) => n + 1)), [props.api]);
  return <SessionDeck key={session} {...props} />;
}

function SessionDeck(props: DeckProps) {
  const { api, registry } = props;
  const feed = useFeed(api);
  const [dismissed, setDismissed] = useState<ReadonlySet<CardId>>(new Set());
  const [sheet, setSheet] = useState<"drawer" | "settings" | undefined>(undefined);
  const [seenCount, setSeenCount] = useState(0);
  const [endRequested, setEndRequested] = useState(false);
  // Cards whose last answer main refused, with the state they had then. Once main updates the card
  // its state is a new object, and the refusal no longer applies (WIN-6).
  const [refused, setRefused] = useState<ReadonlyMap<CardId, CardState>>(new Map());
  const view = deckView(feed.cards, dismissed, CONFIG.window.maxSegments);
  const status = feed.status;
  const currentId = view.current?.cardId;
  const clickedCard = useRef<CardId | undefined>(undefined);

  // The badge counts cards that arrived after the student started on the current one (US-16).
  // Only when the current card changes: a card that arrives meanwhile keeps the badge on.
  useEffect(() => setSeenCount(feed.cards.length), [currentId]);
  const fresh = view.queued.length > 0 && feed.cards.length > seenCount;

  const sessionEnded = status?.sessionEnded ?? false;
  const position = currentId === undefined ? undefined : feed.cards.findIndex((c) => c.cardId === currentId) + 1;
  const progressLabel = feed.cards.length === 0 ? "No cards yet" : position === undefined ? `All ${feed.cards.length} cards done` : `Card ${position} of ${feed.cards.length}, ${view.queued.length} waiting`;

  /**
   * WIN-7: the second half of a double-click lands on the next card if the first half closed this
   * one. `detail` counts the clicks; it is 0 for a button pressed with the keyboard.
   */
  const ignoreLateClick = (event: MouseEvent) => {
    if (event.detail <= 1) clickedCard.current = currentId;
    else if (clickedCard.current !== currentId) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  /** A card locks itself when it sends, so a refusal has to be shown or the student is stuck. */
  const noteRefusal = (card: CardView, reply: Promise<{ readonly ok: boolean }>) => {
    const refuse = () => setRefused((previous) => new Map(previous).set(card.cardId, card.state));
    void reply.then((result) => (result.ok ? undefined : refuse()), refuse);
  };
  const handlers = (card: CardView) => ({
    refused: refused.get(card.cardId) === card.state,
    respond: (response: unknown) => noteRefusal(card, api.respond(card.cardId, response)),
    act: (action: Parameters<PiApi["act"]>[1]) => {
      if (action === "close") setDismissed((previous) => new Set(previous).add(card.cardId));
      const reply = api.act(card.cardId, action);
      if (action === "skip") noteRefusal(card, reply);
      else void reply.catch(ignore);
    },
    addActualResult: (result: { text: string }) => noteRefusal(card, api.addActualResult(card.cardId, result)),
  });

  return (
    <>
      <TopBar api={api} progress={{ segments: view.segments, label: progressLabel }}>
        {sessionEnded ? (
          <span className="ended">Session ended</span>
        ) : (
          <button
            type="button"
            className="end"
            disabled={endRequested}
            onClick={() => {
              setEndRequested(true);
              void api.endSession().catch(() => setEndRequested(false));
            }}
          >
            End session
          </button>
        )}
        <SettingsButton onClick={() => setSheet("settings")} />
      </TopBar>
      <StatusBar status={status} />
      {view.current === undefined ? (
        <main className="card idle" key="idle">
          <IdleCard status={status} summaryDone={view.earlier.some((c) => c.type === SUMMARY_TYPE)} />
        </main>
      ) : (
        <main className="card" key={view.current.cardId} data-card-type={view.current.type} onClickCapture={ignoreLateClick}>
          <CardBody card={view.current} registry={registry} {...handlers(view.current)} />
        </main>
      )}
      <footer className="foot">
        <button type="button" className="foot-btn" disabled={view.earlier.length === 0} onClick={() => setSheet("drawer")}>
          Earlier cards ({view.earlier.length})
        </button>
        <span className="foot-right">
          {status?.preparing === true && view.current !== undefined ? <span className="preparing-chip" role="status">{CONFIG.windowText.preparingShort}</span> : null}
          {fresh ? <span className="badge">New</span> : null}
          <span>{footerLine(view.queued.length, status)}</span>
        </span>
      </footer>
      {sheet === "drawer" ? <Drawer cards={view.earlier} registry={registry} handlers={handlers} onClose={() => setSheet(undefined)} /> : null}
      {sheet === "settings" ? (
        <SettingsPanel
          api={api}
          onClose={() => setSheet(undefined)}
          onOpenSetup={() => {
            setSheet(undefined);
            props.onOpenSetup();
          }}
        />
      ) : null}
    </>
  );
}

function footerLine(waiting: number, status: StatusView | undefined): string {
  if (status === undefined) return `${waiting} waiting`;
  const spent = status.budget.haikuUsd;
  return `${waiting} waiting · ${status.modelName} $${spent.used.toFixed(2)} of $${spent.limit.toFixed(2)}`;
}

function CardBody(props: {
  readonly card: CardView;
  /** Main refused this card's last answer: say so, and give a way on if the card has none (WIN-6). */
  readonly refused: boolean;
  readonly registry: CardRegistry;
  respond(response: unknown): void;
  act(action: Parameters<PiApi["act"]>[1]): void;
  addActualResult(result: { text: string }): void;
}) {
  const Card = props.registry.get(props.card.type);
  return (
    <CardBoundary key={props.card.cardId} onClose={() => props.act("close")}>
      <Card card={props.card} respond={props.respond} act={props.act} addActualResult={props.addActualResult} />
      {props.refused ? (
        <>
          <p className="note" role="status">
            {CONFIG.windowText.responseRefused}
          </p>
          {props.card.state.phase === "open" ? (
            <button type="button" className="big" onClick={() => props.act("close")}>
              Next card
            </button>
          ) : null}
        </>
      ) : null}
    </CardBoundary>
  );
}

/**
 * One card that throws while drawing (a renderer bug in one of the types, or Mermaid) shows a plain
 * fallback with Next card. The top bar, End session and the footer sit outside it and keep working.
 */
class CardBoundary extends Component<{ readonly children: ReactNode; onClose(): void }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <>
        <span className="tag">Card</span>
        <h3>{CONFIG.windowText.cardFailedHeading}</h3>
        <p className="fb">{CONFIG.windowText.cardFailedBody}</p>
        <button type="button" className="big" onClick={() => this.props.onClose()}>
          Next card
        </button>
      </>
    );
  }
}

function IdleCard({ status, summaryDone }: { readonly status: StatusView | undefined; readonly summaryDone: boolean }) {
  const text = CONFIG.windowText;
  if (status?.sessionEnded === true) {
    return (
      <>
        <span className="tag">{summaryDone ? "Done" : "End session"}</span>
        <h3>{summaryDone ? text.finishedHeading : text.wrappingUpHeading}</h3>
        <p className="fb">{summaryDone ? text.finishedBody : text.wrappingUpBody}</p>
        {status.preparing ? <Preparing /> : null}
      </>
    );
  }
  if (status?.capsReached.includes("haikuUsd") === true) {
    return (
      <>
        <p className="meta">{text.idleMeta}</p>
        <h3>{text.capIdleHeading}</h3>
        <p className="fb">{text.capIdleBody}</p>
      </>
    );
  }
  return (
    <>
      <p className="meta">{status?.preparing === true ? <Preparing /> : text.idleMeta}</p>
      <h3>{text.idleHeading}</h3>
      <p className="fb">{text.idleBody}</p>
    </>
  );
}

function Preparing() {
  return (
    <span className="preparing" role="status">
      <span className="dot" aria-hidden="true" />
      {CONFIG.windowText.preparing}
    </span>
  );
}

function Drawer(props: {
  readonly cards: readonly CardView[];
  readonly registry: CardRegistry;
  handlers(card: CardView): { readonly refused: boolean; respond(r: unknown): void; act(a: Parameters<PiApi["act"]>[1]): void; addActualResult(r: { text: string }): void };
  onClose(): void;
}) {
  const [openId, setOpenId] = useState<CardId | undefined>(undefined);
  const open = props.cards.find((c) => c.cardId === openId);
  // Every card here is already closed, so "Next card" goes back to the list (main would refuse it).
  const drawerHandlers = (card: CardView) => {
    const handlers = props.handlers(card);
    return { ...handlers, act: (action: Parameters<PiApi["act"]>[1]) => (action === "close" ? setOpenId(undefined) : handlers.act(action)) };
  };
  return (
    <Sheet
      title="Earlier cards"
      onClose={props.onClose}
      headerExtra={
        open === undefined ? (
          <h2>Earlier cards</h2>
        ) : (
          <button type="button" className="lnk" onClick={() => setOpenId(undefined)}>
            ← All earlier cards
          </button>
        )
      }
    >
      {open === undefined ? (
        <ul className="drawer-list">
          {props.cards.map((card, index) => (
            <li key={card.cardId}>
              <button type="button" className="drawer-row" onClick={() => setOpenId(card.cardId)}>
                <span className="drawer-num">{index + 1}</span>
                <span className="drawer-type">{TYPE_LABEL[card.type] ?? card.type}</span>
                <span className="drawer-concept">{card.type === SUMMARY_TYPE ? "This session" : conceptTitle(card.concept)}</span>
                <span className="drawer-mark">{gradeMark(card)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="card in-drawer">
          <CardBody card={open} registry={props.registry} {...drawerHandlers(open)} />
        </div>
      )}
    </Sheet>
  );
}

function gradeMark(card: CardView): string {
  const grade = card.state.grade;
  if (grade === undefined) return card.isExercise ? "" : "Read";
  switch (grade.kind) {
    case "right-wrong":
      return grade.correct ? "Right" : "Missed";
    case "checklist":
      return grade.verdict === "got-it" ? "Got it" : grade.verdict === "partly" ? "Partly" : "Not yet";
    case "prediction":
      return grade.outcome === "right" ? "Right" : grade.outcome === "wrong" ? "Missed" : "No result";
    case "skipped":
      return "Skipped";
  }
}
