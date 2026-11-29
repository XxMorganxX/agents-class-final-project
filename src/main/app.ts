/**
 * C22 Composition Root (Q12 A): builds the object graph once and starts and stops it in order.
 * Only this file picks concrete classes; everything else depends on contracts.
 *
 * Shared edit point (M5): each later unit adds its own wiring here when it joins the app. Keep the
 * order the services.md "Launch" and "Quit" lists give:
 *   start: validate config -> read .env (U2) -> runtime file (U2) -> hook server (U2) -> [window: electron-main.ts]
 *   stop:  hook server -> runtime file -> video (U7) -> flush log (U1b)
 *
 * U1b adds the shared core (`App.core`): the component registry (C3), the budget ledger (C16), the
 * event log (C17) and the hook intake (C8). It is built in start(), after the config is validated,
 * so nothing is built from an unchecked value.
 *
 * U4 registers the eight core lesson component types (C4) in the registry, graded with that same
 * validated config. The window registers the matching cards (`components/core-cards.ts`, U6).
 *
 * This module never imports Electron, so tests and the e2e harness can build the same graph with fakes.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { registerCoreComponentTypes } from "../components/core-types";
import { ComponentRegistry } from "../components/registry/component-registry";
import { CONFIG, validateConfig, type PiConfig } from "../shared/config";
import { err, ok, type Result } from "../shared/result";
import { BudgetLedger } from "./budget/budget-ledger";
import type { BuilderBridge } from "./builder-bridge/builder-bridge";
import { HookIntake } from "./builder-events/hook-intake";
import { EventLog } from "./event-log/event-log";
import { NodeFileSystem, nodeSpawn, systemClock, type Clock, type FileSystem, type SpawnFn } from "./ports";
import type { TutorModel } from "./tutor/tutor-model";

/** Test seams (dependency-component.md, "Test seams"). No `videoRunner` while U7 is out. */
export interface AppOverrides {
  /** Defaults to CONFIG. Validated on start either way. */
  config?: PiConfig;
  model?: TutorModel;
  builder?: BuilderBridge;
  clock?: Clock;
  fs?: FileSystem;
  spawn?: SpawnFn;
  appDataDir?: string;
  /** The Claude Code settings file the installer edits (U2). Tests and demo mode always pass a sandbox path. */
  settingsPath?: string;
  /** The repo Pi watches, until U2's chooseRepo supplies the stored choice. Undefined: hook events are ignored. */
  repoRoot?: string;
}

export type StartupError =
  | { kind: "config-invalid"; problems: string[] }
  | { kind: "missing-env"; variable: string }
  | { kind: "port-in-use" }
  | { kind: "app-data-unavailable"; path: string }
  | { kind: "stopped" };

/** The shared core every later unit builds on (U1b). */
export interface SharedCore {
  readonly registry: ComponentRegistry;
  readonly ledger: BudgetLedger;
  readonly log: EventLog;
  readonly hookIntake: HookIntake;
}

export interface App {
  start(): Promise<Result<void, StartupError>>;
  stop(): Promise<void>;
  /** Available once start() has succeeded; reading it earlier is a programmer error and throws. */
  readonly core: SharedCore;
}

export function defaultAppDataDir(config: Readonly<PiConfig> = CONFIG): string {
  return join(homedir(), config.paths.appDataDirName);
}

/** The user-level Claude Code settings file (FR-1.4). Resolved from HOME, which tests replace. */
export function defaultSettingsPath(config: Readonly<PiConfig> = CONFIG): string {
  return join(homedir(), ...config.paths.claudeSettingsFile);
}

export interface Ports {
  readonly fs: FileSystem;
  readonly spawn: SpawnFn;
  readonly clock: Clock;
}

/** The real Node adapters, unless a test or the e2e harness overrides them. */
export function resolvePorts(overrides: Pick<AppOverrides, "fs" | "spawn" | "clock">): Ports {
  return {
    fs: overrides.fs ?? new NodeFileSystem(),
    spawn: overrides.spawn ?? nodeSpawn,
    clock: overrides.clock ?? systemClock,
  };
}

export function createApp(overrides: AppOverrides = {}): App {
  const { fs, clock } = resolvePorts(overrides);
  const appDataDir = overrides.appDataDir ?? defaultAppDataDir(overrides.config ?? CONFIG);

  let state: "created" | "started" | "stopped" = "created";
  let core: SharedCore | undefined;

  function buildCore(config: Readonly<PiConfig>): SharedCore {
    const registry = new ComponentRegistry();
    registerCoreComponentTypes(registry, config);
    const ledger = new BudgetLedger(config.caps);
    // U6 replaces this with the window's debug setting (NFR-4.2); off by default.
    const log = new EventLog({ dir: appDataDir, debug: () => config.eventLog.debugByDefault, fs, clock, config });
    ledger.onCapReached((cap) => log.logEvent("cap-reached", { cap }));
    const hookIntake = new HookIntake({ repoRoot: () => overrides.repoRoot, fs, clock, log, config });
    return { registry, ledger, log, hookIntake };
  }

  return {
    get core(): SharedCore {
      if (core === undefined) throw new Error("App.core is available only after start() succeeds");
      return core;
    },

    async start() {
      if (state === "started") return ok(undefined);
      if (state === "stopped") return err({ kind: "stopped" });

      const validated = validateConfig(overrides.config ?? CONFIG);
      if (!validated.ok) {
        return err({ kind: "config-invalid", problems: validated.error.map((p) => `${p.path}: ${p.message}`) });
      }

      try {
        await fs.mkdir(appDataDir);
      } catch {
        return err({ kind: "app-data-unavailable", path: appDataDir });
      }

      core = buildCore(validated.value);
      state = "started";
      return ok(undefined);
    },

    async stop() {
      if (state !== "started") {
        if (state === "created") state = "stopped";
        return;
      }
      state = "stopped";
      await core?.log.flush();
    },
  };
}

/** Plain-text reason for the startup error dialog. Never includes a secret's value. */
export function describeStartupError(error: StartupError): string {
  switch (error.kind) {
    case "config-invalid":
      return `Pi's config has invalid values, so Pi won't start:\n${error.problems.map((p) => `- ${p}`).join("\n")}`;
    case "missing-env":
      return `${error.variable} is missing from .env. Copy .env.example to .env and fill it in.`;
    case "port-in-use":
      return "Pi's hook server port is already in use. Is another copy of Pi running?";
    case "app-data-unavailable":
      return `Pi can't create its app-data folder at ${error.path}.`;
    case "stopped":
      return "Pi has already been stopped.";
  }
}
