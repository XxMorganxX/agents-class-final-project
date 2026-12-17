import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, type FakeBuilderBridgeOptions, FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns, RecordingFeedSink, type FakeAgentStep, type FakeScript } from "../../../test/fakes";
import { FIXTURE_REPO_ROOT } from "../../../test/fixtures/hooks";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { BuilderEvent, CardView, StatusView } from "../../shared/schemas";
import { createApp } from "../app";
import { hashAnswerKey } from "../builder-bridge/answer-key";
import type { RunAgentRequest } from "../tutor/tutor-model";
import { testRunText } from "./session-orchestrator";

const REPO = FIXTURE_REPO_ROOT;
const CODE = { filePath: "add.js", startLine: 1, endLine: 1 };
const C = "event-handlers";
const D = "broadcast";

type Step = FakeAgentStep | ((request: RunAgentRequest) => FakeAgentStep | Promise<FakeAgentStep>);

const show = (type: string, concept: string, fields: Record<string, unknown>): FakeAgentStep => ({ toolCalls: [{ name: "show_component", params: { type, concept, fields } }] });
const before = (concept: string, situation = `What does add(1, 2) return? (${concept})`) => show("prediction", concept, { phase: "before", situation, options: ["3", "12"], codeRef: CODE });
const after = (concept: string) => show("prediction", concept, { phase: "after", situation: `New case for ${concept}: add(2, 2)?`, options: ["4", "22"], codeRef: CODE });
const explain = (concept: string, title = "How add works") => show("explanation", concept, { title, text: "add returns the sum.", codeRef: CODE, terms: [] });
const mc = (concept: string, question = `Which value does add return? (${concept})`) =>
  show("multiple-choice", concept, { question, options: ["the sum", "the product", "nothing", "a string"], correctIndex: 0, explanation: "It adds a and b.", needsBuilderVerification: false, codeRef: CODE });
const written = (concept: string, prompt = `Explain add in your own words (${concept})`) => show("written-response", concept, { prompt, checklist: ["adds a and b", "returns the result"], codeRef: CODE });
const nothing: FakeAgentStep = { toolCalls: [], finalText: "Nothing worth teaching here." };

const ONE_RUN_PER_STOP: PiConfig = { ...structuredClone(CONFIG), cadence: { ...CONFIG.cadence, secondRunAfterStop: false } } as PiConfig;
/** The exercise rule on its own, without D-88's live "before" prediction. */
const EXERCISES_AFTER_STOP_ONLY: PiConfig = { ...ONE_RUN_PER_STOP, cadence: { ...ONE_RUN_PER_STOP.cadence, allowLiveBeforePrediction: false } } as PiConfig;

async function harness(agent: Step[], options: { json?: FakeScript["json"]; config?: PiConfig; verdicts?: FakeBuilderBridgeOptions["verdicts"] } = {}) {
  const fs = new InMemoryFileSystem();
  await fs.mkdir(REPO);
  await fs.writeFile(`${REPO}/add.js`, "function add(a,b){return a+b}\nmodule.exports = { add };\n");
  const clock = new FakeClock();
  const feed = new RecordingFeedSink();
  const model = new FakeTutorModel({ agent, json: options.json ?? [] });
  const builder = new FakeBuilderBridge({ hashAnswerKey, clock, ...(options.verdicts === undefined ? {} : { verdicts: options.verdicts }) });
  const app = createApp({
    hookServerPort: "off",
    fs,
    clock,
    spawn: new RecordedSpawns().spawn,
    model,
    builder,
    appDataDir: "/appdata/Pi",
    settingsPath: "/home/student/.claude/settings.json",
    repoRoot: REPO,
    demoMode: false,
    feed,
    // These scripted tests give one agent step per run, so a Stop starts one run unless a test turns
    // D-89's second run on (its own tests below).
    config: options.config ?? ONE_RUN_PER_STOP,
  });
  const started = await app.start();
  if (!started.ok) throw new Error(JSON.stringify(started.error));
  const o = app.orchestrator;
  const at = () => clock.nowIso();
  const send = async (event: BuilderEvent) => {
    o.handleBuilderEvent(event);
    await o.idle();
  };
  const h = {
    app,
    o,
    fs,
    clock,
    feed,
    model,
    builder,
    record: () => app.core.session.record.events(),
    stop: (testRuns: { command: string; exitCode: number; output: string }[] = []) => send({ kind: "turn-ended", endMessage: "Done.", testRuns, at: at() }),
    prompt: (text = "add a feature") => send({ kind: "prompt-sent", prompt: text, at: at() }),
    edit: (filePath = "add.js") => send({ kind: "file-changed", filePath, toolName: "Edit", at: at() }),
    cards: () => feed.cards(),
    last: () => feed.cards().at(-1) as CardView<Record<string, unknown>>,
    status: () => feed.lastStatus() as StatusView,
    agentMessages: () => model.requests.flatMap((r) => (r.method === "runAgent" ? [r.request.message] : [])),
    logLines: async () => {
      await app.core.log.flush();
      return (await fs.readText(app.core.log.filePath))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    },
    /** Stop, then the concept's "before" prediction, answered (the concept is now diagnosed). */
    diagnose: async (concept: string) => {
      await h.stop();
      const card = h.last();
      expect(card).toMatchObject({ type: "prediction", concept });
      await o.handleResponse(card.cardId, { choice: 0 });
      return card;
    },
  };
  return h;
}

