/**
 * Demo mode's setup (D-2, D-74): what `SetupChecks` (C7) and `HookInstaller` (C6) do, for a launch
 * with a scripted model and Builder. It shows the real setup flow (US-02, US-04, US-05) without
 * touching anything outside Pi's app-data folder:
 * - repo: the bundled read-only demo repo, which the demo lessons are about. Choosing another folder
 *   keeps it.
 * - hooks: Pi's exact entries (U2's pure `piHookEntries`) merged into a sandboxed settings file in
 *   app-data (`demo.settingsFileName`), never `~/.claude/settings.json`.
 * - claude-code and api-key: pass, because both are scripted in demo mode.
 */
import { join } from "node:path";
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { SETUP_STEPS, type HookEntryPreview, type InstallerError, type SetupStep, type StepResult } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import { formatSettings, isJsonObject, mergePiHooks, piHookEntries, piHookStatus, removePiHooks, settingsShapeProblem, type JsonObject } from "../hook-installer/hook-entries";
import type { HookInstallerPort, HookStatus, SetupChecksPort } from "../ipc/shell-ports";
import { isNotFound, type FileSystem } from "../ports";

export interface DemoSetupDeps {
  readonly fs: FileSystem;
  readonly appDataDir: string;
  readonly repoRoot: string;
  readonly config?: Readonly<PiConfig>;
}

type SandboxRead = { kind: "missing" } | { kind: "invalid" } | { kind: "ok"; text: string; settings: JsonObject };

export class DemoSetup implements SetupChecksPort, HookInstallerPort {
  private readonly config: Readonly<PiConfig>;
  private readonly settingsPath: string;

  constructor(private readonly deps: DemoSetupDeps) {
    this.config = deps.config ?? CONFIG;
    this.settingsPath = join(deps.appDataDir, this.config.demo.settingsFileName);
  }

  async runAll(): Promise<StepResult[]> {
    const results: StepResult[] = [];
    for (const step of SETUP_STEPS) results.push(await this.runStep(step));
    return results;
  }

  async runStep(step: SetupStep): Promise<StepResult> {
    switch (step) {
      case "repo":
        return this.repoStep();
      case "hooks":
        return this.hooksStep();
      case "claude-code":
      case "api-key":
        return { step, status: "pass" };
    }
  }

  async chooseRepo(_path: string): Promise<StepResult> {
    return this.repoStep();
  }

  currentRepo(): string | undefined {
    return this.deps.repoRoot;
  }

  async preview(): Promise<Result<HookEntryPreview[], InstallerError>> {
    return ok(piHookEntries(this.deps.appDataDir, this.config));
  }

  async install(_confirmed: true): Promise<Result<{ backupPath: string }, InstallerError>> {
    const current = await this.readSandbox();
    if (current.kind === "invalid") return err("settings-not-json");
    const base = current.kind === "ok" ? current.settings : {};
    const merged = mergePiHooks(base, piHookEntries(this.deps.appDataDir, this.config), this.config);
    const written = await this.write(formatSettings(merged, current.kind === "ok" ? current.text : undefined, this.config));
    return written ? ok({ backupPath: this.settingsPath }) : err("write-failed");
  }

  async remove(): Promise<Result<{ removed: number; restoredFromBackup: boolean }, InstallerError>> {
    const current = await this.readSandbox();
    if (current.kind === "invalid") return err("settings-not-json");
    if (current.kind === "missing") return ok({ removed: 0, restoredFromBackup: false });
    const { settings, removed } = removePiHooks(current.settings, this.config);
    if (removed === 0) return ok({ removed: 0, restoredFromBackup: false });
    return (await this.write(formatSettings(settings, current.text, this.config))) ? ok({ removed, restoredFromBackup: false }) : err("write-failed");
  }

  async status(): Promise<HookStatus> {
    const current = await this.readSandbox();
    return current.kind === "ok" ? piHookStatus(current.settings, this.config) : "not-installed";
  }

  private async repoStep(): Promise<StepResult> {
    const path = this.deps.repoRoot;
    const stat = await this.deps.fs.stat(path).catch(() => undefined);
    if (stat?.kind === "directory") return { step: "repo", status: "pass" };
    const text = stat === undefined ? this.config.setupText.repoGone : this.config.setupText.repoNotFolder;
    return { step: "repo", status: "fail", missing: fillTemplate(text.missing, { path }), fixHint: fillTemplate(text.fixHint, { path }) };
  }

  private async hooksStep(): Promise<StepResult> {
    const current = await this.readSandbox();
    if (current.kind === "invalid") return { step: "hooks", status: "fail", ...this.config.setupText.hooksSettingsInvalid };
    const status = current.kind === "ok" ? piHookStatus(current.settings, this.config) : "not-installed";
    if (status === "installed") return { step: "hooks", status: "pass" };
    return { step: "hooks", status: "fail", ...(status === "partial" ? this.config.setupText.hooksPartial : this.config.setupText.hooksNotInstalled) };
  }

  private async readSandbox(): Promise<SandboxRead> {
    let text: string;
    try {
      text = await this.deps.fs.readText(this.settingsPath);
    } catch (cause) {
      return isNotFound(cause) ? { kind: "missing" } : { kind: "invalid" };
    }
    try {
      const value: unknown = JSON.parse(text);
      if (!isJsonObject(value) || settingsShapeProblem(value) !== undefined) return { kind: "invalid" };
      return { kind: "ok", text, settings: value };
    } catch {
      return { kind: "invalid" };
    }
  }

  private async write(text: string): Promise<boolean> {
    try {
      await this.deps.fs.writeFile(this.settingsPath, text);
      return true;
    } catch {
      return false;
    }
  }
}
