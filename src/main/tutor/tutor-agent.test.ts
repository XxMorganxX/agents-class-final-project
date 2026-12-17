import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, FakeClock, FakeTutorModel, InMemoryFileSystem, type FakeAgentStep, type FakeScript, type FakeVerdict } from "../../../test/fakes";
import { registerCoreComponentTypes } from "../../components/core-types";
import { ComponentRegistry } from "../../components/registry/component-registry";
import { CONFIG, type PiConfig } from "../../shared/config";
import { check, type Trigger } from "../../shared/schemas";
import { hashAnswerKey, questionKeyOf } from "../builder-bridge/answer-key";
import { BudgetLedger } from "../budget/budget-ledger";
import { EventLog } from "../event-log/event-log";
import { EMPTY_RECORD_SUMMARY, type RecordSummaryForAgent } from "../learning-record/agent-summary";
import { createRepoReader } from "../repo-tools/repo-reader";
import { createRepoTools } from "../repo-tools/repo-tools";
import { CardPipeline } from "../session/card-pipeline";
import { AgentToolSet, createAskBuilderTool } from "./agent-tools";
import { BudgetedTutorModel } from "./budgeted-tutor-model";
import { TutorAgent, type AgentRunContext } from "./tutor-agent";
import type { AgentTool, TutorModel } from "./tutor-model";

const HUB = [
  "export class Hub {",
  "  constructor() {",
  "    this.byUser = new Map();",
  "  }",
  "  broadcast(from, message) {",
  "    for (const [user, sockets] of this.byUser) {",
  "      if (user === from) continue;",
  "      for (const s of sockets) s.send(message);",
  "    }",
  "  }",
  "}",
  "",
].join("\n");

const practice = (...concepts: string[]): RecordSummaryForAgent => ({
  concepts: concepts.map((concept) => ({ concept, label: "shaky", nextLessonHint: "practice" })),
  alreadyAsked: [],
});

const activity: Trigger = { kind: "builder-activity", fileChanges: ["src/hub.js"], prompts: ["Add a broadcast to the hub"], turnEnded: true, testRuns: [] };

const explanationCall = (concept = "connection-registry", overrides: Record<string, unknown> = {}) => ({
  name: "show_component",
  params: {
    type: "explanation",
    concept,
    fields: { title: "A Map of Sets", text: "Each user maps to a set of open sockets.", codeRef: { filePath: "src/hub.js", startLine: 3, endLine: 3 }, terms: [{ term: "socket", definition: "One open connection." }], ...overrides },
  },
});

const mcFields = {
  question: "Who does broadcast skip?",
  options: ["Nobody", "The sender", "Everyone", "The last user"],
  correctIndex: 1,
  explanation: "Line 7 skips the sender.",
  needsBuilderVerification: true,
  codeRef: { filePath: "src/hub.js", startLine: 5, endLine: 9 },
};
const mcCall = (overrides: Record<string, unknown> = {}) => ({ name: "show_component", params: { type: "multiple-choice", concept: "broadcast", fields: { ...mcFields, ...overrides } } });
const predictionCall = (phase: "before" | "after" = "before", concept = "broadcast") => ({
  name: "show_component",
  params: { type: "prediction", concept, fields: { phase, situation: "Alice sends 'hi' while Bob and Alice are connected. Who receives it?", options: ["Alice", "Bob", "Both"], codeRef: { filePath: "src/hub.js", startLine: 5, endLine: 9 } } },
});

