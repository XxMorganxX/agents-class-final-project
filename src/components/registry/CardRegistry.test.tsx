import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CONFIG } from "../../shared/config";
import type { CardView } from "../../shared/schemas";
import { CardRegistry, FallbackCard, type CardProps } from "./CardRegistry";

function card(type: string, fields: unknown): CardView<unknown> {
  return {
    cardId: "card-1",
    type,
    concept: "websocket-handshake",
    fields,
    codeChanged: false,
    isExercise: false,
    shownAt: "2026-11-29T12:00:00.000Z",
    state: { phase: "open", disputed: false, offeredActions: [] },
  };
}

function NoteCard({ card }: CardProps<{ text: string }, never>) {
  return <p>{card.fields.text}</p>;
}

describe("CardRegistry (renderer half of C3, US-13)", () => {
  it("returns the registered card for a type", () => {
    const registry = new CardRegistry();
    registry.register("test-note", NoteCard);
    const Card = registry.get("test-note");
    render(<Card card={card("test-note", { text: "Each client gets its own socket." })} respond={() => {}} act={() => {}} />);
    expect(screen.getByText("Each client gets its own socket.")).toBeTruthy();
    expect(registry.list()).toEqual(["test-note"]);
  });

  it("throws on a duplicate type (programmer error)", () => {
    const registry = new CardRegistry();
    registry.register("test-note", NoteCard);
    expect(() => registry.register("test-note", NoteCard)).toThrow(/test-note/);
  });

  it("gives a plain-text fallback card for an unknown type", () => {
    const Card = new CardRegistry().get("hologram");
    expect(Card).toBe(FallbackCard);
    render(<Card card={card("hologram", { title: "Rooms" })} respond={() => {}} act={() => {}} />);
    expect(screen.getByText(/can[’']t show this card/i)).toBeTruthy();
    expect(screen.getByText(/hologram/)).toBeTruthy();
    expect(screen.getByText(/"title": "Rooms"/)).toBeTruthy();
  });

  it("renders model text in the fallback card as text, never as HTML (US-10)", () => {
    const { container } = render(<FallbackCard card={card("hologram", { text: "<script>alert(1)</script><b>bold</b>" })} respond={() => {}} act={() => {}} />);
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
  });

  it("cuts very long fields in the fallback card to the configured length", () => {
    const { container } = render(<FallbackCard card={card("hologram", { text: "z".repeat(10_000) })} respond={() => {}} act={() => {}} />);
    expect(container.querySelector("pre")?.textContent?.length).toBeLessThanOrEqual(CONFIG.cards.fallbackFieldsMaxChars + 1);
  });

  it("lets the student move on from the fallback card", () => {
    const act = vi.fn();
    render(<FallbackCard card={card("hologram", {})} respond={() => {}} act={act} />);
    fireEvent.click(screen.getByRole("button", { name: /next card/i }));
    expect(act).toHaveBeenCalledWith("close");
  });

  it("copes with fields that can't be shown as JSON", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => render(<FallbackCard card={card("hologram", cyclic)} respond={() => {}} act={() => {}} />)).not.toThrow();
  });
});
