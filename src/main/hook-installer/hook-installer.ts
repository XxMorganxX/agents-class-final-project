/**
 * C6 Hook Installer, the file side (component-methods.md C6; FR-1.4, FR-1.7, US-04, US-05, NFR-5.3).
 * The pure merge and remove rules are in `hook-entries.ts`; this class reads and writes the files.
 *
 * - `preview()` writes nothing. `install(true)` refuses a settings file that isn't valid JSON before
 *   touching anything, copies `resources/pi-hook.mjs` into app-data, takes a byte-exact backup of the
 *   settings file (mode 0600, app-data), then writes the merged file.
 * - The settings file is written to `<file><tempFileSuffix>` and renamed over the file it resolves to,
 *   so a crash never leaves half a file and a symlinked dotfile stays a symlink.
 * - FD rule 8: install records the SHA-256 of the file Pi wrote. `remove()` restores the backup bytes
 *   exactly when the current file still has that hash (nothing changed since), and otherwise takes
 *   out Pi's entries structurally, keeping the student's later edits.
 * - `refreshScript()` runs at every launch and keeps the installed script the same as this version's.
 * - The runtime file `{ port, token, pid }` is written owner-only at every launch with a new random
 *   token, and deleted at quit. The token is never in `settings.json` (clarification 1).
 *
 * Every path comes in by injection: tests and demo mode never touch `~/.claude/settings.json`.
 */
