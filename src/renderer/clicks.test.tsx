/** Clicks that land where the student didn't mean them to (WIN-7, WIN-8). */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { FakePiApi } from "../../test/fakes/fake-pi-api";
import { cardView, snapshotOf } from "../../test/support/card-view";
import { registerCoreCards } from "../components/core-cards";
import { CardRegistry } from "../components/registry/CardRegistry";
import type { CardView } from "../shared/schemas";
import { App } from "./App";

const explanation = (id: string, title: string, closed = false) =>
  cardView("explanation", { title, text: "Text to select.", codeRef: { filePath: "src/hub.js", startLine: 1, endLine: 3 }, terms: [] }, {
    cardId: id, concept: "broadcast", snapshot: snapshotOf("src/hub.js", 1, 3, "const a = 1;"),
    ...(closed ? { state: { phase: "closed" as const, disputed: false, offeredActions: [] } } : {}),
  });

async function deck(cards: CardView[]) {
  const registry = new CardRegistry();
  registerCoreCards(registry);
  const api = new FakePiApi();
  api.snapshot = { ...api.snapshot, cards };
  render(<App api={api} registry={registry} />);
  await waitFor(() => expect(api.called("getSnapshot")).toHaveLength(1));
  return api;
}

it("the second click of a double click doesn't close the next card", async () => {
  const api = await deck([explanation("a", "First"), explanation("b", "Second")]);
  await screen.findByRole("heading", { name: "First" });
  // A browser sends the second click (detail 2) to whatever is under the pointer by then.
  fireEvent.click(screen.getByRole("button", { name: "Got it" }), { detail: 1 });
  await screen.findByRole("heading", { name: "Second" });
  fireEvent.click(screen.getByRole("button", { name: "Got it" }), { detail: 2 });
  await act(async () => undefined);
  expect(api.called("act")).toEqual([["a", "close"]]);
  // The keyboard sends clicks with detail 0.
  fireEvent.click(screen.getByRole("button", { name: "Got it" }), { detail: 0 });
  await act(async () => undefined);
  expect(api.called("act")).toEqual([["a", "close"], ["b", "close"]]);
});

it("a drag that starts in the drawer and ends on the backdrop leaves it open", async () => {
  await deck([explanation("a", "First", true)]);
  fireEvent.click(await screen.findByRole("button", { name: "Earlier cards (1)" }));
  const sheet = screen.getByRole("dialog", { name: "Earlier cards" });
  const backdrop = sheet.parentElement!;
  fireEvent.mouseDown(sheet);
  fireEvent.mouseUp(backdrop);
  fireEvent.click(backdrop); // browsers fire click on the nearest common ancestor
  expect(screen.queryByRole("dialog", { name: "Earlier cards" })).not.toBeNull();
});

it("a click beside the drawer closes it, with or without a mouse press first", async () => {
  await deck([explanation("a", "First", true)]);
  for (const press of [true, false]) {
    fireEvent.click(await screen.findByRole("button", { name: "Earlier cards (1)" }));
    const backdrop = screen.getByRole("dialog", { name: "Earlier cards" }).parentElement!;
    if (press) fireEvent.mouseDown(backdrop);
    fireEvent.click(backdrop);
    expect(screen.queryByRole("dialog", { name: "Earlier cards" })).toBeNull();
  }
});
