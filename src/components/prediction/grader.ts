/**
 * C4 prediction judging (main only, FD rule 3; US-21, US-29). A prediction isn't graded when the
 * student answers: `judgePrediction` runs once the actual result arrives, from the student or from a
 * test run Claude already did. Pi never runs code to get it.
 *
 * - An empty result: no-result (never right or wrong).
 * - An option prediction whose result names one of the options (trimmed, case-insensitive): judged
 *   without a model.
 * - A free-text prediction identical to the result (ignoring case and spacing): right, without a model.
 * - Anything else: one `generateJson` judge call with the config prompts.
 */
import type { ActualResultView } from "../../shared/schemas";
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { check, PredictionJudgement, type Grade } from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import type { TutorModel } from "../../main/tutor/tutor-model";
import type { GradeError, MainComponentType } from "../registry/component-registry";
import { PredictionResponse, predictionDefinition, predictionText, type PredictionFields } from "./schema";

/** Where the actual result came from (component-methods.md, C4 prediction). Same shape as the IPC view. */
export type ActualResult = ActualResultView;

export interface JudgePredictionInput {
  readonly fields: PredictionFields;
  readonly prediction: PredictionResponse;
  readonly actual: ActualResult;
  readonly model: TutorModel;
  readonly signal: AbortSignal;
  readonly config?: Readonly<PiConfig>;
}

type PredictionGrade = Extract<Grade, { kind: "prediction" }>;

const normalize = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
const outcome = (value: PredictionGrade["outcome"]): Result<PredictionGrade, GradeError> => ok({ kind: "prediction", outcome: value });

export async function judgePrediction(input: JudgePredictionInput): Promise<Result<PredictionGrade, GradeError>> {
  const { fields, actual, model, signal, config = CONFIG } = input;
  const checked = check(PredictionResponse, input.prediction);
  if (!checked.ok) return err({ kind: "invalid-response", problems: checked.error });
  const prediction = checked.value;
  const predicted = predictionText(fields, prediction);
  if (predicted === undefined) {
    return err({ kind: "invalid-response", problems: [{ path: "choice", message: "is not one of the card's options" }] });
  }

  const actualText = normalize(actual.text);
  if (actualText === "") return outcome("no-result");

  if ("choice" in prediction && fields.options !== undefined) {
    const named = fields.options.findIndex((option) => normalize(option) === actualText);
    if (named !== -1) return outcome(named === prediction.choice ? "right" : "wrong");
  }
  if (normalize(predicted) === actualText) return outcome("right");

  const user = fillTemplate(config.prompts.predictionJudgeUser, { situation: fields.situation, prediction: predicted, actual: actual.text });
  const judged = await model.generateJson(
    PredictionJudgement,
    { system: config.prompts.predictionJudgeSystem, user, maxTokens: config.maxTokens.predictionJudge },
    signal,
  );
  if (!judged.ok) return err({ kind: "model-failed", error: judged.error });
  return outcome(judged.value.value.outcome);
}

/** Registered without `grade`: C9 calls `judgePrediction` when the actual result arrives. */
export function predictionType(): MainComponentType<PredictionFields, PredictionResponse> {
  return { ...predictionDefinition };
}
