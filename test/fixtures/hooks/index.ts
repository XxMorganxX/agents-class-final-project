/**
 * Claude Code hook fixtures (M4), shared by U1b, U3, U5, U2 and U6.
 *
 * `recorded/` holds real payloads from Claude Code 2.1.332, captured once on 2026-11-29 by running
 * `claude -p` in a throwaway repo with a temporary project-level hook that appended stdin to a file.
 * Paths and the transcript were then scrubbed: the repo is `/home/student/chat-app`, account ids and
 * request metadata are gone, and thinking blocks are blanked. See README.md here.
 *
 * `synthetic(...)` builds variants the recording doesn't cover (outside-repo cwd, irrelevant tools,
 * MultiEdit). Those are hand-made from the recorded shapes and say so in their names.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { HookPayload } from "../../../src/shared/schemas";

const RECORDED_DIR = fileURLToPath(new URL("./recorded", import.meta.url));

/** The repo the recorded session ran in (after scrubbing). */
export const FIXTURE_REPO_ROOT = "/home/student/chat-app";

export const RECORDED_FIXTURE_NAMES = [
  "user-prompt-submit",
  "post-tool-use-write",
  "post-tool-use-write-2",
  "post-tool-use-edit",
  "post-tool-use-bash",
  "post-tool-use-write-3",
  "stop",
] as const;
export type RecordedFixtureName = (typeof RECORDED_FIXTURE_NAMES)[number];

/** A recorded payload, freshly parsed (callers may change their copy). */
export function recordedPayload(name: RecordedFixtureName): HookPayload {
  return JSON.parse(readFileSync(join(RECORDED_DIR, `${name}.json`), "utf8")) as HookPayload;
}

/** Every recorded payload, in the order Claude Code sent them. */
export function recordedSession(): HookPayload[] {
  return RECORDED_FIXTURE_NAMES.map(recordedPayload);
}

/** The recorded transcript (scrubbed JSONL), as Claude Code wrote it at Stop. */
export function recordedTranscript(): string {
  return readFileSync(join(RECORDED_DIR, "transcript.jsonl"), "utf8");
}

/** Where the recorded Stop payload says the transcript is. Seed an InMemoryFileSystem here. */
export function recordedTranscriptPath(): string {
  const stop = recordedPayload("stop");
  if (stop.hook_event_name !== "Stop") throw new Error("stop.json is not a Stop payload");
  return stop.transcript_path;
}

/** Hand-made variants of the recorded payloads. Each is synthetic; nothing here was recorded. */
export const synthetic = {
  /** The recorded prompt, sent from a different repo. */
  promptFromOtherRepo(): HookPayload {
    return { ...recordedPayload("user-prompt-submit"), cwd: "/home/student/other-project" };
  },
  /** The recorded Write, sent from a sibling folder whose name starts with the repo's name. */
  writeFromLookalikeRepo(): HookPayload {
    const write = recordedPayload("post-tool-use-write");
    return { ...write, cwd: `${FIXTURE_REPO_ROOT}-old`, tool_input: { ...(write as { tool_input: object }).tool_input, file_path: `${FIXTURE_REPO_ROOT}-old/add.js` } } as HookPayload;
  },
  /** The recorded Write, aimed at a file outside the repo while cwd is inside. */
  writeOutsideRepo(): HookPayload {
    const write = recordedPayload("post-tool-use-write");
    return { ...write, tool_input: { ...(write as { tool_input: object }).tool_input, file_path: "/tmp/scratch.js" } } as HookPayload;
  },
  /** A Read tool call: PostToolUse for a tool that changes nothing. */
  read(): HookPayload {
    const write = recordedPayload("post-tool-use-write");
    return { ...write, tool_name: "Read", tool_input: { file_path: `${FIXTURE_REPO_ROOT}/add.js` }, tool_response: undefined } as HookPayload;
  },
  /** A MultiEdit call (older Claude Code versions); FD rule 9 maps it to Edit. */
  multiEdit(): HookPayload {
    const edit = recordedPayload("post-tool-use-edit");
    return { ...edit, tool_name: "MultiEdit", tool_input: { file_path: `${FIXTURE_REPO_ROOT}/add.js`, edits: [] } } as HookPayload;
  },
};
