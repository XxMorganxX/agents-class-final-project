/**
 * Draws Mermaid text to SVG in the window, with Mermaid bundled locally (US-15). Mermaid loads on
 * first use, so the window's first paint doesn't wait for it.
 *
 * The card shows the SVG as an `<img>` (a data: URL), never as DOM markup: an SVG image can't run
 * script or load anything, and its own <style> applies without loosening the window's CSP (D-34).
 * Text that doesn't parse resolves to `{ ok: false }`; nothing here throws.
 *
 * D-90 (look of the mock-up's diagram): an SVG used as an image can't reach the page's fonts, so
 * the bundled DM Sans is embedded in the SVG itself. Nodes are borderless lavender pills with a
 * 10 px radius, edge labels sit on the card's white, and a node in `classDef hl` (the code Claude
 * just wrote) is violet, as the mock-up's caption says.
 */
import dmSansRegular from "@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff2?inline";
import dmSansMedium from "@fontsource/dm-sans/files/dm-sans-latin-500-normal.woff2?inline";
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
      // A drawing that fails draws nothing, instead of adding an error picture to the page (DGM-2).
      suppressErrorRendering: true,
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
        primaryBorderColor: token("--pi-surface", "#efecfa"),
        lineColor: token("--pi-arrow", "#8e86b8"),
        // Mermaid's base theme builds edge-label and cluster colours from these: keep them soft.
        secondaryColor: token("--pi-surface", "#efecfa"),
        tertiaryColor: token("--pi-card", "#ffffff"),
        edgeLabelBackground: token("--pi-card", "#ffffff"),
        fontFamily: '"DM Sans", sans-serif',
        // Mermaid measures labels in the page, where the strict CSP blocks its inline styles, so they
        // are measured in the body's font (DM Sans 15 px, the embedded one is the same face). Drawing
        // at that size keeps each label inside its node (D-34, D-90).
        fontSize: "15px",
      },
      // Long identifiers stay on one line instead of breaking mid-word.
      markdownAutoWrap: false,
      themeCSS: [
        ".node, .node rect, .node polygon, .node path { stroke: none !important; filter: none !important; }",
        ".node rect { rx: 10px; ry: 10px; }",
        ".edgeLabel rect, .edgeLabel .background { opacity: 1 !important; fill: #ffffff !important; }",
        `.node.hl rect, .node.hl polygon, .node.hl path { fill: ${token("--pi-accent", "#4b32e0")}; }`,
        ".node.hl .nodeLabel, .node.hl text, .node.hl tspan { fill: #ffffff; color: #ffffff; }",
      ].join("\n"),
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
    return { ok: true, svg: withEmbeddedFont(withEmbeddedFont(svg, dmSansMedium, 500), dmSansRegular, 400) }; // config-ok: CSS font weights of the bundled files
  } catch {
    return { ok: false };
  }
}

/** Pure: the SVG with an `@font-face` for DM Sans (a data URL) as its first child. */
export function withEmbeddedFont(svg: string, fontDataUrl: string, weight = 400): string { // config-ok: a CSS font weight
  const open = /<svg\b[^>]*>/.exec(svg);
  if (open === null) return svg;
  const style = `<style>@font-face{font-family:"DM Sans";font-weight:${weight};src:url(${fontDataUrl}) format("woff2");}</style>`;
  const at = open.index + open[0].length;
  return `${svg.slice(0, at)}${style}${svg.slice(at)}`;
}

/** Pure: the drawing's own width (its viewBox), so a small diagram isn't blown up to the card's width. */
export function diagramWidth(svg: string): number | undefined {
  const box = /viewBox="[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+[\d.]+"/.exec(svg);
  const width = box === null ? Number.NaN : Number(box[1]);
  return Number.isFinite(width) && width > 0 ? width : undefined;
}
