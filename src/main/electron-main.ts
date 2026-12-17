/**
 * Electron entry point. Starts the composition root, then opens the hardened window.
 * Everything testable lives in app.ts and window/; this file only talks to Electron.
 */
import { app, dialog, ipcMain, type BrowserWindow } from "electron";
import { homedir } from "node:os";
import { join } from "node:path";
import { CONFIG } from "../shared/config";
import { createApp, describeStartupError, type StartupError } from "./app";
import { connectWindow } from "./ipc/connect-window";
import { canWriteTo } from "./mac-app/data-folder";
import { loginShellPath } from "./mac-app/login-shell-path";
import { nodeSpawn } from "./ports";
import { createMainWindow, type WindowEntry } from "./window/create-main-window";

function main(): void {
  // Lets the e2e test and demo runs use a throwaway app-data folder.
  const appDataOverride = process.env["PI_APP_DATA_DIR"];
  if (appDataOverride) app.setPath("userData", appDataOverride);

  // Checked before the lock, which fails without a word in a folder Pi can't write to (SET-8).
  const dataFolder = app.getPath("userData");
  if (!canWriteTo(dataFolder)) {
    void app.whenReady().then(() => stopWith({ kind: "app-data-unavailable", path: dataFolder }));
    return;
  }

  // One Pi per machine: the hook server port and runtime file are per machine.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  app.enableSandbox();

  // appRoot: where `resources/demo-repo` lives (demo mode, D-2). From source that is the repo and
  // `.env` sits beside it. The installed app (`npm run install:mac`) is a read-only bundle, so its
  // `.env` lives in its app-data folder (~/Library/Application Support/Pi/.env).
  const pi = createApp({
    appDataDir: app.getPath("userData"),
    version: app.getVersion(),
    appRoot: app.getAppPath(),
    ...(app.isPackaged ? { envDir: app.getPath("userData") } : {}),
  });

  app.on("web-contents-created", (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-attach-webview", (event) => event.preventDefault());
  });

  // Opening the app again (or `/pi:start` while the demo is open) brings the open window to the front.
  let mainWindow: BrowserWindow | undefined;
  app.on("second-instance", () => {
    if (mainWindow === undefined || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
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
    // Opened from Finder, the app has launchd's short PATH; take the login shell's so `claude` is found.
    if (app.isPackaged && process.platform === "darwin") {
      const path = await loginShellPath({ spawn: nodeSpawn, userShell: process.env["SHELL"], home: homedir() });
      if (path !== undefined) process.env["PATH"] = path;
    }
    const started = await pi.start();
    if (!started.ok) {
      stopWith(started.error);
      return;
    }
    const entry: WindowEntry = MAIN_WINDOW_VITE_DEV_SERVER_URL
      ? { kind: "url", url: MAIN_WINDOW_VITE_DEV_SERVER_URL }
      : { kind: "file", path: join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`) };
    const window = createMainWindow({ preloadPath: join(__dirname, "preload.cjs"), config: CONFIG, entry });
    mainWindow = window;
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

function stopWith(error: StartupError): void {
  dialog.showErrorBox("Vibe Killer can't start", describeStartupError(error));
  app.exit(1);
}

function controlWindow(window: BrowserWindow, action: "minimize" | "toggle-maximize" | "close"): void {
  if (window.isDestroyed()) return;
  if (action === "minimize") window.minimize();
  else if (action === "close") window.close();
  else if (window.isMaximized()) window.unmaximize();
  else window.maximize();
}

main();