const runs = (h: { model: FakeTutorModel }) => h.model.requests.filter((r) => r.method === "runAgent").length;

describe("SessionOrchestrator cadence (US-16)", () => {
  it("keeps exercises until Claude's turn ends: a live run is told no exercises, and the run after Stop shows one", async () => {
    const h = await harness([before(C), before(C)], { config: EXERCISES_AFTER_STOP_ONLY });
    await h.edit();
    expect(h.cards()).toEqual([]);
    expect(h.agentMessages()[0]).toContain(CONFIG.agentText.exercisesNotAllowed);
    await h.stop();
    expect(h.cards().map((c) => c.type)).toEqual(["prediction"]);
    expect(h.last().isExercise).toBe(true);
  });

  it("starts no live run for a file that isn't significant", async () => {
    const h = await harness([]);
    await h.edit("README.md");
    await h.edit("package-lock.json");
    expect(runs(h)).toBe(0);
  });

  it("shows explanations live while Claude works, up to the live limit, then starts no run until the turn ends (PACE-3)", async () => {
    const config = { ...structuredClone(ONE_RUN_PER_STOP), cadence: { ...ONE_RUN_PER_STOP.cadence, liveExplanationsPerTurn: 1 } } as PiConfig;
    const h = await harness([before(C), explain(C, "First"), show("data-graphic", C, { kind: "table", title: "Second", columns: ["a", "b"], rows: [["1", "2"]] })], { config });
    await h.diagnose(C);
    await h.prompt();
    await h.edit();
    await h.edit();
    expect(h.cards().map((c) => c.type)).toEqual(["prediction", "explanation"]);
    expect(runs(h)).toBe(2);
    expect(await h.logLines()).toContainEqual(expect.objectContaining({ kind: "cadence-limit", reason: "live-limit", liveShown: 1 }));
  });

  it("drops an exercise that was ready after a new prompt started the next turn, and logs why", async () => {
    const promptDuringRun = () => {
      h.o.handleBuilderEvent({ kind: "prompt-sent", prompt: "next", at: h.clock.nowIso() });
      return before(C);
    };
    const h = await harness([promptDuringRun], { config: EXERCISES_AFTER_STOP_ONLY });
    await h.stop();
    expect(h.cards()).toEqual([]);
    expect(await h.logLines()).toContainEqual(expect.objectContaining({ kind: "card-dropped", reason: "cadence", cadence: "exercise-before-stop" }));
  });

  it("shows at most two exercises per turn; the third run is told the limit is used, and that is logged", async () => {
    const h = await harness([before(C), mc(C), mc(C, "A third exercise?")]);
    await h.diagnose(C);
    await h.edit();
    await h.edit();
    expect(h.cards().filter((c) => c.isExercise)).toHaveLength(CONFIG.cadence.exercisesPerTurn);
    expect(h.agentMessages()[2]).toContain(CONFIG.agentText.exercisesNotAllowed);
    expect(await h.logLines()).toContainEqual(expect.objectContaining({ kind: "cadence-limit", reason: "turn-limit" }));
  });

  it("resets the turn's counters on the next prompt", async () => {
    const h = await harness([before(C), mc(C), mc(C, "Next turn's question?")]);
    await h.diagnose(C);
    await h.edit();
    await h.prompt();
    await h.stop();
    expect(h.cards().filter((c) => c.isExercise)).toHaveLength(3);
  });
});

describe("SessionOrchestrator repeated explanations (RUN-5)", () => {
  it("shows one explanation of a concept until the student answers again, however many runs are queued", async () => {
    const h = await harness([before(C), explain(C, "One"), explain(C, "Two"), mc(C), explain(C, "Three")]);
    await h.diagnose(C);
    await h.edit();
    await h.edit();
    expect(h.cards().map((c) => c.type)).toEqual(["prediction", "explanation"]);
    expect(h.agentMessages()[2]).toContain("already explained with explanation");
    await h.edit();
    await h.o.handleResponse(h.last().cardId, { choice: 1 });
    await h.prompt();
    await h.edit();
    expect(h.cards().map((c) => c.type)).toEqual(["prediction", "explanation", "multiple-choice", "explanation"]);
  });
});

