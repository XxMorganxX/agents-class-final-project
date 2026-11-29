/**
 * Pulls the JSON object out of a model's or the Builder's text reply. Models often wrap JSON in a
 * fenced code block or a sentence, so this tries, in order: the whole text, the first fenced block,
 * then the span from the first `{` to the last `}`. The caller checks the value against a TypeBox
 * schema with `check()` (never Decode or Parse, which drop some keys; U1a finding). Pure, never throws.
 */
import { err, ok, type Result } from "../../shared/result";

function parseObject(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export function parseJsonReply(text: string): Result<unknown, string> {
  if (typeof text !== "string") return err("reply is not text");
  const trimmed = text.trim();
  const candidates: string[] = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1] !== undefined) candidates.push(fenced[1].trim());
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1));
  for (const candidate of candidates) {
    const value = parseObject(candidate);
    if (value !== undefined) return ok(value);
  }
  return err("reply holds no JSON object");
}
