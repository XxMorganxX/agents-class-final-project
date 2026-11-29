/**
 * U3 verification (US-33, single source of truth): the words of the agent's trigger message that
 * steer it (turn state, record summary, grades, placeholders) come from config, not from code.
 */
import { describe, expect, it } from "vitest";
import { CONFIG, type PiConfig } from "../../shared/config";
import { EMPTY_RECORD_SUMMARY } from "../learning-record/agent-summary";
import { buildTriggerMessage, messageAllowsExercises } from "./trigger-message";
import type { AgentRunContext } from "./tutor-agent";

const base: AgentRunContext = {
  trigger: { kind: "builder-activity", fileChanges: [], prompts: [], turnEnded: true, testRuns: [] },
  recordSummary: EMPTY_RECORD_SUMMARY,
  turn: { exercisesAllowed: true, exercisesLeft: 2 },
  videosAvailable: false,
};

function changed(): PiConfig {
  const config = structuredClone(CONFIG) as PiConfig;
  const text = config.agentText;
  text.exercisesAllowed = "EXERCISES-YES {{left}}";
  text.exercisesNotAllowed = "EXERCISES-NO";
  text.noConceptsYet = "NO-CONCEPTS";
  text.conceptsSoFar = "CONCEPTS-HEADER";
  text.noQuestionsYet = "NO-QUESTIONS";
  text.alreadyAsked = "ASKED-HEADER";
  text.none = "NOTHING";
  text.gradeWrong = "WRONG, ANSWER {{answer}}";
  text.notAvailable = "NOT-AVAILABLE";
  text.noneRecorded = "NONE-RECORDED";
  return config;
}

describe("buildTriggerMessage", () => {
  it("takes the turn state, the record summary and 'none' from config", () => {
    const config = changed();
    const message = buildTriggerMessage(base, config);
    for (const part of ["EXERCISES-YES 2", "NO-CONCEPTS", "NO-QUESTIONS", "NOTHING"]) expect(message).toContain(part);
    const later = buildTriggerMessage(
      {
        ...base,
        turn: { exercisesAllowed: false, exercisesLeft: 0 },
        recordSummary: { concepts: [{ concept: "broadcast", label: "shaky", nextLessonHint: "practice" }], alreadyAsked: [{ concept: "broadcast", question: "Q?", questionKey: "k", skipped: false }] },
      },
      config,
    );
    for (const part of ["EXERCISES-NO", "CONCEPTS-HEADER", "ASKED-HEADER"]) expect(later).toContain(part);
  });

  it("describes a grade and the missing parts in config's words", () => {
    const config = changed();
    const response = buildTriggerMessage(
      { ...base, trigger: { kind: "student-response", cardId: "c1", grade: { kind: "right-wrong", correct: false, correctAnswer: "B", explanation: "e" }, nextStep: "retest" } },
      config,
    );
    expect(response).toContain("WRONG, ANSWER B");
    expect(response).toContain("NOT-AVAILABLE");
    expect(buildTriggerMessage({ ...base, trigger: { kind: "end-session", conceptsCovered: ["broadcast"] } }, config)).toContain("NONE-RECORDED");
  });

  it("tells the demo model whether exercises are allowed from the same config text", () => {
    const config = changed();
    expect(messageAllowsExercises(buildTriggerMessage(base, config), config)).toBe(true);
    expect(messageAllowsExercises(buildTriggerMessage({ ...base, turn: { exercisesAllowed: false, exercisesLeft: 0 } }, config), config)).toBe(false);
  });
});
