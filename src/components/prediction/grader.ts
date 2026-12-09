/**
 * C4 prediction judging (main only, FD rule 3; US-21, US-29). A prediction isn't graded when the
 * student answers: `judgePrediction` runs once the actual result arrives, from the student or from a
 * test run Claude already did. Pi never runs code to get it.
 *
 * - An empty result: no-result (never right or wrong).
 * - A prediction (the picked option's text, or the student's words) identical to the result,
 *   ignoring case and spacing: right, without a model.
 * - An option prediction whose result names a different option: wrong, without a model.
 * - Anything else: one `generateJson` judge call with the config prompts, sent at most
 *   `cards.actualResultMaxChars` of the result. The judge may answer no-result when what happened
 *   doesn't settle the prediction (an unrelated test run, US-21).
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

  // The pick is right when its own option says what happened; another option saying it makes it wrong.
  if (normalize(predicted) === actualText) return outcome("right");
  if ("choice" in prediction && fields.options?.some((option) => normalize(option) === actualText) === true) return outcome("wrong");

  // A test run's output or a typed result can be long; the judge gets at most the configured length.
  const actualForJudge = actual.text.slice(0, config.cards.actualResultMaxChars);
  const user = fillTemplate(config.prompts.predictionJudgeUser, { situation: fields.situation, prediction: predicted, actual: actualForJudge });
  const judged = await model.generateJson(
    PredictionJudgement,
    { system: config.prompts.predictionJudgeSystem, user, maxTokens: config.maxTokens.predictionJudge },
    signal,
  );
  if (!judged.ok) return err({ kind: "model-failed", error: judged.error });
  return outcome(judged.value.value.outcome);
}

/** Registered without `grade`: C9 calls `judgeActual` (this judge) when the actual result arrives. */
export function predictionType(config: Readonly<PiConfig> = CONFIG): MainComponentType<PredictionFields, PredictionResponse> {
  return {
    ...predictionDefinition,
    judgeActual: ({ fields, response, actual, model, signal }) => judgePrediction({ fields, prediction: response, actual, model, signal, config }),
  };
}
