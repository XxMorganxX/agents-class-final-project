import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../../shared/config";
import { questionKeyOf } from "../builder-bridge/answer-key";
import type { NextLessonHint, RecordSummaryForAgent } from "../learning-record/agent-summary";
import { lessonOrderProblem, type LessonCandidate } from "./lesson-order";

const summary = (hints: Record<string, NextLessonHint> = {}, asked: { concept: string; question: string; skipped?: boolean }[] = []): RecordSummaryForAgent => ({
  concepts: Object.entries(hints).map(([concept, nextLessonHint]) => ({ concept, label: "shaky", nextLessonHint })),
  alreadyAsked: asked.map((a) => ({ concept: a.concept, question: a.question, questionKey: questionKeyOf(a.question), skipped: a.skipped ?? false })),
});

const candidate = (overrides: Partial<LessonCandidate> = {}): LessonCandidate => ({
  type: "multiple-choice",
  concept: "broadcast",
  isExercise: true,
  question: "Who does broadcast skip?",
  predictionPhase: undefined,
  ...overrides,
});

const context = (overrides: Partial<Parameters<typeof lessonOrderProblem>[1]> = {}) => ({
  summary: summary({ broadcast: "practice" }),
  exercisesAllowed: true,
  triggerKind: "builder-activity" as const,
  ...overrides,
});

