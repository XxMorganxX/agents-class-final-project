/**
 * S5 Hook Intake, the C8 side (services.md S5 step 5): what happens to a hook payload after the hook
 * server has answered 202. Checks the payload, drops events from outside the chosen repo or from
 * irrelevant tools, drops a second copy of an event it just handled (U2 SRV-5), reads the
 * end-of-turn details for Stop, and hands the typed event on.
 *
 * C5 (U2) calls `accept`; C9 (U5) subscribes with `onEvent`. Every ignored event is logged as
 * metadata only: the reason, the hook event name if Pi knows it, and for a rejected payload the field
 * that failed (CHK-3, EVT-7, EVT-8). Never the prompt, path or content (FR-1.3).
 * Never throws.
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import { checkHookPayload, firstFailingField, hookEventLabel, type BuilderEvent, type HookPayload, type Iso, type SchemaError } from "../../shared/schemas";
import type { EventLog } from "../event-log/event-log";
import type { Clock, FileSystem } from "../ports";
import { toBuilderEvent } from "./to-builder-event";
import { readTurnDetails } from "./turn-details";

export type IntakeIgnoreReason = "outside-repo" | "irrelevant-tool" | "no-repo" | "invalid-payload" | "other-session" | "duplicate" | "session-cleared";
export type IntakeOutcome =
  | { readonly kind: "event"; readonly event: BuilderEvent }
  | { readonly kind: "session-ended"; readonly sessionId: string }
  | { readonly kind: "ignored"; readonly reason: IntakeIgnoreReason };

export interface HookIntakeDeps {
  /** The repo the student chose (U2 chooseRepo); undefined until one is chosen. */
  readonly repoRoot: () => string | undefined;
  /**
   * The Claude Code session `/pi` bound Pi to (spike/slash-pi). When set, every other session's
   * events are ignored. Undefined (Pi started without `/pi`) keeps every session's events.
   */
  readonly boundSessionId?: () => string | undefined;
  readonly fs: FileSystem;
  readonly clock: Clock;
  readonly log: EventLog;
  readonly config?: Readonly<PiConfig>;
}

export class HookIntake {
  private readonly listeners = new Set<(event: BuilderEvent) => void>();
  private readonly sessionEndListeners = new Set<(sessionId: string) => void>();
  private readonly config: Readonly<PiConfig>;
  private tail: Promise<unknown> = Promise.resolve();
  /** When each event of the last `duplicateWindowMs` arrived, by its copy key. */
  private readonly recent = new Map<string, number>();

  constructor(private readonly deps: HookIntakeDeps) {
    this.config = deps.config ?? CONFIG;
  }

  /**
   * Payloads are handled one at a time, in the order they arrive, so listeners see events in arrival
   * order even while a Stop waits for its transcript (a prompt-sent must not overtake the turn-ended
   * before it). `at` is the moment `accept` was called.
   */
  accept(raw: unknown): Promise<IntakeOutcome> {
    const at = this.deps.clock.nowIso();
    const outcome = this.tail.then(() => this.process(raw, at));
    this.tail = outcome.catch(() => undefined);
    return outcome;
  }

