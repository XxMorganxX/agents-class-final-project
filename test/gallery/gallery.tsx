/**
 * The card gallery: every core lesson card in its main states, each in a Focus deck card frame,
 * with the mock-up's content (design/03-focus-deck.html). Rendered through the real CardRegistry.
 */
import "@fontsource/bricolage-grotesque/600.css";
import "@fontsource/bricolage-grotesque/700.css";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "../../src/renderer/styles.css";
import "./gallery.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerCoreCards } from "../../src/components/core-cards";
import { CardRegistry } from "../../src/components/registry/CardRegistry";
import type { CardState, CardView, CodeSnapshot } from "../../src/shared/schemas";

const registry = new CardRegistry();
registerCoreCards(registry);

const hub: CodeSnapshot = {
  filePath: "server/hub.js",
  startLine: 12,
  endLine: 18,
  snippet: 'const clients = new Map();\n\nwss.on("connection", (ws, req) => {\n  const id = authenticate(req);\n  if (!clients.has(id))\n    clients.set(id, new Set());\n  clients.get(id).add(ws);\n});',
  fileHash: "c".repeat(64),
  takenAt: "2026-11-29T12:00:00.000Z",
};
const hubRef = { filePath: hub.filePath, startLine: hub.startLine, endLine: hub.endLine };

const mc = {
  question: 'Sam opens the chat in two tabs. What does `clients.get("sam")` hold?',
  options: ["One socket. The second tab replaced the first.", "A Set with two sockets, one per tab.", "Two separate Map entries.", "Nothing until Sam sends a message."],
  correctIndex: 1,
  explanation: "`clients.get(id).add(ws)` adds each new socket to Sam's existing Set, so both tabs stay connected.",
  needsBuilderVerification: false,
  codeRef: hubRef,
};
const wrongGrade = { kind: "right-wrong" as const, correct: false, correctAnswer: mc.options[1]!, explanation: mc.explanation };

function view(type: string, fields: unknown, state: Partial<CardState> = {}, extra: Partial<CardView> = {}): CardView {
  return {
    cardId: `${type}-${Math.random()}`,
    type,
    concept: "connection-registry",
    fields,
    snapshot: hub,
    codeChanged: false,
    isExercise: true,
    shownAt: "2026-11-29T12:00:00.000Z",
    ...extra,
    state: { phase: "open", disputed: false, offeredActions: [], ...state },
  };
}

const written = {
  prompt: "When a tab closes, why remove the socket from the Set instead of deleting Sam from the Map?",
  checklist: ["Other tabs for the same user stay connected", "The Map entry goes only when the Set is empty"],
  codeRef: hubRef,
};
const prediction = {
  phase: "before",
  situation: 'Ana and Sam join #general, and Sam has two tabs open. Ana sends "hi". How many sockets receive it?',
  options: ["1", "2", "3", "4"],
  codeRef: hubRef,
};

