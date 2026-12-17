/**
 * C15 Learning Record rules (component-methods.md; FD rules 1, 2 and 10). All pure: no I/O, no
 * clock, no randomness. They are the property-test targets for US-30 and US-31.
 *
 * What counts:
 * - A card is the `question-asked` (exercise) or `explained` (display-only) event that showed it.
 * - A **counted grade** is a `graded` right/wrong or checklist grade on an exercise that wasn't
 *   disputed. Skips, timeouts and predictions are never counted (predictions feed before-and-after).
 * - **Correct** is right/wrong `correct` or checklist `got-it`; "partly" is not correct.
 * - A **miss** is right/wrong wrong or checklist `not-yet`.
 *
 * A disputed grade is listed in the summary and left out of every label, hint and metric (US-26:
 * shown, never counted silently).
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import type { ComponentType, ConceptId, Grade, Iso, MasteryLabel } from "../../shared/schemas";
import type { PairResult, PredictionPair, SessionMetrics, SessionSummary } from "../../components/session-summary/schema";
import type { BudgetSnapshot } from "../budget/budget-ledger";
import type { NextLessonHint, RecordSummaryForAgent } from "./agent-summary";
import type { LearningEvent, PredictionPhase } from "./learning-record";

export type { PairResult, PredictionPair, SessionMetrics, SessionSummary } from "../../components/session-summary/schema";

type Asked = Extract<LearningEvent, { kind: "question-asked" }>;
type CountedGrade = Extract<Grade, { kind: "right-wrong" | "checklist" }>;

interface Index {
  /** Exercise cards by id, from their question-asked event. */
  readonly asked: ReadonlyMap<string, Asked>;
  readonly disputed: ReadonlySet<string>;
  readonly skipped: ReadonlySet<string>;
  /** The first grade of each card (only the first response is graded, US-18). */
  readonly grades: ReadonlyMap<string, { readonly grade: Grade; readonly position: number }>;
}

function indexOf(events: readonly LearningEvent[]): Index {
  const asked = new Map<string, Asked>();
  const disputed = new Set<string>();
  const skipped = new Set<string>();
  const grades = new Map<string, { grade: Grade; position: number }>();
  events.forEach((event, position) => {
    if (event.kind === "question-asked" && !asked.has(event.cardId)) asked.set(event.cardId, event);
    else if (event.kind === "disputed") disputed.add(event.cardId);
    else if (event.kind === "skipped") skipped.add(event.cardId);
    else if (event.kind === "graded" && !grades.has(event.cardId)) grades.set(event.cardId, { grade: event.grade, position });
  });
  return { asked, disputed, skipped, grades };
}

function isCountable(grade: Grade): grade is CountedGrade {
  return grade.kind === "right-wrong" || grade.kind === "checklist";
}

function isCorrect(grade: CountedGrade): boolean {
  return grade.kind === "right-wrong" ? grade.correct : grade.verdict === "got-it";
}

function isMiss(grade: CountedGrade): boolean {
  return grade.kind === "right-wrong" ? !grade.correct : grade.verdict === "not-yet";
}

/** Counted grades on one concept, in record order. */
function countedGrades(index: Index, concept: ConceptId): { readonly type: ComponentType; readonly grade: CountedGrade; readonly position: number }[] {
  const out: { type: ComponentType; grade: CountedGrade; position: number }[] = [];
  for (const [cardId, { grade, position }] of index.grades) {
    const card = index.asked.get(cardId);
    if (card === undefined || card.concept !== concept || index.disputed.has(cardId) || !isCountable(grade)) continue;
    out.push({ type: card.type, grade, position });
  }
  return out.sort((a, b) => a.position - b.position);
}

/**
 * FD rule 1. not-yet-shown: no counted grade. solid: correct answers in at least
 * `mastery.solidMinTypes` distinct exercise types, and the latest counted grade is correct.
 * shaky: anything else.
 */
