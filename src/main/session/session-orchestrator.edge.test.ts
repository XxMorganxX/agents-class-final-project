/**
 * Edge cases for C9 found in the U5 verification: what happens to work that is still in flight when
 * the student presses End session. The run or grading call was started before the end and finishes
 * after it.
 */
import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, FakeClock, FakeTutorModel, InMemoryFileSystem, RecordedSpawns, RecordingFeedSink, type FakeAgentStep, type FakeScript } from "../../../test/fakes";
import { FIXTURE_REPO_ROOT } from "../../../test/fixtures/hooks";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { CardView } from "../../shared/schemas";
import { createApp } from "../app";
import { hashAnswerKey } from "../builder-bridge/answer-key";
import type { RunAgentRequest } from "../tutor/tutor-model";

const REPO = FIXTURE_REPO_ROOT;
const CODE = { filePath: "add.js", startLine: 1, endLine: 1 };
const C = "event-handlers";

type Step = FakeAgentStep | ((request: RunAgentRequest) => FakeAgentStep | Promise<FakeAgentStep>);

const show = (type: string, concept: string, fields: Record<string, unknown>): FakeAgentStep => ({ toolCalls: [{ name: "show_component", params: { type, concept, fields } }] });
const before = (concept: string) => show("prediction", concept, { phase: "before", situation: `What does add(1, 2) return? (${concept})`, options: ["3", "12"], codeRef: CODE });
const after = (concept: string) => show("prediction", concept, { phase: "after", situation: `New case for ${concept}: add(2, 2)?`, options: ["4", "22"], codeRef: CODE });
const mc = (concept: string, question = `Which value does add return? (${concept})`) =>
  show("multiple-choice", concept, { question, options: ["the sum", "the product", "nothing", "a string"], correctIndex: 0, explanation: "It adds a and b.", needsBuilderVerification: false, codeRef: CODE });
const written = (concept: string) => show("written-response", concept, { prompt: `Explain add in your own words (${concept})`, checklist: ["adds a and b", "returns the result"], codeRef: CODE });

async function harness(agent: Step[], json: FakeScript["json"] = []) {
  const fs = new InMemoryFileSystem();
  await fs.mkdir(REPO);
  await fs.writeFile(`${REPO}/add.js`, "function add(a,b){return a+b}\nmodule.exports = { add };\n");
  const clock = new FakeClock();
  const feed = new RecordingFeedSink();
  const model = new FakeTutorModel({ agent, json });
  const app = createApp({
    hookServerPort: "off",
    fs,
    clock,
    spawn: new RecordedSpawns().spawn,
    model,
    builder: new FakeBuilderBridge({ hashAnswerKey, clock }),
    appDataDir: "/appdata/Pi",
    settingsPath: "/home/student/.claude/settings.json",
    repoRoot: REPO,
    demoMode: false,
    feed,
    // One scripted agent step per run: a Stop starts one run (D-89's second run is tested elsewhere).
    config: { ...structuredClone(CONFIG), cadence: { ...CONFIG.cadence, secondRunAfterStop: false } } as PiConfig,
  });
  const started = await app.start();
  if (!started.ok) throw new Error(JSON.stringify(started.error));
  const o = app.orchestrator;
  const stop = async () => {
    o.handleBuilderEvent({ kind: "turn-ended", endMessage: "Done.", testRuns: [], at: clock.nowIso() });
    await o.idle();
  };
  return {
    app,
    o,
    clock,
    feed,
    model,
    stop,
    edit: async () => {
      o.handleBuilderEvent({ kind: "file-changed", filePath: "add.js", toolName: "Edit", at: clock.nowIso() });
      await o.idle();
    },
    cards: () => feed.cards(),
    last: () => feed.cards().at(-1) as CardView<Record<string, unknown>>,
    record: () => app.core.session.record.events(),
    logLines: async () => {
      await app.core.log.flush();
      return (await fs.readText(app.core.log.filePath))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    },
  };
}

type Summary = { concepts: { concept: string; label: string; before: string; after: string }[] };

