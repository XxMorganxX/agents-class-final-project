/**
 * Fakes for Electron's `ipcMain` and a window's `webContents` (U6), shaped like the two small
 * interfaces the IPC gateway uses, so the main side of IPC is tested without Electron.
 */
import type { IpcMainLike, IpcSenderEvent, WindowContentsLike } from "../../src/main/ipc/ipc-gateway";

export class FakeIpcMain implements IpcMainLike {
  readonly handlers = new Map<string, (event: IpcSenderEvent, payload: unknown) => unknown>();

  handle(channel: string, listener: (event: IpcSenderEvent, payload: unknown) => unknown): void {
    if (this.handlers.has(channel)) throw new Error(`second handler for ${channel}`);
    this.handlers.set(channel, listener);
  }

  removeHandler(channel: string): void {
    this.handlers.delete(channel);
  }

  /** What `ipcRenderer.invoke(channel, payload)` from the window with `senderId` does. */
  invoke(channel: string, senderId: number, payload: unknown): Promise<unknown> {
    const handler = this.handlers.get(channel);
    if (handler === undefined) return Promise.reject(new Error(`no handler for ${channel}`));
    return Promise.resolve().then(() => handler({ sender: { id: senderId } }, payload));
  }
}

export class FakeWindowContents implements WindowContentsLike {
  readonly sent: { channel: string; payload: unknown }[] = [];
  destroyed = false;

  constructor(readonly id = 7) {}

  send(channel: string, payload: unknown): void {
    this.sent.push({ channel, payload });
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }
}
