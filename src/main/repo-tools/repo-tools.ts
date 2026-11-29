/**
 * C13 Repo Read Tools (NFR-5.4, US-09): the agent's `read`, `grep`, `find` and `ls`, rooted at the
 * chosen repo and read-only.
 *
 * pi 1.4.0's own grep and find shell out to ripgrep and fd and download those binaries on first use,
 * so Pi implements all four itself over the injected FileSystem: pure Node, no subprocess, no network
 * (D-1). Every path goes through `guardPath`; a refusal is logged as metadata (tool and reason only)
 * and the model sees a short error. Walks skip secret files, dependency folders and symlinked folders.
 *
 * Nothing here writes (dependency rule 7).
 */
import { posix } from "node:path";
import { Type, type Static } from "typebox";
import { CONFIG, type PiConfig } from "../../shared/config";
import { fillTemplate } from "../../shared/template";
import type { EventLog } from "../event-log/event-log";
import type { FileSystem } from "../ports";
import type { AgentTool, AgentToolResult } from "../tutor/tutor-model";
import { globSource, isSecretSegment } from "./glob";
import { guardPath, type GuardRefusal } from "./guard-path";
import { linearEngineAvailable, linearMatcher, literalMatcher, type TextMatcher } from "./linear-regexp";
import { currentRepoRoot, type RepoRootSource } from "./repo-root";

export const REPO_TOOL_NAMES = ["read", "grep", "find", "ls"] as const;
export type RepoToolName = (typeof REPO_TOOL_NAMES)[number];

export interface RepoToolDeps {
  readonly fs: FileSystem;
  readonly log: EventLog;
  readonly config?: Readonly<PiConfig>;
}

const Path = Type.String({ minLength: 1 });
const OptionalPath = Type.Optional(Type.String());

