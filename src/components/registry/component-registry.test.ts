import fc from "fast-check";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";
import { FakeTutorModel } from "../../../test/fakes";
import { testFlashcardType, testNoteType } from "../../../test/fakes/test-component-type";
import { check } from "../../shared/schemas";
import { ComponentRegistry, type MainComponentType } from "./component-registry";

const component = (type: string, fields: unknown, concept = "websocket-handshake") => ({ type, concept, fields });

describe("ComponentRegistry registration (US-13)", () => {
  it("registers a type with its field schema, response schema and grader, and lists it", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    registry.register(testNoteType());
    expect(registry.list()).toEqual(["test-flashcard", "test-note"]);
    expect(registry.get("test-flashcard")?.grade).toBeTypeOf("function");
    expect(registry.get("test-note")?.response).toBeNull();
  });

  it("throws on a duplicate type (programmer error)", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    expect(() => registry.register(testFlashcardType())).toThrow(/test-flashcard/);
  });

  it("throws on a definition that can't work: an exercise without a response, or a grader without one", () => {
    const registry = new ComponentRegistry();
    expect(() => registry.register({ ...testNoteType("bad-exercise"), isExercise: true })).toThrow(/response/);
    const graded = { ...testNoteType("bad-grader"), grade: testFlashcardType().grade } as unknown as MainComponentType<unknown, unknown>;
    expect(() => registry.register(graded)).toThrow(/response/);
    expect(() => registry.register({ ...testNoteType(""), type: "" })).toThrow();
  });

  it("unregisters a type (the video plug-in's deactivate seam) and forgets it", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    registry.unregister("test-flashcard");
    expect(registry.list()).toEqual([]);
    expect(registry.get("test-flashcard")).toBeUndefined();
    expect(() => registry.unregister("test-flashcard")).not.toThrow();
  });

  it("a test-only type registers, validates and grades with no change to other code", async () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    const fields = registry.validateFields("test-flashcard", { front: "What does ws.send do?", back: "Sends a frame" });
    const response = registry.validateResponse("test-flashcard", { knewIt: false });
    expect(fields.ok && response.ok).toBe(true);
    const def = registry.get("test-flashcard");
    const grade = await def?.grade?.({
      fields: { front: "What does ws.send do?", back: "Sends a frame" },
      response: { knewIt: false },
      model: new FakeTutorModel({}),
      signal: new AbortController().signal,
    });
    expect(grade).toEqual({ ok: true, value: { kind: "right-wrong", correct: false, correctAnswer: "Sends a frame", explanation: "Self-graded flashcard." } });
  });
});

describe("ComponentRegistry validation", () => {
  it("validates fields only for registered types", () => {
    const registry = new ComponentRegistry();
    expect(registry.validateFields("multiple-choice", {})).toEqual({ ok: false, error: [{ path: "type", message: "is not a registered component type" }] });
  });

  it("rejects fields that fail the type's schema and names the bad field", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    const result = registry.validateFields("test-flashcard", { front: "", back: "b", extra: 1 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.map((e) => e.path)).toEqual(expect.arrayContaining(["front", "extra"]));
  });

  it("says a display-only type takes no response", () => {
    const registry = new ComponentRegistry();
    registry.register(testNoteType());
    expect(registry.validateResponse("test-note", { anything: true })).toEqual({
      ok: false,
      error: [{ path: "", message: "test-note is display-only and takes no response" }],
    });
  });

  it("rejects a response that fails the type's response schema", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    expect(registry.validateResponse("test-flashcard", { knewIt: "yes" }).ok).toBe(false);
  });
});