describe("SessionOrchestrator responses (US-18, US-19, US-21, US-22)", () => {
  it("grades only the first response (US-18) and saves it to the record", async () => {
    const h = await harness([before(C), mc(C)]);
    await h.diagnose(C);
    await h.edit();
    const card = h.last();
    const [first, second] = await Promise.all([h.o.handleResponse(card.cardId, { choice: 0 }), h.o.handleResponse(card.cardId, { choice: 1 })]);
    expect(first).toMatchObject({ ok: true, value: { kind: "right-wrong", correct: true } });
    expect(second).toEqual({ ok: false, error: "already-graded" });
    expect(h.record().filter((e) => e.kind === "graded" && e.cardId === card.cardId)).toHaveLength(1);
    expect(h.last().state).toMatchObject({ phase: "answered", response: { choice: 0 }, offeredActions: ["dispute"] });
  });

  it("refuses a response that isn't valid, to a card that isn't there, or to a display-only card", async () => {
    const h = await harness([before(C), explain(C)]);
    await h.stop();
    expect(await h.o.handleResponse(h.last().cardId, { choice: 9 })).toEqual({ ok: false, error: "invalid-response" });
    expect(await h.o.handleResponse("nope", { choice: 0 })).toEqual({ ok: false, error: "unknown-card" });
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    expect(await h.o.handleResponse(h.last().cardId, { text: "hi" })).toEqual({ ok: false, error: "invalid-response" });
  });

  it("saves a before prediction as 'before' without grading it, then judges it when the actual result is added (US-21)", async () => {
    const h = await harness([before(C)]);
    await h.stop();
    const card = h.last();
    await h.o.handleResponse(card.cardId, { choice: 0 });
    expect(h.record()).toContainEqual(expect.objectContaining({ kind: "prediction-made", cardId: card.cardId, phase: "before" }));
    expect(h.last().state.grade).toBeUndefined();
    const result = await h.o.addActualResult(card.cardId, { text: "3" });
    expect(result).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
    expect(h.last().state).toMatchObject({ phase: "answered", actualResult: { text: "3", source: "student" }, response: { choice: 0 }, grade: { outcome: "right" } });
    expect(h.model.requests.filter((r) => r.method === "generateJson")).toHaveLength(0);
  });

  it("refuses an actual result that is empty, too long, before a prediction is locked in, or added twice", async () => {
    const h = await harness([before(C)]);
    await h.stop();
    const id = h.last().cardId;
    expect(await h.o.addActualResult(id, { text: "3" })).toEqual({ ok: false, error: "invalid-response" });
    await h.o.handleResponse(id, { choice: 0 });
    expect(await h.o.addActualResult(id, { text: "   " })).toEqual({ ok: false, error: "invalid-response" });
    expect(await h.o.addActualResult(id, { text: "x".repeat(CONFIG.cards.actualResultMaxChars + 1) })).toEqual({ ok: false, error: "invalid-response" });
    await h.o.addActualResult(id, { text: "3" });
    expect(await h.o.addActualResult(id, { text: "12" })).toEqual({ ok: false, error: "already-graded" });
  });

  it("takes the actual result from a test run Claude already did (FR-5.3), never by running code", async () => {
    const h = await harness([before(C), nothing], { json: [{ value: { outcome: "wrong" } }] });
    await h.stop();
    const id = h.last().cardId;
    await h.o.handleResponse(id, { choice: 1 });
    await h.prompt();
    await h.stop([{ command: "npm test", exitCode: 0, output: "add(1, 2) = 3 ok" }]);
    await h.o.idle();
    const state = h.feed.card(id)?.state;
    expect(state?.actualResult).toMatchObject({ source: "builder-test-run" });
    expect(state?.actualResult?.text).toContain("npm test");
    expect(state?.grade).toEqual({ kind: "prediction", outcome: "wrong" });
  });

  it("keeps the end of a long test run, where the pass or fail summary is (TST-1)", async () => {
    const h = await harness([before(C), nothing], { json: [{ value: { outcome: "wrong" } }] });
    await h.stop();
    const id = h.last().cardId;
    await h.o.handleResponse(id, { choice: 1 });
    await h.prompt();
    await h.stop([{ command: "npm test", exitCode: 1, output: `${"x".repeat(3_900)}\n3 failed, 2 passed` }]);
    await h.o.idle();
    const text = h.feed.card(id)?.state.actualResult?.text ?? "";
    expect(text).toMatch(/^Claude ran `npm test` and it exited with code 1/);
    expect(text.endsWith("3 failed, 2 passed")).toBe(true);
    const judged = h.model.lastRequest;
    expect(judged?.method === "generateJson" && judged.request.user).toContain("3 failed, 2 passed");
  });

  it("testRunText never passes the card's limit, and keeps the exit code and the end of the output (property)", () => {
    const max = CONFIG.cards.actualResultMaxChars;
    const text = (maxLength: number) => fc.string({ maxLength, size: "max" });
    fc.assert(
      fc.property(text(max * 2), fc.integer({ min: 0, max: 255 }), text(max * 2), (command, exitCode, output) => {
        const shown = testRunText({ command, exitCode, output });
        expect(shown.length).toBeLessThanOrEqual(max);
        expect(shown).toContain(`exited with code ${exitCode}`);
        const tail = output.slice(-500);
        expect(shown.endsWith(tail)).toBe(true);
        // The command gets up to half of the room the fixed wording leaves, and is whole within it.
        const wording = testRunText({ command: "", exitCode, output: "" }).length;
        if (command.length <= Math.floor((max - wording) / 2)) expect(shown).toContain(command);
      }),
    );
  });

  describe("a test Claude ran before the student locked in (TST-2 to TST-4, US-21)", () => {
    const testRun = { command: "npm test", exitCode: 0, output: "add(1, 2) = 3 ok" };

    it("is the prediction's actual result as soon as it is locked in", async () => {
      const h = await harness([before(C)], { json: [{ value: { outcome: "wrong" } }] });
      await h.stop([testRun]);
      const id = h.last().cardId;
      await h.o.handleResponse(id, { choice: 1 });
      await h.o.idle();
      expect(h.feed.card(id)?.state).toMatchObject({ actualResult: { source: "builder-test-run" }, grade: { kind: "prediction", outcome: "wrong" } });
    });

    it("leaves the card waiting for a typed result when it doesn't settle the prediction", async () => {
      const h = await harness([before(C)], { json: [{ value: { outcome: "no-result" } }] });
      await h.stop([testRun]);
      const id = h.last().cardId;
      await h.o.handleResponse(id, { choice: 1 });
      await h.o.idle();
      expect(h.feed.card(id)?.state).toMatchObject({ phase: "answered" });
      expect(h.feed.card(id)?.state.actualResult).toBeUndefined();
      expect((await h.o.addActualResult(id, { text: "3" })).ok).toBe(true);
    });

    it("isn't used once a new prompt has started, because the code is about to change", async () => {
      const h = await harness([before(C)]);
      await h.stop([testRun]);
      const id = h.last().cardId;
      await h.prompt();
      await h.o.handleResponse(id, { choice: 1 });
      await h.o.idle();
      expect(h.feed.card(id)?.state.actualResult).toBeUndefined();
      expect(h.model.requests.filter((r) => r.method === "generateJson")).toEqual([]);
    });

    it("settles an 'after' prediction, and the summary waits for the judgement (US-29)", async () => {
      const h = await harness([before(C), after(C)], { json: [{ value: { outcome: "right" } }, { value: { outcome: "right" } }] });
      await h.stop([testRun]);
      await h.o.handleResponse(h.last().cardId, { choice: 1 });
      await h.o.idle();
      await h.o.endSession();
      const card = h.last();
      expect((card.fields as { phase?: string }).phase).toBe("after");
      await h.o.handleResponse(card.cardId, { choice: 1 });
      await h.o.idle();
      expect(h.feed.card(card.cardId)?.state.grade).toEqual({ kind: "prediction", outcome: "right" });
      expect(h.last().fields).toMatchObject({ metrics: { prediction: { beforeRight: 1, afterRight: 1, pairs: 1 } } });
    });
  });

  it("records Skip as skipped, not wrong; the question is listed as skipped and isn't asked again (US-22)", async () => {
    const question = `Which value does add return? (${C})`;
    const h = await harness([before(C), mc(C, question), mc(C, question)]);
    await h.diagnose(C);
    await h.edit();
    const card = h.last();
    expect(await h.o.handleCardAction(card.cardId, "skip")).toEqual({ ok: true, value: undefined });
    expect(h.last().state).toMatchObject({ phase: "answered", grade: { kind: "skipped", reason: "student" } });
    expect(h.record()).toContainEqual(expect.objectContaining({ kind: "skipped", cardId: card.cardId, reason: "student" }));
    expect(h.record().some((e) => e.kind === "graded" && e.cardId === card.cardId)).toBe(false);
    await h.prompt();
    await h.stop();
    expect(h.agentMessages().at(-1)).toContain("(skipped)");
    expect(h.cards()).toHaveLength(2);
    expect(await h.o.handleCardAction(card.cardId, "skip")).toEqual({ ok: false, error: "not-allowed" });
  });

  it("records a quick-time countdown that ran out as a skip for timeout", async () => {
    const quick = show("quick-time", C, { question: "Quick: what does add return?", options: ["sum", "product", "nothing", "string"], correctIndex: 0, explanation: "sum", needsBuilderVerification: false, codeRef: CODE });
    const h = await harness([before(C), quick]);
    await h.diagnose(C);
    await h.edit();
    expect(await h.o.handleResponse(h.last().cardId, { timedOut: true })).toEqual({ ok: true, value: { kind: "skipped", reason: "timeout" } });
    expect(h.record()).toContainEqual(expect.objectContaining({ kind: "skipped", reason: "timeout" }));
  });

  it("gives 'partly' one follow-up from the agent, then is done (US-19)", async () => {
    const h = await harness([before(C), written(C), mc(C, "Follow-up: what does add return?")], { json: [{ value: { hit: [1] } }] });
    await h.diagnose(C);
    await h.edit();
    const card = h.last();
    const graded = await h.o.handleResponse(card.cardId, { text: "it adds a and b" });
    expect(graded).toMatchObject({ ok: true, value: { kind: "checklist", verdict: "partly" } });
    await h.o.idle();
    expect(h.agentMessages().at(-1)).toContain("Next step: partly-follow-up");
    expect(h.cards()).toHaveLength(3);
    expect(h.feed.card(card.cardId)?.state.offeredActions).toEqual(["dispute"]);
  });

  it("keeps the answer when grading fails, says grading will retry, then grades it and clears the model notice (US-19, US-28)", async () => {
    const h = await harness([before(C), written(C)], {
      json: [{ error: { kind: "network", retriable: true, message: "offline" } }, { value: { hit: [1, 2] } }],
    });
    await h.diagnose(C);
    await h.edit();
    const id = h.last().cardId;
    expect(await h.o.handleResponse(id, { text: "it adds a and b and returns it" })).toEqual({ ok: false, error: "grading-pending" });
    expect(h.last().state).toMatchObject({ phase: "grading", response: { text: "it adds a and b and returns it" }, notice: "grading-will-retry" });
    expect(h.status().modelUnavailable).toBe(true);
    await h.clock.advance(CONFIG.session.gradingRetryMs);
    await h.o.idle();
    expect(h.feed.card(id)?.state).toMatchObject({ phase: "answered", grade: { verdict: "got-it" } });
    expect(h.feed.card(id)?.state.notice).toBeUndefined();
    expect(h.status().modelUnavailable).toBe(false);
  });
});

