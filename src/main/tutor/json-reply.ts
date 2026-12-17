/**
 * Pulls the JSON object out of a model's or the Builder's text reply. Models often wrap JSON in a
 * fenced code block or a sentence, and quote code (with its own braces) before it. So this finds
 * every JSON object in the text, in order, and takes the last one the schema accepts (PIP-6). When
 * none fits it returns the last object found, so the caller's own `check()` can say what is wrong
 * with it. Pure, never throws.
 */
import type { Static, TSchema } from "typebox";
import { CONFIG } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { check } from "../../shared/schemas";

function parseObject(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The end of the object that opens at `start` (after its closing brace), or -1. Braces inside strings don't count. */
function objectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === "\\") i += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}" && --depth === 0) return i + 1;
  }
  return -1;
}

/** A JSON object starts with a key or is empty; most braces in code don't. */
const OBJECT_START = /\{(?=\s*["}])/g;

/** Every JSON object in the text, in order. An object inside another one isn't listed on its own. */
function objectsIn(text: string): unknown[] {
  const found: unknown[] = [];
  let next = 0;
  for (const { index } of text.matchAll(OBJECT_START)) {
    if (index < next) continue;
    const end = objectEnd(text, index);
    const value = end === -1 ? undefined : parseObject(text.slice(index, end));
    if (value === undefined) continue;
    found.push(value);
    next = end;
  }
  return found;
}

function candidates(text: string): unknown[] {
  const trimmed = text.trim();
  const whole = parseObject(trimmed);
  return whole === undefined ? objectsIn(trimmed.slice(-CONFIG.jsonReply.maxSearchedChars)) : [whole];
}

/** Every object in the reply that fits the schema, in order. */
export function fittingReplies<S extends TSchema>(text: string, schema: S): Static<S>[] {
  return candidates(text).flatMap((value) => {
    const checked = check(schema, value);
    return checked.ok ? [checked.value] : [];
  });
}

export function parseJsonReply(text: string, schema?: TSchema): Result<unknown, string> {
  if (typeof text !== "string") return err("reply is not text");
  const found = candidates(text);
  const chosen = found.findLast((value) => schema === undefined || check(schema, value).ok) ?? found.at(-1);
  return chosen === undefined ? err("reply holds no JSON object") : ok(chosen);
}