describe("lessonOrderProblem", () => {
  it("allows a practice exercise on a concept the student has already met", () => {
    expect(lessonOrderProblem(candidate(), context())).toBeUndefined();
  });

  it("refuses an exercise while exercises aren't allowed, but allows an explanation (FR-3.3)", () => {
    expect(lessonOrderProblem(candidate(), context({ exercisesAllowed: false }))).toBe(CONFIG.prompts.refuseExercise);
    expect(lessonOrderProblem(candidate({ type: "explanation", isExercise: false, question: undefined }), context({ exercisesAllowed: false }))).toBeUndefined();
  });

  it("lets a new concept's before prediction through while Claude works, when the turn allows it (D-88)", () => {
    const fresh = context({ summary: summary(), exercisesAllowed: false, liveBeforePrediction: true });
    expect(lessonOrderProblem(candidate({ type: "prediction", predictionPhase: "before" }), fresh)).toBeUndefined();
    expect(lessonOrderProblem(candidate(), fresh)).toBe(CONFIG.prompts.refuseExercise);
    expect(lessonOrderProblem(candidate({ type: "prediction", predictionPhase: "before" }), { ...fresh, liveBeforePrediction: false })).toBe(CONFIG.prompts.refuseExercise);
  });

  it("makes the first card on a new concept a before prediction, shown before any explanation (US-12, FR-5.1)", () => {
    const fresh = context({ summary: summary() });
    expect(lessonOrderProblem(candidate({ type: "prediction", predictionPhase: "before" }), fresh)).toBeUndefined();
    expect(lessonOrderProblem(candidate(), fresh)).toMatch(/new this session/);
    expect(lessonOrderProblem(candidate({ type: "explanation", isExercise: false, question: undefined }), fresh)).toMatch(/new this session/);
  });

  it("explains first after a miss (US-12, FR-3.2)", () => {
    const missed = context({ summary: summary({ broadcast: "explain-first" }) });
    expect(lessonOrderProblem(candidate(), missed)).toMatch(/explain it first/);
    expect(lessonOrderProblem(candidate({ type: "system-design-graph", isExercise: false, question: undefined }), missed)).toBeUndefined();
  });

  it("keeps before predictions for new concepts and after predictions for the end of the session (FR-5)", () => {
    expect(lessonOrderProblem(candidate({ type: "prediction", predictionPhase: "before" }), context())).toMatch(/only for a concept that is new/);
    expect(lessonOrderProblem(candidate({ type: "prediction", predictionPhase: "after" }), context())).toBe(CONFIG.prompts.refuseAfterPhase);
    expect(lessonOrderProblem(candidate({ type: "prediction", predictionPhase: "after" }), context({ triggerKind: "end-session" }))).toBeUndefined();
  });

  it("asks only after predictions when the session ends", () => {
    expect(lessonOrderProblem(candidate(), context({ triggerKind: "end-session" }))).toBe(CONFIG.prompts.refuseAfterPhase);
  });

  it("never asks a question again that was asked or skipped this session, however it is re-typed (US-22)", () => {
    const asked = context({ summary: summary({ broadcast: "practice" }, [{ concept: "broadcast", question: "Who does broadcast skip?", skipped: true }]) });
    expect(lessonOrderProblem(candidate({ question: "  who does BROADCAST skip? " }), asked)).toBe(CONFIG.prompts.refuseRepeat);
    expect(lessonOrderProblem(candidate({ question: "Who receives a broadcast?" }), asked)).toBeUndefined();
  });

  describe("repeated explanations (RUN-5)", () => {
    const display = (type: string) => candidate({ type, isExercise: false, question: undefined });
    const shown = (nextLessonHint: NextLessonHint, ...explainedWith: string[]) =>
      context({ summary: { concepts: [{ concept: "broadcast", label: "shaky", nextLessonHint, explainedWith }], alreadyAsked: [] } });

    it("refuses a display-only type already shown on the concept since the last answer, and says what to do instead", () => {
      const problem = lessonOrderProblem(display("explanation"), shown("practice", "explanation"));
      expect(problem).toMatch(/already/);
      expect(problem).toContain("broadcast");
      expect(lessonOrderProblem(display("system-design-graph"), shown("practice", "explanation"))).toBeUndefined();
      expect(lessonOrderProblem({ ...display("explanation"), concept: "heartbeat" }, context({ summary: summary({ heartbeat: "practice", broadcast: "practice" }) }))).toBeUndefined();
    });

    it("property: no state refuses everything: after a miss any explanation passes, otherwise an exercise does", () => {
      const types = ["explanation", "system-design-graph", "data-graphic"];
      fc.assert(
        fc.property(fc.subarray(types), fc.constantFrom<NextLessonHint>("explain-first", "practice"), (explainedWith, hint) => {
          const ctx = shown(hint, ...explainedWith);
          if (hint === "explain-first") for (const type of types) expect(lessonOrderProblem(display(type), ctx)).toBeUndefined();
          else expect(lessonOrderProblem(candidate({ question: "Something new?" }), ctx)).toBeUndefined();
        }),
      );
    });
  });

  it("property: on a new concept, only a before prediction passes", () => {
    const types = ["explanation", "multiple-choice", "written-response", "quick-time", "system-design-graph", "data-graphic", "prediction"];
    fc.assert(
      fc.property(fc.constantFrom(...types), fc.constantFrom<"before" | "after" | undefined>("before", "after", undefined), fc.boolean(), (type, phase, exercisesAllowed) => {
        const problem = lessonOrderProblem(
          candidate({ type, isExercise: !["explanation", "system-design-graph", "data-graphic"].includes(type), predictionPhase: type === "prediction" ? phase : undefined }),
          context({ summary: summary(), exercisesAllowed }),
        );
        const isBefore = type === "prediction" && phase === "before";
        expect(problem === undefined).toBe(isBefore && exercisesAllowed);
      }),
    );
  });
});

describe("lessonOrderProblem during a recovery (U3 verification, FR-4.3)", () => {
  const afterMiss = summary({ broadcast: "explain-first" });

  it("lets a drill-down or retest ask on the concept it is recovering, right after the miss", () => {
    expect(lessonOrderProblem(candidate(), context({ summary: afterMiss, triggerKind: "student-response", followUpConcept: "broadcast" }))).toBeUndefined();
  });

  it("still explains first when a student-response run turns to a different missed concept", () => {
    const missedBoth = summary({ broadcast: "explain-first", "connection-registry": "explain-first" });
    const other = candidate({ concept: "connection-registry" });
    expect(lessonOrderProblem(other, context({ summary: missedBoth, triggerKind: "student-response", followUpConcept: "broadcast" }))).toContain("connection-registry");
  });

  it("still refuses a repeat during a drill-down", () => {
    const asked = summary({ broadcast: "explain-first" }, [{ concept: "broadcast", question: "Who does broadcast skip?" }]);
    expect(lessonOrderProblem(candidate(), context({ summary: asked, triggerKind: "student-response", followUpConcept: "broadcast" }))).toBe(CONFIG.prompts.refuseRepeat);
  });
});
