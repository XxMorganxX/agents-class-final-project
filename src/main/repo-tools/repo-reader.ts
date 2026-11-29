/**
 * RepoReader (C13, used by C10): reads a card's exact lines and the file's hash, so a card keeps the
 * code as it was asked (Q14 A, FR-3.6) and can tell later when the file changed (US-23).
 *
 * Same guard as the agent's tools. The error widens the design's `GuardResult` with the range
 * problems C10 needs to send a component back for regeneration (`bad-range`, `too-long`) and files
 * it can't use (`unreadable`).
 */
import { createHash } from "node:crypto";
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import type { CodeRef, CodeSnapshot } from "../../shared/schemas";
import type { EventLog } from "../event-log/event-log";
import type { Clock, FileSystem } from "../ports";
import type { GuardRefusal } from "./guard-path";
import type { RepoRootSource } from "./repo-root";
import { RepoAccess, splitLines } from "./repo-tools";

export interface RepoReadError {
  readonly reason: GuardRefusal | "no-repo" | "bad-range" | "too-long" | "unreadable";
}

export interface RepoReader {
  readRange(ref: CodeRef): Promise<Result<CodeSnapshot, RepoReadError>>;
  hashFile(filePath: string): Promise<Result<string, RepoReadError>>;
}

export interface RepoReaderDeps {
  readonly fs: FileSystem;
  readonly clock: Clock;
  readonly log?: EventLog;
  readonly config?: Readonly<PiConfig>;
}

export function createRepoReader(root: RepoRootSource, deps: RepoReaderDeps): RepoReader {
  const config = deps.config ?? CONFIG;
  const access = new RepoAccess(root, deps);

  async function load(filePath: string): Promise<Result<{ relativePath: string; bytes: Uint8Array }, RepoReadError>> {
    const located = access.locate(filePath, "repo-reader");
    if (!located.ok) return err({ reason: located.reason });
    try {
      const info = await deps.fs.stat(located.value.absolutePath);
      if (info?.kind !== "file" || info.size > config.repoTools.maxFileBytes) return err({ reason: "unreadable" });
      return ok({ relativePath: located.value.relativePath, bytes: await deps.fs.readFile(located.value.absolutePath) });
    } catch {
      return err({ reason: "unreadable" });
    }
  }

  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

  return {
    async readRange(ref) {
      if (!Number.isInteger(ref.startLine) || !Number.isInteger(ref.endLine) || ref.startLine < 1 || ref.endLine < ref.startLine) {
        return err({ reason: "bad-range" });
      }
      if (ref.endLine - ref.startLine + 1 > config.cards.snippetMaxLines) return err({ reason: "too-long" });
      const loaded = await load(ref.filePath);
      if (!loaded.ok) return loaded;
      const lines = splitLines(new TextDecoder().decode(loaded.value.bytes));
      if (ref.endLine > lines.length) return err({ reason: "bad-range" });
      return ok({
        filePath: loaded.value.relativePath,
        startLine: ref.startLine,
        endLine: ref.endLine,
        snippet: lines.slice(ref.startLine - 1, ref.endLine).join("\n"),
        fileHash: hash(loaded.value.bytes),
        takenAt: deps.clock.nowIso(),
      });
    },

    async hashFile(filePath) {
      const loaded = await load(filePath);
      return loaded.ok ? ok(hash(loaded.value.bytes)) : loaded;
    },
  };
}
