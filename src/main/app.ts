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
 * so nothing is built from an unchecked value. Each launch first logs `pi-started` and deletes the last
 * launch's debug content.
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
 * and the hook installer (C6) are U2's `SetupChecks` and `HookInstaller`, or `AppOverrides.setup` /
 * `hooks` (D-74); demo mode uses `DemoSetup`. The debug setting (`SettingsStore`) drives the event
 * log's debug mode. In demo mode the scripted Claude Code turns (`DemoDriver`) start when the window
 * opens its feed, and stop on `stop()`. `ipc/connect-window.ts` joins a window to all of this.
 *
 * U2 adds `App.core.pairing` and the S4 launch and quit steps (D-86): outside demo mode `.env` is
 * read (a missing key stops the launch with `missing-env`, US-01), the hook server starts on
 * 127.0.0.1 and hands payloads to the hook intake, and the runtime file names its port and a new
 * token. Demo mode starts neither: its turns come from the scripted driver, and a real Claude Code
 * session must never post into a demo. The watched repo is one getter, `repoRoot()`:
 * `AppOverrides.repoRoot`, else setup's chosen repo, else (demo mode) the bundled demo repo.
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
import { readEnv, type EnvValues } from "./env";
import { EventLog } from "./event-log/event-log";
import { HookInstaller } from "./hook-installer/hook-installer";
import { BindRequest, HookServer } from "./hook-server/hook-server";
import { check } from "../shared/schemas";
import { SettingsStore, type HookInstallerPort, type SetupChecksPort } from "./ipc/shell-ports";
import { LearningRecord } from "./learning-record/learning-record";
import { NodeFileSystem, nodeSpawn, systemClock, type Clock, type FileSystem, type SpawnFn } from "./ports";
import { createRepoReader, type RepoReader } from "./repo-tools/repo-reader";
import { createRepoTools } from "./repo-tools/repo-tools";
import { CardPipeline } from "./session/card-pipeline";
import { AppDataStore } from "./setup/app-data-store";
import { SetupChecks } from "./setup/setup-checks";
import { FeedRelay, type FeedSink } from "./session/feed-sink";
import { SessionOrchestrator } from "./session/session-orchestrator";
import { AgentToolSet, createAskBuilderTool } from "./tutor/agent-tools";
import { BudgetedTutorModel } from "./tutor/budgeted-tutor-model";
import { ClaudeCliTutorModel, isClaudeCliJsonMode } from "./tutor/claude-cli-tutor-model";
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
  /** Where the `/pi` plugin finds Pi (spike/slash-pi). Defaults to `config.plugin.pairingFile` under HOME. */
  pairingFilePath?: string;
  /** Where `/pi`'s bind variables are read at start. Defaults to process.env. */
  bindEnv?: Readonly<Record<string, string | undefined>>;
  /** The repo Pi watches, in place of setup's stored choice (tests, the live suite). */
  repoRoot?: string;
  /** Pi's Anthropic key, in place of `.env` (the live suite). Never sent to the window. */
  apiKey?: string;
  /** The hook server's port: 0 asks the OS for a free one, "off" starts none (tests). Defaults to config. */
  hookServerPort?: number | "off";
  /** Demo mode (D-2). Defaults to `PI_FAKE_MODEL=1` in the environment. */
  demoMode?: boolean;
  /** Pi's own version, for the log's `pi-started` line (LOG-7). */
  version?: string;
  /** The app's root folder, where `resources/demo-repo` lives. Defaults to the working directory. */
  appRoot?: string;
  /** The folder holding `.env`. Defaults to appRoot; the installed Mac app passes its app-data folder. */
  envDir?: string;
  /** A feed sink connected from the start (tests' recording sink). U6 connects the IpcGateway to `core.session.feed` instead. */
  feed?: FeedSink;
  /** C7 Setup Checks. Defaults: `DemoSetup` in demo mode, otherwise U2's `SetupChecks` (D-74). */
  setup?: SetupChecksPort;
  /** C6 Hook Installer, as the window uses it. Defaults: `DemoSetup` in demo mode, otherwise U2's `HookInstaller`. */
  hooks?: HookInstallerPort;
}

export type StartupError =
  | { kind: "config-invalid"; problems: string[] }
  | { kind: "missing-env"; variable: string; envFile?: string }
  | { kind: "unknown-provider"; variable: string; known: readonly string[] }
  | { kind: "port-in-use" }
  | { kind: "hook-server-failed" }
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

/**
 * The session side (U5): what the window drives through U6's IPC gateway. `record` and `orchestrator`
 * belong to the teaching session going on now; `/pi:start` after it ended starts another (BND-4), so
 * read them each time instead of keeping them.
 */
