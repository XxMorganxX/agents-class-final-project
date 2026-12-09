/**
 * Recovery after a miss (FR-4.2, FR-4.3, US-19, US-25; FD rule 6), pure. C9 keeps one
 * RecoveryState per graded card and feeds it events; the step says what C9 does next.
 *
 * - Wrong (right/wrong) or "not yet": offer **Show me the answer** and **Drill down** (`offer-choice`).
 * - Show me the answer: `reveal-answer`, then done.
 * - Drill down: up to `recovery.maxFollowUps` drill questions (`agent-drill-question`), each moving
 *   on once its card is answered, skipped or closed, then `recovery.maxRetests` retests with a new
 *   example (`agent-retest`), then `reveal-answer` either way.
 * - "partly": one targeted follow-up (`agent-follow-up`), then done.
 * - A cap reached when a step is due, or a step the agent couldn't make: `reveal-answer` and done
 *   (a partly follow-up the agent couldn't make just ends).
 *
 * An event that doesn't fit the phase changes nothing and its step is `done` (nothing to do).
 * `offer-choice` is added to the design's step list: it is the only step that waits for the student.
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import type { Grade } from "../../shared/schemas";

export interface RecoveryState {
  readonly phase: "none" | "offered" | "follow-up" | "drilling" | "retesting" | "done";
  /** Drill questions asked so far. */
  readonly followUps: number;
  readonly retests: number;
}

export type RecoveryEvent =
  /** The card's own first grade. */
  | { readonly kind: "graded"; readonly grade: Grade }
  | { readonly kind: "show-answer" }
  | { readonly kind: "drill-down" }
  /** The follow-up, drill question or retest card was answered, skipped or closed. */
  | { readonly kind: "step-finished" }
  /** The agent run for the step showed nothing (nothing to teach, dropped, failed, session ended). */
  | { readonly kind: "step-unavailable" }
  | { readonly kind: "cap-reached" };

export type RecoveryStep = "offer-choice" | "reveal-answer" | "agent-follow-up" | "agent-drill-question" | "agent-retest" | "done";

export interface RecoveryResult {
  readonly state: RecoveryState;
  readonly step: RecoveryStep;
}

export const INITIAL_RECOVERY: RecoveryState = Object.freeze({ phase: "none", followUps: 0, retests: 0 });

const isMiss = (grade: Grade) => (grade.kind === "right-wrong" && !grade.correct) || (grade.kind === "checklist" && grade.verdict === "not-yet");

export function nextRecoveryStep(state: RecoveryState, event: RecoveryEvent, config: Readonly<PiConfig> = CONFIG): RecoveryResult {
  const { maxFollowUps, maxRetests } = config.recovery;
  const ignore: RecoveryResult = { state, step: "done" };
  const reveal: RecoveryResult = { state: { ...state, phase: "done" }, step: "reveal-answer" };

  const drillFrom = (current: RecoveryState): RecoveryResult => {
    if (current.followUps < maxFollowUps) return { state: { ...current, phase: "drilling", followUps: current.followUps + 1 }, step: "agent-drill-question" };
    if (current.retests < maxRetests) return { state: { ...current, phase: "retesting", retests: current.retests + 1 }, step: "agent-retest" };
    return { state: { ...current, phase: "done" }, step: "reveal-answer" };
  };

  switch (state.phase) {
    case "none":
      if (event.kind !== "graded") return ignore;
      if (isMiss(event.grade)) return { state: { ...state, phase: "offered" }, step: "offer-choice" };
      if (event.grade.kind === "checklist" && event.grade.verdict === "partly") return { state: { ...state, phase: "follow-up" }, step: "agent-follow-up" };
      return { state: { ...state, phase: "done" }, step: "done" };
    case "offered":
      if (event.kind === "show-answer" || event.kind === "cap-reached") return reveal;
      if (event.kind === "drill-down") return drillFrom(state);
      return ignore;
    case "drilling":
      if (event.kind === "step-finished") return drillFrom(state);
      if (event.kind === "cap-reached" || event.kind === "step-unavailable") return reveal;
      return ignore;
    case "retesting":
      if (event.kind === "step-finished") return state.retests < maxRetests ? { state: { ...state, retests: state.retests + 1 }, step: "agent-retest" } : reveal;
      if (event.kind === "cap-reached" || event.kind === "step-unavailable") return reveal;
      return ignore;
    case "follow-up":
      if (event.kind === "step-finished" || event.kind === "step-unavailable") return { state: { ...state, phase: "done" }, step: "done" };
      if (event.kind === "cap-reached") return reveal;
      return ignore;
    case "done":
      return ignore;
  }
}
