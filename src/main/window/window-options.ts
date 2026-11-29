/**
 * Pure parts of the hardened window (C18, NFR-5.1), kept apart from Electron so they can be tested.
 * U1a's minimal window uses them; U6 owns this folder and extends it.
 */
import type { BrowserWindowConstructorOptions } from "electron";
import type { PiConfig } from "../../shared/config";
import { drawsOwnWindowControls } from "../../shared/window-chrome";

export { drawsOwnWindowControls };

/**
 * The window has no OS title bar (frameless requirement, 2026-11-29): on macOS `hiddenInset` keeps the
 * native buttons, placed in Pi's top bar; elsewhere `frame: false`, and the window's own buttons go
 * through `window:control` (D-73). Security settings are the same on every platform.
 */
export function mainWindowOptions(deps: { preloadPath: string; config: Readonly<PiConfig>; platform?: NodeJS.Platform }): BrowserWindowConstructorOptions {
  const { window } = deps.config;
  const platform = deps.platform ?? process.platform;
  const chrome: BrowserWindowConstructorOptions = drawsOwnWindowControls(platform)
    ? { frame: false }
    : { titleBarStyle: "hiddenInset", trafficLightPosition: { ...window.trafficLightPosition } };
  return {
    ...chrome,
    title: window.title,
    width: window.width,
    height: window.height,
    minWidth: window.minWidth,
    minHeight: window.minHeight,
    backgroundColor: window.backgroundColor,
    show: false,
    webPreferences: {
      preload: deps.preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    },
  };
}

/**
 * The window's Content-Security-Policy, built from config. The dev additions apply only while
 * `npm start` serves the window from Vite (HMR socket and injected <style> tags).
 */
export function contentSecurityPolicy(config: Readonly<PiConfig>, mode: { devServer: boolean }): string {
  const directives = new Map<string, string[]>();
  for (const [name, values] of Object.entries(config.window.contentSecurityPolicy)) directives.set(name, [...values]);
  if (mode.devServer) {
    for (const [name, values] of Object.entries(config.window.devServerCspAdditions)) {
      directives.set(name, [...(directives.get(name) ?? ["'self'"]), ...values]);
    }
  }
  return [...directives.entries()].map(([name, values]) => `${name} ${values.join(" ")}`).join("; ");
}

/** Navigation is blocked except a reload of the app's own page (hash changes allowed). */
export function isAllowedNavigation(targetUrl: string, appUrl: string): boolean {
  try {
    const target = new URL(targetUrl);
    const app = new URL(appUrl);
    return target.protocol === app.protocol && target.host === app.host && target.pathname === app.pathname;
  } catch {
    return false;
  }
}

export const CSP_PLACEHOLDER = "%PI_CSP%";

/** Fills index.html's CSP meta tag at build time (vite.renderer.config.ts). */
export function injectContentSecurityPolicy(html: string, policy: string): string {
  if (!html.includes(CSP_PLACEHOLDER)) throw new Error(`index.html has no ${CSP_PLACEHOLDER} placeholder for the CSP`);
  return html.replaceAll(CSP_PLACEHOLDER, policy.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"));
}