describe("ComponentRegistry.showComponentSchema (Q4 A)", () => {
  it("offers every registered type and its fields", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    registry.register(testNoteType());
    const schema = registry.showComponentSchema();
    expect(check(schema, component("test-flashcard", { front: "f", back: "b" })).ok).toBe(true);
    expect(check(schema, component("test-note", { text: "hello" })).ok).toBe(true);
    expect(check(schema, component("test-note", { neither: "type's fields" })).ok).toBe(false);
    expect(check(schema, component("multiple-choice", { text: "hello" })).ok).toBe(false);
  });

  it("is one object with type, concept and fields at the top, because pi sends Claude only those (REG-6)", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    const shape = () => JSON.parse(JSON.stringify(registry.showComponentSchema())) as Record<string, unknown>;
    const object = { type: "object", required: ["type", "concept", "fields"], properties: { type: expect.anything(), concept: expect.anything(), fields: expect.anything() } };
    expect(shape()).toMatchObject(object);
    expect(shape()).not.toHaveProperty("anyOf");
    registry.register(testNoteType());
    expect(shape()).toMatchObject(object);
    expect(shape()).not.toHaveProperty("anyOf");
  });

  it("leaves a type sent with another type's fields to validateFields, which refuses it (REG-2, REG-6)", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    registry.register(testNoteType());
    const mixed = component("test-note", { front: "f", back: "b" });
    expect(check(registry.showComponentSchema(), mixed).ok).toBe(true);
    expect(registry.validateFields("test-note", mixed.fields).ok).toBe(false);
    expect(check(registry.showComponentSchema((type) => type === "test-note"), mixed).ok).toBe(false);
  });

  it("changes when a type is added or removed", () => {
    const registry = new ComponentRegistry();
    registry.register(testNoteType());
    const note = component("test-flashcard", { front: "f", back: "b" });
    expect(check(registry.showComponentSchema(), note).ok).toBe(false);
    registry.register(testFlashcardType());
    expect(check(registry.showComponentSchema(), note).ok).toBe(true);
    registry.unregister("test-flashcard");
    expect(check(registry.showComponentSchema(), note).ok).toBe(false);
  });

  it("accepts nothing while no type is registered", () => {
    expect(check(new ComponentRegistry().showComponentSchema(), component("test-note", { text: "x" })).ok).toBe(false);
  });

  it("requires a concept tag and rejects unknown top-level keys", () => {
    const registry = new ComponentRegistry();
    registry.register(testNoteType());
    const schema = registry.showComponentSchema();
    expect(check(schema, { type: "test-note", fields: { text: "x" } }).ok).toBe(false);
    expect(check(schema, { ...component("test-note", { text: "x" }), html: "<b>x</b>" }).ok).toBe(false);
  });

  it("can leave types out, so the agent never proposes a type only Pi may build (U3, the session summary)", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    registry.register(testNoteType());
    const schema = registry.showComponentSchema((type) => type !== "test-note");
    expect(check(schema, component("test-flashcard", { front: "f", back: "b" })).ok).toBe(true);
    expect(check(schema, component("test-note", { text: "hello" })).ok).toBe(false);
    expect(check(registry.showComponentSchema((type) => type === "test-note"), component("test-note", { text: "hello" })).ok).toBe(true);
  });

  it("is plain JSON Schema the model provider can be given", () => {
    const registry = new ComponentRegistry();
    registry.register(testFlashcardType());
    expect(() => JSON.stringify(registry.showComponentSchema())).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
// Properties: random sets of registered types (C3 property target).
// ---------------------------------------------------------------------------------------------

const typeName = fc.constantFrom("alpha", "beta", "gamma", "delta", "epsilon");
const fieldKinds = fc.constantFrom("string", "integer", "boolean");
const schemaFor = (kind: string) => (kind === "string" ? Type.String() : kind === "integer" ? Type.Integer() : Type.Boolean());
const valueFor = (kind: string): fc.Arbitrary<unknown> => (kind === "string" ? fc.string() : kind === "integer" ? fc.integer() : fc.boolean());

/** A random registry: each type has one field `v` of a random kind. */
const registryArb = fc.uniqueArray(fc.tuple(typeName, fieldKinds), { selector: ([name]) => name, maxLength: 5 });

function build(defs: [string, string][]): ComponentRegistry {
  const registry = new ComponentRegistry();
  for (const [name, kind] of defs) {
    registry.register({ type: name, fields: Type.Object({ v: schemaFor(kind) }, { additionalProperties: false }), response: null, isExercise: false, refersToCode: false });
  }
  return registry;
}

describe("ComponentRegistry properties", () => {
  it("a component passes the union exactly when its type is registered and its fields pass that type's schema", () => {
    fc.assert(
      fc.property(registryArb, typeName, fc.oneof(fieldKinds.chain(valueFor), fc.anything()), (defs, type, v) => {
        const registry = build(defs);
        const viaTool = check(registry.showComponentSchema(), component(type, { v })).ok;
        const viaItsType = check(registry.showComponentSchema((t) => t === type), component(type, { v })).ok;
        const registered = registry.list().includes(type);
        expect(viaTool).toBe(registered && registry.list().some((t) => registry.validateFields(t, { v }).ok));
        expect(viaItsType).toBe(registered && registry.validateFields(type, { v }).ok);
      }),
    );
  });

  it("list() is exactly the registered types, in registration order, after any add/remove sequence", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.boolean(), typeName), { maxLength: 20 }), (ops) => {
        const registry = new ComponentRegistry();
        const expected: string[] = [];
        for (const [add, name] of ops) {
          if (add && !expected.includes(name)) {
            registry.register({ ...testNoteType(name) });
            expected.push(name);
          } else if (!add) {
            registry.unregister(name);
            const i = expected.indexOf(name);
            if (i >= 0) expected.splice(i, 1);
          }
        }
        expect(registry.list()).toEqual(expected);
      }),
    );
  });

  it("valid fields round-trip: JSON encode then validate gives back the same value", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), fc.string({ minLength: 1 }), (front, back) => {
        const registry = new ComponentRegistry();
        registry.register(testFlashcardType());
        const fields = { front, back };
        const result = registry.validateFields("test-flashcard", JSON.parse(JSON.stringify(fields)));
        expect(result).toEqual({ ok: true, value: fields });
        expect(Value.Check(testFlashcardType().fields, fields)).toBe(true);
      }),
    );
  });

  it("validation never throws, whatever it is given", () => {
    fc.assert(
      fc.property(registryArb, fc.string(), fc.anything(), (defs, type, value) => {
        const registry = build(defs);
        expect(typeof registry.validateFields(type, value).ok).toBe("boolean");
        expect(typeof registry.validateResponse(type, value).ok).toBe("boolean");
        expect(typeof check(registry.showComponentSchema(), value).ok).toBe("boolean");
      }),
    );
  });
});
