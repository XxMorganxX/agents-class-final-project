/**
 * UI review fixes: what the student can do in each state, and how the deck survives a broken card.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FakePiApi } from "../../test/fakes/fake-pi-api";
import { cardView, snapshotOf } from "../../test/support/card-view";
import { registerCoreCards } from "../components/core-cards";
import { CardRegistry } from "../components/registry/CardRegistry";
import { CONFIG } from "../shared/config";
import type { CardView } from "../shared/schemas";
import { App } from "./App";

function registry(extra?: (cards: CardRegistry) => void): CardRegistry {
  const cards = new CardRegistry();
  registerCoreCards(cards);
  extra?.(cards);
  return cards;
}

async function launchDeck(cards: CardView[], options: { api?: FakePiApi; registry?: CardRegistry } = {}) {
  const api = options.api ?? new FakePiApi();
  api.snapshot = { ...api.snapshot, cards };
  const utils = render(<App api={api} registry={options.registry ?? registry()} />);
  await waitFor(() => expect(api.called("getSnapshot")).toHaveLength(1));
  return { api, ...utils };
}

const codeRef = { filePath: "src/hub.js", startLine: 1, endLine: 3 };
const snapshot = snapshotOf("src/hub.js", 1, 3, "const clients = new Map();");
const mc = (id: string, state: CardView["state"]) =>
  cardView(
    "multiple-choice",
    { question: "What does clients hold?", options: ["A Map", "A Set", "An array", "Nothing"], correctIndex: 0, explanation: "A Map.", needsBuilderVerification: false, codeRef },
    { cardId: id, concept: "broadcast", isExercise: true, snapshot, state },
  );

describe("grading that will retry (US-19, US-28)", () => {
  it("offers Next card, so the student can move on while Pi retries", async () => {
    const { api } = await launchDeck([mc("a", { phase: "grading", disputed: false, offeredActions: [], response: { choice: 1 }, notice: "grading-will-retry" })]);
    fireEvent.click(await screen.findByRole("button", { name: "Next card" }));
    await waitFor(() => expect(api.called("act")).toEqual([["a", "close"]]));
  });
});

describe("a prediction waiting for its result (US-21)", () => {
  it("has one big button, Add the result; Next card is a link", async () => {
    const prediction = cardView(
      "prediction",
      { phase: "before", situation: "How many sockets receive it?", options: ["1", "2", "3"], codeRef },
      { cardId: "p", concept: "broadcast", isExercise: true, snapshot, state: { phase: "answered", disputed: false, offeredActions: [], response: { choice: 1 } } },
    );
    const { container } = await launchDeck([prediction]);
    await screen.findByRole("button", { name: "Add the result" });
    const big = [...container.querySelectorAll("main .big")].map((b) => b.textContent);
    expect(big).toEqual(["Add the result"]);
    expect(screen.getByRole("button", { name: "Next card" }).className).toContain("lnk");
  });
});

describe("the drawer (US-13)", () => {
  it("an earlier card's Next card goes back to the list instead of doing nothing", async () => {
    const closed = { phase: "closed" as const, disputed: false, offeredActions: [], response: { choice: 0 }, grade: { kind: "right-wrong" as const, correct: true, correctAnswer: "A Map", explanation: "A Map." } };
    const { api } = await launchDeck([mc("a", closed)]);
    fireEvent.click(await screen.findByRole("button", { name: "Earlier cards (1)" }));
    const drawer = await screen.findByRole("dialog", { name: "Earlier cards" });
    fireEvent.click(within(drawer).getByRole("button", { name: /Multiple choice/ }));
    fireEvent.click(within(drawer).getByRole("button", { name: "Next card" }));
    expect(within(drawer).getByRole("button", { name: /Multiple choice/ })).toBeTruthy();
    expect(api.called("act")).toEqual([]);
  });
});

describe("the idle card at the Haiku cap (US-27)", () => {
  it("says Pi has stopped teaching instead of promising cards", async () => {
    const { api } = await launchDeck([]);
    act(() => api.pushStatus({ capsReached: ["haikuUsd"] }));
    expect(await screen.findByRole("heading", { name: CONFIG.windowText.capIdleHeading })).toBeTruthy();
    expect(screen.queryByText(CONFIG.windowText.idleHeading)).toBeNull();
  });
});

describe("a card that throws while drawing", () => {
  it("shows a plain fallback with Next card, and keeps the top bar and footer", async () => {
    const broken = registry((cards) =>
      cards.register("broken", () => {
        throw new Error("bad card");
      }),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const card = cardView("broken", { title: "Broken" }, { cardId: "x", concept: "broadcast" });
    const { api } = await launchDeck([card], { registry: broken });
    fireEvent.click(await screen.findByRole("button", { name: "Next card" }));
    expect(screen.getByRole("button", { name: "End session" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Earlier cards/ })).toBeTruthy();
    await waitFor(() => expect(api.called("act")).toEqual([["x", "close"]]));
    error.mockRestore();
  });
});
