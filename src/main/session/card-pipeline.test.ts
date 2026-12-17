import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeBuilderBridge, FakeClock, InMemoryFileSystem, type FakeVerdict } from "../../../test/fakes";
import { registerCoreComponentTypes } from "../../components/core-types";
import { ComponentRegistry } from "../../components/registry/component-registry";
import { CONFIG } from "../../shared/config";
import { err } from "../../shared/result";
import type { SchemaError } from "../../shared/schemas";
import { hashAnswerKey } from "../builder-bridge/answer-key";
import type { BuilderBridge } from "../builder-bridge/builder-bridge";
import { EventLog } from "../event-log/event-log";
import { createRepoReader } from "../repo-tools/repo-reader";
import { CardPipeline, proposalFrom, type ProposedComponent } from "./card-pipeline";

const HUB = ["export class Hub {", "  constructor() {", "    this.byUser = new Map();", "  }", "  broadcast(from, message) {", "    for (const [user, sockets] of this.byUser) {", "      if (user === from) continue;", "      for (const s of sockets) s.send(message);", "    }", "  }", "}", ""].join("\n");

const explanation = (overrides: Record<string, unknown> = {}): ProposedComponent =>
  proposalFrom({
    type: "explanation",
    concept: "connection-registry",
    fields: { title: "A Map of Sets", text: "Each user maps to a set of sockets.", codeRef: { filePath: "src/hub.js", startLine: 3, endLine: 3 }, terms: [], ...overrides },
  });

const mcFields = {
  question: "Who does broadcast skip?",
  options: ["Nobody", "The sender", "Everyone", "The last user"],
  correctIndex: 1,
  explanation: "Line 7 skips the sender.",
  needsBuilderVerification: true,
  codeRef: { filePath: "src/hub.js", startLine: 5, endLine: 9 },
};
const mcQuestion = "Who does broadcast skip?\nA. Nobody\nB. The sender\nC. Everyone\nD. The last user";
const mcKey = "B. The sender";
const multipleChoice = (overrides: Record<string, unknown> = {}): ProposedComponent =>
  proposalFrom({ type: "multiple-choice", concept: "broadcast", fields: { ...mcFields, ...overrides } });

function setup(options: { builder?: BuilderBridge; verdicts?: FakeVerdict[] } = {}) {
  const fs = new InMemoryFileSystem({ "/repo/src/hub.js": HUB, "/repo/.env": "KEY=x\n" });
  const clock = new FakeClock();
  const registry = new ComponentRegistry();
  registerCoreComponentTypes(registry);
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock });
  const fakeBuilder = new FakeBuilderBridge({ verdicts: options.verdicts ?? [], hashAnswerKey, clock });
  const builder = options.builder ?? fakeBuilder;
  const repo = createRepoReader("/repo", { fs, clock });
  const pipeline = new CardPipeline({ registry, builder, repo, clock, log });
  const regenerations: SchemaError[][] = [];
  const ctx = (regenerate: ProposedComponent | null = null, triggerAt = clock.nowIso()) => ({
    triggerAt,
    signal: new AbortController().signal,
    regenerate: async (errors: SchemaError[]) => {
      regenerations.push(errors);
      return regenerate;
    },
  });
  const events = async () => {
    await log.flush();
    return (await fs.readText("/appdata/events.jsonl").catch(() => "")).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  };
  return { fs, clock, registry, fakeBuilder, pipeline, ctx, regenerations, events };
}