describe("SessionOrchestrator recovery (US-25, US-26)", () => {
  async function wrongAnswer(agent: Step[]) {
    const h = await harness([before(C), mc(C), ...agent]);
    await h.diagnose(C);
    await h.edit();
    const card = h.last();
    await h.o.handleResponse(card.cardId, { choice: 2 });
    return { h, card };
  }

  it("offers Show me the answer and Drill down after a wrong answer, and the answer with why on request", async () => {
    const { h, card } = await wrongAnswer([]);
    expect(h.last().state.offeredActions).toEqual(expect.arrayContaining(["show-answer", "drill-down", "dispute"]));
    expect(await h.o.handleCardAction(card.cardId, "show-answer")).toEqual({ ok: true, value: undefined });
    expect(h.last().state.revealed).toEqual({ correctAnswer: "the sum", explanation: "It adds a and b." });
    expect(h.last().state.offeredActions).not.toContain("drill-down");
    expect(await h.o.handleCardAction(card.cardId, "drill-down")).toEqual({ ok: false, error: "not-allowed" });
  });

  it("drills down with two follow-ups and one retest from the agent, then reveals the answer either way", async () => {
    const { h, card } = await wrongAnswer([mc(C, "Step 1: what is a?"), mc(C, "Step 2: what is b?"), mc(C, "Retest: what does add(5, 5) return?")]);
    await h.o.handleCardAction(card.cardId, "drill-down");
    await h.o.idle();
    for (let step = 0; step < 3; step++) {
      await h.o.handleResponse(h.last().cardId, { choice: step === 2 ? 1 : 0 });
      await h.o.idle();
    }
    const nextSteps = h.agentMessages().slice(2);
    expect(nextSteps.map((m) => /Next step: (\S+)/.exec(m)?.[1])).toEqual(["drill-down-question", "drill-down-question", "retest"]);
    expect(h.cards()).toHaveLength(5);
    expect(h.feed.card(card.cardId)?.state.revealed).toEqual({ correctAnswer: "the sum", explanation: "It adds a and b." });
    expect(runs(h)).toBe(5);
  });

  it("reveals the answer and ends the drill-down when the Haiku cap is reached mid-way", async () => {
    const { h, card } = await wrongAnswer([mc(C, "Step 1: what is a?")]);
    await h.o.handleCardAction(card.cardId, "drill-down");
    await h.o.idle();
    while (h.app.core.ledger.tryReserve("haikuUsd", CONFIG.caps.haikuUsd).ok);
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.o.idle();
    expect(runs(h)).toBe(3);
    expect(h.feed.card(card.cardId)?.state.revealed).toBeDefined();
  });

  it("reveals the answer when the agent can't make the next drill step", async () => {
    const { h, card } = await wrongAnswer([nothing]);
    await h.o.handleCardAction(card.cardId, "drill-down");
    await h.o.idle();
    expect(h.feed.card(card.cardId)?.state.revealed).toBeDefined();
  });

  it("starts a drill-down offer after 'not yet' too", async () => {
    const h = await harness([before(C), written(C)], { json: [{ value: { hit: [] } }] });
    await h.diagnose(C);
    await h.edit();
    await h.o.handleResponse(h.last().cardId, { text: "no idea" });
    expect(h.last().state.offeredActions).toEqual(expect.arrayContaining(["show-answer", "drill-down"]));
    await h.o.handleCardAction(h.last().cardId, "show-answer");
    expect(h.last().state.revealed?.correctAnswer).toBe(`adds a and b${CONFIG.sessionText.checklistRevealSeparator}returns the result`);
  });

  it("marks a disputed grade in the record, rechecks nothing and calls no Builder (US-26)", async () => {
    const { h, card } = await wrongAnswer([]);
    const modelCalls = h.model.requests.length;
    expect(await h.o.handleCardAction(card.cardId, "dispute")).toEqual({ ok: true, value: undefined });
    expect(h.last().state.disputed).toBe(true);
    expect(h.record()).toContainEqual(expect.objectContaining({ kind: "disputed", cardId: card.cardId }));
    expect(h.model.requests.length).toBe(modelCalls);
    expect(h.builder.calls).toEqual([]);
    expect(await h.o.handleCardAction(card.cardId, "dispute")).toEqual({ ok: false, error: "not-allowed" });
    await h.o.endSession();
    const summary = h.last();
    expect(summary.type).toBe("session-summary");
    expect((summary.fields as { disputes: unknown[] }).disputes).toEqual([{ cardId: card.cardId, concept: C, type: "multiple-choice" }]);
  });

  it("closes a card and records how long it was open", async () => {
    const h = await harness([before(C)]);
    await h.stop();
    await h.clock.advance(4_000);
    expect(await h.o.handleCardAction(h.last().cardId, "close")).toEqual({ ok: true, value: undefined });
    expect(h.last().state.phase).toBe("closed");
    expect(h.record()).toContainEqual(expect.objectContaining({ kind: "card-closed", openMs: 4_000 }));
    expect(await h.o.handleCardAction(h.last().cardId, "accept-video")).toEqual({ ok: false, error: "not-allowed" });
  });
});