function setup(options: { script?: FakeScript; verdicts?: FakeVerdict[]; model?: (fake: FakeTutorModel, ledger: BudgetLedger) => TutorModel; config?: PiConfig; debug?: boolean } = {}) {
  const config = options.config ?? (CONFIG as PiConfig);
  const fs = new InMemoryFileSystem({ "/repo/src/hub.js": HUB, "/repo/.env": "ANTHROPIC_API_KEY=sk-not-real\n" });
  const clock = new FakeClock();
  const log = new EventLog({ dir: "/appdata", debug: () => options.debug === true, fs, clock, config });
  const registry = new ComponentRegistry();
  registerCoreComponentTypes(registry, config);
  const builder = new FakeBuilderBridge({ verdicts: options.verdicts ?? [], hashAnswerKey, clock });
  const repo = createRepoReader("/repo", { fs, clock, log, config });
  const pipeline = new CardPipeline({ registry, builder, repo, clock, log, config });
  const tools = new AgentToolSet([...createRepoTools("/repo", { fs, log, config }), createAskBuilderTool({ builder, repoRoot: "/repo", fs, log, config })]);
  const fake = new FakeTutorModel(options.script ?? {});
  const ledger = new BudgetLedger(config.caps);
  const model = options.model?.(fake, ledger) ?? fake;
  const agent = new TutorAgent({ model, tools, pipeline, registry, log, clock, config });
  const run = (ctx: Partial<AgentRunContext> = {}) =>
    agent.run({ trigger: activity, recordSummary: practice("connection-registry", "broadcast"), turn: { exercisesAllowed: true, exercisesLeft: 2 }, videosAvailable: false, ...ctx }, new AbortController().signal);
  const lines = async (file = "/appdata/events.jsonl") => {
    await log.flush();
    return (await fs.readText(file).catch(() => "")).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  };
  const agentRequest = () => {
    const request = fake.requests.find((r) => r.method === "runAgent");
    if (request?.method !== "runAgent") throw new Error("no agent run");
    return request.request;
  };
  return { fs, clock, log, registry, builder, pipeline, tools, fake, ledger, agent, run, lines, agentRequest };
}

const step = (toolCalls: { name: string; params: unknown }[], finalText?: string): FakeAgentStep => ({ toolCalls, ...(finalText === undefined ? {} : { finalText }) });

