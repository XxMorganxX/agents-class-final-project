import fc from "fast-check";
import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";
import { CORE_TYPE_ARBITRARIES, arbTableShaped } from "../../test/support/component-arbitraries";
import { arbConceptId, arbJson } from "../../test/support/arbitraries";
import { check } from "../shared/schemas";
import { CORE_COMPONENT_TYPE_NAMES, coreComponentTypes, registerCoreComponentTypes } from "./core-types";
import { ComponentRegistry } from "./registry/component-registry";

const TYPES = [
  "explanation",
  "multiple-choice",
  "written-response",
  "quick-time",
  "system-design-graph",
  "data-graphic",
  "prediction",
  "session-summary",
];

function filledRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  registerCoreComponentTypes(registry);
  return registry;
}

/** The keys every value of a fields schema must have (for a union: the keys all its variants require). */
function requiredKeys(schema: unknown): string[] {
  const s = schema as { required?: string[]; anyOf?: unknown[] };
  if (Array.isArray(s.required)) return s.required;
  if (Array.isArray(s.anyOf)) {
    const [first, ...rest] = s.anyOf.map(requiredKeys);
    return (first ?? []).filter((key) => rest.every((keys) => keys.includes(key)));
  }
  return [];
}

/** Ways to break a valid fields object: drop a required key, add an unknown key, or replace it with a non-object. */
function breakFields(fields: unknown, how: number, key: string, required: readonly string[]): unknown {
  if (fields === null || typeof fields !== "object") return 42;
  const copy: Record<string, unknown> = { ...(fields as Record<string, unknown>) };
  switch (how) {
    case 0:
      copy["notAField"] = key;
      return copy;
    case 1: {
      // Only the missing key makes it invalid: nothing unknown is added.
      const dropped = required[key.length % required.length];
      if (dropped === undefined) throw new Error("a core type with no required field");
      delete copy[dropped];
      return copy;
    }
    default:
      return [copy];
  }
}

describe("the eight core component types (U4, FR-2.7)", () => {
  it("registers exactly the eight core types, in the FR-2.7 order", () => {
    expect(CORE_COMPONENT_TYPE_NAMES).toEqual(TYPES);
    expect(coreComponentTypes().map((t) => t.type)).toEqual(TYPES);
    expect(filledRegistry().list()).toEqual(TYPES);
  });

  it("marks the answered types as exercises with a response schema, and the rest as display-only", () => {
    const registry = filledRegistry();
    const exercises = TYPES.filter((type) => registry.get(type)?.isExercise);
    expect(exercises).toEqual(["multiple-choice", "written-response", "quick-time", "prediction"]);
    for (const type of TYPES) {
      const def = registry.get(type);
      expect(def?.response === null, type).toBe(!def?.isExercise);
    }
  });

  it("gives a grader to the types graded on response (prediction is judged when its actual result arrives)", () => {
    const registry = filledRegistry();
    expect(TYPES.filter((type) => registry.get(type)?.grade !== undefined)).toEqual(["multiple-choice", "written-response", "quick-time"]);
  });

  it("asks C10 for a code snapshot only for the types that point at code", () => {
    const registry = filledRegistry();
    expect(TYPES.filter((type) => registry.get(type)?.refersToCode)).toEqual([
      "explanation",
      "multiple-choice",
      "written-response",
      "quick-time",
      "prediction",
    ]);
  });

  it("gives every exercise an answer key, so receipts and 'already asked' work (US-22, US-24)", () => {
    const registry = filledRegistry();
    for (const type of TYPES) {
      const def = registry.get(type);
      if (def?.isExercise) expect(def.answerKey, type).toBeTypeOf("function");
    }
  });
});