describe("SessionOrchestrator End session (US-29, US-31, US-27)", () => {
  it("shows an 'after' prediction for each covered concept, then the summary once each is done", async () => {
    const h = await harness([before(C), before(D), after(C), after(D)]);
    await h.diagnose(C);
    await h.prompt();
    await h.diagnose(D);
    await h.o.endSession();
    const afterCards = h.cards().filter((c) => (c.fields as { phase?: string }).phase === "after");
    expect(afterCards.map((c) => c.concept)).toEqual([C, D]);
    const endMessages = h.agentMessages().slice(2);
    expect(endMessages[0]).toContain(`What does add(1, 2) return? (${C})`);
    expect(h.cards().some((c) => c.type === "session-summary")).toBe(false);
    await h.o.handleCardAction(afterCards[1]!.cardId, "skip");
    await h.o.handleResponse(afterCards[0]!.cardId, { choice: 0 });
    expect(h.cards().some((c) => c.type === "session-summary")).toBe(false);
    await h.o.addActualResult(afterCards[0]!.cardId, { text: "4" });
    const summary = h.last();
    expect(summary.type).toBe("session-summary");
    const fields = summary.fields as { concepts: { concept: string; before: string; after: string }[] };
    expect(fields.concepts).toEqual([
      expect.objectContaining({ concept: C, before: "no-result", after: "right" }),
      expect.objectContaining({ concept: D, before: "no-result", after: "skipped" }),
    ]);
    expect(h.status().sessionEnded).toBe(true);
  });

  it("gives each 'after' run its own trigger time, so a later one isn't dropped by the latency limit", async () => {
    // Each run takes most of the limit; one shared trigger time would push the second run past it.
    const slow = (concept: string, ms: number) => async () => {
      await h.clock.advance(ms);
      return after(concept);
    };
    const h = await harness([before(C), before(D), slow(C, CONFIG.latency.cardReadyMs - 1), slow(D, 2)]);
    await h.diagnose(C);
    await h.prompt();
    await h.diagnose(D);
    await h.o.endSession();
    expect(h.cards().filter((c) => (c.fields as { phase?: string }).phase === "after")).toHaveLength(2);
  });

  it("ignores Builder activity after End session", async () => {
    const h = await harness([]);
    await h.o.endSession();
    await h.edit();
    await h.stop();
    expect(runs(h)).toBe(0);
  });

  it("with no concepts taught, shows a zero summary with no model call and no error", async () => {
    const h = await harness([]);
    await h.o.endSession();
    const summary = h.last();
    expect(summary.type).toBe("session-summary");
    expect(summary.fields).toMatchObject({ concepts: [], cardsAnswered: 0, metrics: { prediction: { pairs: 0 }, efficiency: { predictionGain: 0 } } });
    expect(h.model.requests).toEqual([]);
    expect(await h.o.handleResponse(summary.cardId, {})).toEqual({ ok: false, error: "invalid-response" });
  });

  it("at the Haiku cap: starts no run, shows the notice once, and End session and the summary still work with no more Haiku (US-27)", async () => {
    const h = await harness([before(C)]);
    await h.diagnose(C);
    while (h.app.core.ledger.tryReserve("haikuUsd", CONFIG.caps.haikuUsd).ok);
    const calls = h.model.requests.length;
    await h.edit();
    await h.prompt();
    await h.stop();
    expect(h.model.requests.length).toBe(calls);
    expect(h.status().capsReached).toContain("haikuUsd");
    expect((await h.logLines()).filter((l) => l.kind === "haiku-cap-notice")).toHaveLength(1);
    await h.o.endSession();
    expect(h.model.requests.length).toBe(calls);
    const fields = h.last().fields as { concepts: { after: string }[] };
    expect(h.last().type).toBe("session-summary");
    expect(fields.concepts[0]?.after).toBe("not-asked");
  });

  it("still grades a card that was open when the session ended, and a miss shows the answer (END-1)", async () => {
    const h = await harness([before(C), mc(C), after(C)]);
    await h.diagnose(C);
    await h.edit();
    const open = h.last();
    await h.o.endSession();
    expect(h.last()).toMatchObject({ type: "prediction", fields: { phase: "after" } });
    expect(await h.o.handleResponse(open.cardId, { choice: 1 })).toMatchObject({ ok: true, value: { kind: "right-wrong", correct: false } });
    expect(h.feed.card(open.cardId)?.state).toMatchObject({ phase: "answered", offeredActions: ["dispute", "show-answer", "drill-down"] });
    expect(await h.o.handleCardAction(open.cardId, "drill-down")).toMatchObject({ ok: true });
    expect(h.feed.card(open.cardId)?.state.revealed).toMatchObject({ correctAnswer: expect.stringContaining("the sum") });
    expect(runs(h)).toBe(3);
  });

  it("still grades an earlier prediction when its result is typed after the session ended (END-1)", async () => {
    const h = await harness([before(C), after(C)]);
    const open = await h.diagnose(C);
    await h.o.endSession();
    expect(await h.o.addActualResult(open.cardId, { text: "3" })).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
    await h.o.handleCardAction(h.last().cardId, "skip");
    expect(h.last()).toMatchObject({ type: "session-summary", fields: { concepts: [expect.objectContaining({ concept: C, before: "right", after: "skipped" })] } });
  });

  it("updates the summary when a card is answered after it appeared, and keeps one summary card (LBL-2)", async () => {
    const h = await harness([before(C), nothing]);
    await h.stop();
    const open = h.last();
    await h.o.endSession();
    const summary = h.last();
    expect(summary).toMatchObject({ type: "session-summary", fields: { cardsAnswered: 0 } });
    await h.o.handleResponse(open.cardId, { choice: 0 });
    await h.o.addActualResult(open.cardId, { text: "3" });
    const summaries = h.cards().filter((c) => c.type === "session-summary");
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ cardId: summary.cardId, shownAt: summary.shownAt, fields: { cardsAnswered: 1, concepts: [expect.objectContaining({ before: "right" })] } });
    await h.o.handleCardAction(open.cardId, "dispute");
    expect(h.feed.card(summary.cardId)).toMatchObject({ fields: { disputes: [expect.objectContaining({ cardId: open.cardId })] } });
    // Closing the summary itself changes nothing in it, so it stays closed.
    await h.o.handleCardAction(summary.cardId, "close");
    await h.o.handleCardAction(open.cardId, "close");
    expect(h.feed.card(summary.cardId)?.state.phase).toBe("closed");
  });
});

