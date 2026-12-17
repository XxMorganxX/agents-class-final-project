/**
 * U6 verification: edge cases of the window found by reading the code against the stories.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FakePiApi } from "../../test/fakes/fake-pi-api";
import { cardView, snapshotOf } from "../../test/support/card-view";
import { registerCoreCards } from "../components/core-cards";
import { CardRegistry } from "../components/registry/CardRegistry";
import { CONFIG } from "../shared/config";
import { err, ok } from "../shared/result";
import type { CardView } from "../shared/schemas";
import { App } from "./App";

function registry(): CardRegistry {
  const cards = new CardRegistry();
  registerCoreCards(cards);
  return cards;
}

async function launch(api: FakePiApi) {
  const utils = render(<App api={api} registry={registry()} />);
  await waitFor(() => expect(api.called("setup.runAll").length).toBeGreaterThan(0));
  return utils;
}

async function launchDeck(cards: CardView[], api = new FakePiApi()) {
  api.snapshot = { ...api.snapshot, cards };
  const utils = await launch(api);
  await waitFor(() => expect(api.called("getSnapshot")).toHaveLength(1));
  return { api, ...utils };
}

const explanation = (id: string, title: string, extra: Partial<CardView> = {}) =>
  cardView("explanation", { title, text: "Claude keyed `clients` by user id.", codeRef: { filePath: "src/hub.js", startLine: 1, endLine: 3 }, terms: [] }, {
    cardId: id,
    concept: "broadcast",
    snapshot: snapshotOf("src/hub.js", 1, 3, "const clients = new Map();"),
    ...extra,
  });

describe("setup screen edge cases (US-04)", () => {
  it("clears an earlier install failure once a later install succeeds", async () => {
    const api = new FakePiApi();
    api.setupResults[1] = { step: "hooks", status: "fail", missing: "Pi's hooks", fixHint: "Install them." };
    api.installResult = err("write-failed");
    await launch(api);
    fireEvent.click(await screen.findByRole("button", { name: "Review hooks" }));
    fireEvent.click(await screen.findByRole("button", { name: "Install hooks" }));
    expect(await screen.findByRole("alert")).toBeTruthy();

    api.installResult = ok(undefined);
    api.setupResults[1] = { step: "hooks", status: "pass" };
    fireEvent.click(screen.getByRole("button", { name: "Install hooks" }));
    await waitFor(() => expect(api.called("hooks.install")).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("doesn't say a write failed when only reading the preview failed", async () => {
    const api = new FakePiApi();
    api.setupResults[1] = { step: "hooks", status: "fail", missing: "Pi's hooks", fixHint: "Install them." };
    api.hooks.preview = () => Promise.reject(new Error("main is gone"));
    await launch(api);
    fireEvent.click(await screen.findByRole("button", { name: "Review hooks" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toMatch(/write/i);
    expect(api.called("hooks.install")).toEqual([]);
  });
});

describe("sheets (drawer and settings)", () => {
  it("closes the drawer with Escape", async () => {
    await launchDeck([explanation("a", "Done", { state: { phase: "closed", disputed: false, offeredActions: [] } }), explanation("b", "Current")]);
    fireEvent.click(await screen.findByRole("button", { name: "Earlier cards (1)" }));
    const drawer = await screen.findByRole("dialog", { name: "Earlier cards" });
    fireEvent.keyDown(drawer, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("closes settings with Escape", async () => {
    await launchDeck([]);
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    await screen.findByRole("dialog", { name: "Settings" });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("ignores other keys", async () => {
    await launchDeck([]);
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    await screen.findByRole("dialog", { name: "Settings" });
    fireEvent.keyDown(document, { key: "Enter" });
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  });
});

describe("setup opened again from settings", () => {
  it("leaves the student in the feed when they press Continue before the checks finish (U6 SET-3)", async () => {
    const { api } = await launchDeck([cardView("written-response", { prompt: "Why a Map?", checklist: ["a"], codeRef: { filePath: "src/hub.js", startLine: 1, endLine: 3 } }, { isExercise: true })]);
    await screen.findByText("Why a Map?");
    const all = api.setupResults;
    let finish: () => void = () => undefined;
    api.setup.runAll = () => new Promise((resolve) => (finish = () => resolve(all)));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open setup again" }));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    fireEvent.change(await screen.findByLabelText("Your answer"), { target: { value: "half an answer" } });
    await act(async () => finish());
    expect((screen.getByLabelText("Your answer") as HTMLTextAreaElement).value).toBe("half an answer");
  });
});

describe("deck edge cases", () => {
  it("starts over with the new snapshot when a fresh session begins (U2 BND-4)", async () => {
    const { api } = await launchDeck([explanation("c1", "Old card")]);
    await screen.findByText("Old card");
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    api.snapshot = { ...api.snapshot, cards: [] };
    act(() => api.pushReset());
    expect(await screen.findByText(CONFIG.windowText.idleHeading)).toBeTruthy();
    // The same id is a new card in the new session, not one the student already closed.
    act(() => api.pushCard(explanation("c1", "New card")));
    expect(await screen.findByText("New card")).toBeTruthy();
    expect(screen.queryByText("Old card")).toBeNull();
  });

  it("keeps a card the student closed while grading out of view when main's grade arrives later", async () => {
    const grading = explanation("a", "Grading one", { isExercise: true, state: { phase: "grading", disputed: false, offeredActions: [] } });
    const { api } = await launchDeck([grading, explanation("b", "Next one")]);
    // The explanation card's own control closes it while main still shows it as grading.
    fireEvent.click(await screen.findByRole("button", { name: "Got it" }));
    expect(await screen.findByRole("heading", { name: "Next one" })).toBeTruthy();
    act(() => api.pushPatch({ cardId: "a", state: { phase: "answered", disputed: false, offeredActions: [] } }));
    expect(screen.queryByRole("heading", { name: "Grading one" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Next one" })).toBeTruthy();
  });

  it("shows a card that arrives while nothing is open as the current card, with no 'New' badge", async () => {
    const { api } = await launchDeck([]);
    await screen.findByText(CONFIG.windowText.idleHeading);
    act(() => api.pushCard(explanation("a", "Fresh")));
    expect(await screen.findByRole("heading", { name: "Fresh" })).toBeTruthy();
    expect(screen.queryByText("New")).toBeNull();
  });

  it("keeps the current card's segment in view when there are more cards than segments", async () => {
    const cards = Array.from({ length: CONFIG.window.maxSegments + 8 }, (_, i) =>
      explanation(`c${i}`, `Card ${i}`, i < CONFIG.window.maxSegments + 3 ? { state: { phase: "closed", disputed: false, offeredActions: [] } } : {}),
    );
    await launchDeck(cards);
    const segments = await screen.findByRole("img", { name: new RegExp(`Card ${CONFIG.window.maxSegments + 4} of ${cards.length}`) });
    const kinds = [...segments.querySelectorAll("i")].map((i) => i.className);
    expect(kinds).toHaveLength(CONFIG.window.maxSegments);
    expect(kinds.filter((k) => k === "cur")).toHaveLength(1);
  });

  it("lets the student leave the drawer's open card and pick another", async () => {
    const closed = { state: { phase: "closed" as const, disputed: false, offeredActions: [] } };
    await launchDeck([explanation("a", "First done", closed), explanation("b", "Second done", closed)]);
    fireEvent.click(await screen.findByRole("button", { name: "Earlier cards (2)" }));
    const drawer = await screen.findByRole("dialog", { name: "Earlier cards" });
    fireEvent.click(within(drawer).getAllByRole("button", { name: /Explanation/ })[1]!);
    expect(within(drawer).getByRole("heading", { name: "Second done" })).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: /All earlier cards/ }));
    expect(within(drawer).getAllByRole("button", { name: /Explanation/ })).toHaveLength(2);
  });
});
