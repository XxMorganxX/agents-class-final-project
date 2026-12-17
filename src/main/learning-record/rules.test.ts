import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../../shared/config";
import { check, type Grade } from "../../shared/schemas";
import { SessionSummary } from "../../components/session-summary/schema";
import type { BudgetSnapshot } from "../budget/budget-ledger";
import { questionKeyOf } from "../builder-bridge/answer-key";
import type { LearningEvent } from "./learning-record";
import {
  buildSummary,
  conceptsCovered,
  masteryLabel,
  nextLessonHint,
  predictionPairs,
  sessionMetrics,
  summarizeForAgent,
  wasAskedOrSkipped,
} from "./rules";

const AT = "2026-11-29T12:00:00.000Z";
const ZERO_BUDGET: BudgetSnapshot = { used: { haikuUsd: 0, builderCalls: 0, videos: 0 }, limits: { haikuUsd: 0.25, builderCalls: 15, videos: 3 }, reached: [] };

const RIGHT: Grade = { kind: "right-wrong", correct: true, correctAnswer: "A", explanation: "because" };
const WRONG: Grade = { kind: "right-wrong", correct: false, correctAnswer: "A", explanation: "because" };
const checklist = (verdict: "got-it" | "partly" | "not-yet"): Grade => ({ kind: "checklist", verdict, hit: [], missed: [] });
const prediction = (outcome: "right" | "wrong" | "no-result"): Grade => ({ kind: "prediction", outcome });

const asked = (cardId: string, concept: string, type: string, extra: { phase?: "before" | "after"; question?: string } = {}): LearningEvent => {
  const question = extra.question ?? `question of ${cardId}`;
  return { kind: "question-asked", cardId, concept, type, question, questionKey: questionKeyOf(question), ...(extra.phase ? { phase: extra.phase } : {}), at: AT };
};
const graded = (cardId: string, grade: Grade): LearningEvent => ({ kind: "graded", cardId, grade, at: AT });
const answered = (cardId: string): LearningEvent => ({ kind: "answered", cardId, at: AT });
const skipped = (cardId: string, reason: "student" | "timeout" = "student"): LearningEvent => ({ kind: "skipped", cardId, reason, at: AT });
const disputed = (cardId: string): LearningEvent => ({ kind: "disputed", cardId, at: AT });
const explained = (cardId: string, concept: string, type = "explanation"): LearningEvent => ({ kind: "explained", cardId, concept, type, at: AT });
const closed = (cardId: string, openMs: number): LearningEvent => ({ kind: "card-closed", cardId, openMs, at: AT });
const turnEnded: LearningEvent = { kind: "turn-ended", at: AT };

/** An exercise card asked and graded in one go. */
const exercise = (cardId: string, concept: string, type: string, grade: Grade): LearningEvent[] => [asked(cardId, concept, type), answered(cardId), graded(cardId, grade)];

const C = "broadcast";
const D = "heartbeat";

describe("masteryLabel (FD rule 1, US-30)", () => {
  it("is not-yet-shown when nothing on the concept was graded", () => {
    expect(masteryLabel([], C)).toBe("not-yet-shown");
    expect(masteryLabel([explained("e1", C), asked("q1", C, "multiple-choice"), skipped("q1")], C)).toBe("not-yet-shown");
  });

  it("is shaky after a single right answer: solid needs two exercise types", () => {
    expect(masteryLabel(exercise("q1", C, "multiple-choice", RIGHT), C)).toBe("shaky");
    expect(masteryLabel([...exercise("q1", C, "multiple-choice", RIGHT), ...exercise("q2", C, "multiple-choice", RIGHT)], C)).toBe("shaky");
  });

  it("is solid with right answers in two exercise types and a right latest grade", () => {
    const events = [...exercise("q1", C, "multiple-choice", RIGHT), ...exercise("q2", C, "written-response", checklist("got-it"))];
    expect(masteryLabel(events, C)).toBe("solid");
  });

  it("falls back to shaky when the latest grade is a miss", () => {
    const events = [...exercise("q1", C, "multiple-choice", RIGHT), ...exercise("q2", C, "quick-time", RIGHT), ...exercise("q3", C, "multiple-choice", WRONG)];
    expect(masteryLabel(events, C)).toBe("shaky");
  });

  it("doesn't count partly as correct", () => {
    const events = [...exercise("q1", C, "multiple-choice", RIGHT), ...exercise("q2", C, "written-response", checklist("partly"))];
    expect(masteryLabel(events, C)).toBe("shaky");
  });

  it("ignores predictions, disputed grades and other concepts", () => {
    const events = [
      asked("p1", C, "prediction", { phase: "before" }),
      graded("p1", prediction("right")),
      ...exercise("q1", C, "multiple-choice", RIGHT),
      ...exercise("q2", C, "quick-time", RIGHT),
      disputed("q2"),
      ...exercise("q3", D, "written-response", checklist("got-it")),
    ];
    expect(masteryLabel(events, C)).toBe("shaky");
    expect(masteryLabel(events, D)).toBe("shaky");
  });

  it("follows the configured number of exercise types", () => {
    const config = { ...CONFIG, mastery: { solidMinTypes: 1 } };
    expect(masteryLabel(exercise("q1", C, "multiple-choice", RIGHT), C, config)).toBe("solid");
  });
});