export function masteryLabel(events: readonly LearningEvent[], concept: ConceptId, config: Readonly<PiConfig> = CONFIG): MasteryLabel {
  const counted = countedGrades(indexOf(events), concept);
  const latest = counted.at(-1);
  if (latest === undefined) return "not-yet-shown";
  const correctTypes = new Set(counted.filter((entry) => isCorrect(entry.grade)).map((entry) => entry.type));
  return correctTypes.size >= config.mastery.solidMinTypes && isCorrect(latest.grade) ? "solid" : "shaky";
}

/**
 * FD rule 2 (FR-3.2). diagnose-first: no question asked on the concept yet. explain-first: the latest
 * counted grade is a miss and no explanation of the concept came after it. practice: anything else.
 */
export function nextLessonHint(events: readonly LearningEvent[], concept: ConceptId): NextLessonHint {
  const index = indexOf(events);
  if (![...index.asked.values()].some((card) => card.concept === concept)) return "diagnose-first";
  const latest = countedGrades(index, concept).at(-1);
  if (latest === undefined || !isMiss(latest.grade)) return "practice";
  const explainedSince = events.some((event, position) => position > latest.position && event.kind === "explained" && event.concept === concept);
  return explainedSince ? "practice" : "explain-first";
}

/**
 * RUN-5: the display-only types shown on a concept since the student last answered a question on it.
 * Any answer starts this again, right or wrong, from the moment the student gave it: an explanation
 * shown while the answer was being graded still counts. A skip or a timeout doesn't, because nothing
 * was learned about them.
 */
export function explainedSinceAnswer(events: readonly LearningEvent[], concept: ConceptId): ComponentType[] {
  const { asked, skipped } = indexOf(events);
  const types = new Set<ComponentType>();
  for (const event of events) {
    if (event.kind === "answered" && !skipped.has(event.cardId) && asked.get(event.cardId)?.concept === concept) types.clear();
    else if (event.kind === "explained" && event.concept === concept) types.add(event.type);
  }
  return [...types];
}

/** FD rule 2 (FR-3.5, US-22): a question with this key was asked, and maybe skipped, this session. */
export function wasAskedOrSkipped(events: readonly LearningEvent[], questionKey: string): boolean {
  return events.some((event) => event.kind === "question-asked" && event.questionKey === questionKey);
}

/** Concepts a card was shown for (asked or explained), once each, in first-seen order. */
export function conceptsCovered(events: readonly LearningEvent[]): ConceptId[] {
  const seen = new Set<ConceptId>();
  for (const event of events) if (event.kind === "question-asked" || event.kind === "explained") seen.add(event.concept);
  return [...seen];
}

/** One half of a concept's pair: the latest prediction card of that phase. */
function pairHalf(index: Index, concept: ConceptId, phase: PredictionPhase): PairResult {
  let card: Asked | undefined;
  for (const asked of index.asked.values()) if (asked.concept === concept && asked.phase === phase) card = asked;
  if (card === undefined) return "not-asked";
  if (index.skipped.has(card.cardId)) return "skipped";
  const grade = index.grades.get(card.cardId)?.grade;
  if (grade?.kind !== "prediction" || index.disputed.has(card.cardId)) return "no-result";
  return grade.outcome;
}

/** US-21, US-29: before and after for every covered concept. */
export function predictionPairs(events: readonly LearningEvent[]): PredictionPair[] {
  const index = indexOf(events);
  return conceptsCovered(events).map((concept) => ({ concept, before: pairHalf(index, concept, "before"), after: pairHalf(index, concept, "after") }));
}

const isJudged = (result: PairResult) => result === "right" || result === "wrong";

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

const finiteOrZero = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);

/**
 * FD rule 10 (US-31). Prediction: over complete pairs (both halves right or wrong), how many were
 * right before and after; the gain is the after-right share minus the before-right share, 0 with no
 * complete pair. Comprehension: undisputed teach-backs (checklist grades) and how many were got-it or
 * partly. Interruption: median open time of closed cards, skips (student and timeout), cards shown
 * per ended Claude turn (at least one turn). Efficiency: what the budget spent.
 */
