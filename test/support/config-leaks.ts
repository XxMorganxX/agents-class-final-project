/**
 * Finds prompts and tunable values written outside src/shared/config.ts (US-33, NFR-7.2).
 *
 * - Numbers: every numeric literal in code (not comments or strings) whose value is one of the
 *   config's tunables. Integers 0 to 3 are too common in ordinary code to guard. A line can opt out
 *   with a `config-ok: <reason>` comment on it or on the line above, for a number that only happens
 *   to equal a tunable.
 * - Prompts: any string or template literal that contains a sentence or line of a config prompt.
 */
import ts from "typescript";
import type { PiConfig } from "../../src/shared/config";

export interface SourceFile {
  readonly path: string;
  readonly text: string;
}

export interface ConfigLeak {
  readonly path: string;
  readonly line: number;
  readonly kind: "number" | "prompt";
  /** The number as a decimal, or the prompt's name. */
  readonly value: string;
}

const CONFIG_MODULE = "src/shared/config.ts";
const UNGUARDED_SMALL_INTEGERS = new Set([0, 1, 2, 3]);
const MIN_PROMPT_FRAGMENT = 30;
const ALLOW = /config-ok:\s*\S/;

/** Sections whose values are content, not tunables. */
const NOT_TUNABLES = new Set(["concepts", "prompts", "promptPlaceholders"]);

export function guardedNumbers(config: Readonly<PiConfig>): Set<number> {
  const found = new Set<number>();
  const walk = (value: unknown): void => {
    if (typeof value === "number" && !UNGUARDED_SMALL_INTEGERS.has(value)) found.add(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value !== null && typeof value === "object") Object.values(value).forEach(walk);
  };
  for (const [section, value] of Object.entries(config)) if (!NOT_TUNABLES.has(section)) walk(value);
  return found;
}

/**
 * Small-integer tunables (1 to 3: exercise limit per turn, retries, follow-ups, retests, video cap)
 * can't be guarded everywhere, so each maps to the stems of its key's words. A small literal is a
 * leak when it is compared with, or assigned to, a name that contains one of those stems:
 * `exercisesThisTurn >= 2` is a leak, `parts.length > 1` is not.
 */
export function smallTunableStems(config: Readonly<PiConfig>): Map<number, Set<string>> {
  const stems = new Map<number, Set<string>>();
  const walk = (value: unknown, key: string): void => {
    if (typeof value === "number" && value !== 0 && UNGUARDED_SMALL_INTEGERS.has(value)) {
      const words = key.split(/(?=[A-Z])/).map((word) => word.toLowerCase());
      const set = stems.get(value) ?? new Set<string>();
      for (const word of words) {
        const stem = word.endsWith("ies") ? word.slice(0, -3) : word.endsWith("s") ? word.slice(0, -1) : word;
        if (stem.length >= 4) set.add(stem);
      }
      stems.set(value, set);
    } else if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const [childKey, child] of Object.entries(value)) walk(child, childKey);
    }
  };
  for (const [section, value] of Object.entries(config)) if (!NOT_TUNABLES.has(section)) walk(value, section);
  return stems;
}

const RELATIONAL = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
]);

/** The expression or name a small literal is compared with or assigned to, if any. */
function counterpartOf(literal: ts.Node, source: ts.SourceFile): string | undefined {
  const parent = literal.parent;
  if (ts.isBinaryExpression(parent) && RELATIONAL.has(parent.operatorToken.kind)) {
    return (parent.left === literal ? parent.right : parent.left).getText(source);
  }
  if (ts.isVariableDeclaration(parent) && parent.initializer === literal) return parent.name.getText(source);
  return undefined;
}

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

function promptFragments(config: Readonly<PiConfig>): { name: string; fragment: string }[] {
  return Object.entries(config.prompts).flatMap(([name, template]) =>
    template
      .split(/\{\{[A-Za-z0-9]+\}\}|\n|(?<=[.:!?])\s+/)
      .map(normalize)
      .filter((fragment) => fragment.length >= MIN_PROMPT_FRAGMENT)
      .map((fragment) => ({ name, fragment })),
  );
}

export function findConfigLeaks(files: readonly SourceFile[], config: Readonly<PiConfig>): ConfigLeak[] {
  const numbers = guardedNumbers(config);
  const smallStems = smallTunableStems(config);
  const fragments = promptFragments(config);
  const leaks: ConfigLeak[] = [];

  for (const file of files) {
    if (file.path.replace(/\\/g, "/") === CONFIG_MODULE) continue;
    const kind = file.path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const source = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, kind);
    const lines = file.text.split("\n");
    const lineOf = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const allowed = (line: number) => ALLOW.test(lines[line - 1] ?? "") || ALLOW.test(lines[line - 2] ?? "");

    const visit = (node: ts.Node): void => {
      if (ts.isNumericLiteral(node)) {
        const value = Number(node.text.replace(/_/g, ""));
        const line = lineOf(node);
        const counterpart = smallStems.has(value) ? counterpartOf(node, source)?.toLowerCase() : undefined;
        const namedSmallLimit = counterpart !== undefined && [...(smallStems.get(value) ?? [])].some((stem) => counterpart.includes(stem));
        if ((numbers.has(value) || namedSmallLimit) && !allowed(line)) leaks.push({ path: file.path, line, kind: "number", value: String(value) });
      } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
        const text = normalize(
          ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(" ") : node.text,
        );
        const hit = fragments.find(({ fragment }) => text.includes(fragment));
        if (hit) leaks.push({ path: file.path, line: lineOf(node), kind: "prompt", value: hit.name });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return leaks;
}