describe("nextLessonHint (FD rule 2, US-12)", () => {
  it("is diagnose-first for a concept with no question yet, even if it was explained", () => {
    expect(nextLessonHint([], C)).toBe("diagnose-first");
    expect(nextLessonHint([explained("e1", C)], C)).toBe("diagnose-first");
  });

  it("is explain-first after a miss with no explanation since", () => {
    expect(nextLessonHint(exercise("q1", C, "multiple-choice", WRONG), C)).toBe("explain-first");
    expect(nextLessonHint(exercise("q1", C, "written-response", checklist("not-yet")), C)).toBe("explain-first");
  });

  it("is practice once the miss has been explained, after a right answer, or after partly", () => {
    expect(nextLessonHint([...exercise("q1", C, "multiple-choice", WRONG), explained("e1", C)], C)).toBe("practice");
    expect(nextLessonHint(exercise("q1", C, "multiple-choice", RIGHT), C)).toBe("practice");
    expect(nextLessonHint(exercise("q1", C, "written-response", checklist("partly")), C)).toBe("practice");
  });

  it("is practice after only a skip or a before prediction (the concept was asked about)", () => {
    expect(nextLessonHint([asked("p1", C, "prediction", { phase: "before" }), skipped("p1")], C)).toBe("practice");
  });

  it("doesn't let a disputed miss ask for an explanation", () => {
    expect(nextLessonHint([...exercise("q1", C, "multiple-choice", WRONG), disputed("q1")], C)).toBe("practice");
  });
});

describe("wasAskedOrSkipped (FD rule 2, US-22)", () => {
  it("matches the normalised question text of an asked or skipped card", () => {
    const events = [asked("q1", C, "multiple-choice", { question: "What does  broadcast send?" }), skipped("q1")];
    expect(wasAskedOrSkipped(events, questionKeyOf("what does broadcast send?"))).toBe(true);
    expect(wasAskedOrSkipped(events, questionKeyOf("Something else?"))).toBe(false);
  });
});

describe("conceptsCovered", () => {
  it("lists concepts asked or explained, once each, in first-seen order", () => {
    expect(conceptsCovered([explained("e1", D), ...exercise("q1", C, "multiple-choice", RIGHT), explained("e2", D)])).toEqual([D, C]);
  });
});

describe("predictionPairs (US-21, US-29)", () => {
  it("pairs before and after for each covered concept", () => {
    const events = [
      asked("p1", C, "prediction", { phase: "before" }),
      { kind: "prediction-made", cardId: "p1", concept: C, phase: "before", at: AT } as LearningEvent,
      graded("p1", prediction("wrong")),
      explained("e1", C),
      asked("p2", C, "prediction", { phase: "after" }),
      graded("p2", prediction("right")),
    ];
    expect(predictionPairs(events)).toEqual([{ concept: C, before: "wrong", after: "right" }]);
  });

  it("says no-result for a prediction without an actual result, skipped for a skip, not-asked when none was shown", () => {
    const events = [asked("p1", C, "prediction", { phase: "before" }), answered("p1"), asked("p2", C, "prediction", { phase: "after" }), skipped("p2"), explained("e1", D)];
    expect(predictionPairs(events)).toEqual([
      { concept: C, before: "no-result", after: "skipped" },
      { concept: D, before: "not-asked", after: "not-asked" },
    ]);
  });

  it("doesn't count a disputed prediction grade as right or wrong", () => {
    const events = [asked("p1", C, "prediction", { phase: "before" }), graded("p1", prediction("right")), disputed("p1")];
    expect(predictionPairs(events)[0]?.before).toBe("no-result");
  });
});

