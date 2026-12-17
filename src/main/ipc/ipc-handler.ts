/**
 * C18 IPC Gateway, the request half without Electron: checks every message from the window against
 * `IpcRequest` (NFR-5.6) and hands it to the orchestrator, setup, the installer or the settings.
 * `IpcGateway` registers it with `ipcMain`; tests call it directly.
 *
 * A message that fails the schema, or names a different channel than the one it arrived on, is
 * refused with `IpcRequestRejected` (the window's promise rejects) and logged as metadata: the
 * channel, if Pi knows it, and the field that failed (WIN-5), never the payload, which may hold the
 * student's answer (NFR-4).
 */
import { ok } from "../../shared/result";
import { check, firstFailingField, IPC_REQUEST_CHANNELS, IpcRequest, type SettingsView, type StepResult, type WindowControl } from "../../shared/schemas";
import type { EventLog } from "../event-log/event-log";
import type { SessionOrchestrator } from "../session/session-orchestrator";
import type { HookInstallerPort, SettingsStore, SetupChecksPort } from "./shell-ports";

export interface IpcServices {
  readonly orchestrator: Pick<SessionOrchestrator, "snapshot" | "handleResponse" | "handleCardAction" | "addActualResult" | "endSession">;
  readonly setup: SetupChecksPort;
  readonly hooks: HookInstallerPort;
  readonly settings: SettingsStore;
  readonly log: EventLog;
  /** Main's folder dialog (US-03). Undefined when the student cancels. */
  pickFolder(): Promise<string | undefined>;
  /** The frameless window's own buttons (D-73). */
  controlWindow(action: WindowControl): void;
  /** The window asked for its feed, so setup is done (demo mode starts its scripted turns here). */
  feedOpened?(): void;
  /** Pushes setup results to the window (`setup:changed`). */
  setupChanged?(results: StepResult[]): void;
}

export class IpcRequestRejected extends Error {
  constructor(readonly channel: string) {
    super(`Pi refused an IPC request on ${channel}`);
    this.name = "IpcRequestRejected";
  }
}

export type IpcRequestHandler = (channel: string, payload: unknown) => Promise<unknown>;

const KNOWN_CHANNELS: readonly string[] = IPC_REQUEST_CHANNELS;

export function createIpcRequestHandler(services: IpcServices): IpcRequestHandler {
  const { orchestrator, setup, hooks, settings, log } = services;
  const pushSetup = (results: StepResult[]) => {
    services.setupChanged?.(results);
    return results;
  };

  return async (channel, payload) => {
    const checked = check(IpcRequest, payload);
    if (!checked.ok || checked.value.channel !== channel) {
      log.logEvent("ipc-rejected", { channel: KNOWN_CHANNELS.includes(channel) ? channel : "unknown", ...(checked.ok ? { reason: "channel-mismatch" } : { reason: "schema", field: firstFailingField(checked.error) }) });
      throw new IpcRequestRejected(channel);
    }
    const request = checked.value;
    switch (request.channel) {
      case "feed:getSnapshot":
        services.feedOpened?.();
        return orchestrator.snapshot();
      case "card:respond":
        return orchestrator.handleResponse(request.cardId, request.response);
      case "card:act":
        return orchestrator.handleCardAction(request.cardId, request.action);
      case "card:addActualResult":
        return orchestrator.addActualResult(request.cardId, request.result);
      case "session:end":
        // The window doesn't wait for the "after" runs; their cards and the summary arrive as events.
        orchestrator.endSession().catch((cause: unknown) => log.logEvent("end-session-failed", { error: cause instanceof Error ? cause.name : "unknown" }));
        return undefined;
      case "setup:runAll":
        return pushSetup(await setup.runAll());
      case "setup:runStep":
        return pushStep(setup.runStep(request.step));
      case "setup:chooseRepo": {
        const path = await services.pickFolder();
        return pushStep(path === undefined ? setup.runStep("repo") : setup.chooseRepo(path));
      }
      case "hooks:preview":
        return hooks.preview();
      case "hooks:install": {
        const installed = await hooks.install(true);
        return installed.ok ? ok(undefined) : installed;
      }
      case "hooks:remove": {
        const removed = await hooks.remove();
        return removed.ok ? ok({ removed: removed.value.removed }) : removed;
      }
      case "settings:get":
        return settingsView();
      case "settings:setDebug":
        settings.setDebug(request.on);
        log.logEvent("debug-logging", { on: request.on });
        return undefined;
      case "window:control":
        services.controlWindow(request.action);
        return undefined;
    }
  };

  async function pushStep(result: Promise<StepResult>): Promise<StepResult> {
    const value = await result;
    services.setupChanged?.([value]);
    return value;
  }

  async function settingsView(): Promise<SettingsView> {
    const repoPath = setup.currentRepo();
    return { debug: settings.debug, ...(repoPath === undefined ? {} : { repoPath }), hooks: await hooks.status(), videosInBuild: false };
  }
}