export interface SessionCore {
  readonly record: LearningRecord;
  readonly orchestrator: SessionOrchestrator;
  /** Replaces the session with a new, empty one. The spending limits carry on (BND-5). */
  startFresh(): void;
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

/** Pairing with Claude Code (U2): the hook server and the installer that writes the runtime file. */
export interface PairingCore {
  /** Undefined in demo mode and when `hookServerPort` is "off". */
  readonly hookServer: HookServer | undefined;
  readonly installer: HookInstaller;
}

/** The shared core every later unit builds on (U1b), plus the tutor (U3), the session (U5), the window side (U6) and pairing (U2). */
export interface SharedCore {
  readonly registry: ComponentRegistry;
  readonly ledger: BudgetLedger;
  readonly log: EventLog;
  readonly hookIntake: HookIntake;
  readonly tutor: TutorCore;
  readonly session: SessionCore;
  readonly ui: UiCore;
  readonly pairing: PairingCore;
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
  /** This launch's hook token, once the runtime file holds it; the server refuses everything before. */
  let runtimeToken: string | undefined;
  /** The Claude Code session `/pi` bound Pi to, and its folder (spike/slash-pi). */
  let binding: BindRequest | undefined;

  const appRoot = overrides.appRoot ?? process.cwd();

  async function buildCore(config: Readonly<PiConfig>, env: EnvValues | undefined): Promise<SharedCore> {
    const registry = new ComponentRegistry();
    registerCoreComponentTypes(registry, config);
    const ledger = new BudgetLedger(config.caps);
    // The window's debug setting (NFR-4.2); off by default.
    const settings = new SettingsStore(config);
    const log = new EventLog({ dir: appDataDir, debug: () => settings.debug, fs, clock, config });
    ledger.onCapReached((cap) => log.logEvent("cap-reached", { cap }));
    const demoMode = overrides.demoMode ?? isDemoMode(process.env, config);
    // First line of every launch, so sessions can be told apart and demo runs left out (LOG-7).
    log.logEvent("pi-started", { version: overrides.version ?? "unknown", provider: demoMode ? "none" : (env?.provider ?? "unknown"), demo: demoMode });
    // Before anything can log content: the last launch's debug content goes (LOG-5).
    await log.deletePreviousContent();
    const demoRepo = demoMode ? demoRepoRoot(appRoot, config) : undefined;
    // Late-bound: setup is built after the tutor, and its chosen repo can change at any time (US-03).
    const late: { setup?: SetupChecksPort } = {};
    const repoRoot = () => overrides.repoRoot ?? late.setup?.currentRepo() ?? demoRepo;
    const hookIntake = new HookIntake({ repoRoot, boundSessionId: () => binding?.sessionId, fs, clock, log, config });
    const tutor = buildTutor(config, { registry, ledger, log, demoMode, repoRoot, env });
    const session = buildSession(config, { registry, ledger, log, tutor, modelName: config.model.providers[env?.provider ?? "anthropic"].shownAs });
    hookIntake.onEvent((event) => session.orchestrator.handleBuilderEvent(event));
    // The bound Claude Code session ended, so Pi's session ends and shows its summary.
    hookIntake.onSessionEnded(() => void session.orchestrator.endSession());
    const installer = new HookInstaller({
      settingsPath: overrides.settingsPath ?? defaultSettingsPath(config),
      appDataDir,
      scriptSource: join(appRoot, ...config.hookInstaller.scriptSource),
      pairingFilePath: overrides.pairingFilePath ?? join(homedir(), ...config.plugin.pairingFile),
      fs,
      log,
      config,
    });
    const ui = await buildUi(config, { settings, hookIntake, session, demoRepo, installer, env, model: tutor.model, log });
    late.setup = ui.setup;
    const port = overrides.hookServerPort ?? config.hookServer.port;
    const hookServer =
      demoMode || port === "off"
        ? undefined
        : new HookServer({ config, token: () => runtimeToken, onPayload: (payload) => void hookIntake.accept(payload), onBind: (request) => bindTo(request, ui.setup, session, log), log, port });
    // Started by `/pi`: follow the session it named from the first event on.
    if (!demoMode) {
      const env = overrides.bindEnv ?? process.env;
      const requested = check(BindRequest, { sessionId: env[config.plugin.bindSessionEnvVar], repoRoot: env[config.plugin.bindRepoEnvVar] });
      if (requested.ok) await bindTo(requested.value, ui.setup, session, log);
    }
    return { registry, ledger, log, hookIntake, tutor, session, ui, pairing: { hookServer, installer } };
  }