describe.each(TYPES)("%s fields and response (property tests)", (type) => {
  const arbitraries = CORE_TYPE_ARBITRARIES[type];
  if (arbitraries === undefined) throw new Error(`no arbitraries for ${type}`);
  const registry = filledRegistry();
  const def = registry.get(type);
  if (def === undefined) throw new Error(`${type} isn't registered`);

  it("accepts every valid fields value", () => {
    fc.assert(fc.property(arbitraries.fields, (fields) => registry.validateFields(type, fields).ok));
  });

  it("round-trips fields through JSON and the TypeBox codec unchanged", () => {
    fc.assert(
      fc.property(arbitraries.fields, (fields) => {
        const viaJson = check(def.fields, JSON.parse(JSON.stringify(fields)));
        expect(viaJson.ok && viaJson.value).toEqual(fields);
        expect(Value.Decode(def.fields, JSON.parse(JSON.stringify(Value.Encode(def.fields, fields))))).toEqual(fields);
      }),
    );
  });

  it("rejects fields with an unknown key, a missing required key or the wrong shape", () => {
    const required = requiredKeys(def.fields);
    expect(required.length, type).toBeGreaterThan(0);
    fc.assert(
      fc.property(arbitraries.fields, fc.integer({ min: 0, max: 2 }), fc.string({ maxLength: 8 }), (fields, how, key) => {
        expect(registry.validateFields(type, breakFields(fields, how, key, required)).ok).toBe(false);
      }),
    );
  });

  it("never throws while validating any value", () => {
    fc.assert(
      fc.property(arbJson, (value) => {
        registry.validateFields(type, value);
        registry.validateResponse(type, value);
      }),
    );
  });

  if (arbitraries.response !== undefined) {
    const response = arbitraries.response;
    it("accepts and round-trips every valid response", () => {
      fc.assert(
        fc.property(response, (value) => {
          const checked = registry.validateResponse(type, JSON.parse(JSON.stringify(value)));
          expect(checked.ok && checked.value).toEqual(value);
        }),
      );
    });

    it("rejects a response with an unknown key", () => {
      fc.assert(
        fc.property(response, (value) => !registry.validateResponse(type, { ...(value as object), extra: true }).ok),
      );
    });
  } else {
    it("takes no response (display-only)", () => {
      expect(def.response).toBeNull();
      expect(registry.validateResponse(type, {}).ok).toBe(false);
    });
  }
});

describe("data-graphic tables (DAT-2)", () => {
  it("accepts a table exactly when no row has more cells than there are columns (property)", () => {
    fc.assert(
      fc.property(arbTableShaped, (table) => {
        expect(filledRegistry().validateFields("data-graphic", table).ok).toBe(table.rows.every((row) => row.length <= table.columns.length));
      }),
    );
  });

  it("says what is wrong, so the model can fix the card", () => {
    const checked = filledRegistry().validateFields("data-graphic", { kind: "table", title: "t", columns: ["a", "b"], rows: [["1", "2", "3"]] });
    expect(!checked.ok && checked.error.map((e) => e.message).join("; ")).toMatch(/more cells than there are columns/);
  });
});

describe("show_component schema over the core types (US-12, US-13)", () => {
  const registry = filledRegistry();
  const tool = registry.showComponentSchema();

  it("accepts every valid component, and with one type offered, exactly that type's fields (REG-6)", () => {
    const arbPair = fc.constantFrom(...TYPES).chain((fieldsType) =>
      fc.tuple(fc.constant(fieldsType), CORE_TYPE_ARBITRARIES[fieldsType]!.fields, fc.constantFrom(...TYPES), arbConceptId),
    );
    fc.assert(
      fc.property(arbPair, ([fieldsType, fields, claimedType, concept]) => {
        const component = { type: claimedType, concept, fields };
        expect(check(tool, component).ok).toBe(true);
        const ofItsType = check(registry.showComponentSchema((type) => type === claimedType), component).ok;
        expect(ofItsType).toBe(registry.validateFields(claimedType, fields).ok);
        if (claimedType === fieldsType) expect(ofItsType).toBe(true);
      }),
    );
  });

  it("rejects a type that isn't one of the eight", () => {
    expect(check(tool, { type: "video", concept: "broadcast", fields: {} }).ok).toBe(false);
  });
});