describe("sessionMetrics (FD rule 10, US-31)", () => {
  it("is all zeros for an empty session", () => {
    expect(sessionMetrics([], ZERO_BUDGET)).toEqual({
      prediction: { beforeRight: 0, afterRight: 0, pairs: 0 },
      comprehension: { teachBacks: 0, gotItOrPartly: 0 },
      interruption: { medianOpenMs: 0, skipped: 0, cardsPerTurn: 0 },
      efficiency: { haikuUsd: 0, builderCalls: 0, videos: 0, predictionGain: 0 },
    });
  });

  it("computes the four metrics from the record and the budget", () => {
    const events = [
      asked("p1", C, "prediction", { phase: "before" }),
      graded("p1", prediction("wrong")),
      asked("p2", C, "prediction", { phase: "after" }),
      graded("p2", prediction("right")),
      asked("p3", D, "prediction", { phase: "before" }),
      graded("p3", prediction("right")),
      ...exercise("w1", C, "written-response", checklist("got-it")),
      ...exercise("w2", C, "written-response", checklist("partly")),
      ...exercise("w3", D, "written-response", checklist("not-yet")),
      asked("q1", D, "quick-time"),
      skipped("q1", "timeout"),
      closed("w1", 1_000),
      closed("w2", 5_000),
      closed("w3", 9_000),
      turnEnded,
      turnEnded,
    ];
    const budget: BudgetSnapshot = { ...ZERO_BUDGET, used: { haikuUsd: 0.12, builderCalls: 4, videos: 0 } };
    expect(sessionMetrics(events, budget)).toEqual({
      prediction: { beforeRight: 0, afterRight: 1, pairs: 1 },
      comprehension: { teachBacks: 3, gotItOrPartly: 2 },
      interruption: { medianOpenMs: 5_000, skipped: 1, cardsPerTurn: 7 / 2 },
      efficiency: { haikuUsd: 0.12, builderCalls: 4, videos: 0, predictionGain: 1 },
    });
  });

  it("takes the median of an even number of open times as the mean of the middle two", () => {
    const events = [closed("a", 1_000), closed("b", 3_000), closed("c", 100), closed("d", 9_000)];
    expect(sessionMetrics(events, ZERO_BUDGET).interruption.medianOpenMs).toBe(2_000);
  });

  it("counts cards per turn over at least one turn", () => {
    expect(sessionMetrics([explained("e1", C), explained("e2", C)], ZERO_BUDGET).interruption.cardsPerTurn).toBe(2);
  });
});

describe("buildSummary (US-31, US-26)", () => {
  it("lists concepts with labels and before-and-after, the still-weak ones, the disputes and the cards answered", () => {
    const events = [
      ...exercise("q1", C, "multiple-choice", RIGHT),
      ...exercise("q2", C, "written-response", checklist("got-it")),
      ...exercise("q3", D, "multiple-choice", WRONG),
      disputed("q3"),
      asked("q4", D, "quick-time"),
      skipped("q4"),
    ];
    const summary = buildSummary(events, ZERO_BUDGET, { startedAt: "2026-11-29T12:00:00.000Z", endedAt: "2026-11-29T12:38:00.000Z" });
    expect(summary.concepts).toEqual([
      { concept: C, label: "solid", before: "not-asked", after: "not-asked" },
      { concept: D, label: "not-yet-shown", before: "not-asked", after: "not-asked" },
    ]);
    expect(summary.stillWeak).toEqual([D]);
    expect(summary.disputes).toEqual([{ cardId: "q3", concept: D, type: "multiple-choice" }]);
    expect(summary.cardsAnswered).toBe(3);
    expect(summary.durationMs).toBe(38 * 60_000);
  });

  it("gives a zero summary with no concepts and no errors", () => {
    const summary = buildSummary([], ZERO_BUDGET);
    expect(summary).toMatchObject({ concepts: [], stillWeak: [], disputes: [], cardsAnswered: 0, durationMs: 0 });
    expect(summary.metrics.prediction).toEqual({ beforeRight: 0, afterRight: 0, pairs: 0 });
    expect(summary.modelName).toBe("Haiku");
    expect(buildSummary([], ZERO_BUDGET, undefined, CONFIG, "Model").modelName).toBe("Model");
  });
});