describe("SessionOrchestrator: work in flight when End session is pressed", () => {
  it("drops a Builder card whose run was still busy when End session was pressed, and logs why", async () => {
    let ending: Promise<void> | undefined;
    const h = await harness([
      () => {
        ending = h.o.endSession();
        return before(C);
      },
    ]);
    await h.stop();
    await ending;
    expect(h.cards().map((c) => c.type)).toEqual(["session-summary"]);
    expect(h.record().some((e) => e.kind === "question-asked")).toBe(false);
    expect((h.last().fields as Summary).concepts).toEqual([]);
    expect(await h.logLines()).toContainEqual(expect.objectContaining({ kind: "card-dropped", reason: "session-ended", componentType: "prediction" }));
  });

  it("drops a drill step whose run was still busy when End session was pressed, and reveals the parent's answer", async () => {
    let ending: Promise<void> | undefined;
    const h = await harness([
      before(C),
      mc(C),
      () => {
        ending = h.o.endSession();
        return mc(C, "Step 1: what is a?");
      },
      after(C),
    ]);
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    const parent = h.last();
    expect(parent.type).toBe("multiple-choice");
    await h.o.handleResponse(parent.cardId, { choice: 2 });
    await h.o.handleCardAction(parent.cardId, "drill-down");
    await h.o.idle();
    await ending;
    expect(h.cards().some((c) => (c.fields as { question?: string }).question === "Step 1: what is a?")).toBe(false);
    expect(h.feed.card(parent.cardId)?.state.revealed).toEqual({ correctAnswer: "the sum", explanation: "It adds a and b." });
  });

  it("waits for a grading retry still pending at End session, so the summary counts that answer", async () => {
    const h = await harness([before(C), written(C), after(C)], [{ error: { kind: "network", retriable: true, message: "offline" } }, { value: { hit: ["adds a and b", "returns the result"], missed: [] } }]);
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    const writtenCard = h.last();
    expect(writtenCard.type).toBe("written-response");
    expect(await h.o.handleResponse(writtenCard.cardId, { text: "it adds a and b and returns it" })).toEqual({ ok: false, error: "grading-pending" });
    await h.o.endSession();
    const afterCard = h.last();
    expect((afterCard.fields as { phase?: string }).phase).toBe("after");
    await h.o.handleCardAction(afterCard.cardId, "skip");
    // The written answer is still being graded: the summary isn't built from a record that is about to change.
    expect(h.cards().some((c) => c.type === "session-summary")).toBe(false);
    await h.clock.advance(CONFIG.session.gradingRetryMs);
    await h.o.idle();
    expect(h.feed.card(writtenCard.cardId)?.state.grade).toMatchObject({ verdict: "got-it" });
    const summary = h.last();
    expect(summary.type).toBe("session-summary");
    expect((summary.fields as Summary).concepts).toEqual([{ concept: C, label: "shaky", before: "no-result", after: "skipped" }]);
  });

  it("shows the summary once grading gives up on an answer pending at End session", async () => {
    const fail = { error: { kind: "network" as const, retriable: true, message: "offline" } };
    const h = await harness([before(C), written(C), after(C)], Array.from({ length: CONFIG.session.gradingMaxRetries + 1 }, () => fail));
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    await h.o.handleResponse(h.last().cardId, { text: "it adds a and b" });
    await h.o.endSession();
    await h.o.handleCardAction(h.last().cardId, "skip");
    for (let attempt = 0; attempt < CONFIG.session.gradingMaxRetries; attempt++) {
      await h.clock.advance(CONFIG.session.gradingRetryMs);
      await h.o.idle();
    }
    expect(h.last().type).toBe("session-summary");
  });
});

describe("SessionOrchestrator: skips reach the summary (US-22, US-31)", () => {
  it("counts skips in the interruption metric, never as wrong, and refuses a dispute of a skip", async () => {
    const h = await harness([before(C), mc(C), after(C)]);
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    const skippedCard = h.last();
    expect(skippedCard.type).toBe("multiple-choice");
    await h.o.handleCardAction(skippedCard.cardId, "skip");
    expect(await h.o.handleCardAction(skippedCard.cardId, "dispute")).toEqual({ ok: false, error: "not-allowed" });
    await h.o.endSession();
    await h.o.handleCardAction(h.last().cardId, "skip");
    const summary = h.last().fields as Summary & { metrics: { interruption: { skipped: number } }; cardsAnswered: number };
    expect(summary.metrics.interruption.skipped).toBe(2);
    expect(summary.concepts).toEqual([{ concept: C, label: "not-yet-shown", before: "no-result", after: "skipped" }]);
    expect(summary.cardsAnswered).toBe(1);
  });
});