describe("SessionOrchestrator status and state (US-17, US-28, US-08, US-23)", () => {
  it("shows 'preparing' while a run is busy and clears it when the run ends", async () => {
    let seen: boolean | undefined;
    const h = await harness([
      () => {
        seen = h.status().preparing;
        return before(C);
      },
    ]);
    await h.stop();
    expect(seen).toBe(true);
    expect(h.status().preparing).toBe(false);
  });

  it("drops a card not ready within its limit: the indicator clears, no model notice, and the drop is logged (US-17)", async () => {
    const h = await harness([
      async () => {
        await h.clock.advance(CONFIG.latency.cardReadyMs + 1);
        return before(C);
      },
    ]);
    await h.stop();
    expect(h.cards()).toEqual([]);
    expect(h.status()).toMatchObject({ preparing: false, modelUnavailable: false });
    expect(await h.logLines()).toContainEqual(expect.objectContaining({ kind: "card-dropped", reason: "latency-limit" }));
  });

  it("shows the model notice after a failed run and clears it on the next successful run, with no student action", async () => {
    const h = await harness([{ error: { kind: "network", retriable: true, message: "offline" } }, before(C)]);
    await h.stop();
    expect(h.status().modelUnavailable).toBe(true);
    await h.prompt();
    await h.stop();
    expect(h.status().modelUnavailable).toBe(false);
    expect(h.cards()).toHaveLength(1);
  });

  it("marks a card 'code changed' at once, even while a run is busy (US-23)", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const h = await harness([
      before(C),
      async () => {
        await gate;
        return nothing;
      },
      nothing,
    ]);
    await h.stop();
    const id = h.last().cardId;
    h.o.handleBuilderEvent({ kind: "file-changed", filePath: "add.js", toolName: "Edit", at: h.clock.nowIso() });
    h.o.handleBuilderEvent({ kind: "file-changed", filePath: "add.js", toolName: "Edit", at: h.clock.nowIso() });
    await new Promise((r) => setImmediate(r));
    expect(h.feed.card(id)?.codeChanged).toBe(true);
    release();
    await h.o.idle();
  });

  it("gives the agent the learning record summary as its only state (FR-0.5)", async () => {
    const h = await harness([before(C), nothing]);
    await h.diagnose(C);
    await h.edit();
    const message = h.agentMessages().at(-1) ?? "";
    expect(message).toContain(`${C}: not-yet-shown, next: practice`);
  });

  it("keeps the record and feed through a Claude Code restart or /clear; a new app starts empty (US-08)", async () => {
    const h = await harness([before(C), nothing]);
    await h.diagnose(C);
    const before_ = { cards: h.cards().length, events: h.record().length };
    await h.prompt("/clear");
    expect(h.cards()).toHaveLength(before_.cards);
    expect(h.record().length).toBeGreaterThanOrEqual(before_.events);
    const fresh = await harness([]);
    expect(fresh.record()).toEqual([]);
    expect(fresh.o.snapshot().cards).toEqual([]);
  });

  it("snapshot() gives every card in order and the current status", async () => {
    const h = await harness([before(C)]);
    await h.stop();
    const snap = h.o.snapshot();
    expect(snap.cards.map((c) => c.cardId)).toEqual(h.cards().map((c) => c.cardId));
    expect(snap.status.budget.haikuUsd.limit).toBe(CONFIG.caps.haikuUsd);
  });

  it("only the orchestrator writes the feed: a sink that throws doesn't stop the loop", async () => {
    const h = await harness([before(C)]);
    h.app.core.session.feed.connect({
      cardAdded: () => {
        throw new Error("window gone");
      },
      cardUpdated: () => undefined,
      statusChanged: () => undefined,
      feedReset: () => undefined,
    });
    await h.stop();
    expect(h.cards()).toHaveLength(1);
  });
});

