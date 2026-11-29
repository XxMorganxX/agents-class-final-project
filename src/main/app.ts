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
 * U3 adds `App.core.tutor`: the TutorModel (always wrapped in the Haiku budget), the Builder Bridge,
 * the repo reader, the agent's tool set, the Card Pipeline and the Tutor Agent. The real graph is
 * `BudgetedTutorModel(PiTutorModel)` and `ClaudeCliBuilderBridge`; tests pass fakes; demo mode
 * (`PI_FAKE_MODEL=1`, D-2) uses the scripted demo model and Builder and, unless a repo is given,
 * watches the bundled read-only demo repo.
 *
 * U5 adds `App.core.session`: the learning record (C15), the Session Orchestrator (C9) and the feed
 * relay it writes to. The hook intake's events go to the orchestrator, which drives `tutor.agent`.
 * U6's IpcGateway connects to `session.feed` once the window exists (D-62); tests pass a
 * recording sink as `feed`. `stop()` stops the orchestrator before the log is flushed.
 *
 * U6 adds `App.core.ui`: what the window's IPC side drives besides the orchestrator. Setup (C7)
 * and the hook installer (C6) come in through `AppOverrides.setup` / `hooks` (U2's classes, D-74);
 * demo mode uses `DemoSetup`; otherwise, until U2 is built, `unbuiltSetup()` fails each step by
 * name. The debug setting (`SettingsStore`) drives the event log's debug mode. In demo mode the
 * scripted Claude Code turns (`DemoDriver`) start when the window opens its feed, and stop on
 * `stop()`. `ipc/connect-window.ts` joins a window to all of this.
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
import { builderEnvironment, ClaudeCliBuilderBridge } from "./builder-bridge/claude-cli-builder-bridge";
import { HookIntake } from "./builder-events/hook-intake";
import { DemoBuilderBridge } from "./demo/demo-builder-bridge";
import { DemoDriver } from "./demo/demo-driver";
import { demoRepoRoot, isDemoMode } from "./demo/demo-mode";
import { DemoSetup } from "./demo/demo-setup";
import { DemoTutorModel } from "./demo/demo-tutor-model";
import { EventLog } from "./event-log/event-log";
import { SettingsStore, unbuiltSetup, type HookInstallerPort, type SetupChecksPort } from "./ipc/shell-ports";
import { LearningRecord } from "./learning-record/learning-record";
import { NodeFileSystem, nodeSpawn, systemClock, type Clock, type FileSystem, type SpawnFn } from "./ports";
import { createRepoReader, type RepoReader } from "./repo-tools/repo-reader";
import { createRepoTools } from "./repo-tools/repo-tools";
import { CardPipeline } from "./session/card-pipeline";
import { FeedRelay, type FeedSink } from "./session/feed-sink";
import { SessionOrchestrator } from "./session/session-orchestrator";
import { AgentToolSet, createAskBuilderTool } from "./tutor/agent-tools";
import { BudgetedTutorModel } from "./tutor/budgeted-tutor-model";
import { PiTutorModel } from "./tutor/pi-tutor-model";
import { TutorAgent } from "./tutor/tutor-agent";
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
  /** Pi's Anthropic key for the real PiTutorModel, until U2's readEnv supplies it from .env. Never sent to the window. */
  apiKey?: string;
  /** Demo mode (D-2). Defaults to `PI_FAKE_MODEL=1` in the environment. */
  demoMode?: boolean;
  /** The app's root folder, where `resources/demo-repo` lives. Defaults to the working directory. */
  appRoot?: string;
  /** A feed sink connected from the start (tests' recording sink). U6 connects the IpcGateway to `core.session.feed` instead. */
  feed?: FeedSink;
  /** C7 Setup Checks (U2). Defaults: `DemoSetup` in demo mode, otherwise `unbuiltSetup()` until U2 lands (D-74). */
  setup?: SetupChecksPort;
  /** C6 Hook Installer (U2). Same defaults as `setup`. */
  hooks?: HookInstallerPort;
}

export type StartupError =
  | { kind: "config-invalid"; problems: string[] }
  | { kind: "missing-env"; variable: string }
  | { kind: "port-in-use" }
  | { kind: "app-data-unavailable"; path: string }
  | { kind: "stopped" };

/** The teaching side (U3): what U5's orchestrator drives. */
export interface TutorCore {
  /** Always the budgeted model: no call skips the Haiku cap (analysis 9). */
  readonly model: TutorModel;
  readonly builder: BuilderBridge;
  readonly repoReader: RepoReader;
  readonly tools: AgentToolSet;
  readonly pipeline: CardPipeline;
  readonly agent: TutorAgent;
  readonly demoMode: boolean;
  /** The repo being watched right now (the tools, the reader, the bridge and the intake all read it). */
  repoRoot(): string | undefined;
}

/** The session side (U5): what the window drives through U6's IPC gateway. */
export interface SessionCore {
  readonly record: LearningRecord;
  readonly orchestrator: SessionOrchestrator;
  /** Where the orchestrator sends the feed; the window's gateway connects here (D-62). */
  readonly feed: FeedRelay;
}

/** What the window drives besides the orchestrator (U6). */
export interface UiCore {
  readonly setup: SetupChecksPort;
  readonly hooks: HookInstallerPort;
  readonly settings: SettingsStore;
  /** In demo mode, the scripted Claude Code turns; undefined otherwise. */
  readonly demoDriver: DemoDriver | undefined;
  /** The window asked for its feed, so setup is done: demo mode starts its scripted turns. */
  feedOpened(): void;
}

