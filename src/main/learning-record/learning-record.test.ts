import { describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { questionKeyOf } from "../builder-bridge/answer-key";
import { EventLog } from "../event-log/event-log";
import { LearningRecord, type LearningEvent } from "./learning-record";

const AT = "2026-11-29T12:00:00.000Z";

function setup() {
  const fs = new InMemoryFileSystem();
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock: new FakeClock() });
  const record = new LearningRecord({ log });
  const lines = async () => {
    await log.flush();
    return (await fs.readText(log.filePath)).trim().split("\n");
  };
  return { record, lines };
}

describe("LearningRecord (C15 store)", () => {
  it("starts empty and keeps events in the order they were appended", () => {
    const { record } = setup();
    expect(record.events()).toEqual([]);
    const a: LearningEvent = { kind: "explained", cardId: "c1", concept: "broadcast", type: "explanation", at: AT };
    const b: LearningEvent = { kind: "turn-ended", at: AT };
    record.append(a);
    record.append(b);
    expect(record.events()).toEqual([a, b]);
  });

  it("hands out copies, so no caller can change the record", () => {
    const { record } = setup();
    record.append({ kind: "turn-ended", at: AT });
    const events = record.events() as LearningEvent[];
    events.pop();
    expect(record.events()).toHaveLength(1);
    expect(Object.isFrozen(record.events()[0])).toBe(true);
  });

  it("keeps a grade's points as appended, even if the caller or a reader changes its own copy", () => {
    const { record } = setup();
    const grade = { kind: "checklist" as const, verdict: "partly" as const, hit: ["adds a and b"], missed: ["returns the result"] };
    record.append({ kind: "graded", cardId: "c1", grade, at: AT });
    grade.hit.push("changed by the caller");
    const stored = record.events()[0] as Extract<LearningEvent, { kind: "graded" }>;
    expect(() => (stored.grade as { hit: string[] }).hit.push("changed by a reader")).toThrow();
    expect(record.events()[0]).toMatchObject({ grade: { hit: ["adds a and b"], missed: ["returns the result"] } });
  });

  it("mirrors each event to the log as metadata only: never the question or the hit and missed points (US-32)", async () => {
    const { record, lines } = setup();
    const question = "What does broadcast send to the sender?";
    record.append({ kind: "question-asked", cardId: "c1", concept: "broadcast", type: "multiple-choice", question, questionKey: questionKeyOf(question), at: AT });
    record.append({ kind: "graded", cardId: "c1", grade: { kind: "checklist", verdict: "partly", hit: ["the secret point"], missed: ["another point"] }, at: AT });
    const text = (await lines()).join("\n");
    expect(text).toContain('"event":"question-asked"');
    expect(text).toContain('"verdict":"partly"');
    expect(text).not.toContain("broadcast send");
    expect(text).not.toContain("secret point");
    expect(text).not.toContain(questionKeyOf(question));
  });
});
