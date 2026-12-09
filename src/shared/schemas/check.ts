import type { Static, TSchema } from "typebox";
import { Value } from "typebox/value";
import { err, ok, type Result } from "../result";

/** One schema problem. `path` is dotted (`caps.haikuUsd`, `options.2`); empty means the whole value. */
export interface SchemaError {
  readonly path: string;
  readonly message: string;
}

/**
 * Checks a boundary value (HTTP body, IPC message, model output, file) against a TypeBox schema.
 * Returns a Result instead of throwing (C2). Uses TypeBox's dynamic checker, which falls back from
 * code generation by itself when the window's CSP forbids eval.
 */
export function check<S extends TSchema>(schema: S, value: unknown): Result<Static<S>, SchemaError[]> {
  try {
    if (Value.Check(schema, value)) return ok(value as Static<S>);
    const errors = Value.Errors(schema, value).flatMap(toSchemaErrors);
    return err(errors.length > 0 ? dedupe(errors) : [{ path: "", message: "does not match the schema" }]);
  } catch (cause) {
    // Values TypeBox can't walk (for example a revoked Proxy) count as invalid, never as a crash.
    return err([{ path: "", message: `could not be checked: ${cause instanceof Error ? cause.message : String(cause)}` }]);
  }
}

interface RawError {
  readonly keyword: string;
  readonly instancePath: string;
  readonly params: unknown;
  readonly message: string;
}

/** Reports a missing or unknown property at the property's own path, so the message names it. */
function toSchemaErrors(error: RawError): SchemaError[] {
  const at = pointerToPath(error.instancePath);
  const join = (key: string) => (at === "" ? key : `${at}.${key}`);
  const params = (error.params ?? {}) as { requiredProperties?: unknown; additionalProperties?: unknown };
  if (error.keyword === "required" && Array.isArray(params.requiredProperties)) {
    return params.requiredProperties.map((key) => ({ path: join(String(key)), message: "is required" }));
  }
  // TypeBox reports each unknown key on its own (keyword "boolean"), plus one summary; keep only the former.
  if (error.keyword === "additionalProperties") return [];
  if (error.keyword === "boolean") return [{ path: at, message: "is not an allowed property" }];
  return [{ path: at, message: error.message }];
}

export function pointerToPath(pointer: string): string {
  if (pointer === "" || pointer === "/") return "";
  return pointer
    .replace(/^\//, "")
    .split("/")
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"))
    .join(".");
}

function dedupe(errors: SchemaError[]): SchemaError[] {
  const seen = new Set<string>();
  return errors.filter((error) => {
    const key = `${error.path}\u0000${error.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