const withCadence = (cadence: Partial<PiConfig["cadence"]>): PiConfig => ({ ...structuredClone(CONFIG), cadence: { ...CONFIG.cadence, ...cadence } }) as PiConfig;

describe("SessionOrchestrator, review fixes (J1, US-14, US-16, US-21, US-23, US-07)", () => {
  it("J1 step 3: a new concept's first live run shows its before prediction while Claude works, counted as a live card (D-88)", async () => {
    const h = await harness([before(C), explain(C)]);
    await h.edit();
    expect(h.cards().map((c) => [c.type, (c.fields as { phase?: string }).phase])).toEqual([["prediction", "before"]]);
    expect(h.agentMessages()[0]).toContain(CONFIG.agentText.liveBeforePredictionAllowed);
    // The concept is now diagnosed, so the next live run can explain it.
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    expect(h.cards().map((c) => c.type)).toEqual(["prediction", "explanation"]);
  });

  it("keeps the before prediction until Stop when allowLiveBeforePrediction is off", async () => {
    const h = await harness([before(C), before(C)], { config: withCadence({ allowLiveBeforePrediction: false }) });
    await h.edit();
    expect(h.cards()).toEqual([]);
    await h.stop();
    expect(h.cards().map((c) => c.type)).toEqual(["prediction"]);
  });

  it("J1 step 7 / US-16: one Stop can give two exercises, and the limit still holds (D-89)", async () => {
    const h = await harness([before(C), before(D), mc(C)], { config: CONFIG });
    await h.stop();
    expect(h.cards().filter((c) => c.isExercise).map((c) => c.concept)).toEqual([C, D]);
    expect(runs(h)).toBe(2);
    // A later edit in the same turn is told the limit is used.
    await h.edit();
    expect(h.cards().filter((c) => c.isExercise)).toHaveLength(CONFIG.cadence.exercisesPerTurn);
    expect(h.agentMessages()[2]).toContain(CONFIG.agentText.exercisesNotAllowed);
  });

  it("starts no second run after Stop when the first showed nothing, or when secondRunAfterStop is off", async () => {
    const quiet = await harness([nothing], { config: CONFIG });
    await quiet.stop();
    expect(runs(quiet)).toBe(1);
    const off = await harness([before(C), before(D)], { config: withCadence({ secondRunAfterStop: false }) });
    await off.stop();
    expect(runs(off)).toBe(1);
  });

  it("US-21: a test run that doesn't settle a prediction leaves it waiting for a typed result", async () => {
    const h = await harness([before(C), nothing, nothing], { json: [{ value: { outcome: "no-result" } }], config: withCadence({ secondRunAfterStop: false }) });
    await h.diagnose(C);
    const card = h.cards()[0] as CardView<unknown>;
    await h.stop([{ command: "npm test -- other.test.js", exitCode: 0, output: "1 passing" }]);
    await h.o.idle();
    const state = h.feed.card(card.cardId)?.state;
    expect(state?.actualResult).toBeUndefined();
    expect(state?.grade).toBeUndefined();
    expect(state?.phase).toBe("answered");
    expect(await h.o.addActualResult(card.cardId, { text: "3" })).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
  });

  it("US-23: a card's file changed without an Edit event (Bash, the student's editor) gets the note when it is graded", async () => {
    const h = await harness([before(C), written(C)], { json: [{ value: { hit: [1] } }] });
    await h.diagnose(C);
    await h.prompt();
    await h.stop();
    const card = h.last();
    expect(card.type).toBe("written-response");
    await h.fs.writeFile(`${REPO}/add.js`, "const add = (a, b) => a - b;\n");
    await h.o.handleResponse(card.cardId, { text: "It adds a and b." });
    await h.o.idle();
    expect(h.feed.card(card.cardId)?.codeChanged).toBe(true);
  });

  it("US-14 warning: a deleted file gets the 'code changed' note at the next Stop", async () => {
    const h = await harness([before(C), nothing]);
    await h.diagnose(C);
    const card = h.last();
    await h.fs.remove(`${REPO}/add.js`);
    await h.stop();
    expect(h.feed.card(card.cardId)?.codeChanged).toBe(true);
  });

  it("US-07 / US-28: when the Builder throws, the card is dropped and the next event still teaches", async () => {
    let calls = 0;
    const verdicts = () => {
      calls += 1;
      if (calls === 1) throw new Error("claude crashed");
      return { verdict: "agrees" as const };
    };
    const flagged = show("multiple-choice", C, { question: "Which value does add return?", options: ["the sum", "the product", "nothing", "a string"], correctIndex: 0, explanation: "It adds.", needsBuilderVerification: true, codeRef: CODE });
    const h = await harness([before(C), flagged, mc(C, "Does add change its inputs?")], { verdicts, config: withCadence({ secondRunAfterStop: false }) });
    await h.diagnose(C);
    await h.prompt();
    await h.stop();
    expect(h.cards().filter((c) => c.type === "multiple-choice")).toEqual([]);
    await h.prompt();
    await h.stop();
    expect(h.cards().filter((c) => c.type === "multiple-choice")).toHaveLength(1);
    expect(h.status()).toMatchObject({ modelUnavailable: false, preparing: false, waiting: 0 });
  });
});
