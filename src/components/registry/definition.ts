/**
 * C3 Component Registry, the process-neutral contract (component-methods.md "C3", NFR-7.1).
 *
 * A component type is defined once by its folder in src/components/<type>/. The main half
 * (component-registry.ts) adds the grader; the renderer half (CardRegistry.tsx) adds the card. Both
 * are keyed by the same `type` name. This file holds no Node, Electron or React code, so `schema.ts`
 * files in every process can use it.
 */
import type { TSchema } from "typebox";
import type { ComponentType, SchemaError } from "../../shared/schemas";

export interface AnswerKey {
  readonly question: string;
  readonly key: string;
}

export interface ComponentTypeDefinition<F = unknown, _R = unknown> {
  readonly type: ComponentType;
  /** What the agent fills in. Checked before a card is shown (C10). */
  readonly fields: TSchema;
  /** What the student sends back; null for display-only types. */
  readonly response: TSchema | null;
  /** Counts toward the per-turn exercise limit (FR-3.3). An exercise must take a response. */
  readonly isExercise: boolean;
  /** C10 takes a CodeSnapshot for cards of this type. */
  readonly refersToCode: boolean;
  /**
   * Checks a JSON schema can't say, run once the fields fit the schema. Kept out of `fields` because
   * that schema is sent to the model's provider, which accepts only standard keywords.
   */
  fieldProblems?(fields: F): readonly SchemaError[];
  /** For Builder checks and receipt hashes (US-24). */
  answerKey?(fields: F): AnswerKey;
}

/**
 * Programmer-error checks shared by both halves. Throws, because a broken definition is a bug in
 * Pi's own code, not an input that can fail at run time.
 */
export function assertUsableDefinition(def: ComponentTypeDefinition<unknown, unknown> & { readonly grade?: unknown }): void {
  if (typeof def.type !== "string" || def.type.length === 0) throw new Error("A component type needs a non-empty type name");
  if (def.response === null && def.isExercise) throw new Error(`${def.type}: an exercise needs a response schema`);
  if (def.response === null && def.grade !== undefined) throw new Error(`${def.type}: a grader needs a response schema to grade`);
}
