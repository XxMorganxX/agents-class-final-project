/**
 * Schemas for model and Builder JSON output that Pi parses (NFR-5.6). The graders and the bridge
 * that use them are built in U4 and U3; the shapes match the prompts in config.ts.
 */
import { Type, type Static } from "typebox";

/** checklistGradingSystem prompt: points drawn only from the card's checklist (FD rule 4). */
export const ChecklistJudgement = Type.Object({
  hit: Type.Array(Type.String()),
  missed: Type.Array(Type.String()),
});
export type ChecklistJudgement = Static<typeof ChecklistJudgement>;

/** predictionJudgeSystem prompt (FD rule 3). */
export const PredictionJudgement = Type.Object({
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
