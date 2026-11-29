/**
 * Builds the card gallery (U4): every lesson card in its main states, in the Focus deck frame, under
 * the window's strict production CSP. `npm run gallery` builds it and screenshots it with Playwright
 * (test/gallery/screenshot.ts), so the cards can be compared with design/03-focus-deck.png and any
 * CSP violation (for example from Mermaid) shows up. Not part of the app bundle.
 */
import { defineConfig, type Plugin } from "vite";
import { CONFIG } from "../../src/shared/config";
import { contentSecurityPolicy, injectContentSecurityPolicy } from "../../src/main/window/window-options";

function strictCsp(): Plugin {
  return {
    name: "pi-gallery-csp",
    transformIndexHtml: { order: "pre", handler: (html) => injectContentSecurityPolicy(html, contentSecurityPolicy(CONFIG, { devServer: false })) },
  };
}

export default defineConfig({
  root: __dirname,
  base: "./",
  oxc: { jsx: { runtime: "automatic" } },
  plugins: [strictCsp()],
  build: { assetsInlineLimit: 0, outDir: process.env["PI_GALLERY_OUT"] ?? "../../out/gallery", emptyOutDir: true },
});