describe("summarizeForAgent (FR-0.5)", () => {
  it("gives each touched concept its label and hint, and every question asked with its skip", () => {
    const events = [...exercise("q1", C, "multiple-choice", WRONG), asked("q2", D, "quick-time", { question: "Ping how often?" }), skipped("q2")];
    expect(summarizeForAgent(events)).toEqual({
      concepts: [
        { concept: C, label: "shaky", nextLessonHint: "explain-first" },
        { concept: D, label: "not-yet-shown", nextLessonHint: "practice" },
      ],
      alreadyAsked: [
        { concept: C, questionKey: questionKeyOf("question of q1"), question: "question of q1", skipped: false },
        { concept: D, questionKey: questionKeyOf("Ping how often?"), question: "Ping how often?", skipped: true },
      ],
    });
  });
});

// -------------------------------------------------------------------------------------------------
// Property tests (NFR-8.3)
// -------------------------------------------------------------------------------------------------

const CONCEPTS = [C, D, "event-loop"] as const;
const EXERCISE_TYPES = ["multiple-choice", "quick-time", "written-response"] as const;

type Outcome = "right" | "wrong" | "got-it" | "partly" | "not-yet" | "skip" | "timeout" | "unanswered";
interface CardSpec {
  readonly concept: string;
  readonly type: string;
  readonly phase?: "before" | "after";
  readonly outcome: Outcome | "prediction-right" | "prediction-wrong" | "prediction-none";
  readonly disputed: boolean;
  readonly openMs?: number;
  readonly explainedAfter: boolean;
  readonly turnEndsAfter: boolean;
}

const arbExerciseCard: fc.Arbitrary<CardSpec> = fc.record(
  {
    concept: fc.constantFrom(...CONCEPTS),
    type: fc.constantFrom(...EXERCISE_TYPES),
    outcome: fc.constantFrom<Outcome>("right", "wrong", "got-it", "partly", "not-yet", "skip", "timeout", "unanswered"),
    disputed: fc.boolean(),
    openMs: fc.option(fc.oneof(fc.nat({ max: 600_000 }), fc.constantFrom(-5, Number.NaN, Number.POSITIVE_INFINITY)), { nil: undefined }),
    explainedAfter: fc.boolean(),
    turnEndsAfter: fc.boolean(),
  },
  { requiredKeys: ["concept", "type", "outcome", "disputed", "explainedAfter", "turnEndsAfter"] },
);

const arbPredictionCard: fc.Arbitrary<CardSpec> = fc.record({
  concept: fc.constantFrom(...CONCEPTS),
  type: fc.constant("prediction"),
  phase: fc.constantFrom("before" as const, "after" as const),
  outcome: fc.constantFrom("prediction-right" as const, "prediction-wrong" as const, "prediction-none" as const, "skip" as const, "unanswered" as const),
  disputed: fc.boolean(),
  explainedAfter: fc.boolean(),
  turnEndsAfter: fc.boolean(),
});

const arbSession = fc.array(fc.oneof(arbExerciseCard, arbPredictionCard), { maxLength: 25 });

function gradeOf(spec: CardSpec): Grade | undefined {
  switch (spec.outcome) {
    case "right":
    case "wrong":
      return spec.type === "written-response" ? checklist(spec.outcome === "right" ? "got-it" : "not-yet") : spec.outcome === "right" ? RIGHT : WRONG;
    case "got-it":
    case "partly":
    case "not-yet":
      return spec.type === "written-response" ? checklist(spec.outcome) : spec.outcome === "got-it" ? RIGHT : WRONG;
    case "prediction-right":
      return prediction("right");
    case "prediction-wrong":
      return prediction("wrong");
    default:
      return undefined;
  }
}

function eventsOf(cards: readonly CardSpec[]): LearningEvent[] {
  const events: LearningEvent[] = [];
  cards.forEach((spec, index) => {
    const id = `card-${index}`;
    events.push(asked(id, spec.concept, spec.type, spec.phase ? { phase: spec.phase } : {}));
    if (spec.outcome === "skip" || spec.outcome === "timeout") events.push(skipped(id, spec.outcome === "skip" ? "student" : "timeout"));
    else if (spec.outcome !== "unanswered") {
      events.push(answered(id));
      if (spec.phase) events.push({ kind: "prediction-made", cardId: id, concept: spec.concept, phase: spec.phase, at: AT });
      const grade = gradeOf(spec);
      if (grade) events.push(graded(id, grade));
      if (grade && spec.disputed) events.push(disputed(id));
    }
    if (spec.openMs !== undefined) events.push(closed(id, spec.openMs));
    if (spec.explainedAfter) events.push(explained(`explain-${index}`, spec.concept));
    if (spec.turnEndsAfter) events.push(turnEnded);
  });
  return events;
}

