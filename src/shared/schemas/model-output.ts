/**
 * Schemas for model and Builder JSON output that Pi parses (NFR-5.6). The graders and the bridge
 * that use them are built in U4 and U3; the shapes match the prompts in config.ts.
 */
import { Type, type Static } from "typebox";

/**
 * checklistGradingSystem prompt: the numbers (from 1) of the checklist points the answer covers.
 * A number that isn't on the list fails the check, so it never becomes a grade (GRD-3, GRD-4).
 */
export const checklistJudgement = (points: number) => Type.Object({ hit: Type.Array(Type.Integer({ minimum: 1, maximum: points })) });
export type ChecklistJudgement = Static<ReturnType<typeof checklistJudgement>>;

/**
 * predictionJudgeSystem prompt (FD rule 3). The model compares first, then picks: asked for the outcome
 * alone, Haiku sometimes graded backwards (GRD-9). The comparison is never logged or shown.
 */
export const PredictionJudgement = Type.Object({
  comparison: Type.Optional(Type.String()),
  outcome: Type.Union([Type.Literal("right"), Type.Literal("wrong"), Type.Literal("no-result")]),
});
export type PredictionJudgement = Static<typeof PredictionJudgement>;

/** builderAnswerKeyCheck prompt: what `claude -p` must answer with. */
export const BuilderVerdict = Type.Object({
  verdict: Type.Union([Type.Literal("agrees"), Type.Literal("disagrees")]),
  builderAnswer: Type.String(),
});
export type BuilderVerdict = Static<typeof BuilderVerdict>;

/** apiKeyCheckUser prompt: the one tiny call the API-key setup step makes. */
export const ApiKeyCheckReply = Type.Object({ ok: Type.Literal(true) });
export type ApiKeyCheckReply = Static<typeof ApiKeyCheckReply>;
