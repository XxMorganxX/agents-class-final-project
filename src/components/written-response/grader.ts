/**
 * C4 written-response grader (main only): one `TutorModel.generateJson` call decides which checklist
 * points the answer states; the verdict follows FD rule 4 (FR-4.2, US-19).
 *
 * The prompt is built from the code as it was when the question was asked (the card's CodeSnapshot,
 * US-23), never from the file as it is now.
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, ok } from "../../shared/result";
import { check, ChecklistJudgement, type Grade } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import type { MainComponentType } from "../registry/component-registry";
import { WrittenResponse, writtenResponseDefinition, type WrittenResponseFields } from "./schema";

type ChecklistGrade = Extract<Grade, { kind: "checklist" }>;

const normalizePoint = (point: string) => point.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Pure (FD rule 4). Only the card's own points count, matched ignoring case and spacing, and they
 * come back in the card's wording and order. Every point is either hit or missed. All hit: got-it;
 * at least one hit and a hit share of at least `partlyMinRatio`: partly; otherwise not-yet.
 */
export function checklistVerdict(checklist: readonly string[], judgement: ChecklistJudgement, partlyMinRatio: number): ChecklistGrade {
  const said = new Set(judgement.hit.map(normalizePoint));
  const hit = checklist.filter((point) => said.has(normalizePoint(point)));
  const missed = checklist.filter((point) => !said.has(normalizePoint(point)));
  const verdict =
    checklist.length > 0 && missed.length === 0
      ? "got-it"
      : hit.length > 0 && hit.length / checklist.length >= partlyMinRatio
        ? "partly"
        : "not-yet";
  return { kind: "checklist", verdict, hit, missed };
}

export function writtenResponseType(config: Readonly<PiConfig> = CONFIG): MainComponentType<WrittenResponseFields, WrittenResponse> {
  return {
    ...writtenResponseDefinition,
    answerPoints: (fields) => fields.checklist,
    grade: async ({ fields, response, snapshot, model, signal }) => {
      const checked = check(WrittenResponse, response);
      if (!checked.ok) return err({ kind: "invalid-response", problems: checked.error });
      const answer = checked.value.text;
      const ratio = config.grading.partlyMinRatio;
      // Nothing written: nothing to grade, so no model call is spent on it.
      if (answer.trim() === "") return ok(checklistVerdict(fields.checklist, { hit: [], missed: [] }, ratio));

      const user = fillTemplate(config.prompts.checklistGradingUser, {
        prompt: fields.prompt,
        checklist: fields.checklist.map((point) => `- ${point}`).join("\n"),
        filePath: snapshot?.filePath ?? fields.codeRef.filePath,
        snippet: snapshot?.snippet ?? "",
        answer,
      });
      const judged = await model.generateJson(
        ChecklistJudgement,
        { system: config.prompts.checklistGradingSystem, user, maxTokens: config.maxTokens.checklistGrading },
        signal,
      );
      if (!judged.ok) return err({ kind: "model-failed", error: judged.error });
      return ok(checklistVerdict(fields.checklist, judged.value.value, ratio));
    },
  };
}
