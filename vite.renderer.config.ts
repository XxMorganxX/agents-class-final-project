import { defineConfig, type Plugin } from "vite";
import { CONFIG } from "./src/shared/config";
import { contentSecurityPolicy, injectContentSecurityPolicy } from "./src/main/window/window-options";

/** Writes the window's CSP into index.html: strict when built, plus the HMR socket under `npm start`. */
function piContentSecurityPolicy(): Plugin {
  let devServer = false;
  return {
    name: "pi-content-security-policy",
    configResolved(config) {
      devServer = config.command === "serve";
    },
    transformIndexHtml: {
      order: "pre",
      handler: (html) => injectContentSecurityPolicy(html, contentSecurityPolicy(CONFIG, { devServer })),
    },
  };
}

export default defineConfig({
  // No React fast-refresh plugin: its inline preamble script would need 'unsafe-inline' in script-src.
  oxc: { jsx: { runtime: "automatic" } },
  plugins: [piContentSecurityPolicy()],
  build: { assetsInlineLimit: 0 },
});
