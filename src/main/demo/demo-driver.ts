/**
 * Demo mode's stand-in for Claude Code (D-2, U6): plays scripted turns on the bundled demo repo as
 * hook payloads in the recorded Claude Code 2.1.332 shape, through the real path (C8 hook intake,
 * then C9). Nothing is written to the repo; the edits are only events.
 *
 * It moves at the student's pace: after a turn's Stop it waits until the orchestrator is idle and
 * every card is closed, pauses, then plays the next turn. It stops at End session, at Quit, or when
 * the script runs out. `start()` is idempotent, so the window opening its feed again changes nothing.
 */
import { join } from "node:path";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { FeedSnapshot, HookPayload } from "../../shared/schemas";
import type { HookIntake } from "../builder-events/hook-intake";
import type { Clock } from "../ports";
import type { SessionOrchestrator } from "../session/session-orchestrator";
import sessionJson from "./demo-session.json";

export interface DemoTurn {
  readonly prompt: string;
  readonly edits: readonly { readonly tool: "Write" | "Edit"; readonly file: string }[];
  readonly endMessage: string;
}

export const DEMO_SESSION: { readonly turns: readonly DemoTurn[] } = sessionJson as { turns: DemoTurn[] };

const SESSION_ID = "pi-demo-session";
const PERMISSION_MODE = "acceptEdits";

/** One turn as hook payloads: the prompt, each edit, then Stop (pure). `n` keeps tool ids unique. */
export function demoTurnPayloads(turn: DemoTurn, n: number, where: { repoRoot: string; appDataDir: string; config?: Readonly<PiConfig> }): HookPayload[] {
  const config = where.config ?? CONFIG;
  const common = { session_id: SESSION_ID, transcript_path: join(where.appDataDir, config.demo.transcriptFileName), cwd: where.repoRoot, permission_mode: PERMISSION_MODE };
  return [
    { ...common, hook_event_name: "UserPromptSubmit", prompt: turn.prompt },
    ...turn.edits.map((edit, i): HookPayload => {
      // Claude Code sends tool_use_id too; HookPayload allows the extra field (it isn't in the type).
      const payload: HookPayload & { tool_use_id: string } = {
        ...common,
        hook_event_name: "PostToolUse",
        tool_name: edit.tool,
        tool_input: { file_path: join(where.repoRoot, edit.file) },
        tool_response: { filePath: join(where.repoRoot, edit.file) },
        tool_use_id: `demo-tool-${n}-${i}`,
      };
      return payload;
    }),
    { ...common, hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: turn.endMessage },
  ];
}

export type DemoDriverEnd = "script-done" | "session-ended" | "stopped";

export interface DemoDriverDeps {
  readonly intake: Pick<HookIntake, "accept">;
  readonly orchestrator: Pick<SessionOrchestrator, "snapshot" | "idle">;
  readonly clock: Clock;
  readonly config?: Readonly<PiConfig>;
  readonly repoRoot: string;
  readonly appDataDir: string;
  readonly turns?: readonly DemoTurn[];
}

export class DemoDriver {
  private readonly config: Readonly<PiConfig>;
  private readonly controller = new AbortController();
  private run: Promise<DemoDriverEnd> | undefined;

  constructor(private readonly deps: DemoDriverDeps) {
    this.config = deps.config ?? CONFIG;
  }

  start(): void {
    this.run ??= this.play().catch((): DemoDriverEnd => "stopped");
  }

  stop(): void {
    this.controller.abort();
  }

  /** How the script ended (tests). Resolves "stopped" if it never started. */
  finished(): Promise<DemoDriverEnd> {
    return this.run ?? Promise.resolve("stopped");
  }

  private async play(): Promise<DemoDriverEnd> {
    const { demo } = this.config;
    const turns = this.deps.turns ?? DEMO_SESSION.turns;
    for (const [n, turn] of turns.entries()) {
      if (this.deps.orchestrator.snapshot().status.sessionEnded) return "session-ended";
      for (const [i, payload] of demoTurnPayloads(turn, n, this.deps).entries()) {
        if (i > 0 && !(await this.pause(demo.eventGapMs))) return "stopped";
        if (this.stopped()) return "stopped";
        await this.deps.intake.accept(payload);
      }
      if (n === turns.length - 1) return "script-done";
      const waited = await this.waitForStudent();
      if (waited !== "ready") return waited;
      if (!(await this.pause(demo.turnGapMs))) return "stopped";
    }
    return "script-done";
  }

  private async waitForStudent(): Promise<"ready" | "session-ended" | "stopped"> {
    await this.deps.orchestrator.idle();
    for (;;) {
      if (this.stopped()) return "stopped";
      const snapshot = this.deps.orchestrator.snapshot();
      if (snapshot.status.sessionEnded) return "session-ended";
      if (studentIsDone(snapshot)) return "ready";
      if (!(await this.pause(this.config.demo.pollMs))) return "stopped";
    }
  }

  private stopped(): boolean {
    return this.controller.signal.aborted;
  }

  private pause(ms: number): Promise<boolean> {
    if (this.stopped()) return Promise.resolve(false);
    return ms > 0 ? this.deps.clock.sleep(ms, this.controller.signal) : Promise.resolve(true);
  }
}

/** Nothing being prepared, nothing queued, and every card closed. */
export function studentIsDone(snapshot: FeedSnapshot): boolean {
  return !snapshot.status.preparing && snapshot.status.waiting === 0 && snapshot.cards.every((card) => card.state.phase === "closed");
}