export function sessionMetrics(events: readonly LearningEvent[], budget: BudgetSnapshot): SessionMetrics {
  const index = indexOf(events);
  const complete = predictionPairs(events).filter((pair) => isJudged(pair.before) && isJudged(pair.after));
  const beforeRight = complete.filter((pair) => pair.before === "right").length;
  const afterRight = complete.filter((pair) => pair.after === "right").length;

  let teachBacks = 0;
  let gotItOrPartly = 0;
  for (const [cardId, { grade }] of index.grades) {
    if (grade.kind !== "checklist" || index.disputed.has(cardId)) continue;
    teachBacks += 1;
    if (grade.verdict !== "not-yet") gotItOrPartly += 1;
  }

  const openTimes = new Map<string, number>();
  let shown = 0;
  let turns = 0;
  for (const event of events) {
    if (event.kind === "card-closed" && !openTimes.has(event.cardId)) openTimes.set(event.cardId, finiteOrZero(event.openMs));
    else if (event.kind === "question-asked" || event.kind === "explained") shown += 1;
    else if (event.kind === "turn-ended") turns += 1;
  }

  return {
    prediction: { beforeRight, afterRight, pairs: complete.length },
    comprehension: { teachBacks, gotItOrPartly },
    interruption: { medianOpenMs: median([...openTimes.values()]), skipped: index.skipped.size, cardsPerTurn: shown / Math.max(1, turns) },
    efficiency: {
      haikuUsd: finiteOrZero(budget.used.haikuUsd),
      builderCalls: finiteOrZero(budget.used.builderCalls),
      videos: finiteOrZero(budget.used.videos),
      predictionGain: complete.length === 0 ? 0 : (afterRight - beforeRight) / complete.length,
    },
  };
}

/** When the session started and ended, for the summary's duration. Optional: without it the duration is 0. */
export interface SessionTiming {
  readonly startedAt: Iso;
  readonly endedAt: Iso;
}

/**
 * The session-summary card's fields (FR-6.3, US-31, D-33). Built from the record only, never by the
 * model. Still weak: covered concepts that aren't solid. Cards answered: exercises answered, not skipped.
 */
export function buildSummary(events: readonly LearningEvent[], budget: BudgetSnapshot, timing?: SessionTiming, config: Readonly<PiConfig> = CONFIG, modelName: string = config.model.providers.anthropic.shownAs): SessionSummary {
  const index = indexOf(events);
  const pairs = predictionPairs(events);
  const concepts = pairs.map((pair) => ({ concept: pair.concept, label: masteryLabel(events, pair.concept, config), before: pair.before, after: pair.after }));
  const disputes: SessionSummary["disputes"] = [];
  for (const cardId of index.disputed) {
    const card = index.asked.get(cardId);
    if (card !== undefined && index.grades.has(cardId)) disputes.push({ cardId, concept: card.concept, type: card.type });
  }
  const answered = new Set<string>();
  for (const event of events) if (event.kind === "answered" && !index.skipped.has(event.cardId)) answered.add(event.cardId);
  const duration = timing === undefined ? 0 : Date.parse(timing.endedAt) - Date.parse(timing.startedAt);
  return {
    durationMs: finiteOrZero(duration),
    concepts,
    stillWeak: concepts.filter((row) => row.label !== "solid").map((row) => row.concept),
    disputes,
    cardsAnswered: answered.size,
    modelName,
    metrics: sessionMetrics(events, budget),
  };
}

/** FR-0.5: everything the agent knows of the session. Concepts not listed are new to it. */
export function summarizeForAgent(events: readonly LearningEvent[], config: Readonly<PiConfig> = CONFIG): RecordSummaryForAgent {
  const index = indexOf(events);
  return {
    concepts: conceptsCovered(events).map((concept) => {
      const explainedWith = explainedSinceAnswer(events, concept);
      return { concept, label: masteryLabel(events, concept, config), nextLessonHint: nextLessonHint(events, concept), ...(explainedWith.length === 0 ? {} : { explainedWith }) };
    }),
    alreadyAsked: [...index.asked.values()].map((card) => ({
      concept: card.concept,
      questionKey: card.questionKey,
      question: card.question,
      skipped: index.skipped.has(card.cardId),
    })),
  };
}
