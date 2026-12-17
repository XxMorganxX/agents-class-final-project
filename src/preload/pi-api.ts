/**
 * C19 Preload API: builds `window.pi` (the typed `PiApi`) over `ipcRenderer`. Each method sends one
 * `IpcRequest` on its own channel; main checks it again (NFR-5.6). Subscribers get only the pushed
 * value, never Electron's event object, so nothing of `ipcRenderer` reaches the page (NFR-5.2).
 * Only types come from shared code, so the preload bundle stays this small file.
 */
import type {
  CardPatch,
  CardView,
  IpcEvent,
  IpcEventChannel,
  IpcRequest,
  PiApi,
  StatusView,
  StepResult,
} from "../shared/schemas";

/** The part of Electron's `ipcRenderer` the preload uses. */
export interface IpcRendererLike {
  invoke(channel: string, payload: unknown): Promise<unknown>;
  on(channel: string, listener: (event: unknown, payload: unknown) => void): void;
  removeListener(channel: string, listener: (event: unknown, payload: unknown) => void): void;
}

export function createPiApi(ipc: IpcRendererLike, drawsOwnControls: boolean): PiApi {
  // The results' shapes are main's; the contract types them.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const send = (request: IpcRequest): Promise<any> => ipc.invoke(request.channel, request);

  function subscribe<C extends IpcEventChannel, T>(channel: C, pick: (event: Extract<IpcEvent, { channel: C }>) => T, callback: (value: T) => void): () => void {
    const listener = (_event: unknown, payload: unknown) => callback(pick(payload as Extract<IpcEvent, { channel: C }>));
    ipc.on(channel, listener);
    return () => ipc.removeListener(channel, listener);
  }

  return {
    getSnapshot: () => send({ channel: "feed:getSnapshot" }),
    respond: (cardId, response) => send({ channel: "card:respond", cardId, response }),
    act: (cardId, action) => send({ channel: "card:act", cardId, action }),
    addActualResult: (cardId, result) => send({ channel: "card:addActualResult", cardId, result: { text: result.text } }),
    endSession: () => send({ channel: "session:end" }),
    setup: {
      runAll: () => send({ channel: "setup:runAll" }),
      runStep: (step) => send({ channel: "setup:runStep", step }),
      chooseRepo: () => send({ channel: "setup:chooseRepo" }),
    },
    hooks: {
      preview: () => send({ channel: "hooks:preview" }),
      install: () => send({ channel: "hooks:install" }),
      remove: () => send({ channel: "hooks:remove" }),
    },
    settings: {
      get: () => send({ channel: "settings:get" }),
      setDebug: (on) => send({ channel: "settings:setDebug", on }),
    },
    window: {
      drawsOwnControls,
      control: (action) => send({ channel: "window:control", action }),
    },
    onCardAdded: (callback: (card: CardView<unknown>) => void) => subscribe("card:added", (e) => e.card, callback),
    onCardUpdated: (callback: (patch: CardPatch) => void) => subscribe("card:updated", (e) => e.patch, callback),
    onStatus: (callback: (status: StatusView) => void) => subscribe("status:changed", (e) => e.status, callback),
    onSetup: (callback: (results: StepResult[]) => void) => subscribe("setup:changed", (e) => e.results, callback),
    onFeedReset: (callback: () => void) => subscribe("feed:reset", () => undefined, () => callback()),
  };
}
