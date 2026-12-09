/**
 * C8 Builder Events, the pure part: turns a Claude Code hook payload into a typed Builder event, and
 * merges pending events into one builder-activity trigger (Q8 A, analysis 7). No I/O, no clock.
 *
 * - PostToolUse for Edit, Write or MultiEdit -> file-changed (MultiEdit counts as Edit, FD rule 9).
 * - Stop -> turn-ended. The end message comes from `last_assistant_message` (Claude Code 2.1.x);
 *   test runs come from the transcript, which `readTurnDetails` reads and the intake adds.
 * - UserPromptSubmit -> prompt-sent.
 * - cwd (or the changed file) outside the repo -> ignored "outside-repo" (FR-1.3).
 * - Anything else -> ignored "irrelevant-tool".
 *
 * The repo filter is lexical: '.' and '..' are resolved, symlinks are not. The intake passes real
 * paths, so a symlinked repo (macOS /tmp) still matches.
 */
import { posix } from "node:path";
import { CONFIG, type PiConfig } from "../../shared/config";
import type { BuilderEvent, HookPayload, Iso, Trigger } from "../../shared/schemas";

export type IgnoredHook = { readonly ignored: "outside-repo" | "irrelevant-tool" };
export type BuilderActivityTrigger = Extract<Trigger, { kind: "builder-activity" }>;

/** FD rule 9: the tools whose PostToolUse means a file changed, and the name Pi records. */
const FILE_TOOLS: Readonly<Record<string, "Edit" | "Write">> = { Edit: "Edit", MultiEdit: "Edit", Write: "Write" };

const IRRELEVANT: IgnoredHook = { ignored: "irrelevant-tool" };
const OUTSIDE: IgnoredHook = { ignored: "outside-repo" };

/**
 * `at` is when Pi received the hook (the payload carries no time). Never throws, whatever it is given:
 * a value that isn't a payload Pi uses is "irrelevant-tool".
 */
export function toBuilderEvent(
  payload: HookPayload,
  repoRoot: string,
  at: Iso,
  config: Readonly<PiConfig> = CONFIG,
): BuilderEvent | IgnoredHook {
  try {
    return translate(payload, repoRoot, at, config);
  } catch {
    // A value whose properties throw when read (a hostile getter) is not a payload Pi uses.
    return IRRELEVANT;
  }
}

function translate(payload: HookPayload, repoRoot: string, at: Iso, config: Readonly<PiConfig>): BuilderEvent | IgnoredHook {
  if (!isRecord(payload)) return IRRELEVANT;
  const cwd = payload.cwd;
  if (typeof cwd !== "string" || !isInsideRepo(cwd, repoRoot)) return OUTSIDE;

  switch (payload.hook_event_name) {
    case "PostToolUse": {
      const toolName = typeof payload.tool_name === "string" && Object.hasOwn(FILE_TOOLS, payload.tool_name) ? FILE_TOOLS[payload.tool_name] : undefined;
      const input: unknown = payload.tool_input;
      const filePath = isRecord(input) ? input.file_path : undefined;
      if (toolName === undefined || typeof filePath !== "string" || filePath.length === 0) return IRRELEVANT;
      const relative = repoRelativePath(posix.isAbsolute(filePath) ? filePath : posix.join(cwd, filePath), repoRoot);
      if (relative === undefined) return OUTSIDE;
      if (relative === "") return IRRELEVANT;
      return { kind: "file-changed", filePath: relative, toolName, at };
    }
    case "Stop": {
      const message: unknown = (payload as { last_assistant_message?: unknown }).last_assistant_message;
      return { kind: "turn-ended", endMessage: typeof message === "string" ? clip(message, config.builderEvents.maxEndMessageChars) : "", testRuns: [], at };
    }
    case "UserPromptSubmit": {
      const prompt: unknown = payload.prompt;
      return typeof prompt === "string" ? { kind: "prompt-sent", prompt, at } : IRRELEVANT;
    }
    default:
      return IRRELEVANT;
  }
}

/** True when `path` is `repoRoot` or inside it, after resolving '.' and '..'. Both must be absolute. */
export function isInsideRepo(path: string, repoRoot: string): boolean {
  return repoRelativePath(path, repoRoot) !== undefined;
}

/** `path` relative to `repoRoot` ("" for the root itself), or undefined when it is outside. */
export function repoRelativePath(path: string, repoRoot: string): string | undefined {
  if (!posix.isAbsolute(path) || !posix.isAbsolute(repoRoot)) return undefined;
  const root = trimSlash(posix.normalize(repoRoot));
  const target = trimSlash(posix.normalize(path));
  if (target === root) return "";
  const prefix = root === "/" ? "/" : `${root}/`;
  return target.startsWith(prefix) ? target.slice(prefix.length) : undefined;
}

/**
 * Merges pending events into one trigger. File changes keep first-seen order and appear once;
 * prompts, test runs and Claude's non-empty end-of-turn messages keep their order; turnEnded is
 * true when any turn ended.
 */
export function mergeActivity(events: readonly BuilderEvent[]): BuilderActivityTrigger {
  const files = new Set<string>();
  const prompts: string[] = [];
  const testRuns: BuilderActivityTrigger["testRuns"] = [];
  const endMessages: string[] = [];
  let turnEnded = false;
  for (const event of events) {
    switch (event.kind) {
      case "file-changed":
        files.add(event.filePath);
        break;
      case "prompt-sent":
        prompts.push(event.prompt);
        break;
      case "turn-ended":
        turnEnded = true;
        testRuns.push(...event.testRuns);
        if (event.endMessage.trim() !== "") endMessages.push(event.endMessage);
        break;
    }
  }
  return { kind: "builder-activity", fileChanges: [...files], prompts, turnEnded, testRuns, endMessages };
}

function trimSlash(path: string): string {
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