  /**
   * Binds Pi to one Claude Code session in one folder (`/pi`, spike/slash-pi). The folder goes through
   * setup's own repo choice, so the same refusals apply (not a folder, holds Pi's files). When Pi's
   * teaching session has ended, a fresh one starts (BND-4).
   */
  async function bindTo(request: BindRequest, setup: SetupChecksPort, session: SessionCore, log: EventLog): Promise<boolean> {
    const before = setup.currentRepo();
    const chosen = await setup.chooseRepo(request.repoRoot);
    if (chosen.status !== "pass") {
      log.logEvent("session-bind-refused", { step: chosen.step });
      return false;
    }
    const repoRoot = setup.currentRepo() ?? request.repoRoot;
    const moved = binding === undefined ? before !== repoRoot : binding.sessionId !== request.sessionId || binding.repoRoot !== repoRoot;
    binding = { sessionId: request.sessionId, repoRoot };
    if (moved) session.orchestrator.sessionMoved();
    log.logEvent("session-bound");
    if (session.orchestrator.ended) {
      session.startFresh();
      log.logEvent("session-started-fresh");
    }
    return true;
  }

  async function buildUi(
    config: Readonly<PiConfig>,
    core: {
      settings: SettingsStore;
      hookIntake: HookIntake;
      session: SessionCore;
      demoRepo: string | undefined;
      installer: HookInstaller;
      env: EnvValues | undefined;
      model: TutorModel;
      log: EventLog;
    },
  ): Promise<UiCore> {
    const { settings, hookIntake, session, demoRepo, installer, env, model, log } = core;
    const demo = demoRepo === undefined ? undefined : new DemoSetup({ fs, appDataDir, repoRoot: overrides.repoRoot ?? demoRepo, config });
    let setup = overrides.setup ?? demo;
    if (setup === undefined) {
      const checks = new SetupChecks({
        env,
        installer,
        model,
        spawn,
        spawnEnv: builderEnvironment(process.env, config),
        store: new AppDataStore({ fs, appDataDir, config }),
        fs,
        appDataDir,
        settingsPath: overrides.settingsPath ?? defaultSettingsPath(config),
        pluginBound: () => binding !== undefined,
        log,
        config,
      });
      await checks.load();
      setup = checks;
    }
    const demoDriver =
      demoRepo === undefined
        ? undefined
        : new DemoDriver({ intake: hookIntake, orchestrator: session.orchestrator, clock, config, repoRoot: overrides.repoRoot ?? demoRepo, appDataDir });
    return {
      setup,
      hooks: overrides.hooks ?? demo ?? installer,
      settings,
      demoDriver,
      feedOpened: () => demoDriver?.start(),
    };
  }

  function buildSession(config: Readonly<PiConfig>, core: { registry: ComponentRegistry; ledger: BudgetLedger; log: EventLog; tutor: TutorCore; modelName: string }): SessionCore {
    const { registry, ledger, log, tutor, modelName } = core;
    const feed = new FeedRelay();
    if (overrides.feed !== undefined) feed.connect(overrides.feed);
    // A new record at every start: no learning state is carried into a later session (FR-6.4).
    const begin = () => {
      const record = new LearningRecord({ log });
      const orchestrator = new SessionOrchestrator({ agent: tutor.agent, pipeline: tutor.pipeline, record, budget: ledger, registry, feed, log, clock, model: tutor.model, modelName, boundSessionId: () => binding?.sessionId, config });
      return { record, orchestrator };
    };
    let current = begin();
    return {
      feed,
      get record() {
        return current.record;
      },
      get orchestrator() {
        return current.orchestrator;
      },
      startFresh: () => {
        current.orchestrator.dispose();
        tutor.pipeline.forgetCards();
        current = begin();
        feed.feedReset();
      },
    };
  }

