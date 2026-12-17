import fc from "fast-check";
import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import { FakeTutorModel } from "../../../test/fakes";
import { CONFIG, type PiConfig } from "../../shared/config";
import { BudgetLedger } from "../budget/budget-ledger";
import { BudgetedTutorModel } from "./budgeted-tutor-model";
import type { ModelError } from "./tutor-model";

const Reply = Type.Object({ ok: Type.Boolean() });
const request = { system: "s", user: "u", maxTokens: 10 };
const agentRequest = { system: "s", message: "m", tools: [], maxSteps: 3, timeoutMs: 1_000 };
const signal = () => new AbortController().signal;
const serverError: ModelError = { kind: "server", retriable: true, message: "overloaded" };

describe("BudgetedTutorModel", () => {
  it("charges the actual cost of a call, not its reservation", async () => {
    const ledger = new BudgetLedger(CONFIG.caps);
    const model = new BudgetedTutorModel(new FakeTutorModel({ json: [{ value: { ok: true }, usage: { usd: 0.0012 } }] }), ledger);
    expect((await model.generateJson(Reply, request, signal())).ok).toBe(true);
    expect(ledger.snapshot().used.haikuUsd).toBeCloseTo(0.0012, 6);
  });

  it("charges an agent run its actual cost", async () => {
    const ledger = new BudgetLedger(CONFIG.caps);
    const model = new BudgetedTutorModel(new FakeTutorModel({ agent: [{ toolCalls: [], usage: { usd: 0.004 } }] }), ledger);
    await model.runAgent(agentRequest, signal());
    expect(ledger.snapshot().used.haikuUsd).toBeCloseTo(0.004, 6);
  });

  it("returns cap-reached without calling the model once the Haiku cap is reached (US-27)", async () => {
    const config = structuredClone(CONFIG) as PiConfig;
    config.caps.haikuUsd = 0.005;
    const ledger = new BudgetLedger(config.caps);
    const inner = new FakeTutorModel({ json: [{ value: { ok: true }, usage: { usd: 0.005 } }] });
    const model = new BudgetedTutorModel(inner, ledger, config);
    await model.generateJson(Reply, request, signal());
    const second = await model.generateJson(Reply, request, signal());
    expect(second).toEqual({ ok: false, error: expect.objectContaining({ kind: "cap-reached", retriable: false }) });
    const run = await model.runAgent(agentRequest, signal());
    expect(run).toEqual({ ok: false, error: expect.objectContaining({ kind: "cap-reached" }) });
    expect(inner.requests).toHaveLength(1);
  });

  it("refuses a call whose reservation would cross the cap, before spending anything", async () => {
    const config = structuredClone(CONFIG) as PiConfig;
    config.caps.haikuUsd = config.budget.reserveUsd.agentRun / 2;
    config.budget.reserveUsd.generateJson = config.caps.haikuUsd;
    const inner = new FakeTutorModel({});
    const model = new BudgetedTutorModel(inner, new BudgetLedger(config.caps), config);
    expect((await model.runAgent(agentRequest, signal())).ok).toBe(false);
    expect(inner.requests).toEqual([]);
  });

  it("gives the reservation back when the call fails, so a failure costs nothing", async () => {
    const ledger = new BudgetLedger(CONFIG.caps);
    const model = new BudgetedTutorModel(new FakeTutorModel({ json: [{ error: serverError }], agent: [{ error: serverError }] }), ledger);
    expect(await model.generateJson(Reply, request, signal())).toEqual({ ok: false, error: serverError });
    expect(await model.runAgent(agentRequest, signal())).toEqual({ ok: false, error: serverError });
    expect(ledger.snapshot().used.haikuUsd).toBe(0);
    expect(ledger.tryReserve("haikuUsd", CONFIG.caps.haikuUsd).ok).toBe(true);
  });

  it("never throws, even when the model it wraps does, and frees the reservation", async () => {
    const ledger = new BudgetLedger(CONFIG.caps);
    const model = new BudgetedTutorModel(new FakeTutorModel({}), ledger);
    expect((await model.generateJson(Reply, request, signal())).ok).toBe(false);
    expect((await model.runAgent(agentRequest, signal())).ok).toBe(false);
    expect(ledger.tryReserve("haikuUsd", CONFIG.caps.haikuUsd).ok).toBe(true);
  });

  it("announces the cap once, through the ledger, when spending reaches it", async () => {
    const config = structuredClone(CONFIG) as PiConfig;
    config.caps.haikuUsd = 0.01;
    const ledger = new BudgetLedger(config.caps);
    const reached: string[] = [];
    ledger.onCapReached((cap) => reached.push(cap));
    const model = new BudgetedTutorModel(new FakeTutorModel({ agent: [{ toolCalls: [], usage: { usd: 0.01 } }] }), ledger, config);
    await model.runAgent(agentRequest, signal());
    await model.runAgent(agentRequest, signal());
    expect(reached).toEqual(["haikuUsd"]);
  });
});

describe("BudgetedTutorModel on failures that already spent (U3 verification, US-27)", () => {
  it("charges what a failed call reports it spent, so failing runs can't get past the cap", async () => {
    const spent: ModelError = { kind: "bad-output", retriable: false, message: "cut off", usage: { inputTokens: 900, outputTokens: 200, usd: 0.0042 } };
    const ledger = new BudgetLedger(CONFIG.caps);
    const model = new BudgetedTutorModel(new FakeTutorModel({ json: [{ error: spent }], agent: [{ error: spent }] }), ledger);
    expect((await model.generateJson(Reply, request, signal())).ok).toBe(false);
    expect((await model.runAgent(agentRequest, signal())).ok).toBe(false);
    expect(ledger.snapshot().used.haikuUsd).toBeCloseTo(0.0084, 6);
  });
});

describe("BudgetedTutorModel on calls stopped partway (COST-1)", () => {
  const usd = fc.integer({ min: 0, max: 50_000 }).map((micro) => micro / 1_000_000);

  it("charges the reported cost or the estimate, whichever is higher (property)", async () => {
    await fc.assert(
      fc.asyncProperty(usd, fc.boolean(), async (reported, agent) => {
        const stopped: ModelError = { kind: "timeout", retriable: false, message: "stopped", usage: { inputTokens: 1, outputTokens: 0, usd: reported } };
        const ledger = new BudgetLedger(CONFIG.caps);
        const model = new BudgetedTutorModel(new FakeTutorModel({ json: [{ error: stopped }], agent: [{ error: stopped }] }), ledger);
        await (agent ? model.runAgent(agentRequest, signal()) : model.generateJson(Reply, request, signal()));
        const estimate = agent ? CONFIG.budget.reserveUsd.agentRun : CONFIG.budget.reserveUsd.generateJson;
        expect(ledger.snapshot().used.haikuUsd).toBeCloseTo(Math.max(reported, estimate), 6);
      }),
    );
  });

  it("sends and charges nothing when the caller already stopped", async () => {
    const ledger = new BudgetLedger(CONFIG.caps);
    const inner = new FakeTutorModel({});
    const model = new BudgetedTutorModel(inner, ledger);
    expect(await model.generateJson(Reply, request, AbortSignal.abort())).toMatchObject({ ok: false, error: { kind: "timeout" } });
    expect(await model.runAgent(agentRequest, AbortSignal.abort())).toMatchObject({ ok: false, error: { kind: "timeout" } });
    expect(inner.requests).toEqual([]);
    expect(ledger.snapshot().used.haikuUsd).toBe(0);
  });
});
