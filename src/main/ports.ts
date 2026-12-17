/**
 * Ports (M3): the three main-process contracts every unit injects instead of touching Node directly,
 * plus their real Node adapters. Tests use the fakes in `test/fakes/`.
 *
 * - FileSystem: Pi's only way to read or write files. Paths are absolute.
 * - SpawnFn: Pi's only way to start a subprocess. Always an argument array, never a shell (NFR-5.7).
 * - Clock: Pi's only source of time and timers, so latency limits and countdowns are testable.
 *
 * Only the composition root (`app.ts`) picks the real adapters.
 */
import { spawn as spawnChild } from "node:child_process";
import { realpathSync } from "node:fs";
import { appendFile, chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { CONFIG } from "../shared/config";

// ---------------------------------------------------------------------------------------------
// FileSystem
// ---------------------------------------------------------------------------------------------

export type FileKind = "file" | "directory" | "symlink" | "other";

export interface FileStat {
  readonly kind: FileKind;
  readonly size: number;
  /** Permission bits plus file type bits, as Node reports them. Use `mode & 0o777`. */
  readonly mode: number;
  readonly mtimeMs: number;
}

export interface DirEntry {
  readonly name: string;
  readonly kind: FileKind;
}

/**
 * Methods reject with a FileSystemError carrying a Node-style `code` (ENOENT, EACCES, ENOSPC, ...).
 * Callers turn the expected ones into Results at their own boundary.
 */
export interface FileSystem {
  readFile(path: string): Promise<Uint8Array>;
  readText(path: string): Promise<string>;
  /** Creates or replaces the file. The parent directory must exist. `mode` is applied even on overwrite. */
  writeFile(path: string, data: string | Uint8Array, options?: { mode?: number }): Promise<void>;
  appendFile(path: string, data: string): Promise<void>;
  /** Recursive; succeeds if the directory exists. */
  mkdir(path: string): Promise<void>;
  /** Entries sorted by name. */
  readdir(path: string): Promise<DirEntry[]>;
  /** Follows symlinks. Undefined when nothing is there. */
  stat(path: string): Promise<FileStat | undefined>;
  rename(from: string, to: string): Promise<void>;
  /** Removes a file or symlink. Not an error when it doesn't exist. */
  remove(path: string): Promise<void>;
  chmod(path: string, mode: number): Promise<void>;
  /** Synchronous, resolves `..` and every symlink; guardPath (C13) needs it sync. Throws ENOENT. */
  realpath(path: string): string;
}

export class FileSystemError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "FileSystemError";
  }
}

export function isFileSystemError(error: unknown): error is { code: string; message: string } {
  if (!(error instanceof Error)) return false;
  const code: unknown = (error as Error & { code?: unknown }).code;
  return typeof code === "string" && /^E[A-Z]+$/.test(code);
}

export function isNotFound(error: unknown): boolean {
  return isFileSystemError(error) && error.code === "ENOENT";
}

function kindOf(entry: { isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean }): FileKind {
  if (entry.isFile()) return "file";
  if (entry.isDirectory()) return "directory";
  if (entry.isSymbolicLink()) return "symlink";
  return "other";
}