describe("CardPipeline.propose", () => {
  it("turns a valid component into a card with a snapshot of its exact lines", async () => {
    const { pipeline, ctx, clock } = setup();
    const result = await pipeline.propose(explanation(), ctx());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ type: "explanation", concept: "connection-registry", codeChanged: false, shownAt: clock.nowIso(), builderChecked: false });
    expect(result.value.snapshot).toMatchObject({ filePath: "src/hub.js", startLine: 3, endLine: 3, snippet: "    this.byUser = new Map();" });
    expect(result.value.cardId).toMatch(/\S/);
  });

  it("gives every card its own id", async () => {
    const { pipeline, ctx } = setup();
    const a = await pipeline.propose(explanation(), ctx());
    const b = await pipeline.propose(explanation(), ctx());
    expect(a.ok && b.ok && a.value.cardId !== b.value.cardId).toBe(true);
  });

  it("drops a concept that isn't on the config list, without regenerating (FR-3.1, US-11)", async () => {
    const { pipeline, ctx, regenerations, events } = setup();
    const result = await pipeline.propose({ ...explanation(), concept: "monads" }, ctx(explanation()));
    expect(result).toEqual(err("unknown-concept"));
    expect(regenerations).toEqual([]);
    expect(await events()).toContainEqual(expect.objectContaining({ kind: "card-dropped", reason: "unknown-concept", componentType: "explanation" }));
  });

  it("asks for one regeneration with the problems when the fields fail their schema, and uses it (FR-2.4)", async () => {
    const { pipeline, ctx, regenerations } = setup();
    const bad = explanation({ terms: "none" });
    const result = await pipeline.propose(bad, ctx(explanation()));
    expect(result.ok).toBe(true);
    expect(regenerations).toHaveLength(1);
    expect(regenerations[0]).toContainEqual(expect.objectContaining({ path: expect.stringContaining("terms") }));
  });

  it("sends back a table with a row longer than its columns, so the model can fix it (DAT-2)", async () => {
    const { pipeline, ctx, regenerations } = setup();
    const table = (rows: string[][]) => proposalFrom({ type: "data-graphic", concept: "broadcast", fields: { kind: "table", title: "Who gets it", columns: ["User", "Sockets"], rows } });
    const result = await pipeline.propose(table([["Sam", "2", "lost"]]), ctx(table([["Sam", "2"]])));
    expect(result.ok).toBe(true);
    expect(JSON.stringify(regenerations)).toMatch(/more cells than there are columns/);
  });

  it("never logs a made-up component type, which could hold any text (PIP-4)", async () => {
    const { pipeline, ctx, events } = setup();
    const made = { ...explanation(), type: "the student wrote: my secret" };
    expect((await pipeline.propose(made, ctx())).ok).toBe(false);
    const logged = await events();
    expect(logged).toContainEqual(expect.objectContaining({ kind: "card-dropped", componentType: "unknown" }));
    expect(JSON.stringify(logged)).not.toContain("secret");
  });

  it("drops a component that fails twice as invalid-twice and logs it", async () => {
    const { pipeline, ctx, regenerations, events } = setup();
    const bad = explanation({ terms: "none" });
    expect(await pipeline.propose(bad, ctx(bad))).toEqual(err("invalid-twice"));
    expect(regenerations).toHaveLength(1);
    expect(await events()).toContainEqual(expect.objectContaining({ kind: "card-dropped", reason: "invalid-twice" }));
  });

  it("drops as invalid-twice when the regeneration gives nothing back", async () => {
    const { pipeline, ctx } = setup();
    expect(await pipeline.propose(explanation({ terms: 3 }), ctx(null))).toEqual(err("invalid-twice"));
  });

  it("drops an unregistered type the same way", async () => {
    const { pipeline, ctx } = setup();
    expect(await pipeline.propose({ ...explanation(), type: "flashcard" }, ctx(null))).toEqual(err("invalid-twice"));
  });

  it("sends back a code reference that is reversed, past the end of the file, too long, or a secret", async () => {
    for (const codeRef of [
      { filePath: "src/hub.js", startLine: 4, endLine: 3 },
      { filePath: "src/hub.js", startLine: 3, endLine: 99 },
      { filePath: "src/hub.js", startLine: 1, endLine: CONFIG.cards.snippetMaxLines + 1 },
      { filePath: ".env", startLine: 1, endLine: 1 },
      { filePath: "../elsewhere.js", startLine: 1, endLine: 1 },
    ]) {
      const { pipeline, ctx, regenerations } = setup();
      expect(await pipeline.propose(explanation({ codeRef }), ctx(null)), JSON.stringify(codeRef)).toEqual(err("invalid-twice"));
      expect(regenerations[0]).toContainEqual(expect.objectContaining({ path: "fields.codeRef" }));
    }
  });

  it("shows an unflagged question without asking the Builder", async () => {
    const { pipeline, ctx, fakeBuilder } = setup();
    const result = await pipeline.propose(multipleChoice({ needsBuilderVerification: false }), ctx());
    expect(result.ok).toBe(true);
    expect(fakeBuilder.calls).toEqual([]);
  });

  it("holds a flagged question until the Builder agrees, then shows it with the receipt (US-24)", async () => {
    const { pipeline, ctx, fakeBuilder } = setup({ verdicts: [{ verdict: "agrees" }] });
    const result = await pipeline.propose(multipleChoice(), ctx());
    expect(fakeBuilder.calls).toEqual([{ question: mcQuestion, key: mcKey, filePaths: ["src/hub.js"] }]);
    expect(result.ok && result.value.receipt?.verdict).toBe("agrees");
    expect(result.ok && result.value.builderChecked).toBe(true);
  });

  it("skips the Builder call when the card carries a receipt that covers its final question and key", async () => {
    const { pipeline, ctx, fakeBuilder } = setup({ verdicts: [{ verdict: "agrees" }] });
    const asked = await fakeBuilder.checkAnswerKey({ question: mcQuestion, key: mcKey, filePaths: ["src/hub.js"] }, new AbortController().signal);
    const receiptId = asked.ok ? asked.value.receiptId : "";
    const result = await pipeline.propose(multipleChoice({ verificationReceiptId: receiptId }), ctx());
    expect(result.ok && result.value.receipt?.receiptId).toBe(receiptId);
    expect(fakeBuilder.calls).toHaveLength(1);
  });

  it("checks again when the receipt was for a different key", async () => {
    const { pipeline, ctx, fakeBuilder } = setup({ verdicts: [{ verdict: "agrees" }, { verdict: "agrees" }] });
    const asked = await fakeBuilder.checkAnswerKey({ question: mcQuestion, key: "A. Nobody", filePaths: [] }, new AbortController().signal);
    await pipeline.propose(multipleChoice({ verificationReceiptId: asked.ok ? asked.value.receiptId : "" }), ctx());
    expect(fakeBuilder.calls).toHaveLength(2);
  });

  it("drops a flagged question when the Builder disagrees, times out, is at its cap or fails; the student sees nothing", async () => {
    const cases: [FakeVerdict, string][] = [
      [{ verdict: "disagrees" }, "builder-disagrees"],
      [{ error: "timeout" }, "builder-timeout"],
      [{ error: "cap-reached" }, "builder-cap"],
      [{ error: "not-logged-in" }, "builder-failed"],
      [{ error: "cli-missing" }, "builder-failed"],
    ];
    for (const [verdict, reason] of cases) {
      const { pipeline, ctx, events } = setup({ verdicts: [verdict] });
      expect(await pipeline.propose(multipleChoice(), ctx())).toEqual(err(reason));
      expect(await events()).toContainEqual(expect.objectContaining({ kind: "card-dropped", reason }));
    }
  });

  describe("a written response's checklist is always checked (PIP-5)", () => {
    const written = () =>
      proposalFrom({ type: "written-response", concept: "broadcast", fields: { prompt: "Explain what broadcast does.", checklist: ["It skips the sender", "It sends to every socket"], codeRef: { filePath: "src/hub.js", startLine: 5, endLine: 9 } } });

    it("is held until the Builder agrees, though the agent didn't flag it", async () => {
      const { pipeline, ctx, fakeBuilder } = setup({ verdicts: [{ verdict: "agrees" }] });
      const result = await pipeline.propose(written(), ctx());
      expect(fakeBuilder.calls).toEqual([{ question: "Explain what broadcast does.", key: "It skips the sender\nIt sends to every socket", filePaths: ["src/hub.js"] }]);
      expect(result.ok && result.value.builderChecked).toBe(true);
    });

    it("is dropped when the Builder disagrees", async () => {
      const { pipeline, ctx } = setup({ verdicts: [{ verdict: "disagrees" }] });
      expect(await pipeline.propose(written(), ctx())).toEqual(err("builder-disagrees"));
    });

    it("is still shown, unchecked, when the Builder can't check it", async () => {
      for (const error of ["cap-reached", "cli-missing", "not-logged-in", "failed"] as const) {
        const { pipeline, ctx } = setup({ verdicts: [{ error }] });
        const result = await pipeline.propose(written(), ctx());
        expect(result.ok && result.value.builderChecked, error).toBe(false);
        expect(result.ok, error).toBe(true);
      }
    });
  });

  it("drops without a second call when the agent's own receipt already says the Builder disagrees", async () => {
    const { pipeline, ctx, fakeBuilder } = setup({ verdicts: [{ verdict: "disagrees" }] });
    const asked = await fakeBuilder.checkAnswerKey({ question: mcQuestion, key: mcKey, filePaths: [] }, new AbortController().signal);
    expect(await pipeline.propose(multipleChoice({ verificationReceiptId: asked.ok ? asked.value.receiptId : "" }), ctx())).toEqual(err("builder-disagrees"));
    expect(fakeBuilder.calls).toHaveLength(1);
  });

  it("never throws when the Builder Bridge does", async () => {
    const throwing: BuilderBridge = {
      checkAnswerKey: async () => {
        throw new Error("boom");
      },
      getReceipt: () => undefined,
      isAvailable: async () => true,
    };
    const { pipeline, ctx } = setup({ builder: throwing });
    expect(await pipeline.propose(multipleChoice(), ctx())).toEqual(err("builder-failed"));
  });

  describe("latency limits (US-17)", () => {
    it("drops a card that isn't ready within 15 s of its trigger, and logs it", async () => {
      const { pipeline, ctx, clock, events } = setup();
      const triggerAt = new Date(clock.now() - CONFIG.latency.cardReadyMs - 1).toISOString();
      expect(await pipeline.propose(explanation(), ctx(null, triggerAt))).toEqual(err("latency-limit"));
      expect(await events()).toContainEqual(expect.objectContaining({ kind: "card-dropped", reason: "latency-limit" }));
    });

    it("shows a card at exactly its limit and logs how long it took", async () => {
      const { pipeline, ctx, clock, events } = setup();
      const triggerAt = new Date(clock.now() - CONFIG.latency.cardReadyMs).toISOString();
      expect((await pipeline.propose(explanation(), ctx(null, triggerAt))).ok).toBe(true);
      expect(await events()).toContainEqual(expect.objectContaining({ kind: "card-ready", componentType: "explanation", ms: CONFIG.latency.cardReadyMs, builderChecked: false }));
    });

    it("gives a Builder-checked card 60 s", async () => {
      const { pipeline, ctx, clock } = setup({ verdicts: [{ verdict: "agrees" }, { verdict: "agrees" }] });
      const at = (ms: number) => new Date(clock.now() - ms).toISOString();
      expect((await pipeline.propose(multipleChoice(), ctx(null, at(CONFIG.latency.cardReadyMs + 1)))).ok).toBe(true);
      expect(await pipeline.propose(multipleChoice(), ctx(null, at(CONFIG.latency.builderCheckedCardReadyMs + 1)))).toEqual(err("latency-limit"));
    });

    it("stops waiting for the Builder when the 60 s run out", async () => {
      const clock = new FakeClock();
      let sawAbort = false;
      const slow: BuilderBridge = {
        checkAnswerKey: (_request, signal) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => {
              sawAbort = true;
              resolve(err("timeout"));
            });
          }),
        getReceipt: () => undefined,
        isAvailable: async () => true,
      };
      const fs = new InMemoryFileSystem({ "/repo/src/hub.js": HUB });
      const registry = new ComponentRegistry();
      registerCoreComponentTypes(registry);
      const pipeline = new CardPipeline({ registry, builder: slow, repo: createRepoReader("/repo", { fs, clock }), clock, log: new EventLog({ dir: "/a", debug: () => false, fs, clock }) });
      const pending = pipeline.propose(multipleChoice(), { triggerAt: clock.nowIso(), signal: new AbortController().signal, regenerate: async () => null });
      await clock.advance(CONFIG.latency.builderCheckedCardReadyMs);
      expect(await pending).toEqual(err("builder-timeout"));
      expect(sawAbort).toBe(true);
    });
  });

  it("property: a component whose fields fail their schema twice never becomes a card", async () => {
    const { pipeline, registry } = setup();
    const types = registry.list();
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...types), fc.constantFrom(...CONFIG.concepts.map((c) => c.id)), fc.anything(), fc.anything(), async (type, concept, first, second) => {
        const firstOk = registry.validateFields(type, first).ok;
        const secondOk = registry.validateFields(type, second).ok;
        fc.pre(!firstOk && !secondOk);
        const result = await pipeline.propose(
          { type, concept, fields: first, needsBuilderVerification: false },
          { triggerAt: new Date().toISOString(), signal: new AbortController().signal, regenerate: async () => ({ type, concept, fields: second, needsBuilderVerification: false }) },
        );
        expect(result).toEqual(err("invalid-twice"));
      }),
      { numRuns: 300 },
    );
  });
});