export const ReadParams = Type.Object(
  { path: Path, offset: Type.Optional(Type.Integer({ minimum: 1 })), limit: Type.Optional(Type.Integer({ minimum: 1 })) },
  { additionalProperties: false },
);
export const GrepParams = Type.Object(
  {
    pattern: Type.String({ minLength: 1 }),
    path: OptionalPath,
    glob: Type.Optional(Type.String({ minLength: 1 })),
    literal: Type.Optional(Type.Boolean()),
    ignoreCase: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export const FindParams = Type.Object({ pattern: Type.String({ minLength: 1 }), path: OptionalPath }, { additionalProperties: false });
export const LsParams = Type.Object({ path: OptionalPath }, { additionalProperties: false });

function refusalText(reason: GuardRefusal | "no-repo", config: Readonly<PiConfig>): string {
  const m = config.toolMessages;
  return { "outside-repo": m.refusedOutsideRepo, "secret-file": m.refusedSecret, "not-found": m.notFound, "no-repo": m.noRepo }[reason];
}

const error = (text: string): AgentToolResult => ({ text, isError: true });

interface Located {
  readonly root: string;
  readonly realRoot: string;
  readonly absolutePath: string;
  readonly relativePath: string;
}

interface RepoFile {
  readonly absolutePath: string;
  readonly relativePath: string;
}

/** The shared core of the four tools and the reader: guard, log the refusal, locate. */
export class RepoAccess {
  private readonly config: Readonly<PiConfig>;

  constructor(
    private readonly root: RepoRootSource,
    private readonly deps: { readonly fs: FileSystem; readonly log?: EventLog; readonly config?: Readonly<PiConfig> },
  ) {
    this.config = deps.config ?? CONFIG;
  }

  get fs(): FileSystem {
    return this.deps.fs;
  }

  /** Guards `requested`, logging a refusal under `tool`. */
  locate(requested: string, tool: string): { ok: true; value: Located } | { ok: false; reason: GuardRefusal | "no-repo" } {
    const root = currentRepoRoot(this.root);
    if (root === undefined) {
      this.refused(tool, "no-repo");
      return { ok: false, reason: "no-repo" };
    }
    const realpath = (p: string) => this.deps.fs.realpath(p);
    const guarded = guardPath(root, requested, realpath, this.config.repoTools.secretPatterns);
    if (!guarded.allowed) {
      this.refused(tool, guarded.reason);
      return { ok: false, reason: guarded.reason };
    }
    const realRoot = realpath(root);
    return { ok: true, value: { root, realRoot, absolutePath: guarded.absolutePath, relativePath: posix.relative(realRoot, guarded.absolutePath) } };
  }

  private refused(tool: string, reason: GuardRefusal | "no-repo"): void {
    this.deps.log?.logEvent("path-refused", { tool, reason });
  }

  /** Files under a folder, breadth first and sorted, skipping secrets, dependency folders and symlinked folders. */
  async walk(start: Located, limit: number): Promise<RepoFile[]> {
    const files: RepoFile[] = [];
    const queue: string[] = [start.absolutePath];
    const skip = new Set(this.config.repoTools.skipDirectories.map((name) => name.toLowerCase()));
    while (queue.length > 0 && files.length < limit) {
      const dir = queue.shift() as string;
      let entries;
      try {
        entries = await this.deps.fs.readdir(dir);
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (files.length >= limit) break;
        if (isSecretSegment(entry.name, this.config.repoTools.secretPatterns)) continue;
        const path = `${dir}/${entry.name}`;
        if (entry.kind === "directory") {
          if (!skip.has(entry.name.toLowerCase())) queue.push(path);
        } else if (entry.kind === "file") {
          files.push({ absolutePath: path, relativePath: posix.relative(start.realRoot, path) });
        } else if (entry.kind === "symlink") {
          // A symlinked file counts if it stays inside the repo; symlinked folders are not followed.
          const guarded = guardPath(start.realRoot, posix.relative(start.realRoot, path), (p) => this.deps.fs.realpath(p), this.config.repoTools.secretPatterns);
          if (!guarded.allowed) continue;
          const info = await this.deps.fs.stat(guarded.absolutePath).catch(() => undefined);
          if (info?.kind === "file") files.push({ absolutePath: guarded.absolutePath, relativePath: posix.relative(start.realRoot, path) });
        }
      }
    }
    return files;
  }

  /** The file's text, or undefined when it is too large, binary or unreadable. */
  async readSmallText(absolutePath: string): Promise<string | undefined> {
    try {
      const info = await this.deps.fs.stat(absolutePath);
      if (info?.kind !== "file" || info.size > this.config.repoTools.maxFileBytes) return undefined;
      const text = await this.deps.fs.readText(absolutePath);
      return text.includes("\u0000") ? undefined : text;
    } catch {
      return undefined;
    }
  }
}

/** Lines of a text file; a final newline doesn't make an empty last line. */
export function splitLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines.at(-1) === "") lines.pop();
  return lines;
}

/**
 * grep's line matcher. The model's pattern runs on V8's linear engine, never a backtracking RegExp,
 * so no pattern can freeze the main process (linear-regexp.ts). Without that engine it is plain text.
 */
function grepMatcher(params: Static<typeof GrepParams>): TextMatcher | undefined {
  const options = { ignoreCase: params.ignoreCase === true };
  if (params.literal === true || !linearEngineAvailable()) return literalMatcher(params.pattern, options);
  return linearMatcher(params.pattern, options);
}

/** A model-supplied glob, on the linear engine; undefined when it can't run there. */
function globMatcher(pattern: string): TextMatcher | undefined {
  return linearMatcher(globSource(pattern));
}