const isCounted = (spec: CardSpec) => !spec.disputed && spec.type !== "prediction" && ["right", "wrong", "got-it", "partly", "not-yet"].includes(spec.outcome);
const isCorrectSpec = (spec: CardSpec) => isCounted(spec) && (spec.outcome === "right" || spec.outcome === "got-it");

describe("learning record rules: properties", () => {
  it("a skip never changes a label or a hint, wherever it is inserted", () => {
    fc.assert(
      fc.property(arbSession, fc.array(fc.tuple(fc.nat(), fc.constantFrom("student" as const, "timeout" as const), fc.nat({ max: 30 }))), (cards, skips) => {
        const events = eventsOf(cards);
        const withSkips = [...events];
        for (const [position, reason, card] of skips) withSkips.splice(position % (withSkips.length + 1), 0, skipped(`card-${card}`, reason));
        for (const concept of CONCEPTS) {
          // A skip on a card that has a grade can't happen in a session, but the rules must ignore it anyway.
          expect(masteryLabel(withSkips, concept)).toBe(masteryLabel(events, concept));
          expect(nextLessonHint(withSkips, concept)).toBe(nextLessonHint(events, concept));
        }
      }),
    );
  });

  it("solid is impossible with fewer than two exercise types answered correctly", () => {
    fc.assert(
      fc.property(arbSession, (cards) => {
        const events = eventsOf(cards);
        for (const concept of CONCEPTS) {
          const correctTypes = new Set(cards.filter((c) => c.concept === concept && isCorrectSpec(c)).map((c) => c.type));
          if (correctTypes.size < CONFIG.mastery.solidMinTypes) expect(masteryLabel(events, concept)).not.toBe("solid");
        }
      }),
    );
  });

  it("not-yet-shown exactly when the concept has no counted grade, in any order", () => {
    fc.assert(
      fc.property(arbSession, fc.nat(), (cards, seed) => {
        const events = eventsOf(cards);
        const shuffled = shuffle(events, seed);
        for (const concept of CONCEPTS) {
          const counted = cards.some((c) => c.concept === concept && isCounted(c));
          expect(masteryLabel(events, concept) === "not-yet-shown").toBe(!counted);
          expect(masteryLabel(shuffled, concept) === "not-yet-shown").toBe(!counted);
        }
      }),
    );
  });

  it("is order-independent when every counted grade on the concept is correct", () => {
    fc.assert(
      fc.property(arbSession, fc.nat(), (cards, seed) => {
        const events = eventsOf(cards);
        for (const concept of CONCEPTS) {
          const counted = cards.filter((c) => c.concept === concept && isCounted(c));
          if (!counted.every(isCorrectSpec)) continue;
          expect(masteryLabel(shuffle(events, seed), concept)).toBe(masteryLabel(events, concept));
        }
      }),
    );
  });

  it("a disputed card never affects the label: removing it gives the same label", () => {
    fc.assert(
      fc.property(arbSession, (cards) => {
        const kept = cards.map((c) => (c.disputed ? { ...c, outcome: "unanswered" as const } : c));
        for (const concept of CONCEPTS) expect(masteryLabel(eventsOf(cards), concept)).toBe(masteryLabel(eventsOf(kept), concept));
      }),
    );
  });

  it("nextLessonHint is diagnose-first exactly when no question on the concept was asked, and an explanation at the end clears explain-first", () => {
    fc.assert(
      fc.property(arbSession, (cards) => {
        const events = eventsOf(cards);
        for (const concept of CONCEPTS) {
          const hint = nextLessonHint(events, concept);
          expect(hint === "diagnose-first").toBe(!cards.some((c) => c.concept === concept));
          if (hint === "explain-first") expect(nextLessonHint([...events, explained("late", concept)], concept)).toBe("practice");
        }
      }),
    );
  });

  it("predictionPairs: one pair per covered concept; right or wrong only from an undisputed prediction grade", () => {
    fc.assert(
      fc.property(arbSession, (cards) => {
        const events = eventsOf(cards);
        const pairs = predictionPairs(events);
        expect(pairs.map((p) => p.concept)).toEqual(conceptsCovered(events));
        for (const pair of pairs) {
          for (const phase of ["before", "after"] as const) {
            const shown = cards.filter((c) => c.concept === pair.concept && c.phase === phase);
            const last = shown.at(-1);
            if (last === undefined) expect(pair[phase]).toBe("not-asked");
            else if (last.outcome === "skip") expect(pair[phase]).toBe("skipped");
            else if (!last.disputed && last.outcome === "prediction-right") expect(pair[phase]).toBe("right");
            else if (!last.disputed && last.outcome === "prediction-wrong") expect(pair[phase]).toBe("wrong");
            else expect(pair[phase]).toBe("no-result");
          }
        }
      }),
    );
  });

  it("sessionMetrics never gives NaN or Infinity, keeps counts within their totals and the gain within [-1, 1]", () => {
    const arbBudget = fc.record({
      haikuUsd: fc.double({ min: 0, max: 1, noNaN: true }),
      builderCalls: fc.nat({ max: 20 }),
      videos: fc.nat({ max: 3 }),
    });
    fc.assert(
      fc.property(arbSession, arbBudget, (cards, used) => {
        const metrics = sessionMetrics(eventsOf(cards), { ...ZERO_BUDGET, used });
        const numbers = [
          ...Object.values(metrics.prediction),
          ...Object.values(metrics.comprehension),
          ...Object.values(metrics.interruption),
          ...Object.values(metrics.efficiency),
        ];
        for (const value of numbers) expect(Number.isFinite(value)).toBe(true);
        expect(metrics.interruption.medianOpenMs).toBeGreaterThanOrEqual(0);
        expect(metrics.comprehension.gotItOrPartly).toBeLessThanOrEqual(metrics.comprehension.teachBacks);
        expect(metrics.prediction.beforeRight).toBeLessThanOrEqual(metrics.prediction.pairs);
        expect(metrics.prediction.afterRight).toBeLessThanOrEqual(metrics.prediction.pairs);
        expect(Math.abs(metrics.efficiency.predictionGain)).toBeLessThanOrEqual(1);
        if (metrics.prediction.pairs === 0) expect(metrics.efficiency.predictionGain).toBe(0);
      }),
    );
  });

  it("buildSummary always fits the session-summary schema's limits", () => {
    fc.assert(
      fc.property(arbSession, (cards) => {
        const summary = buildSummary(eventsOf(cards), ZERO_BUDGET);
        expect(check(SessionSummary, summary)).toMatchObject({ ok: true });
        expect(summary.concepts.map((c) => c.concept)).toEqual(conceptsCovered(eventsOf(cards)));
        for (const weak of summary.stillWeak) expect(summary.concepts.find((c) => c.concept === weak)?.label).not.toBe("solid");
        expect(summary.disputes.length).toBe(cards.filter((c) => c.disputed && gradeOf(c) !== undefined).length);
      }),
    );
  });
});