describe("CardPipeline code changes (US-23, analysis 6)", () => {
  it("marks every card on a changed file once, and only those", async () => {
    const { pipeline, ctx } = setup();
    const onHub = await pipeline.propose(explanation(), ctx());
    await pipeline.propose(proposalFrom({ type: "system-design-graph", concept: "broadcast", fields: { title: "Flow", mermaid: "graph TD; A-->B" } }), ctx());
    const cardId = onHub.ok ? onHub.value.cardId : "";
    expect(pipeline.markCodeChanged("src/hub.js")).toEqual([{ cardId, codeChanged: true }]);
    expect(pipeline.markCodeChanged("./src/hub.js")).toEqual([]);
    expect(pipeline.markCodeChanged("src/other.js")).toEqual([]);
    expect(pipeline.get(cardId)?.codeChanged).toBe(true);
  });

  it("tells whether a card's file has changed since its snapshot", async () => {
    const { pipeline, ctx, fs } = setup();
    const result = await pipeline.propose(explanation(), ctx());
    if (!result.ok) throw new Error("expected a card");
    expect(await pipeline.hasCodeChanged(result.value)).toBe(false);
    await fs.writeFile("/repo/src/hub.js", `${HUB}// edited\n`);
    expect(await pipeline.hasCodeChanged(result.value)).toBe(true);
  });
});

