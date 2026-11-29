/** C2 common types (component-methods.md, "Shared types"). */
import { Type, type Static } from "typebox";

export const Iso = Type.String({ format: "date-time" });
export type Iso = Static<typeof Iso>;

/** Unique per session. */
export const CardId = Type.String({ minLength: 1 });
export type CardId = Static<typeof CardId>;

/** Must be in CONFIG.concepts. The schema only checks shape; C10 drops unknown ids. */
export const ConceptId = Type.String({ minLength: 1 });
export type ConceptId = Static<typeof ConceptId>;

/** Registered in C3. */
export const ComponentType = Type.String({ minLength: 1 });
export type ComponentType = Static<typeof ComponentType>;

export const CodeRef = Type.Object({
  filePath: Type.String({ minLength: 1 }),
  startLine: Type.Integer({ minimum: 1 }),
  endLine: Type.Integer({ minimum: 1 }),
});
export type CodeRef = Static<typeof CodeRef>;

export const CodeSnapshot = Type.Object({
  filePath: Type.String({ minLength: 1 }),
  startLine: Type.Integer({ minimum: 1 }),
  endLine: Type.Integer({ minimum: 1 }),
  snippet: Type.String(),
  fileHash: Type.String({ minLength: 1 }),
  takenAt: Iso,
});
export type CodeSnapshot = Static<typeof CodeSnapshot>;

export const Grade = Type.Union([
  Type.Object({
    kind: Type.Literal("right-wrong"),
    correct: Type.Boolean(),
    correctAnswer: Type.String(),
    explanation: Type.String(),
  }),
  Type.Object({
    kind: Type.Literal("checklist"),
    verdict: Type.Union([Type.Literal("got-it"), Type.Literal("partly"), Type.Literal("not-yet")]),
    hit: Type.Array(Type.String()),
    missed: Type.Array(Type.String()),
  }),
  Type.Object({
    kind: Type.Literal("prediction"),
    outcome: Type.Union([Type.Literal("right"), Type.Literal("wrong"), Type.Literal("no-result")]),
  }),
  Type.Object({
    kind: Type.Literal("skipped"),
    reason: Type.Union([Type.Literal("student"), Type.Literal("timeout")]),
  }),
]);
export type Grade = Static<typeof Grade>;

export const MasteryLabel = Type.Union([Type.Literal("not-yet-shown"), Type.Literal("shaky"), Type.Literal("solid")]);
export type MasteryLabel = Static<typeof MasteryLabel>;

/** "videos" stays although U7 is out: it is a plug-in seam. */
export const CapKind = Type.Union([Type.Literal("haikuUsd"), Type.Literal("builderCalls"), Type.Literal("videos")]);
export type CapKind = Static<typeof CapKind>;
export const CAP_KINDS: readonly CapKind[] = ["haikuUsd", "builderCalls", "videos"];