describe("TutorAgent", () => {
  describe("tools and request (US-09, US-11)", () => {
    it("gives the agent exactly read, grep, find, ls, ask_builder and show_component, and nothing that writes", async () => {
      const { run, agentRequest } = setup({ script: { agent: [step([], "Nothing yet.")] } });
      await run();
      expect(agentRequest().tools.map((t) => t.name)).toEqual(["read", "grep", "find", "ls", "ask_builder", "show_component"]);
    });

    it("runs through the TutorModel with the configured step limit and run timeout", async () => {
      const { run, agentRequest } = setup({ script: { agent: [step([], "Nothing yet.")] } });
      await run();
      expect(agentRequest()).toMatchObject({ maxSteps: CONFIG.agent.stepLimit, timeoutMs: CONFIG.agent.runTimeoutMs });
    });

    it("builds the system prompt from config, with the concept list, and the message from the trigger", async () => {
      const { run, agentRequest } = setup({ script: { agent: [step([], "Nothing yet.")] } });
      await run();
      const request = agentRequest();
      expect(request.system.startsWith(CONFIG.prompts.agentSystem.split("{{")[0] ?? "")).toBe(true);
      for (const concept of CONFIG.concepts) expect(request.system).toContain(concept.id);
      expect(request.message).toContain("src/hub.js");
      expect(request.message).toContain("Add a broadcast to the hub");
    });

    it("shows the agent Claude's end-of-turn message (FR-1.5)", async () => {
      const { run, agentRequest } = setup({ script: { agent: [step([], "n")] } });
      await run({ trigger: { ...activity, endMessages: ["I added a broadcast that skips the sender."] } });
      expect(agentRequest().message).toContain("I added a broadcast that skips the sender.");
    });

    it("sends file names, not file contents: the model reads only the code it asks for (US-09)", async () => {
      const { run, agentRequest } = setup({ script: { agent: [step([], "Nothing yet.")] } });
      await run();
      expect(agentRequest().message).not.toContain("this.byUser");
      expect(agentRequest().message).not.toContain("sk-not-real");
    });

    it("carries each concept's next-lesson hint and the questions already asked into the message (US-12)", async () => {
      const { run, agentRequest } = setup({ script: { agent: [step([], "Nothing yet.")] } });
      await run({
        recordSummary: {
          concepts: [{ concept: "broadcast", label: "shaky", nextLessonHint: "explain-first" }],
          alreadyAsked: [{ concept: "broadcast", question: "Who does broadcast skip?", questionKey: "k", skipped: true }],
        },
      });
      expect(agentRequest().message).toMatch(/broadcast: shaky, next: explain-first/);
      expect(agentRequest().message).toContain("Who does broadcast skip?");
    });

    it("lets the agent call the read tools for real during the run", async () => {
      const { run, fake } = setup({ script: { agent: [step([{ name: "read", params: { path: "src/hub.js" } }, explanationCall()])] } });
      const outcome = await run();
      expect(outcome.kind).toBe("shown");
      expect(fake.requests).toHaveLength(1);
    });
  });

  describe("run outcomes (US-11)", () => {
    it("makes at most one attempt per run: a second show_component is refused", async () => {
      let second: { text: string; isError?: boolean } | undefined;
      const { run } = setup({
        script: {
          agent: [
            async (request) => {
              const show = request.tools.find((t) => t.name === "show_component") as AgentTool;
              await show.execute(explanationCall().params as never, new AbortController().signal);
              second = await show.execute(explanationCall().params as never, new AbortController().signal);
              return step([]);
            },
          ],
        },
      });
      await run();
      expect(second?.isError).toBe(true);
    });

    it("ends on the first shown card and returns it, with its snapshot", async () => {
      const { run } = setup({ script: { agent: [step([explanationCall(), explanationCall()])] } });
      const outcome = await run();
      expect(outcome.kind).toBe("shown");
      if (outcome.kind !== "shown") return;
      expect(outcome.card).toMatchObject({ type: "explanation", concept: "connection-registry" });
      expect(outcome.card.snapshot?.snippet).toBe("    this.byUser = new Map();");
    });

    it("shows nothing when the model decides nothing is worth teaching, and logs why without logging its words", async () => {
      const { run, lines } = setup({ script: { agent: [step([], "Only a comment changed; nothing to teach.")] } });
      expect(await run()).toEqual({ kind: "nothing-to-teach", reason: "Only a comment changed; nothing to teach." });
      const runs = (await lines()).filter((l) => l.kind === "agent-run");
      expect(runs).toEqual([expect.objectContaining({ trigger: "builder-activity", outcome: "nothing-to-teach", reason: "model-declined" })]);
      expect(JSON.stringify(await lines())).not.toContain("comment changed");
    });

    it("keeps the model's reason in the debug log only when debug is on (NFR-4.2)", async () => {
      const { run, lines } = setup({ debug: true, script: { agent: [step([], "Only a comment changed.")] } });
      await run();
      expect(JSON.stringify(await lines("/appdata/debug-content.jsonl"))).toContain("Only a comment changed.");
    });

    it("cuts a long reason to the configured length", async () => {
      const { run } = setup({ script: { agent: [step([], "x".repeat(CONFIG.agent.maxFinalTextChars + 10))] } });
      const outcome = await run();
      expect(outcome.kind === "nothing-to-teach" && outcome.reason.length).toBe(CONFIG.agent.maxFinalTextChars);
    });

    it("drops a card tagged with a concept that isn't on the config list (FR-3.1)", async () => {
      const { run } = setup({ script: { agent: [step([explanationCall("monads")])] } });
      expect(await run()).toEqual({ kind: "dropped", reason: "unknown-concept" });
    });

    it("stops at the step limit with nothing half-finished shown, and logs the reason", async () => {
      const reads = Array.from({ length: CONFIG.agent.stepLimit }, () => ({ name: "read", params: { path: "src/hub.js" } }));
      const { run, lines } = setup({ script: { agent: [step([...reads, explanationCall()])] } });
      expect(await run()).toEqual({ kind: "step-limit" });
      expect(await lines()).toContainEqual(expect.objectContaining({ kind: "agent-run", outcome: "step-limit", reason: "step-limit" }));
    });

    it("returns cap-reached once the Haiku cap is reached, without a model call (US-27)", async () => {
      const config = structuredClone(CONFIG) as PiConfig;
      config.caps.haikuUsd = config.budget.reserveUsd.agentRun;
      const { run, fake } = setup({
        config,
        script: { agent: [{ toolCalls: [], finalText: "n", usage: { usd: config.budget.reserveUsd.agentRun } }] },
        model: (inner, ledger) => new BudgetedTutorModel(inner, ledger, config),
      });
      await run();
      expect(await run()).toEqual({ kind: "cap-reached", cap: "haikuUsd" });
      expect(fake.requests).toHaveLength(1);
    });

    it("returns a typed failure when the model keeps failing, and never throws (US-28)", async () => {
      const error = { kind: "network" as const, retriable: true, message: "socket hang up" };
      const { run, lines } = setup({ script: { agent: [{ error }] } });
      expect(await run()).toEqual({ kind: "failed", error });
      expect(await lines()).toContainEqual(expect.objectContaining({ kind: "agent-run", outcome: "failed", reason: "network" }));
    });

    it("turns a model that throws into a failure too", async () => {
      const { run } = setup({ script: {} });
      expect((await run()).kind).toBe("failed");
    });

    it("logs every run: trigger, tool calls, outcome, the card shown, time and tokens (FR-0.6)", async () => {
      const { run, lines } = setup({ script: { agent: [{ toolCalls: [{ name: "read", params: { path: "src/hub.js" } }, explanationCall()], usage: { inputTokens: 900, outputTokens: 120, usd: 0.0002 } }] } });
      const outcome = await run();
      const logged = (await lines()).find((l) => l.kind === "agent-run");
      expect(logged).toMatchObject({
        trigger: "builder-activity",
        outcome: "shown",
        componentType: "explanation",
        cardId: outcome.kind === "shown" ? outcome.card.cardId : "",
        toolCalls: [expect.objectContaining({ name: "read", ok: true }), expect.objectContaining({ name: "show_component", ok: true })],
        usage: { inputTokens: 900, outputTokens: 120, usd: 0.0002 },
      });
      expect(typeof logged?.ms).toBe("number");
    });

    it("never logs a tool name the model made up (PIP-4)", async () => {
      const { run, lines } = setup({ script: { agent: [{ toolCalls: [{ name: "my secret answer", params: {} }, { name: "read", params: { path: "src/hub.js" } }], finalText: "n" }] } });
      await run();
      const logged = (await lines()).find((l) => l.kind === "agent-run");
      expect(logged).toMatchObject({ toolCalls: [{ name: "unknown" }, { name: "read" }] });
      expect(JSON.stringify(logged)).not.toContain("secret");
    });
  });

  describe("choosing the lesson (US-12)", () => {
    it("offers only registered types, and never the session summary", async () => {
      const { run, agentRequest } = setup({ script: { agent: [step([], "n")] } });
      await run();
      const show = agentRequest().tools.find((t) => t.name === "show_component") as AgentTool;
      const summary = { type: "session-summary", concept: "broadcast", fields: {} };
      expect(check(show.parameters, summary).ok).toBe(false);
      expect(check(show.parameters, { type: "flashcard", concept: "broadcast", fields: {} }).ok).toBe(false);
      expect(check(show.parameters, explanationCall().params).ok).toBe(true);
    });

    it("on a new concept, refuses anything but a before prediction, and the agent can try again in the same run", async () => {
      const { run, fake } = setup({ script: { agent: [step([explanationCall("broadcast"), mcCall({ needsBuilderVerification: false }), predictionCall("before")])] } });
      const outcome = await run({ recordSummary: EMPTY_RECORD_SUMMARY });
      expect(outcome.kind === "shown" && outcome.card.type).toBe("prediction");
      const request = fake.requests[0];
      expect(request?.method).toBe("runAgent");
    });

    it("after a miss, refuses an exercise until the concept is explained", async () => {
      const { run } = setup({ script: { agent: [step([mcCall({ needsBuilderVerification: false }), explanationCall("broadcast")])] } });
      const outcome = await run({ recordSummary: { concepts: [{ concept: "broadcast", label: "shaky", nextLessonHint: "explain-first" }], alreadyAsked: [] } });
      expect(outcome.kind === "shown" && outcome.card.type).toBe("explanation");
    });

    it("refuses an exercise while the turn doesn't allow one, and shows an explanation instead (FR-3.3)", async () => {
      const { run } = setup({ script: { agent: [step([mcCall({ needsBuilderVerification: false }), explanationCall()])] } });
      const outcome = await run({ turn: { exercisesAllowed: false, exercisesLeft: 0 } });
      expect(outcome.kind === "shown" && outcome.card.type).toBe("explanation");
    });

    it("refuses a question already asked or skipped (US-22)", async () => {
      const question = "Who does broadcast skip?\nA. Nobody\nB. The sender\nC. Everyone\nD. The last user";
      const { run } = setup({ script: { agent: [step([mcCall({ needsBuilderVerification: false })], "Nothing new.")] } });
      const outcome = await run({
        recordSummary: { ...practice("broadcast"), alreadyAsked: [{ concept: "broadcast", question, questionKey: questionKeyOf(question), skipped: true }] },
      });
      expect(outcome).toEqual({ kind: "nothing-to-teach", reason: "Nothing new." });
    });
  });

  describe("answer keys and the Builder (US-24)", () => {
    it("holds a flagged question until the Builder agrees", async () => {
      const { run, builder } = setup({ verdicts: [{ verdict: "agrees" }], script: { agent: [step([mcCall()])] } });
      const outcome = await run();
      expect(outcome.kind === "shown" && outcome.card.receipt?.verdict).toBe("agrees");
      expect(builder.calls).toHaveLength(1);
    });

    it("drops a flagged question the Builder disagrees with; the student sees nothing", async () => {
      const { run } = setup({ verdicts: [{ verdict: "disagrees" }], script: { agent: [step([mcCall()])] } });
      expect(await run()).toEqual({ kind: "dropped", reason: "builder-disagrees" });
    });

    it("uses a receipt from ask_builder, so the card isn't checked twice", async () => {
      const question = "Who does broadcast skip?\nA. Nobody\nB. The sender\nC. Everyone\nD. The last user";
      const { run, builder } = setup({
        verdicts: [{ verdict: "agrees" }],
        script: {
          agent: [
            async (request) => {
              const ask = request.tools.find((t) => t.name === "ask_builder") as AgentTool;
              const answer = await ask.execute({ question, proposedKey: "B. The sender", filePaths: ["src/hub.js"] } as never, new AbortController().signal);
              const receiptId = (JSON.parse(answer.text) as { receiptId: string }).receiptId;
              return step([mcCall({ verificationReceiptId: receiptId })]);
            },
          ],
        },
      });
      const outcome = await run();
      expect(outcome.kind).toBe("shown");
      expect(builder.calls).toHaveLength(1);
    });

    it("ask_builder never names a secret or outside file to the Builder", async () => {
      const { tools, builder } = setup({ verdicts: [{ verdict: "agrees" }] });
      const ask = tools.list().find((t) => t.name === "ask_builder") as AgentTool;
      await ask.execute({ question: "q", proposedKey: "k", filePaths: ["src/hub.js", ".env", "../etc/passwd"] } as never, new AbortController().signal);
      expect(builder.calls[0]?.filePaths).toEqual(["src/hub.js"]);
    });

    it("ask_builder reports a Builder failure to the model as a tool error, never a crash (US-28)", async () => {
      const { tools } = setup({ verdicts: [{ error: "cap-reached" }] });
      const ask = tools.list().find((t) => t.name === "ask_builder") as AgentTool;
      const result = await ask.execute({ question: "q", proposedKey: "k", filePaths: [] } as never, new AbortController().signal);
      expect(result.isError).toBe(true);
      expect(result.text).toMatch(/limit/i);
    });
  });

  describe("latency (US-17)", () => {
    it("drops a card that isn't ready within 15 s of the trigger", async () => {
      const later: { clock?: FakeClock } = {};
      const { run, clock } = setup({
        script: {
          agent: [
            async () => {
              await later.clock?.advance(CONFIG.latency.cardReadyMs + 1);
              return step([explanationCall()]);
            },
          ],
        },
      });
      later.clock = clock;
      expect(await run({ triggerAt: clock.nowIso() })).toEqual({ kind: "dropped", reason: "latency-limit" });
    });
  });

  describe("regeneration (FR-2.4)", () => {
    it("never shows a type sent with another type's fields: it is fixed once or dropped (REG-2, REG-6)", async () => {
      const mixed = { name: "show_component", params: { ...explanationCall().params, type: "system-design-graph" } };
      const still = setup({ script: { agent: [step([mixed])], json: [{ value: mixed.params }] } });
      expect(await still.run()).toMatchObject({ kind: "dropped", reason: "invalid-twice" });
      const graph = { type: "system-design-graph", concept: "connection-registry", fields: { title: "Rooms", mermaid: "graph TD; A-->B" } };
      const fixed = setup({ script: { agent: [step([mixed])], json: [{ value: graph }] } });
      expect(await fixed.run()).toMatchObject({ kind: "shown", card: { type: "system-design-graph" } });
    });

    it("asks the model once to fix a component whose code reference is wrong, and shows the fix", async () => {
      const fixed = explanationCall().params;
      const { run, fake } = setup({ script: { agent: [step([explanationCall("connection-registry", { codeRef: { filePath: "src/hub.js", startLine: 3, endLine: 300 } })])], json: [{ value: fixed }] } });
      const outcome = await run();
      expect(outcome.kind).toBe("shown");
      const regen = fake.requests.find((r) => r.method === "generateJson");
      expect(regen?.method === "generateJson" && regen.request.system).toBe(CONFIG.prompts.regenerateComponentSystem);
      expect(regen?.method === "generateJson" && regen.request.user).toContain("fields.codeRef");
    });

    it("drops the card when the fix fails too", async () => {
      const bad = explanationCall("connection-registry", { codeRef: { filePath: "src/hub.js", startLine: 3, endLine: 300 } });
      const { run } = setup({ script: { agent: [step([bad])], json: [{ value: bad.params }] } });
      expect(await run()).toEqual({ kind: "dropped", reason: "invalid-twice" });
    });
  });

  describe("other triggers", () => {
    it("asks for an after prediction at End session, with the concept's title and the before situation", async () => {
      const { run, agentRequest } = setup({ script: { agent: [step([predictionCall("after")])] } });
      const outcome = await run({ trigger: { kind: "end-session", conceptsCovered: ["broadcast"] }, beforeSituation: "Bob sends 'yo' to the room." });
      expect(outcome.kind === "shown" && outcome.card.type).toBe("prediction");
      expect(agentRequest().message).toContain("Broadcast");
      expect(agentRequest().message).toContain("Bob sends 'yo' to the room.");
    });

    it("tells the agent the grade, the next step and the card answered for a student response", async () => {
      const { run, agentRequest } = setup({ script: { agent: [step([], "n")] } });
      await run({
        trigger: { kind: "student-response", cardId: "card-7", grade: { kind: "right-wrong", correct: false, correctAnswer: "B", explanation: "e" }, nextStep: "drill-down-question" },
        respondingTo: { cardId: "card-7", type: "multiple-choice", concept: "broadcast", fields: mcFields },
      });
      expect(agentRequest().message).toContain("card-7");
      expect(agentRequest().message).toContain("drill-down-question");
      expect(agentRequest().message).toContain("Who does broadcast skip?");
      expect(agentRequest().message).toMatch(/wrong/);
    });
  });
});

