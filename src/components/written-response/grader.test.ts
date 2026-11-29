import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeTutorModel } from "../../../test/fakes";
import { arbWrittenResponseFields } from "../../../test/support/component-arbitraries";
import { CONFIG, type PiConfig } from "../../shared/config";
import { ChecklistJudgement, type CodeSnapshot } from "../../shared/schemas";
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

describe("checklistVerdict (FD rule 4)", () => {
  it("is 'got it' when every point is hit", () => {
    expect(checklistVerdict(fields.checklist, { hit: [...fields.checklist], missed: [] }, ratio)).toEqual({
      kind: "checklist",
      verdict: "got-it",
      hit: fields.checklist,
      missed: [],
    });
  });

  it("is 'partly' when at least one point and at least the configured share are hit", () => {
    const grade = checklistVerdict(fields.checklist, { hit: [fields.checklist[0]!], missed: [fields.checklist[1]!] }, ratio);
    expect(grade).toEqual({ kind: "checklist", verdict: "partly", hit: [fields.checklist[0]], missed: [fields.checklist[1]] });
  });

  it("is 'not yet' when no point, or less than the configured share, is hit", () => {
    expect(checklistVerdict(fields.checklist, { hit: [], missed: [] }, ratio).verdict).toBe("not-yet");
    expect(checklistVerdict(["a", "b", "c"], { hit: ["a"], missed: ["b", "c"] }, ratio).verdict).toBe("not-yet");
  });

  it("counts only the card's own points, matched ignoring case and spacing, in the card's wording and order", () => {
    const grade = checklistVerdict(
      fields.checklist,
      { hit: ["  the MAP entry goes only when the set is   empty ", "Something the checklist never said"], missed: [] },
      ratio,
    );
    expect(grade.hit).toEqual([fields.checklist[1]]);
    expect(grade.missed).toEqual([fields.checklist[0]]);
  });

  it("splits the checklist into hit and missed with nothing lost or added, and picks the verdict by the rule (property)", () => {
    fc.assert(
      fc.property(
        arbWrittenResponseFields,
        fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }),
        fc.array(fc.string({ maxLength: 10 }), { maxLength: 3 }),
        fc.double({ min: 0.01, max: 1, noNaN: true }),
        (f, said, noise, minRatio) => {
          const hitPoints = f.checklist.filter((_, i) => said[i]);
          const grade = checklistVerdict(f.checklist, { hit: [...hitPoints, ...noise], missed: [] }, minRatio);
          expect([...grade.hit, ...grade.missed].sort()).toEqual([...f.checklist].sort());
          expect(grade.hit.filter((p) => grade.missed.includes(p))).toEqual([]);
          const n = grade.hit.length;
          const expected = n === f.checklist.length ? "got-it" : n > 0 && n / f.checklist.length >= minRatio ? "partly" : "not-yet";
          expect(grade.verdict).toBe(expected);
        },
      ),
    );
  });
});

describe("written-response grading through TutorModel.generateJson (US-19)", () => {
  it("sends the question, the checklist, the code as it was asked and the answer, with the config prompts and token limit", async () => {
    const model = new FakeTutorModel({ json: [{ value: { hit: [fields.checklist[0]], missed: [fields.checklist[1]] } }] });
    const answer = "Because Sam might still have another tab open.";
    const result = await writtenResponseType().grade!({ fields, response: { text: answer }, snapshot, model, signal: signal() });

    expect(result).toEqual({ ok: true, value: { kind: "checklist", verdict: "partly", hit: [fields.checklist[0]], missed: [fields.checklist[1]] } });
    const request = model.lastRequest;
    expect(request?.method).toBe("generateJson");
    if (request?.method !== "generateJson") return;
    expect(request.schema).toBe(ChecklistJudgement);
    expect(request.request.system).toBe(CONFIG.prompts.checklistGradingSystem);
    expect(request.request.maxTokens).toBe(CONFIG.maxTokens.checklistGrading);
    for (const part of [fields.prompt, ...fields.checklist, snapshot.snippet, snapshot.filePath, answer]) {
      expect(request.request.user).toContain(part);
    }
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
    const model = new FakeTutorModel({ json: [{ value: { hit: [fields.checklist[0]], missed: [] } }] });
    const result = await writtenResponseType(strict).grade!({ fields, response: { text: "Half of it" }, snapshot, model, signal: signal() });
    expect(result.ok && result.value).toMatchObject({ verdict: "not-yet" });
  });
});
