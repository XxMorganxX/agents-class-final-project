/**
 * What the window's IPC side needs from setup (C7) and the hook installer (C6), and the debug
 * setting it owns (U6).
 *
 * The two contracts copy the public methods component-methods.md gives `SetupChecks` and
 * `HookInstaller`, so U2's classes plug in through `AppOverrides.setup` / `hooks` unchanged
 * (D-74): `SetupChecks` (src/main/setup/) and `HookInstaller` (src/main/hook-installer/) outside
 * demo mode, `DemoSetup` in demo mode.
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import type { Result } from "../../shared/result";
import type { HookEntryPreview, InstallerError, SetupStep, StepResult } from "../../shared/schemas";

export type HookStatus = "installed" | "not-installed" | "partial";

/** C7 Setup Checks, as the window uses it. A StepResult never holds the API key's value (US-01). */
export interface SetupChecksPort {
  runStep(step: SetupStep): Promise<StepResult>;
  /** In order: repo, hooks, claude-code, api-key (FR-8.2). */
  runAll(): Promise<StepResult[]>;
  chooseRepo(path: string): Promise<StepResult>;
  currentRepo(): string | undefined;
}

/** C6 Hook Installer, as the window uses it. */
export interface HookInstallerPort {
  /** The exact entries Pi would add. Writes nothing (US-04). */
  preview(): Promise<Result<HookEntryPreview[], InstallerError>>;
  install(confirmed: true): Promise<Result<{ backupPath: string }, InstallerError>>;
  /** `removed: 0` means "no Pi hooks found" (US-05). */
  remove(): Promise<Result<{ removed: number; restoredFromBackup: boolean }, InstallerError>>;
  status(): Promise<HookStatus>;
}

/** The window's settings that live in main (NFR-4.2): debug logging, off by default, for this session. */
export class SettingsStore {
  private debugOn: boolean;

  constructor(config: Readonly<PiConfig> = CONFIG) {
    this.debugOn = config.eventLog.debugByDefault;
  }

  get debug(): boolean {
    return this.debugOn;
  }

  setDebug(on: boolean): void {
    this.debugOn = on;
  }
}
