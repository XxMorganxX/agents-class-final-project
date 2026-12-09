/**
 * C7 Setup Checks (FR-8, US-01 to US-04): the four first-run steps, in order: repo, hooks,
 * Claude Code, API key. Each returns a StepResult that names what is missing and how to fix it, from
 * `config.setupText`. A StepResult never holds the API key's value (US-01).
 *
 * - repo: the folder the student chose, stored in app-data (`AppDataStore`) and read back at the next
 *   launch. `chooseRepo` stores the folder's real path, and refuses a folder that holds Pi's app-data
 *   folder or the Claude Code settings file, because Pi never writes inside the folder it watches
 *   (US-32, dependency rule 7). A stored folder that is gone fails the step (US-03).
 * - hooks: the installer's view of the settings file.
 * - claude-code: `claude auth status` (JSON with `loggedIn`), argument array, no shell, without Pi's
 *   key in the environment.
 * - api-key: one tiny `generateJson` call through the budgeted model.
 *
 * `currentRepo()` is what the composition root's `repoRoot()` getter reads, so the hook intake, the
 * repo tools, the reader and the Builder all follow a new choice at once (D-74, D-86).
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import { ApiKeyCheckReply, SETUP_STEPS, type SetupStep, type StepResult } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import type { EnvValues } from "../env";
import type { EventLog } from "../event-log/event-log";
import type { HookInstaller } from "../hook-installer/hook-installer";
import type { SetupChecksPort } from "../ipc/shell-ports";
import type { FileSystem, SpawnFn } from "../ports";
import type { TutorModel } from "../tutor/tutor-model";
import type { AppDataStore } from "./app-data-store";

export interface SetupChecksDeps {
  /** From `.env`; undefined when the key is missing (the api-key step then names it). */
  readonly env: EnvValues | undefined;
  readonly installer: Pick<HookInstaller, "inspect">;
  /** The budgeted model: the key check counts toward the Haiku cap. */
  readonly model: TutorModel;
  readonly spawn: SpawnFn;
  /** The environment `claude auth status` gets: without Pi's key (`builderEnvironment`). */
  readonly spawnEnv: Readonly<Record<string, string>>;
  readonly store: AppDataStore;
  readonly fs: FileSystem;
  readonly appDataDir: string;
  readonly settingsPath: string;
  /** True once `/pi` bound Pi to a session: the plugin's own hooks are running, so the hooks step passes. */
  readonly pluginBound?: () => boolean;
  readonly log: EventLog;
  readonly config?: Readonly<PiConfig>;
}

type Message = { readonly missing: string; readonly fixHint: string };

export class SetupChecks implements SetupChecksPort {
  private readonly config: Readonly<PiConfig>;
  private repo: string | undefined;

  constructor(private readonly deps: SetupChecksDeps) {
    this.config = deps.config ?? CONFIG;
  }

  /** Reads the stored repo choice (at launch, before the window opens). */
  async load(): Promise<void> {
    this.repo = await this.deps.store.loadRepo();
  }

  currentRepo(): string | undefined {
    return this.repo;
  }

  async runAll(): Promise<StepResult[]> {
    const results: StepResult[] = [];
    for (const step of SETUP_STEPS) results.push(await this.runStep(step));
    return results;
  }

  async runStep(step: SetupStep): Promise<StepResult> {
    try {
      switch (step) {
        case "repo":
          return await this.repoStep();
        case "hooks":
          return await this.hooksStep();
        case "claude-code":
          return await this.claudeStep();
        case "api-key":
          return await this.keyStep();
      }
    } catch (cause) {
      this.deps.log.logEvent("setup-step-error", { step, error: cause instanceof Error ? cause.name : "unknown" });
      return { step, status: "fail", ...this.config.setupText.stepCrashed };
    }
  }

  async chooseRepo(path: string): Promise<StepResult> {
    const text = this.config.setupText;
    let real: string;
    try {
      real = this.deps.fs.realpath(path);
    } catch {
      return fail("repo", text.repoGone, path);
    }
    const stat = await this.deps.fs.stat(real);
    if (stat === undefined) return fail("repo", text.repoGone, path);
    if (stat.kind !== "directory") return fail("repo", text.repoNotFolder, path);
    if (this.piFilesInside(real)) {
      this.deps.log.logEvent("repo-refused", { reason: "holds-pi-files" });
      return fail("repo", text.repoHoldsPiFiles, real);
    }
    if (!(await this.deps.store.saveRepo(real))) return fail("repo", text.repoNotSaved, real);
    this.repo = real;
    this.deps.log.logEvent("repo-chosen");
    return { step: "repo", status: "pass" };
  }

