/** The real Mermaid in jsdom, which can parse a diagram but has no layout, so drawing one fails. */
import { expect, it } from "vitest";
import { renderMermaid } from "./mermaid-render";

it("leaves nothing in the page when a diagram can't be drawn or read (DGM-2, US-15)", async () => {
  const before = document.body.innerHTML;
  expect(await renderMermaid("flowchart TD\n  A[One] --> B[Two]")).toEqual({ ok: false });
  expect(document.body.innerHTML).toBe(before);
  expect(await renderMermaid("flowchart ???")).toEqual({ ok: false });
  expect(document.body.innerHTML).toBe(before);
});
