/**
 * C8 Builder Events, transcript part: the end-of-turn message and the test runs of the latest turn,
 * read from the transcript Claude Code already wrote (FR-1.5, US-21). Pi runs nothing.
 *
 * Format (recorded from Claude Code 2.1.332, see test/fixtures/hooks/README.md): JSONL; only `user`
 * and `assistant` lines that aren't sidechains are conversation. A turn starts at the last `user` line
 * whose content is the student's prompt (a string, or text parts, not tool results). Bash calls are
 * `tool_use` parts; their `tool_result` comes back in a later `user` line with `is_error: true` and
 * text starting `Exit code N` when the command failed. An error without an exit code means the
 * command never ran (refused, interrupted), so it isn't a test run.
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import type { TestRun } from "../../shared/schemas";
import type { FileSystem } from "../ports";

export interface TurnDetails {
  readonly endMessage: string;
  readonly testRuns: TestRun[];
}

const TRANSCRIPT_EXTENSION = ".jsonl";
const EXIT_CODE = /^Exit code (\d+)\r?\n?/;

/**
 * Not pure: reads only `transcriptPath`, through the injected FileSystem. Never throws; a missing,
 * unreadable, oversized or non-`.jsonl` file gives an empty result.
 */
export async function readTurnDetails(transcriptPath: string, fs: FileSystem, config: Readonly<PiConfig> = CONFIG): Promise<TurnDetails> {
  if (!transcriptPath.endsWith(TRANSCRIPT_EXTENSION)) return empty();
  try {
    const stat = await fs.stat(transcriptPath);
    if (stat === undefined || stat.kind !== "file" || stat.size > config.builderEvents.maxTranscriptBytes) return empty();
    return parseTurnDetails(await fs.readText(transcriptPath), config);
  } catch {
    return empty();
  }
}

/** Pure: the latest turn's details from transcript text. Lines that aren't JSON are skipped. */
export function parseTurnDetails(text: string, config: Readonly<PiConfig> = CONFIG): TurnDetails {
  const entries = conversation(text);
  let start = 0;
  entries.forEach((entry, index) => {
    if (entry.role === "user" && isPrompt(entry.content)) start = index + 1;
  });
  const turn = entries.slice(start);

  let endMessage = "";
  const calls: { id: string; command: string }[] = [];
  const results = new Map<string, { text: string; isError: boolean }>();
  for (const entry of turn) {
    if (!Array.isArray(entry.content)) continue;
    if (entry.role === "assistant") {
      const texts = entry.content.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => String(part.text));
      if (texts.length > 0) endMessage = texts.join("\n").trim();
      for (const part of entry.content) {
        const input = part.input;
        if (part.type === "tool_use" && part.name === "Bash" && typeof part.id === "string" && isRecord(input) && typeof input.command === "string") {
          if (!calls.some((call) => call.id === part.id)) calls.push({ id: part.id, command: input.command });
        }
      }
    } else {
      for (const part of entry.content) {
        if (part.type === "tool_result" && typeof part.tool_use_id === "string") {
          results.set(part.tool_use_id, { text: resultText(part.content), isError: part.is_error === true });
        }
      }
    }
  }

  const testRuns: TestRun[] = [];
  for (const call of calls) {
    if (!isTestCommand(call.command, config)) continue;
    const result = results.get(call.id);
    if (result === undefined) continue;
    // Only a failed result carries an exit code; a passing run's output may itself start "Exit code".
    const exit = result.isError ? EXIT_CODE.exec(result.text) : null;
    if (result.isError && exit === null) continue;
    const exitCode = exit === null ? 0 : Number(exit[1]);
    if (!Number.isSafeInteger(exitCode)) continue;
    const output = exit === null ? result.text : result.text.slice(exit[0].length);
    testRuns.push({ command: call.command, exitCode, output: tail(output, config.builderEvents.maxTestOutputChars) });
  }

  return {
    endMessage: endMessage.slice(0, config.builderEvents.maxEndMessageChars),
    testRuns: testRuns.slice(-config.builderEvents.maxTestRunsPerTurn),
  };
}

/** Text that only mentions a command: a file written with `<<EOF`, then anything in quotes. */
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?(?:\n\s*\2\s*(?=\n|$)|$)/g;
const SHELL_C = /\b(?:ba|z|da)?sh\s+-l?c\s+(['"])([\s\S]*?)\1/g;
const QUOTED = /'[^']*'|"(?:[^"\\]|\\[\s\S])*"/g;
const ASSIGNMENTS = /^(?:\w+=\S*\s+)+/;

/**
 * EVT-9: a Bash command counts as a test run when one of its parts (between `&&`, `;`, `|` and line
 * ends) matches `testCommandPatterns` and isn't an install, a search, a commit or the like.
 */
export function isTestCommand(command: string, config: Readonly<PiConfig> = CONFIG): boolean {
  const { testCommandPatterns, notTestCommandPatterns } = config.builderEvents;
  const matches = (patterns: readonly string[], part: string) => patterns.some((source) => new RegExp(source).test(part));
  return command
    .replace(HEREDOC, "\n")
    .replace(SHELL_C, "; $2 ;")
    .replace(QUOTED, "''")
    .split(/[;&|\n()]+/)
    .map((part) => part.trim().replace(ASSIGNMENTS, ""))
    .some((part) => !part.startsWith("#") && matches(testCommandPatterns, part) && !matches(notTestCommandPatterns, part));
}

interface Part {
  readonly type?: unknown;
  readonly text?: unknown;
  readonly id?: unknown;
  readonly name?: unknown;
  readonly input?: unknown;
  readonly tool_use_id?: unknown;
  readonly content?: unknown;
  readonly is_error?: unknown;
}

interface Entry {
  readonly role: "user" | "assistant";
  readonly content: string | Part[];
}

function conversation(text: string): Entry[] {
  const entries: Entry[] = [];
  for (const raw of text.split("\n")) {
    if (raw.trim() === "") continue;
    let line: unknown;
    try {
      line = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!isRecord(line) || (line.type !== "user" && line.type !== "assistant") || line.isSidechain === true || line.isMeta === true) continue;
    const message = line.message;
    if (!isRecord(message)) continue;
    const content = message.content;
    if (typeof content === "string") entries.push({ role: line.type, content });
    else if (Array.isArray(content)) entries.push({ role: line.type, content: content.filter(isRecord) as Part[] });
  }
  return entries;
}

/** The student's prompt: a string, or text parts with no tool results among them. */
function isPrompt(content: string | Part[]): boolean {
  if (typeof content === "string") return true;
  return content.some((part) => part.type === "text") && !content.some((part) => part.type === "tool_result");
}

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((part): part is { text: string } => isRecord(part) && part.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n");
  }
  return "";
}

function tail(text: string, max: number): string {
  return text.length > max ? text.slice(text.length - max) : text;
}

function empty(): TurnDetails {
  return { endMessage: "", testRuns: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
