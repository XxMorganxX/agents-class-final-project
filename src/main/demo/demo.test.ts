import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../test/fakes";
import { registerCoreComponentTypes } from "../../components/core-types";
import { ComponentRegistry } from "../../components/registry/component-registry";
import { CONFIG, type PiConfig } from "../../shared/config";
import { ChecklistJudgement, PredictionJudgement, type Trigger } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import { EventLog } from "../event-log/event-log";
import type { RecordSummaryForAgent } from "../learning-record/agent-summary";
import { NodeFileSystem } from "../ports";
import { createRepoReader } from "../repo-tools/repo-reader";
import { createRepoTools } from "../repo-tools/repo-tools";
import { CardPipeline, type CardRecord } from "../session/card-pipeline";
import { AgentToolSet, createAskBuilderTool } from "../tutor/agent-tools";
import { TutorAgent, type AgentRunContext } from "../tutor/tutor-agent";
import { DemoBuilderBridge } from "./demo-builder-bridge";
import { DEMO_LESSONS, DemoTutorModel } from "./demo-tutor-model";
import { isDemoMode } from "./demo-mode";

const DEMO_REPO = fileURLToPath(new URL("../../../resources/demo-repo", import.meta.url));
const MODEL_MADE_TYPES = ["explanation", "multiple-choice", "written-response", "quick-time", "system-design-graph", "data-graphic", "prediction"];

function quickConfig(): PiConfig {
  const config = structuredClone(CONFIG) as PiConfig;
  config.demo.agentDelayMs = 0;
  config.demo.builderDelayMs = 0;
  return config;
}

function demoSession() {
  const config = quickConfig();
  const fs = new NodeFileSystem();
  const clock = new FakeClock();
  const log = new EventLog({ dir: "/nonexistent-appdata", debug: () => false, fs, clock, config });
  const registry = new ComponentRegistry();
  registerCoreComponentTypes(registry, config);
  const builder = new DemoBuilderBridge({ clock, config });
  const pipeline = new CardPipeline({ registry, builder, repo: createRepoReader(DEMO_REPO, { fs, clock, config }), clock, log, config });
  const tools = new AgentToolSet([...createRepoTools(DEMO_REPO, { fs, log, config }), createAskBuilderTool({ builder, repoRoot: DEMO_REPO, fs, log, config })]);
  const model = new DemoTutorModel({ clock, config });
  const agent = new TutorAgent({ model, tools, pipeline, registry, log, clock, config });

  // A stand-in for U5's learning record: each shown concept becomes "practice", each question "asked".
  const summary: { concepts: Map<string, "practice" | "explain-first">; asked: { concept: string; question: string; questionKey: string; skipped: boolean }[] } = { concepts: new Map(), asked: [] };
  const record = (): RecordSummaryForAgent => ({
    concepts: [...summary.concepts].map(([concept, nextLessonHint]) => ({ concept, label: "shaky", nextLessonHint })),
    alreadyAsked: summary.asked,
  });
  const shown: CardRecord[] = [];
  const run = async (ctx: Partial<AgentRunContext>) => {
    const outcome = await agent.run({ trigger: activity(true), recordSummary: record(), turn: { exercisesAllowed: true, exercisesLeft: 2 }, videosAvailable: false, triggerAt: clock.nowIso(), ...ctx }, new AbortController().signal);
    if (outcome.kind === "shown") {
      shown.push(outcome.card);
      if (!summary.concepts.has(outcome.card.concept)) summary.concepts.set(outcome.card.concept, "practice");
      const key = registry.get(outcome.card.type)?.answerKey?.(outcome.card.fields);
      if (key !== undefined) {
        const { questionKeyOf } = await import("../builder-bridge/answer-key");
        summary.asked.push({ concept: outcome.card.concept, question: key.question, questionKey: questionKeyOf(key.question), skipped: false });
      }
    }
    return outcome;
  };
  return { config, registry, builder, model, run, shown, summary };
}

const activity = (turnEnded: boolean): Trigger => ({ kind: "builder-activity", fileChanges: ["src/hub.js"], prompts: ["Add a chat hub"], turnEnded, testRuns: [] });

