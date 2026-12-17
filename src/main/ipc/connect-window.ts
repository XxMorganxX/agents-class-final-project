/**
 * Joins a window to a started App (C18): builds the request handler over the orchestrator and the
 * shell services, registers the IPC gateway, and connects it to the orchestrator's feed relay
 * (D-62). electron-main.ts calls it with Electron's `ipcMain` and the window's `webContents`;
 * tests call it with fakes. The window catches up through `feed:getSnapshot` (Q10 C).
 */
import type { WindowControl } from "../../shared/schemas";
import type { App } from "../app";
import { createIpcRequestHandler } from "./ipc-handler";
import { IpcGateway, type IpcMainLike, type WindowContentsLike } from "./ipc-gateway";

export interface WindowHost {
  readonly ipcMain: IpcMainLike;
  readonly contents: WindowContentsLike;
  pickFolder(): Promise<string | undefined>;
  controlWindow(action: WindowControl): void;
}

export function connectWindow(app: App, host: WindowHost): { readonly gateway: IpcGateway; disconnect(): void } {
  const { ui, log, session } = app.core;
  const handler = createIpcRequestHandler({
    // Looked up on every request: a fresh session (BND-4) has its own orchestrator.
    orchestrator: {
      snapshot: () => app.orchestrator.snapshot(),
      handleResponse: (cardId, response) => app.orchestrator.handleResponse(cardId, response),
      handleCardAction: (cardId, action) => app.orchestrator.handleCardAction(cardId, action),
      addActualResult: (cardId, result) => app.orchestrator.addActualResult(cardId, result),
      endSession: () => app.orchestrator.endSession(),
    },
    setup: ui.setup,
    hooks: ui.hooks,
    settings: ui.settings,
    log,
    pickFolder: () => host.pickFolder(),
    controlWindow: (action) => host.controlWindow(action),
    feedOpened: () => ui.feedOpened(),
    // The gateway exists before any request can arrive: it registers the handlers below.
    setupChanged: (results) => gateway.setupChanged(results),
  });
  const gateway = new IpcGateway({ ipcMain: host.ipcMain, contents: host.contents, handler, log });
  gateway.register();
  const disconnectFeed = session.feed.connect(gateway);
  return {
    gateway,
    disconnect: () => {
      disconnectFeed();
      gateway.dispose();
    },
  };
}
