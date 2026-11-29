/**
 * Electron entry point. Starts the composition root, then opens the hardened window.
 * Everything testable lives in app.ts and window/; this file only talks to Electron.
 */
import { app, dialog, ipcMain, type BrowserWindow } from "electron";
import { join } from "node:path";
import { CONFIG } from "../shared/config";
import { createApp, describeStartupError } from "./app";
import { connectWindow } from "./ipc/connect-window";
import { createMainWindow, type WindowEntry } from "./window/create-main-window";

function main(): void {
  // Lets the e2e test and demo runs use a throwaway app-data folder.
  const appDataOverride = process.env["PI_APP_DATA_DIR"];
  if (appDataOverride) app.setPath("userData", appDataOverride);

  // One Pi per machine: the hook server port and runtime file are per machine.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.enableSandbox();

  // appRoot: where `resources/demo-repo` lives (demo mode, D-2). Pi runs from source (tech-env §3).
  const pi = createApp({ appDataDir: app.getPath("userData"), appRoot: app.getAppPath() });

  app.on("web-contents-created", (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });

  let stopping = false;
  app.on("before-quit", (event) => {
    if (stopping) return;
    event.preventDefault();
    stopping = true;
    void pi.stop().finally(() => app.quit());
  });
  // Pi is a sidecar: closing its window ends it, on macOS too.
  app.on("window-all-closed", () => app.quit());

  void app.whenReady().then(async () => {
    const started = await pi.start();
    if (!started.ok) {
      dialog.showErrorBox("Pi can't start", describeStartupError(started.error));
      app.exit(1);
      return;
    }
    const entry: WindowEntry = MAIN_WINDOW_VITE_DEV_SERVER_URL
      ? { kind: "url", url: MAIN_WINDOW_VITE_DEV_SERVER_URL }
      : { kind: "file", path: join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`) };
    const window = createMainWindow({ preloadPath: join(__dirname, "preload.cjs"), config: CONFIG, entry });
    const connection = connectWindow(pi, {
      ipcMain,
      contents: window.webContents,
      pickFolder: async () => {
        const picked = await dialog.showOpenDialog(window, { properties: ["openDirectory"] });
        return picked.canceled ? undefined : picked.filePaths[0];
      },
      controlWindow: (action) => controlWindow(window, action),
    });
    window.on("closed", () => connection.disconnect());
  });
}

function controlWindow(window: BrowserWindow, action: "minimize" | "toggle-maximize" | "close"): void {
  if (window.isDestroyed()) return;
  if (action === "minimize") window.minimize();
  else if (action === "close") window.close();
  else if (window.isMaximized()) window.unmaximize();
  else window.maximize();
}

main();