  function buildTutor(
    config: Readonly<PiConfig>,
    core: { registry: ComponentRegistry; ledger: BudgetLedger; log: EventLog; demoMode: boolean; repoRoot: () => string | undefined; env: EnvValues | undefined },
  ): TutorCore {
    const { registry, ledger, log, demoMode, repoRoot, env } = core;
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
            apiKey: env?.apiKey ?? "",
            provider: env?.provider ?? "anthropic",
            modelId: config.model.providers[env?.provider ?? "anthropic"].id,
            retry: config.retry,
            workDir: join(appDataDir, config.paths.piWorkDirName),
            clock,
            config,
          }));
    // Spike (spike/cli-tutor): JSON calls through the student's own `claude -p` login when the flag is on.
    const routedModel =
      overrides.model === undefined && !demoMode && isClaudeCliJsonMode(process.env, config)
        ? new ClaudeCliTutorModel({ spawn, cwd: appDataDir, env: builderEnvironment(process.env, config), agentModel: baseModel, retry: config.retry, log, clock, config })
        : baseModel;
    const model = new BudgetedTutorModel(routedModel, ledger, config);
    const repoReader = createRepoReader(repoRoot, { fs, clock, log, config });
    const tools = new AgentToolSet([...createRepoTools(repoRoot, { fs, log, config }), createAskBuilderTool({ builder, repoRoot, fs, log, config })]);
    const pipeline = new CardPipeline({ registry, builder, repo: repoReader, repoRoot, clock, log, config });
    const agent = new TutorAgent({ model, tools, pipeline, registry, log, clock, config });
    return { model, builder, repoReader, tools, pipeline, agent, demoMode, repoRoot };
  }

  const demoFile = (config: Readonly<PiConfig>) => join(appDataDir, config.plugin.demoFileName);

  /**
   * The API key (S4 step 2). Demo mode needs none. A test model, or a key passed in, stands in for
   * `.env`. Otherwise a missing or empty key, or an unknown PI_MODEL_PROVIDER, stops the launch (US-01). The values stay
   * in this closure: `process.env` is never changed, so no subprocess inherits the key.
   */
  async function environment(config: Readonly<PiConfig>): Promise<Result<EnvValues | undefined, StartupError>> {
    if (overrides.demoMode ?? isDemoMode(process.env, config)) return ok(undefined);
    if (overrides.apiKey !== undefined) return ok(overrides.apiKey === "" ? undefined : { provider: "anthropic", apiKey: overrides.apiKey });
    const envFile = join(overrides.envDir ?? appRoot, config.setup.envFileName);
    const read = await readEnv(envFile, fs);
    if (read.ok) return ok(read.value);
    if (overrides.model !== undefined) return ok(undefined);
    if (read.error.kind === "unknown-provider") return err({ kind: "unknown-provider", variable: read.error.variable, known: read.error.known });
    return err({ kind: "missing-env", variable: read.error.variable, envFile });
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

      const config = validated.value;
      const env = await environment(config);
      if (!env.ok) return env;

      const built = await buildCore(config, env.value);
      // Hooks installed by an earlier version of Pi run that version's script until this replaces it (INS-6).
      if (!built.tutor.demoMode) await built.pairing.installer.refreshScript();
      const server = built.pairing.hookServer;
      if (server !== undefined) {
        const listening = await server.start();
        if (!listening.ok) {
          built.session.orchestrator.dispose();
          await built.log.flush();
          return err(listening.error === "port-in-use" ? { kind: "port-in-use" } : { kind: "hook-server-failed" });
        }
        try {
          runtimeToken = (await built.pairing.installer.writeRuntimeFile(listening.value.port)).token;
        } catch {
          await server.stop();
          built.session.orchestrator.dispose();
          await built.log.flush();
          return err({ kind: "app-data-unavailable", path: appDataDir });
        }
      }
      if (built.tutor.demoMode) {
        // The demo has no hook server, so `/pi:start` finds it by this file (BND-7). Without it the demo still works.
        await fs.writeFile(demoFile(config), JSON.stringify({ pid: process.pid }), { mode: config.runtimeFile.mode }).catch(() => built.log.logEvent("demo-file-failed"));
      }
      core = built;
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
      // services.md S4 Quit: hook server, runtime file, (video, U7), flush the log.
      if (core?.pairing.hookServer !== undefined) {
        await core.pairing.hookServer.stop();
        runtimeToken = undefined;
        await core.pairing.installer.deleteRuntimeFile().catch(() => undefined);
      }
      if (core?.tutor.demoMode === true) await fs.remove(join(appDataDir, (overrides.config ?? CONFIG).plugin.demoFileName)).catch(() => undefined);
      core?.session.orchestrator.dispose();
      await core?.log.flush();
    },
  };
}

/** Plain-text reason for the startup error dialog. Never includes a secret's value. */
export function describeStartupError(error: StartupError): string {
  switch (error.kind) {
    case "config-invalid":
      return `Vibe Killer's config has invalid values, so Vibe Killer won't start:\n${error.problems.map((p) => `- ${p}`).join("\n")}`;
    case "missing-env":
      return `${error.variable} is missing from ${error.envFile ?? ".env"}. Put your API key after the variable's = sign in that file (.env.example shows the lines), then start Vibe Killer again. (To try Vibe Killer without a key: PI_FAKE_MODEL=1 npm start.)`;
    case "unknown-provider":
      return `${error.variable} in .env isn't a provider Vibe Killer knows. Use one of: ${error.known.join(", ")}, or leave it empty.`;
    case "port-in-use":
      return "Vibe Killer's hook server port is already in use. Is another copy of Vibe Killer running?";
    case "hook-server-failed":
      return "Vibe Killer couldn't start its hook server on 127.0.0.1.";
    case "app-data-unavailable":
      return `Vibe Killer can't write to its data folder at ${error.path}. Check that you can create files there, then start Vibe Killer again.`;
    case "stopped":
      return "Vibe Killer has already been stopped.";
  }
}
