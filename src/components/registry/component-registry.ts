/**
 * C3 Component Registry, main half: the one place in main that knows which lesson component types
 * exist (FR-2.2, FR-2.6). It validates fields and responses and builds the `show_component` parameter
 * schema from every registered type (Q4 A).
 *
 * The schema is rebuilt on every call, so a type added or removed (the video plug-in's seam) shows up
 * in the next agent session (analysis 8).
 */
import { Type, type TSchema } from "typebox";
import { err, type Result } from "../../shared/result";
import { check, ConceptId, type ActualResultView, type CodeSnapshot, type ComponentType as ComponentTypeName, type Grade, type SchemaError } from "../../shared/schemas";
import type { ModelError, TutorModel } from "../../main/tutor/tutor-model";
import { assertUsableDefinition, type ComponentTypeDefinition } from "./definition";

export type { AnswerKey, ComponentTypeDefinition } from "./definition";

export interface GradeInput<F, R> {
  readonly fields: F;
  readonly response: R;
  readonly snapshot?: CodeSnapshot;
  readonly model: TutorModel;
  readonly signal: AbortSignal;
}

/**
 * Why a grade couldn't be given. `model-failed` keeps the answer and lets C9 retry (US-19);
 * `invalid-response` is a response that slipped past validation.
 */
export type GradeError =
  | { readonly kind: "model-failed"; readonly error: ModelError }
  | { readonly kind: "invalid-response"; readonly problems: readonly SchemaError[] };

/** What a type judged against an actual result gets (the prediction's FD rule 3). */
export interface ActualJudgeInput<F, R> {
  readonly fields: F;
  readonly response: R;
  readonly actual: ActualResultView;
  readonly model: TutorModel;
  readonly signal: AbortSignal;
}

export interface MainComponentType<F = unknown, R = unknown> extends ComponentTypeDefinition<F, R> {
  grade?(input: GradeInput<F, R>): Promise<Result<Grade, GradeError>>;
  /**
   * For a type graded against what actually happened (prediction): C9 keeps the response ungraded and
   * calls this once the actual result arrives, from the student or a Builder test run. Any registered
   * type can take part without a change to C9 (FR-2.6).
   */
  judgeActual?(input: ActualJudgeInput<F, R>): Promise<Result<Grade, GradeError>>;
  /** The points a full answer makes, shown by "Show me the answer" for a checklist grade. */
  answerPoints?(fields: F): readonly string[];
}

// The registry stores definitions of every field and response type side by side, so it can't keep
// their type parameters. Callers narrow by checking fields and responses first.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponentType = MainComponentType<any, any>;

export class ComponentRegistry {
  private readonly types = new Map<ComponentTypeName, AnyComponentType>();

  /** Throws on a duplicate type or a definition that can't work (programmer errors). */
  register(def: AnyComponentType): void {
    assertUsableDefinition(def);
    if (this.types.has(def.type)) throw new Error(`Component type "${def.type}" is already registered`);
    this.types.set(def.type, def);
  }

  /** Used by the video plug-in's deactivate. Removing a type that isn't there is not an error. */
  unregister(type: ComponentTypeName): void {
    this.types.delete(type);
  }

  get(type: ComponentTypeName): AnyComponentType | undefined {
    return this.types.get(type);
  }

  /** Registered type names, in registration order. */
  list(): ComponentTypeName[] {
    return [...this.types.keys()];
  }

  validateFields(type: ComponentTypeName, fields: unknown): Result<unknown, SchemaError[]> {
    const def = this.types.get(type);
    if (def === undefined) return notRegistered();
    const checked = check(variantOf(def.fields, fields), fields);
    const problems = checked.ok ? (def.fieldProblems?.(checked.value) ?? []) : [];
    return problems.length > 0 ? err([...problems]) : checked;
  }

  /**
   * REG-7: the problems of a `show_component` call, checked only against the type it picked. The
   * tool's own schema holds every type's fields, so its errors name fields of types nobody picked.
   */
  componentProblems(params: unknown): SchemaError[] {
    const component = (params !== null && typeof params === "object" ? params : {}) as { type?: unknown; concept?: unknown; fields?: unknown };
    const problems: SchemaError[] = [];
    if (typeof component.type !== "string" || !this.types.has(component.type)) return [{ path: "type", message: `must be one of ${[...this.types.keys()].join(", ")}` }];
    if (!check(ConceptId, component.concept).ok) problems.push({ path: "concept", message: "must be a concept id from the list" });
    const fields = this.validateFields(component.type, component.fields);
    if (!fields.ok) problems.push(...fields.error.map((e) => ({ path: e.path === "" ? "fields" : `fields.${e.path}`, message: e.message })));
    return problems;
  }

  validateResponse(type: ComponentTypeName, response: unknown): Result<unknown, SchemaError[]> {
    const def = this.types.get(type);
    if (def === undefined) return notRegistered();
    if (def.response === null) return err([{ path: "", message: `${type} is display-only and takes no response` }]);
    return check(def.response, response);
  }

  /**
   * The `show_component` tool's parameters: `{ type, concept, fields }`, offering only registered
   * types (US-12, US-13). It is one object, never a union at the top: pi builds Claude's tool from the
   * top-level `properties`, so a union there reaches the model as a tool with no inputs (REG-6).
   * `fields` takes any offered type's fields; C10 checks them against the proposed type, and concept
   * ids against config.
   *
   * `include` leaves types out (U3): the agent's schema skips `config.agent.excludedComponentTypes`
   * (the session summary is built from the record, never by the model), and C10's one regeneration
   * call asks for the proposed type only.
   */
  showComponentSchema(include: (type: ComponentTypeName) => boolean = () => true): TSchema {
    const defs = [...this.types.values()].filter((def) => include(def.type));
    const oneOf = (schemas: TSchema[]): TSchema => (schemas.length === 1 ? schemas[0]! : Type.Union(schemas));
    return Type.Object(
      { type: oneOf(defs.map((def) => Type.Literal(def.type))), concept: ConceptId, fields: oneOf(defs.map((def) => def.fields)) },
      { additionalProperties: false },
    );
  }
}

/** For fields with several shapes told apart by `kind` (data-graphic), the shape `fields` says it is. */
function variantOf(schema: TSchema, fields: unknown): TSchema {
  const shapes = (schema as { anyOf?: TSchema[] }).anyOf;
  const kind = (fields as { kind?: unknown } | null | undefined)?.kind;
  if (shapes === undefined || kind === undefined) return schema;
  return shapes.find((shape) => {
    const kindSchema = (shape as { properties?: { kind?: TSchema } }).properties?.kind;
    return kindSchema !== undefined && check(kindSchema, kind).ok;
  }) ?? schema;
}

function notRegistered(): Result<never, SchemaError[]> {
  return err([{ path: "type", message: "is not a registered component type" }]);
}
