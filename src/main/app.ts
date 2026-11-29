/**
 * C22 Composition Root (Q12 A): builds the object graph once and starts and stops it in order.
 * Only this file picks concrete classes; everything else depends on contracts.
 *
 * Shared edit point (M5): each later unit adds its own wiring here when it joins the app. Keep the
 * order the services.md "Launch" and "Quit" lists give:
 *   start: validate config -> read .env (U2) -> runtime file (U2) -> hook server (U2) -> [window: electron-main.ts]
 *   stop:  hook server -> runtime file -> video (U7) -> flush log (U1b)
 *
 * This module never imports Electron, so tests and the e2e harness can build the same graph with fakes.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { CONFIG, validateConfig, type PiConfig } from "../shared/config";
import { err, ok, type Result } from "../shared/result";
import type { BuilderBridge } from "./builder-bridge/builder-bridge";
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
}

export type StartupError =
  | { kind: "config-invalid"; problems: string[] }
  | { kind: "missing-env"; variable: string }
  | { kind: "port-in-use" }
  | { kind: "app-data-unavailable"; path: string }
  | { kind: "stopped" };

export interface App {
  start(): Promise<Result<void, StartupError>>;
  stop(): Promise<void>;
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
  // Later units build their components from these ports (U1b onward).
  const { fs } = resolvePorts(overrides);
  const appDataDir = overrides.appDataDir ?? defaultAppDataDir(overrides.config ?? CONFIG);

  let state: "created" | "started" | "stopped" = "created";

  return {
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

      state = "started";
      return ok(undefined);
    },

    async stop() {
      if (state !== "started") {
        if (state === "created") state = "stopped";
        return;
      }
      state = "stopped";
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
