import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../../shared/config";
import type { Grade } from "../../shared/schemas";
import { INITIAL_RECOVERY, nextRecoveryStep, type RecoveryEvent, type RecoveryState, type RecoveryStep } from "./recovery";

const WRONG: Grade = { kind: "right-wrong", correct: false, correctAnswer: "A", explanation: "why" };
const RIGHT: Grade = { kind: "right-wrong", correct: true, correctAnswer: "A", explanation: "why" };
const checklist = (verdict: "got-it" | "partly" | "not-yet"): Grade => ({ kind: "checklist", verdict, hit: [], missed: [] });

function run(events: readonly RecoveryEvent[], start: RecoveryState = INITIAL_RECOVERY): { state: RecoveryState; steps: RecoveryStep[] } {
  let state = start;
  const steps: RecoveryStep[] = [];
  for (const event of events) {
    const next = nextRecoveryStep(state, event);
    state = next.state;
    steps.push(next.step);
  }
  return { state, steps };
}

describe("nextRecoveryStep (FD rule 6, US-25, US-19)", () => {
  it("offers Show me the answer and Drill down after a wrong answer or not-yet", () => {
    expect(run([{ kind: "graded", grade: WRONG }]).steps).toEqual(["offer-choice"]);
    expect(run([{ kind: "graded", grade: checklist("not-yet") }]).steps).toEqual(["offer-choice"]);
  });

  it("is done at once after a right answer, got-it, a skip or a prediction", () => {
    for (const grade of [RIGHT, checklist("got-it"), { kind: "skipped", reason: "student" } as Grade, { kind: "prediction", outcome: "wrong" } as Grade]) {
      expect(run([{ kind: "graded", grade }])).toEqual({ state: expect.objectContaining({ phase: "done" }), steps: ["done"] });
    }
  });

  it("gives partly one follow-up, then is done", () => {
    expect(run([{ kind: "graded", grade: checklist("partly") }, { kind: "step-finished" }]).steps).toEqual(["agent-follow-up", "done"]);
  });

  it("reveals the answer when the student picks Show me the answer", () => {
    expect(run([{ kind: "graded", grade: WRONG }, { kind: "show-answer" }]).steps).toEqual(["offer-choice", "reveal-answer"]);
  });

  it("drills down with two follow-ups and one retest, then reveals the answer either way", () => {
    const { steps, state } = run([
      { kind: "graded", grade: WRONG },
      { kind: "drill-down" },
      { kind: "step-finished" },
      { kind: "step-finished" },
      { kind: "step-finished" },
    ]);
    expect(steps).toEqual(["offer-choice", "agent-drill-question", "agent-drill-question", "agent-retest", "reveal-answer"]);
    expect(state.phase).toBe("done");
  });

  it("reveals the answer and ends the drill when a cap is reached mid-way", () => {
    expect(run([{ kind: "graded", grade: WRONG }, { kind: "drill-down" }, { kind: "cap-reached" }]).steps).toEqual(["offer-choice", "agent-drill-question", "reveal-answer"]);
    expect(run([{ kind: "graded", grade: checklist("not-yet") }, { kind: "cap-reached" }]).steps).toEqual(["offer-choice", "reveal-answer"]);
  });

  it("reveals the answer when the agent can't make the next step", () => {
    expect(run([{ kind: "graded", grade: WRONG }, { kind: "drill-down" }, { kind: "step-unavailable" }]).steps).toEqual(["offer-choice", "agent-drill-question", "reveal-answer"]);
    expect(run([{ kind: "graded", grade: checklist("partly") }, { kind: "step-unavailable" }]).steps).toEqual(["agent-follow-up", "done"]);
  });

  it("follows the configured counts", () => {
    const config = { ...CONFIG, recovery: { maxFollowUps: 0, maxRetests: 1 } };
    let state = nextRecoveryStep(INITIAL_RECOVERY, { kind: "graded", grade: WRONG }, config).state;
    const drill = nextRecoveryStep(state, { kind: "drill-down" }, config);
    expect(drill.step).toBe("agent-retest");
    state = drill.state;
    expect(nextRecoveryStep(state, { kind: "step-finished" }, config).step).toBe("reveal-answer");
  });

  it("ignores events that don't fit the phase, and does nothing once done", () => {
    const offered = run([{ kind: "graded", grade: WRONG }]).state;
    expect(nextRecoveryStep(offered, { kind: "step-finished" })).toEqual({ state: offered, step: "done" });
    const done = run([{ kind: "graded", grade: WRONG }, { kind: "show-answer" }]).state;
    for (const event of [{ kind: "drill-down" }, { kind: "show-answer" }, { kind: "cap-reached" }, { kind: "graded", grade: WRONG }] as RecoveryEvent[]) {
      expect(nextRecoveryStep(done, event)).toEqual({ state: done, step: "done" });
    }
  });

  const arbEvent: fc.Arbitrary<RecoveryEvent> = fc.oneof(
    fc.constant({ kind: "show-answer" } as const),
    fc.constant({ kind: "drill-down" } as const),
    fc.constant({ kind: "step-finished" } as const),
    fc.constant({ kind: "step-unavailable" } as const),
    fc.constant({ kind: "cap-reached" } as const),
    fc.constantFrom<Grade>(WRONG, RIGHT, checklist("partly"), checklist("not-yet"), checklist("got-it")).map((grade) => ({ kind: "graded" as const, grade })),
  );
  const arbConfig = fc.record({ maxFollowUps: fc.nat({ max: 3 }), maxRetests: fc.nat({ max: 1 }) }).map((recovery) => ({ ...CONFIG, recovery }));

  it("property: a drill-down never asks more than the follow-ups plus one retest, and reveals at most once", () => {
    fc.assert(
      fc.property(fc.array(arbEvent, { maxLength: 30 }), arbConfig, (events, config) => {
        let state = INITIAL_RECOVERY;
        const steps: RecoveryStep[] = [];
        for (const event of events) {
          const next = nextRecoveryStep(state, event, config);
          state = next.state;
          steps.push(next.step);
        }
        expect(steps.filter((s) => s === "agent-drill-question").length).toBeLessThanOrEqual(config.recovery.maxFollowUps);
        expect(steps.filter((s) => s === "agent-retest").length).toBeLessThanOrEqual(config.recovery.maxRetests);
        expect(steps.filter((s) => s === "agent-follow-up").length).toBeLessThanOrEqual(1);
        expect(steps.filter((s) => s === "reveal-answer").length).toBeLessThanOrEqual(1);
        const revealAt = steps.indexOf("reveal-answer");
        if (revealAt !== -1) expect(steps.slice(revealAt + 1).every((s) => s === "done")).toBe(true);
      }),
    );
  });

  it("property: from any state, finishing each step ends in reveal-answer or done within the drill's length", () => {
    fc.assert(
      fc.property(fc.array(arbEvent, { maxLength: 30 }), arbConfig, (events, config) => {
        let state = INITIAL_RECOVERY;
        for (const event of events) state = nextRecoveryStep(state, event, config).state;
        // The student chose Drill down if the choice is still open; then every step finishes.
        if (state.phase === "offered") state = nextRecoveryStep(state, { kind: "drill-down" }, config).state;
        const bound = config.recovery.maxFollowUps + config.recovery.maxRetests + 1;
        let finished = false;
        for (let i = 0; i <= bound && !finished; i++) {
          if (state.phase === "done" || state.phase === "none") finished = true;
          else state = nextRecoveryStep(state, { kind: "step-finished" }, config).state;
        }
        expect(finished || state.phase === "done").toBe(true);
      }),
    );
  });
});