  private async process(raw: unknown, at: Iso): Promise<IntakeOutcome> {
    const checked = checkHookPayload(raw);
    if (!checked.ok) return this.ignore("invalid-payload", raw, checked.error);
    const bound = this.deps.boundSessionId?.();
    if (checked.value.hook_event_name === "SessionEnd") {
      // Only the bound session's end ends Pi's session: an unbound Pi can't tell which one matters.
      if (bound === undefined || checked.value.session_id !== bound) return this.ignore("other-session", raw);
      // /clear goes on in a new Claude Code session, so Pi's session stays open for the next /pi:start (BND-6).
      if (this.config.builderEvents.continuingEndReasons.includes(checked.value.reason ?? "")) return this.ignore("session-cleared", raw);
      this.deps.log.logEvent("bound-session-ended");
      for (const listener of [...this.sessionEndListeners]) {
        try {
          listener(bound);
        } catch (cause) {
          this.deps.log.logEvent("session-end-listener-failed", { error: cause instanceof Error ? cause.name : "unknown" });
        }
      }
      return { kind: "session-ended", sessionId: bound };
    }
    if (bound !== undefined && checked.value.session_id !== bound) return this.ignore("other-session", raw);
    const repoRoot = this.deps.repoRoot();
    if (repoRoot === undefined) return this.ignore("no-repo", raw);

    const translated = toBuilderEvent(this.withRealPaths(checked.value), this.real(repoRoot), at, this.config);
    if ("ignored" in translated) return this.ignore(translated.ignored, raw);
    if (this.isSecondCopy(checked.value, Date.parse(at))) return this.ignore("duplicate", raw);

    let event: BuilderEvent = translated;
    if (event.kind === "turn-ended" && checked.value.hook_event_name === "Stop") {
      const details = await readTurnDetails(checked.value.transcript_path, this.deps.fs, this.config);
      // `/pi:start` may have moved Pi to another session or folder during the read (BND-8).
      if (this.deps.boundSessionId?.() !== bound || this.deps.repoRoot() !== repoRoot) return this.ignore("other-session", raw);
      event = { ...event, endMessage: event.endMessage !== "" ? event.endMessage : details.endMessage, testRuns: details.testRuns };
    }

    this.deps.log.logEvent("builder-event", { event: event.kind, ...(event.kind === "turn-ended" ? { testRuns: event.testRuns.length } : {}) });
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch (cause) {
        this.deps.log.logEvent("builder-event-listener-failed", { event: event.kind, error: cause instanceof Error ? cause.name : "unknown" });
      }
    }
    return { kind: "event", event };
  }

  /** The bound Claude Code session ended. Returns an unsubscribe function. */
  onSessionEnded(listener: (sessionId: string) => void): () => void {
    this.sessionEndListeners.add(listener);
    return () => this.sessionEndListeners.delete(listener);
  }

  /** Returns an unsubscribe function. */
  onEvent(listener: (event: BuilderEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * True when the same event was handled in the last `duplicateWindowMs` (SRV-5). With both the
   * installed hooks and the plugin active, Claude Code runs two scripts for one event. Only the ids
   * Claude Code gives an event count, never similar content, so two real edits are never merged
   * (SRV-5a). Otherwise remembers this event.
   */
  private isSecondCopy(payload: HookPayload, arrivedMs: number): boolean {
    for (const [key, seenMs] of this.recent) if (arrivedMs - seenMs > this.config.builderEvents.duplicateWindowMs) this.recent.delete(key);
    const key = copyKey(payload);
    if (key === undefined) return false;
    if (this.recent.has(key)) return true;
    this.recent.set(key, arrivedMs);
    return false;
  }

  private ignore(reason: IntakeIgnoreReason, raw: unknown, problems?: readonly SchemaError[]): IntakeOutcome {
    this.deps.log.logEvent("hook-ignored", { reason, hookEvent: hookEventLabel(raw), ...(problems ? { field: firstFailingField(problems) } : {}) });
    return { kind: "ignored", reason };
  }

  /**
   * Claude Code reports real paths (macOS /tmp shows as /private/tmp), so cwd, the changed file and
   * the repo root are all compared as real paths. A path that doesn't exist keeps its own spelling.
   */
  private withRealPaths(payload: HookPayload): HookPayload {
    const cwd = this.real(payload.cwd);
    if (payload.hook_event_name !== "PostToolUse") return { ...payload, cwd };
    const filePath = payload.tool_input.file_path;
    if (typeof filePath !== "string" || !filePath.startsWith("/")) return { ...payload, cwd };
    return { ...payload, cwd, tool_input: { ...payload.tool_input, file_path: this.real(filePath) } };
  }

  private real(path: string): string {
    try {
      return this.deps.fs.realpath(path);
    } catch {
      return path;
    }
  }
}

/** What two copies of one event have in common (SRV-5). Undefined when an id is missing: then Pi handles the event. */
function copyKey(payload: HookPayload): string | undefined {
  const isId = (value: unknown): value is string => typeof value === "string" && value !== "";
  const { session_id: session, hook_event_name: name } = payload;
  switch (name) {
    case "PostToolUse":
      return isId(payload.tool_use_id) ? JSON.stringify([name, session, payload.tool_use_id]) : undefined;
    case "UserPromptSubmit":
      return isId(payload.prompt_id) ? JSON.stringify([name, session, payload.prompt_id]) : undefined;
    case "Stop": {
      // A turn has no id of its own: a Stop hook can keep Claude going, and it then stops again for the same prompt.
      const { prompt_id: prompt, stop_hook_active: active, last_assistant_message: message } = payload;
      return isId(prompt) && typeof active === "boolean" && typeof message === "string" ? JSON.stringify([name, session, prompt, active, message]) : undefined;
    }
    default:
      return undefined;
  }
}