function cut(line: string, max: number): string {
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

export function createRepoTools(root: RepoRootSource, deps: RepoToolDeps): AgentTool[] {
  const config = deps.config ?? CONFIG;
  const access = new RepoAccess(root, deps);
  const limits = config.repoTools;

  const read: AgentTool<typeof ReadParams> = {
    name: "read",
    description: config.prompts.toolRead,
    parameters: ReadParams,
    async execute(params: Static<typeof ReadParams>) {
      const located = access.locate(params.path, "read");
      if (!located.ok) return error(refusalText(located.reason, config));
      const text = await access.readSmallText(located.value.absolutePath);
      if (text === undefined) return error(config.toolMessages.unreadable);
      const lines = splitLines(text);
      const first = Math.max(1, params.offset ?? 1);
      const count = Math.min(params.limit ?? limits.maxReadLines, limits.maxReadLines);
      const shown = lines.slice(first - 1, first - 1 + count);
      const path = located.value.relativePath;
      const total = String(lines.length);
      if (shown.length === 0) return { text: fillTemplate(config.toolMessages.readPastEnd, { path, total, line: String(first) }) };
      const last = first + shown.length - 1;
      const body = shown.map((line, index) => `${first + index}\t${cut(line, limits.maxLineChars)}`).join("\n");
      return { text: `${fillTemplate(config.toolMessages.readHeader, { path, first: String(first), last: String(last), total })}\n${body}` };
    },
  };

  const grep: AgentTool<typeof GrepParams> = {
    name: "grep",
    description: config.prompts.toolGrep,
    parameters: GrepParams,
    async execute(params: Static<typeof GrepParams>) {
      const matches = grepMatcher(params);
      if (matches === undefined) return error(config.toolMessages.badPattern);
      const nameFilter = params.glob === undefined ? undefined : globMatcher(params.glob);
      if (params.glob !== undefined && nameFilter === undefined) return error(config.toolMessages.badGlob);
      const located = access.locate(params.path ?? "", "grep");
      if (!located.ok) return error(refusalText(located.reason, config));
      const info = await access.fs.stat(located.value.absolutePath).catch(() => undefined);
      const files =
        info?.kind === "file"
          ? [{ absolutePath: located.value.absolutePath, relativePath: located.value.relativePath }]
          : await access.walk(located.value, limits.maxFilesScanned);
      const found: string[] = [];
      for (const file of files) {
        if (found.length >= limits.maxGrepMatches) break;
        if (nameFilter !== undefined && !nameFilter(posix.basename(file.relativePath)) && !nameFilter(file.relativePath)) continue;
        const text = await access.readSmallText(file.absolutePath);
        if (text === undefined) continue;
        const lines = splitLines(text);
        for (let i = 0; i < lines.length && found.length < limits.maxGrepMatches; i++) {
          const line = cut(lines[i] ?? "", limits.maxLineChars);
          if (matches(line)) found.push(`${file.relativePath}:${i + 1}: ${line}`);
        }
      }
      if (found.length === 0) return { text: config.toolMessages.noMatches };
      const stopped = found.length >= limits.maxGrepMatches ? `\n${fillTemplate(config.toolMessages.grepStopped, { limit: String(limits.maxGrepMatches) })}` : "";
      return { text: found.join("\n") + stopped };
    },
  };

  const find: AgentTool<typeof FindParams> = {
    name: "find",
    description: config.prompts.toolFind,
    parameters: FindParams,
    async execute(params: Static<typeof FindParams>) {
      const located = access.locate(params.path ?? "", "find");
      if (!located.ok) return error(refusalText(located.reason, config));
      const matcher = globMatcher(params.pattern);
      if (matcher === undefined) return error(config.toolMessages.badGlob);
      const byName = !params.pattern.includes("/");
      const startRelative = located.value.relativePath;
      const files = await access.walk(located.value, limits.maxFilesScanned);
      const found = files
        .map((file) => file.relativePath)
        .filter((path) => {
          const fromStart = startRelative === "" ? path : posix.relative(startRelative, path);
          return matcher(path) || matcher(fromStart) || (byName && matcher(posix.basename(path)));
        })
        .sort()
        .slice(0, limits.maxFindResults);
      return { text: found.length === 0 ? config.toolMessages.noFiles : found.join("\n") };
    },
  };

  const ls: AgentTool<typeof LsParams> = {
    name: "ls",
    description: config.prompts.toolLs,
    parameters: LsParams,
    async execute(params: Static<typeof LsParams>) {
      const located = access.locate(params.path ?? "", "ls");
      if (!located.ok) return error(refusalText(located.reason, config));
      let entries;
      try {
        entries = await access.fs.readdir(located.value.absolutePath);
      } catch {
        return error(config.toolMessages.notAFolder);
      }
      const names = entries
        .filter((entry) => !isSecretSegment(entry.name, limits.secretPatterns))
        .map((entry) => (entry.kind === "directory" ? `${entry.name}/` : entry.name));
      return { text: names.length === 0 ? config.toolMessages.emptyFolder : names.join("\n") };
    },
  };

  return [read, grep, find, ls] as AgentTool[];
}
