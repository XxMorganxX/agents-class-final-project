/**
 * Pulls the JSON object out of a model's or the Builder's text reply. Models often wrap JSON in a
 * fenced code block or a sentence, and quote code (with its own braces) before it. So this tries the
 * whole text, then every fenced block and every balanced object, last first, and takes the first one
 * the schema accepts (PIP-6). When none fits it returns the last object found, so the caller's
 * own `check()` can say what is wrong with it. Pure, never throws.
 */
import type { TSchema } from "typebox";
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

/** Every JSON object in the text, in order. An object inside another one isn't listed on its own. */
function objectsIn(text: string): unknown[] {
  const found: unknown[] = [];
  for (let start = text.indexOf("{"); start !== -1; ) {
    const end = objectEnd(text, start);
    const value = end === -1 ? undefined : parseObject(text.slice(start, end));
    if (value !== undefined) found.push(value);
    start = text.indexOf("{", value === undefined ? start + 1 : end);
  }
  return found;
}

export function parseJsonReply(text: string, schema?: TSchema): Result<unknown, string> {
  if (typeof text !== "string") return err("reply is not text");
  const trimmed = text.trim();
  const whole = parseObject(trimmed);
  const searched = trimmed.slice(-CONFIG.jsonReply.maxSearchedChars);
  const fenced = [...searched.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].flatMap((match) => parseObject((match[1] ?? "").trim()) ?? []);
  const candidates = [...(whole === undefined ? [] : [whole]), ...fenced.reverse(), ...objectsIn(searched).reverse()];
  const fits = schema === undefined ? candidates[0] : candidates.find((value) => check(schema, value).ok);
  const chosen = fits ?? candidates[0];
  return chosen === undefined ? err("reply holds no JSON object") : ok(chosen);
}
