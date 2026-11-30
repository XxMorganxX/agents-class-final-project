import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cardView } from "../../../test/support/card-view";
import { SystemDesignGraphCard } from "./Card";
import { renderMermaid } from "./mermaid-render";
import type { SystemDesignGraphFields } from "./schema";

vi.mock("./mermaid-render", () => ({ renderMermaid: vi.fn(), diagramWidth: () => undefined }));
const render$ = vi.mocked(renderMermaid);

const fields: SystemDesignGraphFields = {
  title: "How one message reaches every tab",
  mermaid: "flowchart TD\n  A[Ana's tab] --> S[WebSocket server] --> B[hub.broadcast]",
  caption: "The violet step is the code Claude just wrote.",
};

function show(f: SystemDesignGraphFields = fields) {
  const act = vi.fn();
  const utils = render(<SystemDesignGraphCard card={cardView("system-design-graph", f)} respond={vi.fn()} act={act} />);
  return { act, ...utils };
}

beforeEach(() => {
  render$.mockReset();
});

describe("system-design-graph card (US-15)", () => {
  it("draws the Mermaid text locally as an image of the rendered SVG", async () => {
    render$.mockResolvedValue({ ok: true, svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Ana</text></svg>' });
    show();
    const img = (await screen.findByRole("img", { name: fields.title })) as HTMLImageElement;
    expect(img.src.startsWith("data:image/svg+xml")).toBe(true);
    expect(decodeURIComponent(img.src)).toContain("<text>Ana</text>");
    expect(render$).toHaveBeenCalledWith(fields.mermaid);
    expect(screen.getByText(fields.caption!)).toBeTruthy();
  });

  it("shows Mermaid that doesn't parse as a plain code block with a note, and no error", async () => {
    render$.mockResolvedValue({ ok: false });
    const { container } = show({ ...fields, mermaid: "flowchart ???" });
    await waitFor(() => expect(container.querySelector("pre")?.textContent).toBe("flowchart ???"));
    expect(screen.getByRole("note").textContent).toMatch(/couldn’t draw this diagram/);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("falls back the same way when drawing throws", async () => {
    render$.mockRejectedValue(new Error("boom"));
    const { container } = show();
    await waitFor(() => expect(container.querySelector("pre")?.textContent).toBe(fields.mermaid));
  });

  it("says it is drawing until the diagram is ready", () => {
    render$.mockReturnValue(new Promise(() => {}));
    show();
    expect(screen.getByRole("status").textContent).toMatch(/Drawing/);
  });

  it("is display-only: Got it moves on", async () => {
    render$.mockResolvedValue({ ok: false });
    const { act } = show();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(act).toHaveBeenCalledWith("close");
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });
});
