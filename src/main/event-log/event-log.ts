/**
 * C17 Event Log (NFR-4, US-32): metadata JSONL in Pi's app-data folder, and full content only in
 * debug mode, in a separate file.
 *
 * - Metadata only: `logEvent` keeps string, finite-number and boolean values, and cuts long strings,
 *   so a stray prompt or answer can't fill the metadata log. `logRun` copies only the run fields.
 * - Content (prompts, model output, student answers) goes through `logContent`, a no-op unless the
 *   debug setting is on at the moment of the call. `deletePreviousContent` removes the last launch's
 *   content, so the student's answers never build up (LOG-5). The metadata log is kept (LOG-4).
 * - The log methods never throw and never block teaching: lines are appended in order through one
 *   write queue. The first write failure is reported once through `onWriteFailure`; later lines are
 *   still attempted, so logging resumes when the disk recovers.
 */
import { join } from "node:path";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { ComponentType, Trigger } from "../../shared/schemas";
import type { Clock, FileSystem } from "../ports";
import type { TokenUsage } from "../tutor/tutor-model";

/** The outcome kinds of a Tutor Agent run (U3's RunOutcome["kind"] must stay within these). */
export type RunOutcomeKind = "shown" | "nothing-to-teach" | "step-limit" | "cap-reached" | "dropped" | "failed";

export interface AgentRunLog {
  readonly runId: string;
  readonly trigger: Trigger["kind"];
  readonly toolCalls: readonly { readonly name: string; readonly ms: number; readonly ok: boolean }[];
  readonly outcome: RunOutcomeKind;
  /** Why nothing was shown (US-32: "the component shown or the reason none was shown"). */
  readonly reason?: string;
  /** The component shown, when a card was shown. */
  readonly componentType?: ComponentType;
  readonly cardId?: string;
  readonly ms: number;
  readonly usage: TokenUsage;
}

export type LogMeta = Readonly<Record<string, string | number | boolean>>;
export type ContentKind = "prompt" | "model-output" | "student-answer";

export interface EventLogDeps {
  readonly dir: string;
  readonly debug: () => boolean;
  readonly fs: FileSystem;
  readonly clock: Clock;
  readonly config?: Readonly<PiConfig>;
}

export class EventLog {
  readonly filePath: string;
  readonly debugFilePath: string;
  private readonly maxString: number;
  private queue: Promise<void> = Promise.resolve();
  private dirReady = false;
  /** The last launch's content is still on disk, so none is added to it this session (LOG-6). */
  private contentBlocked = false;
  private failure: Error | undefined;
  private readonly failureListeners = new Set<(error: Error) => void>();
  private readonly told = new WeakSet<(error: Error) => void>();

  constructor(private readonly deps: EventLogDeps) {
    const config = deps.config ?? CONFIG;
    this.filePath = join(deps.dir, config.eventLog.fileName);
    this.debugFilePath = join(deps.dir, config.eventLog.debugFileName);
    this.maxString = config.eventLog.maxMetaStringChars;
  }

  logRun(run: AgentRunLog): void {
    const line: Record<string, unknown> = {
      kind: "agent-run",
      runId: this.text(run.runId),
      trigger: this.text(run.trigger),
      toolCalls: (run.toolCalls ?? []).map((call) => ({ name: this.text(call.name), ms: number(call.ms), ok: call.ok === true })),
      outcome: this.text(run.outcome),
    };
    if (typeof run.reason === "string") line.reason = this.text(run.reason);
    if (typeof run.componentType === "string") line.componentType = this.text(run.componentType);
    if (typeof run.cardId === "string") line.cardId = this.text(run.cardId);
    line.ms = number(run.ms);
    line.usage = { inputTokens: number(run.usage?.inputTokens), outputTokens: number(run.usage?.outputTokens), usd: number(run.usage?.usd) };
    this.write(this.filePath, line);
  }

  /** Metadata only: event types, timings, counts, ids, reasons. Never content. */
  logEvent(kind: string, meta: LogMeta = {}): void {
    const line: Record<string, unknown> = { kind: this.text(kind) };
    for (const [key, value] of Object.entries(meta ?? {})) {
      if (key === "at" || key === "kind") continue;
      if (typeof value === "string") line[key] = this.text(value);
      else if (typeof value === "boolean") line[key] = value;
      else if (typeof value === "number" && Number.isFinite(value)) line[key] = value;
    }
    this.write(this.filePath, line);
  }

  /** Full content, only while debug is on (NFR-4.2). A debug setting that throws counts as off. */
  logContent(kind: ContentKind, content: string): void {
    if (!this.debugOn()) return;
    this.write(this.debugFilePath, { kind: "content", contentKind: kind, content: String(content) });
  }

  /**
   * Deletes the debug file; called once per launch. It goes through the write queue, so content logged
   * after this call is written after the deletion. If the file can't be deleted, the failure is
   * reported like a failed write and no content is written this session. Never rejects.
   */
  deletePreviousContent(): Promise<void> {
    this.queue = this.queue.then(async () => {
      try {
        await this.deps.fs.remove(this.debugFilePath);
      } catch (cause) {
        this.contentBlocked = true;
        this.logEvent("debug-log-not-deleted");
        this.fail(cause);
      }
    });
    return this.queue;
  }

  /**
   * Fires once, for the first write failure. A listener added after that failure is told once, too,
   * so the window can show it whenever it subscribes. Returns an unsubscribe function.
   */
  onWriteFailure(listener: (error: Error) => void): () => void {
    this.failureListeners.add(listener);
    if (this.failure !== undefined) this.tell(listener, this.failure);
    return () => this.failureListeners.delete(listener);
  }

  /** Resolves when every line logged so far has been written or has failed. Never rejects. */
  flush(): Promise<void> {
    return this.queue;
  }

  private write(file: string, fields: Record<string, unknown>): void {
    const line = `${JSON.stringify({ at: this.now(), ...fields })}\n`;
    this.queue = this.queue.then(() => this.append(file, line));
  }

  private async append(file: string, line: string): Promise<void> {
    if (file === this.debugFilePath && this.contentBlocked) return;
    try {
      if (!this.dirReady) {
        await this.deps.fs.mkdir(this.deps.dir);
        this.dirReady = true;
      }
      await this.deps.fs.appendFile(file, line);
    } catch (cause) {
      this.fail(cause);
    }
  }

  private fail(cause: unknown): void {
    if (this.failure !== undefined) return;
    this.failure = cause instanceof Error ? cause : new Error(String(cause));
    for (const listener of this.failureListeners) this.tell(listener, this.failure);
  }

  private tell(listener: (error: Error) => void, error: Error): void {
    if (this.told.has(listener)) return;
    this.told.add(listener);
    try {
      listener(error);
    } catch {
      // A broken listener must not stop the log or teaching.
    }
  }

  private debugOn(): boolean {
    try {
      return this.deps.debug() === true;
    } catch {
      return false;
    }
  }

  private now(): string {
    try {
      return this.deps.clock.nowIso();
    } catch {
      return "";
    }
  }

  private text(value: unknown): string {
    const text = typeof value === "string" ? value : String(value);
    return text.length > this.maxString ? text.slice(0, this.maxString) : text;
  }
}

function number(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