export class NodeFileSystem implements FileSystem {
  async readFile(path: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(path));
  }

  readText(path: string): Promise<string> {
    return readFile(path, "utf8");
  }

  async writeFile(path: string, data: string | Uint8Array, options?: { mode?: number }): Promise<void> {
    const mode = options?.mode;
    if (mode === undefined) {
      await writeFile(path, data);
      return;
    }
    // writeFile's mode only applies when the file is created. Narrow an existing file first, so new
    // contents (a runtime token) are never readable under the old mode, then fix the mode after
    // creation in case the umask changed it.
    try {
      await chmod(path, mode);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    await writeFile(path, data, { mode });
    await chmod(path, mode);
  }

  async appendFile(path: string, data: string): Promise<void> {
    await appendFile(path, data, "utf8");
  }

  async mkdir(path: string): Promise<void> {
    await mkdir(path, { recursive: true });
  }

  async readdir(path: string): Promise<DirEntry[]> {
    const entries = await readdir(path, { withFileTypes: true });
    return entries
      .map((entry) => ({ name: entry.name, kind: kindOf(entry) }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  async stat(path: string): Promise<FileStat | undefined> {
    try {
      const info = await stat(path);
      return { kind: kindOf(info), size: info.size, mode: info.mode, mtimeMs: info.mtimeMs };
    } catch (error) {
      if (isNotFound(error) || (isFileSystemError(error) && error.code === "ENOTDIR")) return undefined;
      throw error;
    }
  }

  async rename(from: string, to: string): Promise<void> {
    await rename(from, to);
  }

  async remove(path: string): Promise<void> {
    await rm(path, { force: true });
  }

  async chmod(path: string, mode: number): Promise<void> {
    await chmod(path, mode);
  }

  realpath(path: string): string {
    return realpathSync.native(path);
  }
}

// ---------------------------------------------------------------------------------------------
// SpawnFn
// ---------------------------------------------------------------------------------------------

export interface SpawnOptions {
  readonly cwd: string;
  /** Replaces the whole environment when given (so a secret can be left out). Otherwise inherited. */
  readonly env?: Readonly<Record<string, string>>;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
  readonly stdin?: string;
  /** Captured stdout and stderr are each cut at this many bytes. */
  readonly maxOutputBytes?: number;
  /** Wait after SIGTERM before SIGKILL. */
  readonly killGraceMs?: number;
}

export type SpawnResult =
  | { readonly kind: "exited"; readonly exitCode: number; readonly stdout: string; readonly stderr: string }
  | { readonly kind: "killed"; readonly signal: string; readonly stdout: string; readonly stderr: string }
  | { readonly kind: "timeout"; readonly stdout: string; readonly stderr: string }
  | { readonly kind: "aborted"; readonly stdout: string; readonly stderr: string }
  | { readonly kind: "not-found" }
  | { readonly kind: "failed"; readonly message: string };

/** Starts `command` with an argument array and no shell. Never rejects: every outcome is a SpawnResult. */
export type SpawnFn = (command: string, args: readonly string[], options: SpawnOptions) => Promise<SpawnResult>;

class OutputBuffer {
  private chunks: Buffer[] = [];
  private bytes = 0;
  constructor(private readonly limit: number) {}
  push(chunk: Buffer): void {
    const room = this.limit - this.bytes;
    if (room <= 0) return;
    const part = chunk.length > room ? chunk.subarray(0, room) : chunk;
    this.chunks.push(part);
    this.bytes += part.length;
  }
  text(): string {
    return Buffer.concat(this.chunks).toString("utf8");
  }
}

/**
 * Programs still running. If the app quits before the kill timer below fires, they are killed then, so a
 * `claude` that ignores the request to stop doesn't outlive the app (WIN-9).
 */
const running = new Set<ReturnType<typeof spawnChild>>();
export function killRunning(): void {
  for (const child of running) child.kill("SIGKILL");
}
process.on("exit", killRunning);

export const nodeSpawn: SpawnFn = (command, args, options) =>
  new Promise<SpawnResult>((resolve) => {
    const limit = options.maxOutputBytes ?? CONFIG.spawn.maxOutputBytes;
    const stdout = new OutputBuffer(limit);
    const stderr = new OutputBuffer(limit);
    let ending: "timeout" | "aborted" | undefined;
    let settled = false;
    const settle = (result: SpawnResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      clearTimeout(drainTimer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };

    if (options.signal?.aborted) {
      resolve({ kind: "aborted", stdout: "", stderr: "" });
      return;
    }

    let child: ReturnType<typeof spawnChild>;
    try {
      child = spawnChild(command, [...args], {
        cwd: options.cwd,
        env: options.env ? { ...options.env } : process.env,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      resolve({ kind: "failed", message: error instanceof Error ? error.message : String(error) });
      return;
    }

    running.add(child);
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let reads = 0;
    let drainTimer: ReturnType<typeof setTimeout> | undefined;
    let exited: { exitCode: number | null; signal: NodeJS.Signals | null } | undefined;
    const finish = () => {
      const { exitCode = null, signal = null } = exited ?? {};
      if (ending !== undefined) settle({ kind: ending, stdout: stdout.text(), stderr: stderr.text() });
      else if (exitCode !== null) settle({ kind: "exited", exitCode, stdout: stdout.text(), stderr: stderr.text() });
      else settle({ kind: "killed", signal: signal ?? "unknown", stdout: stdout.text(), stderr: stderr.text() });
    };
    // A program the command left running keeps its output pipes open, so "close" may never come. Once
    // the command has exited, Pi waits only while output still arrives, and never past the time limit.
    const stopReading = () => {
      child.stdout?.destroy();
      child.stderr?.destroy();
      finish();
    };
    const drain = () => {
      if (exited === undefined || settled) return;
      clearTimeout(drainTimer);
      const before = reads;
      // The check runs after the next round of I/O, so output that arrived while Pi was busy is read first.
      drainTimer = setTimeout(() => setImmediate(() => (reads === before ? stopReading() : undefined)), CONFIG.timeouts.spawnExitDrainMs);
    };
    const stop = (why: "timeout" | "aborted") => {
      if (ending !== undefined) return;
      if (exited !== undefined) return stopReading();
      ending = why;
      child.kill("SIGTERM");
      killTimer = setTimeout(() => child.kill("SIGKILL"), options.killGraceMs ?? CONFIG.timeouts.spawnKillGraceMs);
    };
    const onAbort = () => stop("aborted");
    const timer = setTimeout(() => stop("timeout"), options.timeoutMs);
    options.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout?.on("data", (chunk: Buffer) => ((reads += 1), stdout.push(chunk), drain()));
    child.stderr?.on("data", (chunk: Buffer) => ((reads += 1), stderr.push(chunk), drain()));
    child.stdin?.on("error", () => undefined); // the child may exit before reading stdin
    child.stdin?.end(options.stdin ?? "");

    child.on("error", (error: NodeJS.ErrnoException) => {
      if (child.pid === undefined) running.delete(child);
      if (error.code === "ENOENT") settle({ kind: "not-found" });
      else settle({ kind: "failed", message: error.message });
    });
    child.on("exit", (exitCode, signal) => {
      running.delete(child);
      exited = { exitCode, signal };
      drain();
    });
    child.on("close", (exitCode, signal) => {
      exited = { exitCode, signal };
      finish();
    });
  });

// ---------------------------------------------------------------------------------------------
// Clock
// ---------------------------------------------------------------------------------------------

export interface TimerHandle {
  readonly id: number;
}

export interface Clock {
  /** Epoch milliseconds. */
  now(): number;
  /** ISO 8601 of now(). */
  nowIso(): string;
  setTimeout(callback: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
  /** Resolves true after `ms`, or false as soon as `signal` aborts. Never rejects. */
  sleep(ms: number, signal?: AbortSignal): Promise<boolean>;
}

class SystemClock implements Clock {
  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  now(): number {
    return Date.now();
  }

  nowIso(): string {
    return new Date(this.now()).toISOString();
  }

  setTimeout(callback: () => void, ms: number): TimerHandle {
    const id = this.nextId++;
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id);
        callback();
      }, ms),
    );
    return { id };
  }

  clearTimeout(handle: TimerHandle): void {
    const timer = this.timers.get(handle.id);
    if (timer !== undefined) clearTimeout(timer);
    this.timers.delete(handle.id);
  }

  sleep(ms: number, signal?: AbortSignal): Promise<boolean> {
    return sleepOn(this, ms, signal);
  }
}

export const systemClock: Clock = new SystemClock();

/** `sleep` for any Clock, built on its timers. */
export function sleepOn(clock: Clock, ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const onAbort = () => {
      clock.clearTimeout(handle);
      resolve(false);
    };
    const handle = clock.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * An AbortSignal that aborts after `ms` on the given clock, or when `parent` aborts.
 * Use it instead of AbortSignal.timeout, which only knows real time.
 */
export function timeoutSignal(clock: Clock, ms: number, parent?: AbortSignal): { signal: AbortSignal; cancel(): void } {
  const controller = new AbortController();
  if (parent?.aborted) {
    controller.abort(parent.reason);
    return { signal: controller.signal, cancel: () => undefined };
  }
  // Whichever ends first (the parent or the timer) cleans up the other, so no timer is left pending.
  const onParentAbort = () => {
    clock.clearTimeout(handle);
    controller.abort(parent?.reason);
  };
  const handle = clock.setTimeout(() => {
    parent?.removeEventListener("abort", onParentAbort);
    controller.abort(new Error(`timed out after ${ms} ms`));
  }, ms);
  parent?.addEventListener("abort", onParentAbort, { once: true });
  return {
    signal: controller.signal,
    cancel: () => {
      clock.clearTimeout(handle);
      parent?.removeEventListener("abort", onParentAbort);
    },
  };
}
