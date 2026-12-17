import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeTutorModel } from "../../../test/fakes";
import { arbWrittenResponseFields } from "../../../test/support/component-arbitraries";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { CodeSnapshot } from "../../shared/schemas";
import { checklistVerdict, writtenResponseType } from "./grader";
import type { WrittenResponseFields } from "./schema";

const fields: WrittenResponseFields = {
  prompt: "When a tab closes, why remove the socket from the Set instead of deleting Sam from the Map?",
  checklist: ["Other tabs for the same user stay connected", "The Map entry goes only when the Set is empty"],
  codeRef: { filePath: "server/hub.js", startLine: 20, endLine: 28 },
};

/** The code as it was when the question was asked (US-23): grading must use this, not the file now. */
const snapshot: CodeSnapshot = {
  filePath: "server/hub.js",
  startLine: 20,
  endLine: 28,
  snippet: 'ws.on("close", () => { clients.get(id).delete(ws); });',
  fileHash: "a".repeat(64),
  takenAt: "2026-11-29T12:00:00.000Z",
};

const signal = () => new AbortController().signal;
const ratio = CONFIG.grading.partlyMinRatio;

describe("checklistVerdict (GRD-3, GRD-5)", () => {
  it("is 'got it' when every point is hit", () => {
    expect(checklistVerdict(fields.checklist, [1, 2], ratio)).toEqual({ kind: "checklist", verdict: "got-it", hit: fields.checklist, missed: [] });
  });

  it("is 'partly' when at least one point and at least the configured share are hit, in the card's own wording", () => {
    expect(checklistVerdict(fields.checklist, [2], ratio)).toEqual({ kind: "checklist", verdict: "partly", hit: [fields.checklist[1]], missed: [fields.checklist[0]] });
  });

  it("is 'not yet' when no point, or less than the configured share, is hit", () => {
    expect(checklistVerdict(fields.checklist, [], ratio).verdict).toBe("not-yet");
    expect(checklistVerdict(["a", "b", "c"], [1], ratio).verdict).toBe("not-yet");
  });

  it("splits the checklist into hit and missed with nothing lost or added, in the card's order, whatever order or repeats the numbers come in (property)", () => {
    fc.assert(
      fc.property(arbWrittenResponseFields, fc.array(fc.integer({ min: 1, max: 5 }), { maxLength: 8 }), fc.double({ min: 0.01, max: 1, noNaN: true }), (f, numbers, minRatio) => {
        const onList = numbers.filter((n) => n <= f.checklist.length);
        const grade = checklistVerdict(f.checklist, onList, minRatio);
        expect(grade.hit).toEqual(f.checklist.filter((_, i) => onList.includes(i + 1)));
        expect(grade.missed).toEqual(f.checklist.filter((_, i) => !onList.includes(i + 1)));
        const n = grade.hit.length;
        const expected = n === f.checklist.length ? "got-it" : n > 0 && n / f.checklist.length >= minRatio ? "partly" : "not-yet";
        expect(grade.verdict).toBe(expected);
      }),
    );
  });
});

describe("written-response grading through TutorModel.generateJson (US-19)", () => {
  it("sends the question, the checklist, the code as it was asked and the answer, with the config prompts and token limit", async () => {
    const model = new FakeTutorModel({ json: [{ value: { hit: [1] } }] });
    const answer = "Because Sam might still have another tab open.";
    const result = await writtenResponseType().grade!({ fields, response: { text: answer }, snapshot, model, signal: signal() });

    expect(result).toEqual({ ok: true, value: { kind: "checklist", verdict: "partly", hit: [fields.checklist[0]], missed: [fields.checklist[1]] } });
    const request = model.lastRequest;
    expect(request?.method).toBe("generateJson");
    if (request?.method !== "generateJson") return;
    expect(request.request.system).toBe(CONFIG.prompts.checklistGradingSystem);
    expect(request.request.maxTokens).toBe(CONFIG.maxTokens.checklistGrading);
    for (const part of [fields.prompt, ...fields.checklist, snapshot.snippet, snapshot.filePath, answer]) {
      expect(request.request.user).toContain(part);
    }
    expect(request.request.user).toContain(`1. ${fields.checklist[0]}\n2. ${fields.checklist[1]}`);
  });

  it("never turns a number that isn't on the list into a grade, so the answer is kept and grading retries (GRD-4, property)", async () => {
    const offList = fc.oneof(fc.integer({ max: 0 }), fc.integer({ min: fields.checklist.length + 1 }), fc.double({ min: 1.1, max: 1.9, noNaN: true }));
    await fc.assert(
      fc.asyncProperty(offList, fc.array(fc.constantFrom(1, 2), { maxLength: 2 }), async (bad, good) => {
        const model = new FakeTutorModel({ json: [{ value: { hit: [...good, bad] } }] });
        const result = await writtenResponseType().grade!({ fields, response: { text: "An answer" }, snapshot, model, signal: signal() });
        expect(result).toMatchObject({ ok: false, error: { kind: "model-failed" } });
      }),
    );
  });

  it("returns model-failed when grading fails, so the answer is kept and grading can retry (US-19, US-28)", async () => {
    const error = { kind: "network" as const, retriable: true, message: "offline" };
    const model = new FakeTutorModel({ json: [{ error }] });
    const result = await writtenResponseType().grade!({ fields, response: { text: "An answer" }, snapshot, model, signal: signal() });
    expect(result).toEqual({ ok: false, error: { kind: "model-failed", error } });
  });

  it("grades a blank answer 'not yet' without a model call", async () => {
    const model = new FakeTutorModel({});
    const result = await writtenResponseType().grade!({ fields, response: { text: "   \n " }, snapshot, model, signal: signal() });
    expect(result).toEqual({ ok: true, value: { kind: "checklist", verdict: "not-yet", hit: [], missed: fields.checklist } });
    expect(model.requests).toEqual([]);
  });

  it("refuses an invalid response without a model call", async () => {
    const model = new FakeTutorModel({});
    const result = await writtenResponseType().grade!({ fields, response: { text: 7 } as never, snapshot, model, signal: signal() });
    expect(result).toMatchObject({ ok: false, error: { kind: "invalid-response" } });
    expect(model.requests).toEqual([]);
  });

  it("reads its prompts and verdict share from the config it is given", async () => {
    const strict: PiConfig = { ...CONFIG, grading: { partlyMinRatio: 1 } };
    const model = new FakeTutorModel({ json: [{ value: { hit: [1] } }] });
    const result = await writtenResponseType(strict).grade!({ fields, response: { text: "Half of it" }, snapshot, model, signal: signal() });
    expect(result.ok && result.value).toMatchObject({ verdict: "not-yet" });
  });
});