describe("AgentToolSet", () => {
  it("adds and removes tools by name, for the video plug-in seam", () => {
    const tool = (name: string): AgentTool => ({ name, description: name, parameters: Type.Object({}), execute: async () => ({ text: "" }) });
    const set = new AgentToolSet([tool("read")]);
    set.add(tool("offer_video"));
    expect(set.list().map((t) => t.name)).toEqual(["read", "offer_video"]);
    expect(() => set.add(tool("read"))).toThrow(/already/);
    set.remove("offer_video");
    set.remove("not-there");
    expect(set.list().map((t) => t.name)).toEqual(["read"]);
  });
});

describe("TutorAgent (U3 verification)", () => {
  describe("the regenerated component meets the same teaching rules", () => {
    it("drops a fix that moves the card to a concept new this session, instead of explaining it before its before prediction (US-12)", async () => {
      const bad = explanationCall("connection-registry", { codeRef: { filePath: "src/hub.js", startLine: 3, endLine: 300 } });
      const movedToNewConcept = explanationCall("broadcast").params;
      const { run } = setup({ script: { agent: [step([bad])], json: [{ value: movedToNewConcept }] } });
      expect(await run({ recordSummary: practice("connection-registry") })).toEqual({ kind: "dropped", reason: "invalid-twice" });
    });

    it("drops a fix that asks a question already asked or skipped (US-22)", async () => {
      const question = "Who does broadcast skip?\nA. Nobody\nB. The sender\nC. Everyone\nD. The last user";
      const bad = mcCall({ needsBuilderVerification: false, question: "Who is skipped?", codeRef: { filePath: "src/hub.js", startLine: 5, endLine: 500 } });
      const repeated = mcCall({ needsBuilderVerification: false }).params;
      const { run } = setup({ script: { agent: [step([bad])], json: [{ value: repeated }] } });
      const outcome = await run({ recordSummary: { ...practice("broadcast"), alreadyAsked: [{ concept: "broadcast", question, questionKey: questionKeyOf(question), skipped: false }] } });
      expect(outcome).toEqual({ kind: "dropped", reason: "invalid-twice" });
    });
  });

  describe("drill-down after a miss (FR-4.3, US-25)", () => {
    it("lets a drill-down ask its question on the missed concept, although its next lesson is explain-first", async () => {
      const { run } = setup({ script: { agent: [step([mcCall({ needsBuilderVerification: false })])] } });
      const outcome = await run({
        trigger: { kind: "student-response", cardId: "card-7", grade: { kind: "right-wrong", correct: false, correctAnswer: "B", explanation: "e" }, nextStep: "drill-down-question" },
        respondingTo: { cardId: "card-7", type: "multiple-choice", concept: "broadcast", fields: mcFields },
        recordSummary: { concepts: [{ concept: "broadcast", label: "shaky", nextLessonHint: "explain-first" }], alreadyAsked: [] },
      });
      expect(outcome.kind === "shown" && outcome.card.type).toBe("multiple-choice");
    });
  });

  describe("latency limits stop the run itself (US-17)", () => {
    const quiet = { stopReason: "no-action" as const, toolCalls: [], usage: { inputTokens: 0, outputTokens: 0, usd: 0 }, finalText: "still thinking" };

    it("stops a run that has nothing ready when 15 s pass, and drops it as latency-limit, not as a model failure", async () => {
      const later: { clock?: FakeClock; signal?: AbortSignal } = {};
      const { run, clock, lines } = setup({
        model: (fake) => ({
          generateJson: fake.generateJson.bind(fake),
          runAgent: async (_request, signal) => {
            later.signal = signal;
            await later.clock?.advance(CONFIG.latency.cardReadyMs + 1);
            return signal.aborted ? { ok: false, error: { kind: "timeout", retriable: false, message: "aborted" } } : { ok: true, value: quiet };
          },
        }),
      });
      later.clock = clock;
      expect(await run({ triggerAt: clock.nowIso() })).toEqual({ kind: "dropped", reason: "latency-limit" });
      expect(later.signal?.aborted).toBe(true);
      expect((await lines()).some((l) => l.kind === "agent-run" && l.reason === "latency-limit")).toBe(true);
    });

    it("gives a run that asks the Builder until 60 s, then stops it", async () => {
      const later: { clock?: FakeClock } = {};
      const seen: boolean[] = [];
      const { run, clock } = setup({
        verdicts: [{ verdict: "agrees" }],
        model: (fake) => ({
          generateJson: fake.generateJson.bind(fake),
          runAgent: async (request, signal) => {
            const ask = request.tools.find((t) => t.name === "ask_builder");
            await ask?.execute({ question: "Who does broadcast skip?", proposedKey: "B. The sender", filePaths: ["src/hub.js"] } as never, signal);
            await later.clock?.advance(CONFIG.latency.cardReadyMs + 10_000);
            seen.push(signal.aborted);
            await later.clock?.advance(CONFIG.latency.builderCheckedCardReadyMs);
            seen.push(signal.aborted);
            return { ok: true, value: quiet };
          },
        }),
      });
      later.clock = clock;
      expect(await run({ triggerAt: clock.nowIso() })).toEqual({ kind: "dropped", reason: "latency-limit" });
      expect(seen).toEqual([false, true]);
    });

    it("leaves a run alone that shows its card in time", async () => {
      const { run, clock } = setup({ script: { agent: [step([explanationCall()])] } });
      const outcome = await run({ triggerAt: clock.nowIso() });
      expect(outcome.kind).toBe("shown");
      // No latency timer is left behind to fire later.
      expect(clock.pendingTimerCount()).toBe(0);
    });

    it("tells the pipeline's Builder check to extend the limit, through the propose context", async () => {
      const { pipeline, run, clock } = setup({ verdicts: [{ verdict: "agrees" }], script: { agent: [step([mcCall()])] } });
      const calls: string[] = [];
      const propose = pipeline.propose.bind(pipeline);
      pipeline.propose = (proposal, ctx) => {
        calls.push(typeof ctx.onBuilderCheck);
        return propose(proposal, ctx);
      };
      expect((await run({ triggerAt: clock.nowIso() })).kind).toBe("shown");
      expect(calls).toEqual(["function"]);
    });
  });
});