const SAMPLES: [caption: string, card: CardView][] = [
  ["Multiple choice, before answering", view("multiple-choice", mc)],
  [
    "Multiple choice, wrong, recovery offered",
    view("multiple-choice", mc, { phase: "answered", response: { choice: 0 }, grade: wrongGrade, offeredActions: ["show-answer", "drill-down", "dispute"] }),
  ],
  [
    "Multiple choice, answer revealed",
    view("multiple-choice", mc, {
      phase: "answered",
      response: { choice: 0 },
      grade: wrongGrade,
      offeredActions: ["drill-down", "dispute"],
      revealed: { correctAnswer: mc.options[1]!, explanation: mc.explanation },
    }),
  ],
  [
    "Explanation",
    view(
      "explanation",
      {
        title: "Why a Map of Sets",
        text: "Claude keyed `clients` by user ID and stored a Set of sockets under each key. One person can hold several live connections, so one socket per user would drop all but the last.",
        codeRef: hubRef,
        terms: [{ term: "Set", definition: "A collection that holds each value at most once." }],
      },
      {},
      { isExercise: false },
    ),
  ],
  [
    "Written response, after grading",
    view("written-response", written, {
      phase: "answered",
      response: { text: "Because Sam might still have another tab open, and deleting the whole entry would disconnect that one too." },
      grade: { kind: "checklist", verdict: "partly", hit: [written.checklist[0]!], missed: [written.checklist[1]!] },
      offeredActions: ["show-answer", "drill-down", "dispute"],
    }),
  ],
  [
    "Quick-time, clock running",
    view("quick-time", {
      ...mc,
      question: "One socket in the room just closed. What happens when `broadcast()` calls `ws.send()` on it?",
      options: ["send() throws, the loop stops.", "Message waits for a reconnect.", "Socket is skipped quietly.", "Everyone gets it twice."],
      correctIndex: 2,
    }),
  ],
  ["Prediction, before the test runs", view("prediction", prediction)],
  [
    "Prediction, result side by side",
    view("prediction", prediction, {
      phase: "answered",
      response: { choice: 2 },
      actualResult: { text: "3", source: "builder-test-run" },
      grade: { kind: "prediction", outcome: "right" },
      offeredActions: ["dispute"],
    }),
  ],
  [
    "System design graph",
    view(
      "system-design-graph",
      {
        title: "How one message reaches every tab",
        mermaid:
          'flowchart TD\n  A["Ana\'s tab"] --> S[WebSocket server]\n  S --> H["hub.broadcast(general, msg)"]\n  H --> T1["Sam, tab 1"]\n  H --> T2["Sam, tab 2"]\n  H --> T3["Ana\'s tab"]\n  style H fill:#4B32E0,color:#fff,stroke:#4B32E0',
        caption: "The violet step is the code Claude just wrote.",
      },
      {},
      { isExercise: false, snapshot: undefined },
    ),
  ],
  [
    "System design graph, Mermaid that doesn't parse",
    view("system-design-graph", { title: "How rooms fan out", mermaid: "flowchart ??? -->" }, {}, { isExercise: false, snapshot: undefined }),
  ],
  [
    "Data graphic (bar)",
    view(
      "data-graphic",
      {
        kind: "bar",
        title: "Sockets held per user after the test's three joins",
        points: [
          { label: "ana", value: 1 },
          { label: "sam", value: 2 },
          { label: "lee", value: 3 },
        ],
        caption: "Sam has two tabs open and Lee has three, so one user can own several sockets.",
      },
      {},
      { isExercise: false, snapshot: undefined },
    ),
  ],
  [
    "Data graphic (line)",
    view(
      "data-graphic",
      {
        kind: "line",
        title: "Open sockets during the test",
        valueLabel: "sockets",
        points: [
          { label: "0 s", value: 0 },
          { label: "1 s", value: 3 },
          { label: "2 s", value: 6 },
          { label: "3 s", value: 4 },
          { label: "4 s", value: 5 },
        ],
      },
      {},
      { isExercise: false, snapshot: undefined },
    ),
  ],
  [
    "Session summary",
    view(
      "session-summary",
      {
        durationMs: 38 * 60_000,
        concepts: [
          { concept: "connection-registry", label: "solid", before: "wrong", after: "right" },
          { concept: "broadcast", label: "shaky", before: "right", after: "right" },
          { concept: "heartbeat", label: "not-yet-shown", before: "not-asked", after: "not-asked" },
        ],
        stillWeak: ["broadcast", "heartbeat"],
        disputes: [],
        cardsAnswered: 9,
        modelName: "Haiku",
        metrics: {
          prediction: { beforeRight: 1, afterRight: 3, pairs: 3 },
          comprehension: { teachBacks: 2, gotItOrPartly: 2 },
          interruption: { medianOpenMs: 41_000, skipped: 2, cardsPerTurn: 1.5 },
          efficiency: { haikuUsd: 0.06, builderCalls: 3, videos: 0, predictionGain: 0.67 },
        },
      },
      {},
      { isExercise: false, snapshot: undefined },
    ),
  ],
];

function Gallery() {
  return (
    <main className="gallery">
      {SAMPLES.map(([caption, card]) => {
        const Card = registry.get(card.type);
        return (
          <figure key={caption} className="cell">
            <figcaption>{caption}</figcaption>
            <section className="card">
              <Card card={card} respond={() => {}} act={() => {}} addActualResult={() => {}} />
            </section>
          </figure>
        );
      })}
    </main>
  );
}

const root = document.getElementById("root");
if (root === null) throw new Error("no #root");
createRoot(root).render(
  <StrictMode>
    <Gallery />
  </StrictMode>,
);