describe("proposalFrom", () => {
  it("reads the code reference, the Builder flag and the receipt id from the fields", () => {
    expect(proposalFrom({ type: "multiple-choice", concept: "broadcast", fields: { ...mcFields, verificationReceiptId: "r-1" } })).toEqual({
      type: "multiple-choice",
      concept: "broadcast",
      fields: { ...mcFields, verificationReceiptId: "r-1" },
      codeRef: mcFields.codeRef,
      needsBuilderVerification: true,
      verificationReceiptId: "r-1",
    });
    expect(proposalFrom({ type: "data-graphic", concept: "broadcast", fields: null })).toEqual({ type: "data-graphic", concept: "broadcast", fields: null, needsBuilderVerification: false });
  });
});

describe("CardPipeline Builder check notice (U3 verification)", () => {
  it("says when it starts a Builder check, so the agent can give the run the 60 s limit", async () => {
    const { pipeline, clock } = setup({ verdicts: [{ verdict: "agrees" }] });
    const started: number[] = [];
    const result = await pipeline.propose(multipleChoice(), { triggerAt: clock.nowIso(), regenerate: async () => null, signal: new AbortController().signal, onBuilderCheck: () => started.push(clock.now()) });
    expect(result.ok).toBe(true);
    expect(started).toHaveLength(1);
  });
});

