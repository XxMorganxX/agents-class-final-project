/**
 * Linear-time matching for the patterns the model sends to grep and find (C13, NFR-3.2).
 *
 * A JavaScript RegExp backtracks, so a pattern such as `(a+)+$` (grep) or `*a*a*a*a*a*b` (a find
 * glob) can take minutes on one short line or file name. Repo tools run in Pi's main process, so
 * that would freeze the whole app, hook server included, and no timeout can stop a running RegExp.
 * Patterns come from the model, and the model reads the student's repo, so a file could even ask
 * for one (U3 verification).
 *
 * V8 ships a non-backtracking engine for the `l` flag behind `--enable-experimental-regexp-engine`.
 * It is turned on once, here, at first use (Node 24 and Electron 45's Node both have it; seen in
 * the U3 verification). It refuses what it can't run in linear time (back-references, lookaround)
 * with a SyntaxError, which the tools report as a bad pattern. It has no `i` flag, so ignoring case
 * lower-cases both the pattern's own letters (never an escape) and the text.
 *
 * If the engine is missing, patterns are matched as plain text (grep) or refused (find): slower to
 * be useful, never a freeze.
 */
import { setFlagsFromString } from "node:v8";

let available: boolean | undefined;

/** Whether V8's linear engine can be used. Sets the V8 flag the first time. */
export function linearEngineAvailable(): boolean {
  if (available === undefined) {
    try {
      setFlagsFromString("--enable-experimental-regexp-engine");
      available = new RegExp("a", "l").test("a");
    } catch {
      available = false;
    }
  }
  return available;
}

/** Pure: the pattern with its own letters lower-cased; an escape (`\W`, `\S`, `\B`, `\D`) keeps its meaning. */
export function lowerCasePattern(source: string): string {
  let out = "";
  for (let i = 0; i < source.length; i++) {
    const char = source[i] ?? "";
    if (char === "\\") {
      out += char + (source[i + 1] ?? "");
      i += 1;
    } else {
      out += char.toLowerCase();
    }
  }
  return out;
}

export type TextMatcher = (text: string) => boolean;

/**
 * A matcher that runs in linear time, or undefined when the pattern isn't valid or needs
 * backtracking. Never throws.
 */
export function linearMatcher(source: string, options: { readonly ignoreCase?: boolean } = {}): TextMatcher | undefined {
  if (!linearEngineAvailable()) return undefined;
  const ignoreCase = options.ignoreCase === true;
  let pattern: RegExp;
  try {
    pattern = new RegExp(ignoreCase ? lowerCasePattern(source) : source, "l");
  } catch {
    return undefined;
  }
  return ignoreCase ? (text) => pattern.test(text.toLowerCase()) : (text) => pattern.test(text);
}

/** Plain-text matching, for `literal: true` and when the linear engine is missing. */
export function literalMatcher(needle: string, options: { readonly ignoreCase?: boolean } = {}): TextMatcher {
  if (options.ignoreCase !== true) return (text) => text.includes(needle);
  const lower = needle.toLowerCase();
  return (text) => text.toLowerCase().includes(lower);
}
