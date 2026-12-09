/**
 * AC-4 harness helpers (U3 live check, CQ3): "teammates hand-review 20 exercises generated from
 * recorded hook fixtures; at least 90% have a correct answer key for the actual code".
 *
 * These helpers are pure and are unit-tested without a key (test/support/ac4-harness.test.ts). The
 * live run that uses them is test/live/ac4-review.live.test.ts, which costs money and is run only by
 * `npm run test:live`.
 */
import { posix } from "node:path";
import type { ComponentRegistry } from "../../src/components/registry/component-registry";
import type { CardRecord } from "../../src/main/session/card-pipeline";
import type { HookPayload } from "../../src/shared/schemas";
import { FIXTURE_REPO_ROOT } from "../fixtures/hooks";

/** The recorded repo as Claude Code left it: Write contents, then Edit replacements, in order. */
export function materializeRecordedRepo(payloads: readonly HookPayload[], repoRoot: string = FIXTURE_REPO_ROOT): Record<string, string> {
  const files: Record<string, string> = {};
  for (const payload of payloads) {
    if (payload.hook_event_name !== "PostToolUse") continue;
    const input = (payload as { tool_input?: Record<string, unknown> }).tool_input ?? {};
    const path = typeof input.file_path === "string" ? input.file_path : undefined;
    if (path === undefined || !path.startsWith(`${repoRoot}/`)) continue;
    const relative = posix.relative(repoRoot, path);
    if (payload.tool_name === "Write" && typeof input.content === "string") {
      files[relative] = input.content;
    } else if (payload.tool_name === "Edit" && typeof input.old_string === "string" && typeof input.new_string === "string") {
      const before = files[relative] ?? "";
      files[relative] = input.replace_all === true ? before.split(input.old_string).join(input.new_string) : before.replace(input.old_string, input.new_string);
    }
  }
  return files;
}

export interface KeyedExercise {
  readonly cardId: string;
  readonly type: string;
  readonly concept: string;
  readonly question: string;
  readonly key: string;
  readonly filePath: string;
  readonly snippet: string;
  readonly builderChecked: boolean;
}

/** An exercise with an answer key worth reviewing (predictions have none until the result is in). */
export function keyedExercise(card: CardRecord, registry: ComponentRegistry): KeyedExercise | undefined {
  const def = registry.get(card.type);
  if (def === undefined || !def.isExercise || def.answerKey === undefined) return undefined;
  const key = def.answerKey(card.fields);
  if (key.key.trim() === "") return undefined;
  return {
    cardId: card.cardId,
    type: card.type,
    concept: card.concept,
    question: key.question,
    key: key.key,
    filePath: card.snapshot?.filePath ?? "",
    snippet: card.snapshot?.snippet ?? "",
    builderChecked: card.builderChecked,
  };
}

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, "<br>");

/** A Markdown sheet for teammates: one row per exercise, with blank "Key correct?" and "Note" columns. */
export function reviewSheet(exercises: readonly KeyedExercise[], meta: { generatedAt: string; runs: number; usd: number }): string {
  const header = [
    "# AC-4 answer-key review",
    "",
    `Generated ${meta.generatedAt} from recorded hook fixtures: ${exercises.length} exercises in ${meta.runs} agent runs, $${meta.usd.toFixed(4)} of Haiku.`,
    "For each row, read the code and mark Key correct? with y or n. AC-4 passes at 90% or more.",
    "",
    "| # | Type | Concept | Question | Key | Code | Builder-checked | Key correct? | Note |",
    "|---|---|---|---|---|---|---|---|---|",
  ];
  const rows = exercises.map(
    (e, i) =>
      `| ${i + 1} | ${e.type} | ${e.concept} | ${cell(e.question)} | ${cell(e.key)} | ${cell(`${e.filePath}\n${e.snippet}`)} | ${e.builderChecked ? "yes" : "no"} |  |  |`,
  );
  return [...header, ...rows, ""].join("\n");
}

/** The score of a filled-in sheet's "Key correct?" column ("y" counts as correct). */
export function ac4Score(verdicts: readonly string[]): { correct: number; total: number; ratio: number; passes: boolean } {
  const total = verdicts.length;
  const correct = verdicts.filter((v) => v.trim().toLowerCase() === "y").length;
  const ratio = total === 0 ? 0 : correct / total;
  return { correct, total, ratio, passes: total > 0 && ratio >= 0.9 };
}