const tool = (request: { readonly tools: readonly AgentTool[] }, name: string) => request.tools.find((t) => t.name === name)!;
const sig = () => new AbortController().signal;
const writtenFields = { prompt: "Explain broadcast in your own words.", checklist: ["skips the sender", "sends to every socket"], codeRef: { filePath: "src/hub.js", startLine: 5, endLine: 9 } };

describe("TutorAgent: a replacement card after Claude Code disagrees (PIP-9)", () => {
  it("shows the replacement card within the run's extended limit", async () => {
    const s = setup({ verdicts: [{ verdict: "disagrees" }], script: { agent: [async (r) => {
      await s.clock.advance(5_000);
      await tool(r, "ask_builder").execute({ question: "q", proposedKey: "k", filePaths: ["src/hub.js"] }, sig());
      await s.clock.advance(11_000); // Claude Code and the next model turn: 16 s since the trigger
      return step([mcCall({ needsBuilderVerification: false, question: "Which line skips the sender?" })]);
    }] } });
    const out = await s.run();
    expect(out.kind === "dropped" ? out.reason : out.kind).toBe("shown");
  });
});

describe("TutorAgent: what End session refuses", () => {
  it("does not tell the model to pick another component because the session hasn't ended", async () => {
    let text = "";
    const s = setup({ script: { agent: [async (r) => {
      text = (await tool(r, "show_component").execute(predictionCall("before").params as never, sig())).text;
      return step([], "x");
    }] } });
    await s.run({ trigger: { kind: "end-session", conceptsCovered: ["broadcast"] } });
    expect(text).toBe(CONFIG.prompts.refuseEndSession);
  });
});

describe("TutorAgent: checking a written response with ask_builder (PIP-5)", () => {
  it("accepts the receipt / flag the system prompt tells the model to send", async () => {
    const s = setup({});
    for (const extra of [{ verificationReceiptId: "receipt-1" }, { needsBuilderVerification: true }])
      expect(s.registry.validateFields("written-response", { ...writtenFields, ...extra })).toMatchObject({ ok: true });
  });
  it("uses one Claude Code check for one written card", async () => {
    const s = setup({ verdicts: [{ verdict: "agrees" }, { verdict: "agrees" }], script: { agent: [async (r) => {
      // The model passes the receipt on, as the ask_builder description says. Without it, the card is checked again.
      const answer = await tool(r, "ask_builder").execute({ question: writtenFields.prompt, proposedKey: writtenFields.checklist.join("\n"), filePaths: [] }, sig());
      return step([{ name: "show_component", params: { type: "written-response", concept: "broadcast", fields: { ...writtenFields, verificationReceiptId: (JSON.parse(answer.text) as { receiptId: string }).receiptId } } }]);
    }] } });
    expect((await s.run()).kind).toBe("shown");
    expect(s.builder.calls).toHaveLength(1);
  });
});

