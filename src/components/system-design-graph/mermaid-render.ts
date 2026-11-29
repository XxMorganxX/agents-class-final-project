/**
 * Draws Mermaid text to SVG in the window, with Mermaid bundled locally (US-15). Mermaid loads on
 * first use, so the window's first paint doesn't wait for it.
 *
 * The card shows the SVG as an `<img>` (a data: URL), never as DOM markup: an SVG image can't run
 * script or load anything, and its own <style> applies without loosening the window's CSP (D-34).
 * Text that doesn't parse resolves to `{ ok: false }`; nothing here throws.
 */
import type MermaidApi from "mermaid";

export type MermaidResult = { readonly ok: true; readonly svg: string } | { readonly ok: false };

type Mermaid = typeof MermaidApi;

let loading: Promise<Mermaid> | undefined;
let nextId = 0;

function token(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value === "" ? fallback : value;
}

async function load(): Promise<Mermaid> {
  loading ??= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      // Labels are escaped and the output sanitized; no click handlers or HTML labels.
      securityLevel: "strict",
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      theme: "base",
      fontFamily: "DM Sans, sans-serif",
      themeVariables: {
        // The Focus deck tokens from styles.css (fallbacks only used outside the window).
        primaryColor: token("--pi-surface", "#efecfa"),
        primaryTextColor: token("--pi-ink", "#15122b"),
        primaryBorderColor: token("--pi-line", "#bdb5e6"),
        lineColor: token("--pi-arrow", "#8e86b8"),
        secondaryColor: token("--pi-accent", "#4b32e0"),
        tertiaryColor: token("--pi-card", "#ffffff"),
        fontFamily: "DM Sans, sans-serif",
      },
    });
    return mermaid;
  });
  return loading;
}

export async function renderMermaid(text: string): Promise<MermaidResult> {
  try {
    const mermaid = await load();
    const parsed = await mermaid.parse(text, { suppressErrors: true });
    if (parsed === false) return { ok: false };
    nextId += 1;
    const { svg } = await mermaid.render(`pi-mermaid-${nextId}`, text);
    return { ok: true, svg };
  } catch {
    return { ok: false };
  }
}
