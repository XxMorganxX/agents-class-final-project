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
    fs,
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
  it("stops a Builder run that is still busy when End session is pressed, and logs why (END-2)", async () => {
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
    expect(await h.logLines()).toContainEqual(expect.objectContaining({ kind: "run-stopped", reason: "session-ended" }));
    expect(h.o.snapshot().status.modelUnavailable).toBe(false);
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
    const h = await harness([before(C), written(C), after(C)], [{ error: { kind: "network", retriable: true, message: "offline" } }, { value: { hit: [1, 2] } }]);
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

const explain = (concept: string) => show("explanation", concept, { title: "How add works", text: "add returns the sum.", codeRef: CODE, terms: [] });
const quick = (concept: string) => show("quick-time", concept, { question: "What does add return?", options: ["the sum", "the product", "nothing", "a string"], correctIndex: 0, explanation: "It adds.", needsBuilderVerification: false, codeRef: CODE });
const net = { error: { kind: "network" as const, retriable: true, message: "offline" } };

describe("SessionOrchestrator: a long session with work overlapping (found 2026-12-17)", () => {
  it("(PIP-8) a Drill down pressed while another card is being prepared still asks a follow-up", async () => {
    let parentId = "";
    const h = await harness([
      before(C),
      mc(C),
      async () => {
        // A normal 12 s run on Claude's newest edit; the student presses Drill down 1 s in.
        await h.clock.advance(1_000);
        expect((await h.o.handleCardAction(parentId, "drill-down")).ok).toBe(true);
        await h.clock.advance(11_000);
        return explain(C);
      },
      async () => {
        await h.clock.advance(5_000); // the follow-up itself takes only 5 s
        return mc(C, "Step 1: what is a?");
      },
    ]);
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    parentId = h.last().cardId;
    expect(h.last().type).toBe("multiple-choice");
    await h.o.handleResponse(parentId, { choice: 2 });
    await h.edit();
    expect(h.feed.card(parentId)?.state.revealed).toBeUndefined();
    expect(h.cards().some((c) => (c.fields as { question?: string }).question === "Step 1: what is a?")).toBe(true);
  });

  it("(PIP-8) the same 5 s follow-up is shown when nothing else is running", async () => {
    const h = await harness([before(C), mc(C), async () => (await h.clock.advance(5_000), mc(C, "Step 1: what is a?"))]);
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    const id = h.last().cardId;
    await h.o.handleResponse(id, { choice: 2 });
    await h.o.handleCardAction(id, "drill-down");
    await h.o.idle();
    expect(h.cards().some((c) => (c.fields as { question?: string }).question === "Step 1: what is a?")).toBe(true);
  });

  it.each(["skip", "timeout"])("(RUN-5) a %s doesn't let the same explanation type show again (RUN-5)", async (how) => {
    const h = await harness([before(C), explain(C), quick(C), explain(C)]);
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    expect(h.last().type).toBe("explanation");
    await h.edit();
    expect(h.last().type).toBe("quick-time");
    if (how === "skip") await h.o.handleCardAction(h.last().cardId, "skip");
    else await h.o.handleResponse(h.last().cardId, { timedOut: true });
    expect(h.last().state.grade).toMatchObject({ kind: "skipped" });
    await h.edit();
    expect(h.cards().filter((c) => c.type === "explanation")).toHaveLength(1);
  });

  it("(TST-5) after judging a test run fails for good, the student can still type the result", async () => {
    const h = await harness([before(C)], [net, net, net, net, net, net]);
    await h.stop();
    const id = h.last().cardId;
    await h.o.handleResponse(id, { choice: 0 });
    h.o.handleBuilderEvent({ kind: "turn-ended", endMessage: "", testRuns: [{ command: "npm test", exitCode: 0, output: "5 passed" }], at: h.clock.nowIso() });
    await h.o.idle();
    for (let i = 0; i < 5; i++) {
      await h.clock.advance(CONFIG.session.gradingRetryMs);
      await h.o.idle();
    }
    expect(h.feed.card(id)?.state.phase).toBe("answered");
    // The typed result equals an option, so it needs no model.
    expect(await h.o.addActualResult(id, { text: "3" })).toEqual({ ok: true, value: { kind: "prediction", outcome: "right" } });
  });

  it("(REC-5) a card waiting behind another in the one-card window isn't counted as open", async () => {
    const h = await harness([before(C), explain(C)]);
    await h.stop();
    const first = h.last().cardId;
    await h.o.handleResponse(first, { choice: 0 });
    await h.edit();
    const second = h.last().cardId;
    await h.clock.advance(300_000);
    await h.o.handleCardAction(first, "close");
    await h.clock.advance(2_000); // the second card is on screen for 2 s
    await h.o.handleCardAction(second, "close");
    const closed = h.record().filter((e) => e.kind === "card-closed") as { cardId: string; openMs: number }[];
    expect(closed.find((e) => e.cardId === second)?.openMs).toBe(2_000);
  });

  it("(RUN-5) an explanation shown while an answer is being graded isn't repeated after the grade", async () => {
    let release: () => void = () => undefined;
    const h = await harness([before(C), written(C), explain(C), explain(C)], [{ value: { hit: [1, 2] } }]);
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    await h.edit();
    const id = h.last().cardId;
    expect(h.last().type).toBe("written-response");
    const gate = new Promise<void>((resolve) => (release = resolve));
    const generate = h.model.generateJson.bind(h.model);
    h.model.generateJson = (async (...args: Parameters<typeof generate>) => (await gate, generate(...args))) as typeof h.model.generateJson;
    const grading = h.o.handleResponse(id, { text: "adds a and b and returns it" });
    h.o.handleBuilderEvent({ kind: "file-changed", filePath: "add.js", toolName: "Edit", at: h.clock.nowIso() });
    for (let i = 0; i < 200 && h.last().type !== "explanation"; i++) await new Promise((r) => setImmediate(r));
    expect(h.last().type).toBe("explanation");
    release();
    expect(await grading).toMatchObject({ ok: true });
    await h.edit();
    expect(h.cards().filter((c) => c.type === "explanation")).toHaveLength(1);
  });

  it("(LBL-4) a closed prediction being judged is marked closed, so a reopened window doesn't bring it back", async () => {
    let judging: CardView["state"] | undefined;
    const h = await harness([before(C)], [
      async () => {
        judging = h.o.snapshot().cards[0]?.state;
        return { value: { comparison: "Other code.", outcome: "no-result" } };
      },
    ]);
    await h.stop();
    const id = h.last().cardId;
    await h.o.handleResponse(id, { choice: 0 });
    await h.o.handleCardAction(id, "close");
    h.o.handleBuilderEvent({ kind: "turn-ended", endMessage: "", testRuns: [{ command: "npm test", exitCode: 0, output: "5 passed" }], at: h.clock.nowIso() });
    await h.o.idle();
    expect(judging).toMatchObject({ phase: "grading", closed: true });
    expect(h.o.snapshot().cards[0]?.state.phase).toBe("closed");
    expect(h.o.snapshot().cards[0]?.state).not.toHaveProperty("closed");
  });

  it("(PIP-7) code edited while Claude Code checks a card carries the changed note when it appears", async () => {
    const h = await harness([before(C), written(C)]);
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    const builder = h.app.core.tutor.builder;
    const check = builder.checkAnswerKey.bind(builder);
    builder.checkAnswerKey = async (...args) => {
      await h.fs.writeFile(`${REPO}/add.js`, "function add(a,b){return a-b}\n");
      h.o.handleBuilderEvent({ kind: "file-changed", filePath: "add.js", toolName: "Edit", at: h.clock.nowIso() });
      return check(...args);
    };
    await h.edit();
    expect(h.cards().find((c) => c.type === "written-response")?.codeChanged).toBe(true);
  });

  it("(PIP-8) a Claude turn that waited behind another run still gets its whole time", async () => {
    const h = await harness([
      async () => {
        h.o.handleBuilderEvent({ kind: "turn-ended", endMessage: "Done.", testRuns: [], at: h.clock.nowIso() });
        await h.clock.advance(12_000);
        return { toolCalls: [], finalText: "Nothing yet." };
      },
      async () => (await h.clock.advance(10_000), before(C)),
    ]);
    await h.edit();
    expect(h.cards().map((c) => c.type)).toEqual(["prediction"]);
  });

  it("(PACE-3) starts no paid run while no card could be shown, and tells the next run what it missed", async () => {
    const h = await harness([before(C), explain(C), show("data-graphic", C, { kind: "table", title: "t", columns: ["a", "b"], rows: [["1", "2"]] }), show("system-design-graph", C, { title: "t", mermaid: "flowchart TD\nA-->B" }), { toolCalls: [], finalText: "Nothing." }]);
    await h.stop();
    await h.o.handleResponse(h.last().cardId, { choice: 0 });
    h.o.handleBuilderEvent({ kind: "prompt-sent", prompt: "next", at: h.clock.nowIso() });
    await h.edit();
    await h.edit();
    const runs = () => h.model.requests.filter((r) => r.method === "runAgent");
    expect(h.cards()).toHaveLength(3);
    expect(runs()).toHaveLength(3);
    h.o.handleBuilderEvent({ kind: "file-changed", filePath: "later.js", toolName: "Write", at: h.clock.nowIso() });
    await h.o.idle();
    await h.edit();
    expect(runs()).toHaveLength(3);
    expect(await h.logLines()).toContainEqual(expect.objectContaining({ kind: "cadence-limit", reason: "live-limit" }));
    await h.stop();
    const last = runs().at(-1);
    expect(last?.method === "runAgent" && last.request.message).toContain("later.js");
  });
});