/** Deterministic Fisher-Yates from a seed (fast-check supplies the seed, so failures replay). */
function shuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed >>> 0 || 1;
  for (let i = out.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

describe("explainedWith: display-only types shown since the student last answered on the concept (RUN-5)", () => {
  const question = (cardId: string, concept: string): LearningEvent => ({ kind: "question-asked", cardId, concept, type: "multiple-choice", question: cardId, questionKey: cardId, at: AT });
  const answered = (cardId: string): LearningEvent => ({ kind: "answered", cardId, at: AT });
  const of = (events: LearningEvent[], concept = "broadcast") => summarizeForAgent(events).concepts.find((c) => c.concept === concept)?.explainedWith ?? [];

  it("lists each type once, per concept", () => {
    const events = [question("q", "broadcast"), explained("a", "broadcast"), explained("b", "broadcast"), explained("c", "broadcast", "data-graphic"), explained("d", "heartbeat", "system-design-graph")];
    expect(of(events)).toEqual(["explanation", "data-graphic"]);
    expect(of(events, "heartbeat")).toEqual(["system-design-graph"]);
  });

  it("starts again after an answer on that concept, not after a skip or an answer on another", () => {
    const shown = [question("q", "broadcast"), question("other", "heartbeat"), explained("a", "broadcast")];
    expect(of([...shown, answered("q")])).toEqual([]);
    expect(of([...shown, answered("other")])).toEqual(["explanation"]);
    expect(of([...shown, { kind: "skipped", cardId: "q", reason: "student", at: AT }])).toEqual(["explanation"]);
  });
});