  private async repoStep(): Promise<StepResult> {
    const text = this.config.setupText;
    const repo = this.repo;
    if (repo === undefined) return fail("repo", text.repoNotChosen, "");
    const stat = await this.deps.fs.stat(repo);
    if (stat === undefined) return fail("repo", text.repoGone, repo);
    if (stat.kind !== "directory") return fail("repo", text.repoNotFolder, repo);
    return { step: "repo", status: "pass" };
  }

  private async hooksStep(): Promise<StepResult> {
    const text = this.config.setupText;
    if (this.deps.pluginBound?.() === true) return { step: "hooks", status: "pass" };
    const status = await this.deps.installer.inspect();
    if (status === "installed") return { step: "hooks", status: "pass" };
    const message = status === "settings-not-json" ? text.hooksSettingsInvalid : status === "partial" ? text.hooksPartial : text.hooksNotInstalled;
    return fail("hooks", message, "");
  }

  private async claudeStep(): Promise<StepResult> {
    const text = this.config.setupText;
    const result = await this.deps.spawn(this.config.builder.command, this.config.setup.claudeAuthArgs, {
      cwd: this.deps.appDataDir,
      env: this.deps.spawnEnv,
      timeoutMs: this.config.timeouts.claudeAuthStatusMs,
      killGraceMs: this.config.timeouts.spawnKillGraceMs,
    });
    if (result.kind === "not-found") return fail("claude-code", text.claudeMissing, "");
    if (result.kind !== "exited") return fail("claude-code", text.claudeNoAnswer, "");
    const loggedIn = loggedInFrom(result.stdout);
    const passed = loggedIn ?? result.exitCode === 0;
    return passed ? { step: "claude-code", status: "pass" } : fail("claude-code", text.claudeNotLoggedIn, "");
  }

  private async keyStep(): Promise<StepResult> {
    const text = this.config.setupText;
    if (this.deps.env === undefined) return fail("api-key", text.keyMissing, "");
    const { prompts, maxTokens, timeouts } = this.config;
    const checked = await this.deps.model.generateJson(
      ApiKeyCheckReply,
      { system: prompts.apiKeyCheckSystem, user: prompts.apiKeyCheckUser, maxTokens: maxTokens.apiKeyCheck },
      AbortSignal.timeout(timeouts.generateJsonMs),
    );
    if (checked.ok) return { step: "api-key", status: "pass" };
    // The provider's message can echo the key, so only its kind is logged.
    this.deps.log.logEvent("api-key-check-failed", { error: checked.error.kind });
    switch (checked.error.kind) {
      case "cap-reached":
        return fail("api-key", text.keyCapReached, "");
      case "network":
      case "timeout":
      case "rate-limit":
        return fail("api-key", text.keyUnreachable, "");
      case "bad-output":
        // The model answered, so the key works.
        return { step: "api-key", status: "pass" };
      case "server":
        return fail("api-key", checked.error.retriable ? text.keyUnreachable : text.keyRejected, "");
    }
  }

  /** The chosen folder holds Pi's app-data folder or the Claude Code settings file. */
  private piFilesInside(folder: string): boolean {
    const realOrSelf = (path: string) => {
      try {
        return this.deps.fs.realpath(path);
      } catch {
        return path;
      }
    };
    return [this.deps.appDataDir, this.deps.settingsPath].map(realOrSelf).some((path) => isInside(path, folder));
  }
}

function isInside(path: string, folder: string): boolean {
  const base = folder.endsWith("/") ? folder : `${folder}/`;
  return path === folder || path.startsWith(base);
}

function fail(step: SetupStep, message: Message, path: string): StepResult {
  return { step, status: "fail", missing: fillTemplate(message.missing, { path }), fixHint: fillTemplate(message.fixHint, { path }) };
}

/** `claude auth status` prints JSON with a boolean `loggedIn`; undefined when the output isn't that. */
function loggedInFrom(stdout: string): boolean | undefined {
  try {
    const value: unknown = JSON.parse(stdout);
    const loggedIn = typeof value === "object" && value !== null ? (value as { loggedIn?: unknown }).loggedIn : undefined;
    return typeof loggedIn === "boolean" ? loggedIn : undefined;
  } catch {
    return undefined;
  }
}
