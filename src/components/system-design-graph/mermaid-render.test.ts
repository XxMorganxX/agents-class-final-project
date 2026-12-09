import { describe, expect, it } from "vitest";
import { diagramWidth, withEmbeddedFont } from "./mermaid-render";

const SVG = '<svg id="pi-mermaid-1" width="100%" xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 241.5 300" style="max-width: 241.5px;"><style>#pi-mermaid-1{}</style><g/></svg>';

describe("withEmbeddedFont (the diagram draws in DM Sans, D-90)", () => {
  it("puts an @font-face with the bundled font into the SVG's own styles, first", () => {
    const out = withEmbeddedFont(SVG, "data:font/woff2;base64,AAAA");
    expect(out.indexOf("@font-face")).toBeGreaterThan(out.indexOf("<svg"));
    expect(out.indexOf("@font-face")).toBeLessThan(out.indexOf("<g/>"));
    expect(out).toContain('font-family:"DM Sans"');
    expect(out).toContain("url(data:font/woff2;base64,AAAA)");
  });

  it("leaves text that isn't an SVG alone", () => {
    expect(withEmbeddedFont("nope", "data:x")).toBe("nope");
  });
});

describe("diagramWidth", () => {
  it("reads the drawing's own width from its viewBox", () => {
    expect(diagramWidth(SVG)).toBe(241.5);
  });

  it("is undefined without a viewBox", () => {
    expect(diagramWidth("<svg></svg>")).toBeUndefined();
  });
});
