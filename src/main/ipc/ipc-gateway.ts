/**
 * C18 IPC Gateway: registers one `ipcMain.handle` per request channel and is the real `FeedSink`
 * (Q10 C). It connects to the orchestrator's feed relay once the window exists (D-62).
 *
 * Only Pi's own window may call it: a request from any other web contents is refused before the
 * request handler sees it. Push events go out as `{ channel, ...payload }`, the `IpcEvent` shape.
 * Electron is reached only through the two small interfaces below, so this file is tested without it.
 */
import { IPC_REQUEST_CHANNELS, type CardPatch, type CardView, type IpcEvent, type StatusView, type StepResult } from "../../shared/schemas";
import type { EventLog } from "../event-log/event-log";
import type { FeedSink } from "../session/feed-sink";
import { IpcRequestRejected, type IpcRequestHandler } from "./ipc-handler";

export interface IpcSenderEvent {
  readonly sender: { readonly id: number };
}

/** The part of Electron's `ipcMain` the gateway uses. */
export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcSenderEvent, payload: unknown) => unknown): void;
  removeHandler(channel: string): void;
}

/** The part of the window's `webContents` the gateway uses. */
export interface WindowContentsLike {
  readonly id: number;
  send(channel: string, payload: unknown): void;
  isDestroyed(): boolean;
}

export interface IpcGatewayDeps {
  readonly ipcMain: IpcMainLike;
  readonly contents: WindowContentsLike;
  readonly handler: IpcRequestHandler;
  readonly log: EventLog;
}

export class IpcGateway implements FeedSink {
  private registered = false;

  constructor(private readonly deps: IpcGatewayDeps) {}

  register(): void {
    if (this.registered) return;
    this.registered = true;
    for (const channel of IPC_REQUEST_CHANNELS) {
      this.deps.ipcMain.handle(channel, (event, payload) => {
        if (event.sender.id !== this.deps.contents.id) {
          this.deps.log.logEvent("ipc-rejected", { channel, reason: "foreign-sender" });
          throw new IpcRequestRejected(channel);
        }
        return this.deps.handler(channel, payload);
      });
    }
  }

  dispose(): void {
    for (const channel of IPC_REQUEST_CHANNELS) this.deps.ipcMain.removeHandler(channel);
    this.registered = false;
  }

  cardAdded(card: CardView<unknown>): void {
    this.push({ channel: "card:added", card });
  }

  cardUpdated(patch: CardPatch): void {
    this.push({ channel: "card:updated", patch });
  }

  statusChanged(status: StatusView): void {
    this.push({ channel: "status:changed", status });
  }

  feedReset(): void {
    this.push({ channel: "feed:reset" });
  }

  setupChanged(results: StepResult[]): void {
    this.push({ channel: "setup:changed", results });
  }

  private push(event: IpcEvent): void {
    const { contents } = this.deps;
    if (contents.isDestroyed()) return;
    try {
      contents.send(event.channel, event);
    } catch (cause) {
      this.deps.log.logEvent("ipc-push-failed", { channel: event.channel, error: cause instanceof Error ? cause.name : "unknown" });
    }
  }
}