describe("demo lessons (D-2)", () => {
  it("are all valid components of registered types, on concepts from config", () => {
    const registry = new ComponentRegistry();
    registerCoreComponentTypes(registry);
    const all = [...DEMO_LESSONS.lessons, ...DEMO_LESSONS.followUps, ...DEMO_LESSONS.afterPredictions];
    for (const lesson of all) {
      const label = `${lesson.component.type} on ${lesson.component.concept}`;
      expect(registry.validateFields(lesson.component.type, lesson.component.fields), label).toEqual({ ok: true, value: expect.anything() });
      expect(CONFIG.concepts.map((c) => c.id), label).toContain(lesson.component.concept);
      expect(lesson.exercise, label).toBe(registry.get(lesson.component.type)?.isExercise);
    }
  });

  it("point at lines that exist in the bundled demo repo", async () => {
    const reader = createRepoReader(DEMO_REPO, { fs: new NodeFileSystem(), clock: new FakeClock() });
    for (const lesson of [...DEMO_LESSONS.lessons, ...DEMO_LESSONS.followUps, ...DEMO_LESSONS.afterPredictions]) {
      const codeRef = (lesson.component.fields as { codeRef?: { filePath: string; startLine: number; endLine: number } }).codeRef;
      if (codeRef !== undefined) expect((await reader.readRange(codeRef)).ok, JSON.stringify(codeRef)).toBe(true);
      if (lesson.read !== undefined) expect((await reader.hashFile(lesson.read)).ok, lesson.read).toBe(true);
    }
  });

  it("cover every type the agent may propose, and never the session summary", () => {
    const types = new Set([...DEMO_LESSONS.lessons, ...DEMO_LESSONS.followUps, ...DEMO_LESSONS.afterPredictions].map((l) => l.component.type));
    expect([...types].sort()).toEqual([...MODEL_MADE_TYPES].sort());
  });
});

describe("demo mode switch", () => {
  it("is on only when the configured variable is exactly 1", () => {
    expect(isDemoMode({ PI_FAKE_MODEL: "1" })).toBe(true);
    for (const value of [undefined, "", "0", "true", "yes"]) expect(isDemoMode({ PI_FAKE_MODEL: value })).toBe(false);
  });
});

describe("a demo session through the real agent and pipeline", () => {
  it("shows varied cards of every model-made type, a Builder-checked one among them, and after predictions at the end", async () => {
    const { run, shown, builder } = demoSession();
    // Claude is still editing: only display cards on known concepts may show, so the first live run teaches nothing new.
    expect((await run({ trigger: activity(false), turn: { exercisesAllowed: false, exercisesLeft: 0 } })).kind).toBe("nothing-to-teach");
    for (let i = 0; i < 12; i++) await run({});
    await run({
      trigger: { kind: "student-response", cardId: shown[2]?.cardId ?? "card-3", grade: { kind: "right-wrong", correct: false, correctAnswer: "B", explanation: "e" }, nextStep: "drill-down-question" },
      respondingTo: shown[2] === undefined ? undefined : { cardId: shown[2].cardId, type: shown[2].type, concept: shown[2].concept, fields: shown[2].fields },
    });
    for (const concept of ["broadcast", "connection-registry", "input-validation"]) {
      await run({ trigger: { kind: "end-session", conceptsCovered: [concept] }, beforeSituation: "the before situation" });
    }
    const types = new Set(shown.map((card) => card.type));
    expect([...types].sort()).toEqual([...MODEL_MADE_TYPES].sort());
    expect(shown.filter((c) => c.type === "prediction" && (c.fields as { phase: string }).phase === "after")).toHaveLength(3);
    expect(shown.some((c) => c.receipt?.verdict === "agrees")).toBe(true);
    expect(builder.callCount).toBeGreaterThan(0);
    // The first card on each new concept is its before prediction (US-12).
    const firstByConcept = new Map<string, CardRecord>();
    for (const card of shown) if (!firstByConcept.has(card.concept)) firstByConcept.set(card.concept, card);
    for (const card of firstByConcept.values()) expect((card.fields as { phase?: string }).phase).toBe("before");
  });
});

describe("DemoTutorModel.generateJson", () => {
  it("grades a written answer by the checklist points it mentions, in the card's wording", async () => {
    const model = new DemoTutorModel({ clock: new FakeClock(), config: quickConfig() });
    const user = fillTemplate(CONFIG.prompts.checklistGradingUser, {
      prompt: "Why a Set?",
      checklist: "- A user can have several tabs open at once\n- Each tab is its own socket",
      filePath: "src/hub.js",
      snippet: "",
      answer: "Because a user may have several tabs open.",
    });
    const result = await model.generateJson(ChecklistJudgement, { system: CONFIG.prompts.checklistGradingSystem, user, maxTokens: 10 }, new AbortController().signal);
    expect(result.ok && result.value.value).toEqual({ hit: ["A user can have several tabs open at once"], missed: ["Each tab is its own socket"] });
  });

  it("judges a prediction by its meaning words", async () => {
    const model = new DemoTutorModel({ clock: new FakeClock(), config: quickConfig() });
    const user = fillTemplate(CONFIG.prompts.predictionJudgeUser, { situation: "s", prediction: "Only Bob gets it", actual: "Bob receives the message" });
    const result = await model.generateJson(PredictionJudgement, { system: CONFIG.prompts.predictionJudgeSystem, user, maxTokens: 10 }, new AbortController().signal);
    expect(result.ok && result.value.value).toEqual({ outcome: "right" });
  });

  it("answers anything else with a typed bad-output error", async () => {
    const model = new DemoTutorModel({ clock: new FakeClock(), config: quickConfig() });
    expect((await model.generateJson(PredictionJudgement, { system: "something else", user: "u", maxTokens: 10 }, new AbortController().signal)).ok).toBe(false);
  });
});