describe("CardPipeline problem texts (U3 verification, US-33)", () => {
  it("tells the regeneration what is wrong in config's words", async () => {
    const { pipeline, ctx, regenerations } = setup();
    await pipeline.propose(explanation({ codeRef: { filePath: "src/hub.js", startLine: 4, endLine: 3 } }), ctx(null));
    expect(regenerations[0]).toContainEqual({ path: "fields.codeRef", message: CONFIG.agentText.codeRefProblems.badRange });
    const second = setup();
    await second.pipeline.propose(proposalFrom({ type: "no-such-type", concept: "broadcast", fields: {} }), second.ctx(null));
    expect(second.regenerations[0]).toContainEqual({ path: "type", message: CONFIG.agentText.unknownComponentType });
  });
});

describe("CardPipeline receipts from before the trigger (U3 verification, US-24)", () => {
  it("checks again when the receipt is older than the trigger, because the code may have changed since", async () => {
    const { pipeline, ctx, fakeBuilder, clock } = setup({ verdicts: [{ verdict: "agrees" }, { verdict: "agrees" }] });
    const asked = await fakeBuilder.checkAnswerKey({ question: mcQuestion, key: mcKey, filePaths: ["src/hub.js"] }, new AbortController().signal);
    await clock.advance(5_000);
    const result = await pipeline.propose(multipleChoice({ verificationReceiptId: asked.ok ? asked.value.receiptId : "" }), ctx());
    expect(result.ok).toBe(true);
    expect(fakeBuilder.calls).toHaveLength(2);
    expect(result.ok && result.value.receipt?.receiptId).not.toBe(asked.ok ? asked.value.receiptId : "");
  });

  it("doesn't drop a card on an old 'disagrees' receipt; it asks again", async () => {
    const { pipeline, ctx, fakeBuilder, clock } = setup({ verdicts: [{ verdict: "disagrees" }, { verdict: "agrees" }] });
    const asked = await fakeBuilder.checkAnswerKey({ question: mcQuestion, key: mcKey, filePaths: [] }, new AbortController().signal);
    await clock.advance(5_000);
    expect((await pipeline.propose(multipleChoice({ verificationReceiptId: asked.ok ? asked.value.receiptId : "" }), ctx())).ok).toBe(true);
  });
});