import { createHash, randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { Type, type Static } from "typebox";
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { check, RuntimeFile, type HookEntryPreview, type InstallerError } from "../../shared/schemas";
import type { EventLog } from "../event-log/event-log";
import type { HookInstallerPort } from "../ipc/shell-ports";
import { isNotFound, type FileSystem } from "../ports";
import { countPiEntries, formatSettings, isJsonObject, mergePiHooks, piHookEntries, piHookStatus, quotedScript, removePiHooks, settingsShapeProblem, type HookStatus, type JsonObject } from "./hook-entries";

export interface HookInstallerDeps {
  /** The Claude Code settings file to edit. Always injected (tests and demo mode pass a sandbox). */
  readonly settingsPath: string;
  readonly appDataDir: string;
  /** `resources/pi-hook.mjs` in the app; install copies it into app-data, where the entries run it. */
  readonly scriptSource: string;
  readonly fs: FileSystem;
  readonly log: EventLog;
  readonly config?: Readonly<PiConfig>;
  /** Hex token of `bytes` random bytes. Defaults to `crypto.randomBytes`. */
  readonly randomToken?: (bytes: number) => string;
  /**
   * A second copy of the runtime file at a fixed place under HOME (spike/slash-pi), where the `/pi`
   * plugin's hook and launcher look for Pi. Absent in tests that don't need it.
   */
  readonly pairingFilePath?: string;
  /** Written to the runtime file. Defaults to this process. */
  readonly pid?: number;
}

/** What install recorded (FD rule 8), in app-data. */
const InstallState = Type.Object({
  /** SHA-256 of the settings file exactly as Pi wrote it. */
  writtenHash: Type.String(),
  /** The settings file existed before install (otherwise removal deletes it again). */
  existed: Type.Boolean(),
  /** The backup holds no Pi entries, so restoring it gives back the file from before Pi. */
  restorable: Type.Boolean(),
});
type InstallState = Static<typeof InstallState>;

type SettingsRead =
  | { readonly kind: "missing" }
  | { readonly kind: "invalid" }
  | { readonly kind: "ok"; readonly bytes: Uint8Array; readonly text: string; readonly settings: JsonObject; readonly mode: number };

const decoder = new TextDecoder("utf-8", { fatal: true });

export class HookInstaller implements HookInstallerPort {
  private readonly config: Readonly<PiConfig>;

  constructor(private readonly deps: HookInstallerDeps) {
    this.config = deps.config ?? CONFIG;
  }

  async preview(): Promise<Result<HookEntryPreview[], InstallerError>> {
    return ok(this.entries());
  }

  async install(_confirmed: true): Promise<Result<{ backupPath: string }, InstallerError>> {
    const current = await this.readSettings();
    if (current.kind === "invalid") {
      this.deps.log.logEvent("hooks-install-refused", { reason: "settings-not-json" });
      return err("settings-not-json");
    }
    const { fs } = this.deps;
    const backupPath = this.appData(this.config.hookInstaller.backupFileName);
    try {
      await fs.writeFile(this.appData(this.config.hookInstaller.scriptFileName), await fs.readFile(this.deps.scriptSource));
      const previous = await this.readState();
      const target = await this.targetPath();
      // Reinstalling over the file Pi wrote keeps the first backup: that is the file from before Pi.
      const keepBackup = previous !== undefined && current.kind === "ok" && sha256(current.bytes) === previous.writtenHash;
      let state: Omit<InstallState, "writtenHash">;
      if (keepBackup) state = { existed: previous.existed, restorable: previous.restorable };
      else if (current.kind === "ok") {
        await fs.writeFile(backupPath, current.bytes, { mode: this.config.runtimeFile.mode });
        state = { existed: true, restorable: countPiEntries(current.settings, this.config, this.script()) === 0 };
      } else {
        await fs.remove(backupPath);
        state = { existed: false, restorable: true };
      }
      const merged = mergePiHooks(current.kind === "ok" ? current.settings : {}, this.entries(), this.config, this.script());
      const text = formatSettings(merged, current.kind === "ok" ? current.text : undefined, this.config);
      await this.writeAtomically(target, text, current.kind === "ok" ? current.mode : this.config.hookInstaller.newSettingsFileMode);
      await this.writeState({ ...state, writtenHash: sha256(new TextEncoder().encode(text)) });
    } catch (cause) {
      this.deps.log.logEvent("hooks-install-failed", { error: errorCode(cause) });
      return err("write-failed");
    }
    this.deps.log.logEvent("hooks-installed");
    return ok({ backupPath });
  }

  /**
   * Replaces Pi's copy of the hook script when hooks are installed and the copy is missing or from
   * another version (INS-6). Called at launch. Writes only in app-data, never `settings.json`, and
   * through a temporary file, so a hook that runs meanwhile never reads half a script. Never throws.
   */
  async refreshScript(): Promise<void> {
    try {
      const current = await this.readSettings();
      if (current.kind !== "ok" || countPiEntries(current.settings, this.config, this.script()) === 0) return;
      const wanted = await this.deps.fs.readFile(this.deps.scriptSource);
      const copy = this.appData(this.config.hookInstaller.scriptFileName);
      if (sha256(wanted) === (await this.hashOf(copy))) return;
      await this.writeAtomically(copy, wanted, this.config.runtimeFile.mode);
      this.deps.log.logEvent("hook-script-refreshed");
    } catch (cause) {
      this.deps.log.logEvent("hook-script-refresh-failed", { error: errorCode(cause) });
    }
  }

  async remove(): Promise<Result<{ removed: number; restoredFromBackup: boolean }, InstallerError>> {
    const current = await this.readSettings();
    if (current.kind === "invalid") return err("settings-not-json");
    if (current.kind === "missing") return ok({ removed: 0, restoredFromBackup: false });
    const removed = countPiEntries(current.settings, this.config, this.script());
    if (removed === 0) return ok({ removed: 0, restoredFromBackup: false });

    const { fs } = this.deps;
    const state = await this.readState();
    const restore = state !== undefined && state.restorable && sha256(current.bytes) === state.writtenHash;
    try {
      const target = await this.targetPath();
      if (restore && state.existed) await this.writeAtomically(target, await fs.readFile(this.appData(this.config.hookInstaller.backupFileName)), current.mode);
      else if (restore) await fs.remove(target);
      else await this.writeAtomically(target, formatSettings(removePiHooks(current.settings, this.config, this.script()).settings, current.text, this.config), current.mode);
      await fs.remove(this.appData(this.config.hookInstaller.stateFileName));
      await fs.remove(this.appData(this.config.hookInstaller.backupFileName));
    } catch (cause) {
      this.deps.log.logEvent("hooks-remove-failed", { error: errorCode(cause) });
      return err("write-failed");
    }
    this.deps.log.logEvent("hooks-removed", { removed, restoredFromBackup: restore });
    return ok({ removed, restoredFromBackup: restore });
  }

  async status(): Promise<HookStatus> {
    const inspected = await this.inspect();
    return inspected === "settings-not-json" ? "not-installed" : inspected;
  }

  /** Like `status()`, but says when the settings file can't be read as JSON (the setup step's message). */
  async inspect(): Promise<HookStatus | "settings-not-json"> {
    const current = await this.readSettings();
    if (current.kind === "invalid") return "settings-not-json";
    return current.kind === "ok" ? piHookStatus(current.settings, this.config, this.script()) : "not-installed";
  }

  /**
   * The design's `writeRuntimeFile()` takes the port the hook server actually bound (D-86): the
   * server starts first, so the file never names a port nobody listens on.
   */
  async writeRuntimeFile(port: number): Promise<{ token: string; port: number }> {
    const token = (this.deps.randomToken ?? defaultToken)(this.config.runtimeFile.tokenBytes);
    const runtime = check(RuntimeFile, { port, token, pid: this.deps.pid ?? process.pid });
    if (!runtime.ok) throw new Error("writeRuntimeFile: the runtime file doesn't match its schema");
    await this.deps.fs.writeFile(this.appData(this.config.runtimeFile.fileName), JSON.stringify(runtime.value), { mode: this.config.runtimeFile.mode });
    const pairing = this.deps.pairingFilePath;
    if (pairing !== undefined) {
      await this.deps.fs.mkdir(dirname(pairing));
      await this.deps.fs.writeFile(pairing, JSON.stringify(runtime.value), { mode: this.config.runtimeFile.mode });
    }
    return { token, port };
  }

  async deleteRuntimeFile(): Promise<void> {
    await this.deps.fs.remove(this.appData(this.config.runtimeFile.fileName));
    if (this.deps.pairingFilePath !== undefined) await this.deps.fs.remove(this.deps.pairingFilePath);
  }

  /** Undefined when there is no such file. */
  private async hashOf(path: string): Promise<string | undefined> {
    try {
      return sha256(await this.deps.fs.readFile(path));
    } catch (cause) {
      if (isNotFound(cause)) return undefined;
      throw cause;
    }
  }

  private entries(): HookEntryPreview[] {
    return piHookEntries(this.deps.appDataDir, this.config);
  }

  private script(): string {
    return quotedScript(this.deps.appDataDir, this.config);
  }

  private appData(name: string): string {
    return join(this.deps.appDataDir, name);
  }

  /** The file the settings path resolves to (a symlinked dotfile is written where it points). */
  private async targetPath(): Promise<string> {
    try {
      return this.deps.fs.realpath(this.deps.settingsPath);
    } catch (cause) {
      if (!isNotFound(cause)) throw cause;
      return this.deps.settingsPath;
    }
  }

  private async writeAtomically(target: string, data: string | Uint8Array, mode: number): Promise<void> {
    const { fs } = this.deps;
    const temp = `${target}${this.config.hookInstaller.tempFileSuffix}`;
    await fs.mkdir(dirname(target));
    try {
      await fs.writeFile(temp, data, { mode });
      await fs.rename(temp, target);
    } catch (cause) {
      await fs.remove(temp).catch(() => undefined);
      throw cause;
    }
  }

  private async readSettings(): Promise<SettingsRead> {
    const { fs, settingsPath } = this.deps;
    let bytes: Uint8Array;
    try {
      bytes = await fs.readFile(settingsPath);
    } catch (cause) {
      return isNotFound(cause) ? { kind: "missing" } : { kind: "invalid" };
    }
    try {
      const text = decoder.decode(bytes);
      const value: unknown = JSON.parse(text);
      if (!isJsonObject(value) || settingsShapeProblem(value) !== undefined) return { kind: "invalid" };
      const mode = ((await fs.stat(settingsPath))?.mode ?? this.config.hookInstaller.newSettingsFileMode) & 0o777;
      return { kind: "ok", bytes, text, settings: value, mode };
    } catch {
      return { kind: "invalid" };
    }
  }

  private async readState(): Promise<InstallState | undefined> {
    try {
      const checked = check(InstallState, JSON.parse(await this.deps.fs.readText(this.appData(this.config.hookInstaller.stateFileName))));
      return checked.ok ? checked.value : undefined;
    } catch {
      return undefined;
    }
  }

  private async writeState(state: InstallState): Promise<void> {
    await this.deps.fs.writeFile(this.appData(this.config.hookInstaller.stateFileName), JSON.stringify(state), { mode: this.config.runtimeFile.mode });
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function defaultToken(bytes: number): string {
  return randomBytes(bytes).toString("hex");
}

function errorCode(cause: unknown): string {
  const code = (cause as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : cause instanceof Error ? cause.name : "unknown";
}
