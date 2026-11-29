import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cardView, snapshotOf } from "../../../test/support/card-view";
import { ExplanationCard } from "./Card";
import type { ExplanationFields } from "./schema";

const fields: ExplanationFields = {
  title: "Why a Map of Sets",
  text: "Claude keyed `clients` by user ID and stored a Set of sockets under each key.",
  codeRef: { filePath: "server/hub.js", startLine: 12, endLine: 18 },
  terms: [{ term: "Set", definition: "A collection that holds each value at most once." }],
};
const snapshot = snapshotOf("server/hub.js", 12, 18, "const clients = new Map();\nclients.get(id).add(ws);");

function show(overrides: Parameters<typeof cardView>[2] = {}) {
  const act = vi.fn();
  const utils = render(<ExplanationCard card={cardView("explanation", fields, { snapshot, ...overrides })} respond={vi.fn()} act={act} />);
  return { act, ...utils };
}

describe("explanation card (US-14)", () => {
  it("shows the heading, the text, and the snippet with its file path and lines", () => {
    show();
    expect(screen.getByRole("heading", { name: "Why a Map of Sets" })).toBeTruthy();
    expect(screen.getByText(/stored a Set of sockets/)).toBeTruthy();
    expect(screen.getByText(/clients\.get\(id\)\.add\(ws\)/)).toBeTruthy();
    expect(screen.getByText("server/hub.js, lines 12–18")).toBeTruthy();
  });

  it("draws backtick spans in the code font, as text", () => {
    const { container } = show();
    expect(container.querySelector("p code")?.textContent).toBe("clients");
  });

  it("defines each term it lists", () => {
    show();
    expect(screen.getByText("Set")).toBeTruthy();
    expect(screen.getByText("A collection that holds each value at most once.")).toBeTruthy();
  });

  it("keeps showing the snippet it was given, and notes the file changed, when the file has changed or gone", () => {
    show({ codeChanged: true });
    expect(screen.getByText(/clients\.get\(id\)\.add\(ws\)/)).toBeTruthy();
    expect(screen.getByRole("note").textContent).toMatch(/code has changed since this card was made/);
  });

  it("names the file and lines even without a stored snippet", () => {
    show({ snapshot: undefined });
    expect(screen.getByText("server/hub.js, lines 12–18")).toBeTruthy();
  });

  it("moves on with Got it", () => {
    const { act } = show();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(act).toHaveBeenCalledWith("close");
  });

  it("shows model HTML and scripts as plain text (US-10)", () => {
    const hostile = { ...fields, title: "<img src=x onerror=alert(1)>", text: "<script>alert(1)</script>" };
    const { container } = render(<ExplanationCard card={cardView("explanation", hostile, { snapshot })} respond={vi.fn()} act={vi.fn()} />);
    expect(container.querySelector("script, img")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
  });
});