/** The shared core every later unit builds on (U1b), plus the tutor (U3), the session (U5) and the window side (U6). */
export interface SharedCore {
  readonly registry: ComponentRegistry;
  readonly ledger: BudgetLedger;
  readonly log: EventLog;
  readonly hookIntake: HookIntake;
  readonly tutor: TutorCore;
  readonly session: SessionCore;
  readonly ui: UiCore;
}

export interface App {
  start(): Promise<Result<void, StartupError>>;
  stop(): Promise<void>;
  /** Available once start() has succeeded; reading it earlier is a programmer error and throws. */
  readonly core: SharedCore;
  /** The design's `App.orchestrator` (tests drive it directly). Same rule as `core`. */
  readonly orchestrator: SessionOrchestrator;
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
  const { fs, clock, spawn } = resolvePorts(overrides);
  const appDataDir = overrides.appDataDir ?? defaultAppDataDir(overrides.config ?? CONFIG);

  let state: "created" | "started" | "stopped" = "created";
  let core: SharedCore | undefined;

  function buildCore(config: Readonly<PiConfig>): SharedCore {
    const registry = new ComponentRegistry();
    registerCoreComponentTypes(registry, config);
    const ledger = new BudgetLedger(config.caps);
    // The window's debug setting (NFR-4.2); off by default.
    const settings = new SettingsStore(config);
    const log = new EventLog({ dir: appDataDir, debug: () => settings.debug, fs, clock, config });
    ledger.onCapReached((cap) => log.logEvent("cap-reached", { cap }));
    const demoMode = overrides.demoMode ?? isDemoMode(process.env, config);
    const demoRepo = demoMode ? demoRepoRoot(overrides.appRoot ?? process.cwd(), config) : undefined;
    const repoRoot = () => overrides.repoRoot ?? demoRepo;
    const hookIntake = new HookIntake({ repoRoot, fs, clock, log, config });
    const tutor = buildTutor(config, { registry, ledger, log, demoMode, repoRoot });
    const session = buildSession(config, { registry, ledger, log, tutor });
    hookIntake.onEvent((event) => session.orchestrator.handleBuilderEvent(event));
    const ui = buildUi(config, { settings, hookIntake, session, demoRepo });
    return { registry, ledger, log, hookIntake, tutor, session, ui };
  }

  function buildUi(
    config: Readonly<PiConfig>,
    core: { settings: SettingsStore; hookIntake: HookIntake; session: SessionCore; demoRepo: string | undefined },
  ): UiCore {
    const { settings, hookIntake, session, demoRepo } = core;
    const demo = demoRepo === undefined ? undefined : new DemoSetup({ fs, appDataDir, repoRoot: overrides.repoRoot ?? demoRepo, config });
    const fallback = demo === undefined ? unbuiltSetup(config) : { setup: demo, hooks: demo };
    const demoDriver =
      demoRepo === undefined
        ? undefined
        : new DemoDriver({ intake: hookIntake, orchestrator: session.orchestrator, clock, config, repoRoot: overrides.repoRoot ?? demoRepo, appDataDir });
    return {
      setup: overrides.setup ?? fallback.setup,
      hooks: overrides.hooks ?? fallback.hooks,
      settings,
      demoDriver,
      feedOpened: () => demoDriver?.start(),
    };
  }

  function buildSession(config: Readonly<PiConfig>, core: { registry: ComponentRegistry; ledger: BudgetLedger; log: EventLog; tutor: TutorCore }): SessionCore {
    const { registry, ledger, log, tutor } = core;
    const feed = new FeedRelay();
    if (overrides.feed !== undefined) feed.connect(overrides.feed);
    // A new record at every start: no learning state is carried into a later session (FR-6.4).
    const record = new LearningRecord({ log });
    const orchestrator = new SessionOrchestrator({ agent: tutor.agent, pipeline: tutor.pipeline, record, budget: ledger, registry, feed, log, clock, model: tutor.model, config });
    return { record, orchestrator, feed };
  }

  function buildTutor(
    config: Readonly<PiConfig>,
    core: { registry: ComponentRegistry; ledger: BudgetLedger; log: EventLog; demoMode: boolean; repoRoot: () => string | undefined },
  ): TutorCore {
    const { registry, ledger, log, demoMode, repoRoot } = core;
    const builder =
      overrides.builder ??
      (demoMode
        ? new DemoBuilderBridge({ clock, config, budget: ledger })
        : new ClaudeCliBuilderBridge({ repoRoot, spawn, budget: ledger, log, clock, config, env: builderEnvironment(process.env, config) }));
    const baseModel =
      overrides.model ??
      (demoMode
        ? new DemoTutorModel({ clock, config })
        : new PiTutorModel({
            apiKey: overrides.apiKey ?? "",
            modelId: config.model.id,
            retry: config.retry,
            workDir: join(appDataDir, config.paths.piWorkDirName),
            clock,
            config,
          }));
    const model = new BudgetedTutorModel(baseModel, ledger, config);
    const repoReader = createRepoReader(repoRoot, { fs, clock, log, config });
    const tools = new AgentToolSet([...createRepoTools(repoRoot, { fs, log, config }), createAskBuilderTool({ builder, repoRoot, fs, log, config })]);
    const pipeline = new CardPipeline({ registry, builder, repo: repoReader, clock, log, config });
    const agent = new TutorAgent({ model, tools, pipeline, registry, log, clock, config });
    return { model, builder, repoReader, tools, pipeline, agent, demoMode, repoRoot };
  }

  return {
    get core(): SharedCore {
      if (core === undefined) throw new Error("App.core is available only after start() succeeds");
      return core;
    },

    get orchestrator(): SessionOrchestrator {
      if (core === undefined) throw new Error("App.orchestrator is available only after start() succeeds");
      return core.session.orchestrator;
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
      core?.ui.demoDriver?.stop();
      core?.session.orchestrator.dispose();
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
