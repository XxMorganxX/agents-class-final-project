/**
 * C18 Window Shell: the hardened Electron window (NFR-5.1). U1a's minimal version so `npm start`
 * opens a window; U6 owns this folder and adds the IPC gateway.
 */
import { BrowserWindow } from "electron";
import { pathToFileURL } from "node:url";
import type { PiConfig } from "../../shared/config";
import { isAllowedNavigation, mainWindowOptions } from "./window-options";

export type WindowEntry = { kind: "url"; url: string } | { kind: "file"; path: string };

export function createMainWindow(deps: { preloadPath: string; config: Readonly<PiConfig>; entry: WindowEntry }): BrowserWindow {
  const window = new BrowserWindow(mainWindowOptions(deps));
  const appUrl = deps.entry.kind === "url" ? deps.entry.url : pathToFileURL(deps.entry.path).toString();
  const { webContents } = window;

  webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  const blockForeign = (event: { preventDefault(): void }, url: string) => {
    if (!isAllowedNavigation(url, appUrl)) event.preventDefault();
  };
  webContents.on("will-navigate", blockForeign);
  webContents.on("will-redirect", blockForeign);
  webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  webContents.session.setPermissionCheckHandler(() => false);

  window.once("ready-to-show", () => window.show());
  void (deps.entry.kind === "url" ? window.loadURL(deps.entry.url) : window.loadFile(deps.entry.path));
  return window;
}
