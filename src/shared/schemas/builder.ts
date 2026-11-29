/** Builder events (C8 output) and agent triggers (FR-0.2). */
import { Type, type Static } from "typebox";
import { CardId, ConceptId, Grade, Iso } from "./common";

export const TestRun = Type.Object({
  command: Type.String(),
  exitCode: Type.Integer(),
  output: Type.String(),
});
export type TestRun = Static<typeof TestRun>;

export const BuilderEvent = Type.Union([
  Type.Object({
    kind: Type.Literal("file-changed"),
    filePath: Type.String({ minLength: 1 }),
    toolName: Type.Union([Type.Literal("Edit"), Type.Literal("Write")]),
    at: Iso,
  }),
  Type.Object({
    kind: Type.Literal("turn-ended"),
    endMessage: Type.String(),
    testRuns: Type.Array(TestRun),
    at: Iso,
  }),
  Type.Object({
    kind: Type.Literal("prompt-sent"),
    prompt: Type.String(),
    at: Iso,
  }),
]);
export type BuilderEvent = Static<typeof BuilderEvent>;

export const BuilderActivityTrigger = Type.Object({
  kind: Type.Literal("builder-activity"),
  fileChanges: Type.Array(Type.String()),
  prompts: Type.Array(Type.String()),
  turnEnded: Type.Boolean(),
  testRuns: Type.Array(TestRun),
  /** Claude's end-of-turn messages, so the agent learns the Builder's decisions (FR-1.5; added by U3, D-41). */
  endMessages: Type.Optional(Type.Array(Type.String())),
});

export const Trigger = Type.Union([
  BuilderActivityTrigger,
  Type.Object({
    kind: Type.Literal("student-response"),
    cardId: CardId,
    grade: Grade,
    nextStep: Type.Union([Type.Literal("partly-follow-up"), Type.Literal("drill-down-question"), Type.Literal("retest")]),
  }),
  Type.Object({
    kind: Type.Literal("end-session"),
    conceptsCovered: Type.Array(ConceptId),
  }),
]);
export type Trigger = Static<typeof Trigger>;
