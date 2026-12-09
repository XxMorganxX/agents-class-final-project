import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FIXTURE_REPO_ROOT, recordedPayload, recordedSession, synthetic } from "../../../test/fixtures/hooks";
import { CONFIG } from "../../shared/config";
import { BuilderEvent, check, HookPayload, type BuilderEvent as BuilderEventType } from "../../shared/schemas";
import { isInsideRepo, mergeActivity, repoRelativePath, toBuilderEvent } from "./to-builder-event";

const AT = "2026-11-29T12:00:00.000Z";
const ROOT = FIXTURE_REPO_ROOT;

describe("toBuilderEvent on the recorded Claude Code payloads", () => {
  it("every recorded payload passes the HookPayload schema", () => {
    for (const payload of recordedSession()) expect(check(HookPayload, payload).ok, payload.hook_event_name).toBe(true);
  });

  it("maps a recorded Write to file-changed with a repo-relative path", () => {
    expect(toBuilderEvent(recordedPayload("post-tool-use-write"), ROOT, AT)).toEqual({
      kind: "file-changed",
      filePath: "add.js",
      toolName: "Write",
      at: AT,
    });
  });

  it("maps a recorded Edit to file-changed", () => {
    expect(toBuilderEvent(recordedPayload("post-tool-use-edit"), ROOT, AT)).toEqual({ kind: "file-changed", filePath: "add.js", toolName: "Edit", at: AT });
  });

  it("maps the recorded UserPromptSubmit to prompt-sent with the prompt text", () => {
    const event = toBuilderEvent(recordedPayload("user-prompt-submit"), ROOT, AT);
    expect(event).toMatchObject({ kind: "prompt-sent", at: AT });
    expect((event as { prompt: string }).prompt).toMatch(/^Do exactly this/);
  });

  it("maps the recorded Stop to turn-ended, taking the end message from last_assistant_message", () => {
    expect(toBuilderEvent(recordedPayload("stop"), ROOT, AT)).toEqual({
      kind: "turn-ended",
      endMessage: "All five steps are done. The add test passes, and the fail test fails as intended with `1 !== 2` (exit code 1).",
      testRuns: [],
      at: AT,
    });
  });

  it("gives a Stop without last_assistant_message an empty end message (the transcript fills it in)", () => {
    const { last_assistant_message: _dropped, ...stop } = recordedPayload("stop") as Record<string, unknown>;
    expect(toBuilderEvent(stop as HookPayload, ROOT, AT)).toMatchObject({ kind: "turn-ended", endMessage: "" });
  });

  it("cuts a very long end message to the configured length", () => {
    const stop = { ...recordedPayload("stop"), last_assistant_message: "x".repeat(CONFIG.builderEvents.maxEndMessageChars + 50) } as HookPayload;
    const event = toBuilderEvent(stop, ROOT, AT) as { endMessage: string };
    expect(event.endMessage).toHaveLength(CONFIG.builderEvents.maxEndMessageChars);
  });

  it("ignores the recorded Bash call as an irrelevant tool (test runs come from the transcript)", () => {
    expect(toBuilderEvent(recordedPayload("post-tool-use-bash"), ROOT, AT)).toEqual({ ignored: "irrelevant-tool" });
  });

  it("gives every recorded payload a typed event or an ignore reason, and each event passes the BuilderEvent schema", () => {
    for (const payload of recordedSession()) {
      const result = toBuilderEvent(payload, ROOT, AT);
      if ("ignored" in result) expect(["outside-repo", "irrelevant-tool"]).toContain(result.ignored);
      else expect(check(BuilderEvent, result).ok).toBe(true);
    }
  });
});

describe("toBuilderEvent repo filter (FR-1.3)", () => {
  it("ignores a prompt sent from another repo", () => {
    expect(toBuilderEvent(synthetic.promptFromOtherRepo(), ROOT, AT)).toEqual({ ignored: "outside-repo" });
  });

  it("ignores a sibling folder whose name starts with the repo's name", () => {
    expect(toBuilderEvent(synthetic.writeFromLookalikeRepo(), ROOT, AT)).toEqual({ ignored: "outside-repo" });
  });

  it("ignores a write to a file outside the repo, even when cwd is inside", () => {
    expect(toBuilderEvent(synthetic.writeOutsideRepo(), ROOT, AT)).toEqual({ ignored: "outside-repo" });
  });

  it("accepts events from a subfolder of the repo, and resolves a relative file path against cwd", () => {
    const write = { ...recordedPayload("post-tool-use-write"), cwd: `${ROOT}/server`, tool_input: { file_path: "src/index.js" } } as HookPayload;
    expect(toBuilderEvent(write, ROOT, AT)).toMatchObject({ kind: "file-changed", filePath: "server/src/index.js" });
  });

  it("treats a repo root written with a trailing slash the same", () => {
    expect(toBuilderEvent(recordedPayload("post-tool-use-write"), `${ROOT}/`, AT)).toMatchObject({ kind: "file-changed", filePath: "add.js" });
  });

  it("does not let '..' in cwd escape the filter", () => {
    const prompt = { ...recordedPayload("user-prompt-submit"), cwd: `${ROOT}/../other` } as HookPayload;
    expect(toBuilderEvent(prompt, ROOT, AT)).toEqual({ ignored: "outside-repo" });
  });

  it("ignores everything when the repo root isn't an absolute path", () => {
    expect(toBuilderEvent(recordedPayload("user-prompt-submit"), "chat-app", AT)).toEqual({ ignored: "outside-repo" });
  });
});

describe("toBuilderEvent tools", () => {
  it("ignores a Read as an irrelevant tool", () => {
    expect(toBuilderEvent(synthetic.read(), ROOT, AT)).toEqual({ ignored: "irrelevant-tool" });
  });

  it("maps MultiEdit to toolName Edit (FD rule 9)", () => {
    expect(toBuilderEvent(synthetic.multiEdit(), ROOT, AT)).toEqual({ kind: "file-changed", filePath: "add.js", toolName: "Edit", at: AT });
  });

  it("maps every tool the installed PostToolUse matcher sends to file-changed (one source: config.hookInstaller)", () => {
    for (const toolName of CONFIG.hookInstaller.postToolUseMatcher.split("|")) {
      const payload = { ...recordedPayload("post-tool-use-edit"), tool_name: toolName } as HookPayload;
      expect(toBuilderEvent(payload, ROOT, AT), toolName).toMatchObject({ kind: "file-changed" });
    }
  });

  it("ignores an Edit with no file path as an irrelevant tool", () => {
    const edit = { ...recordedPayload("post-tool-use-edit"), tool_input: {} } as HookPayload;
    expect(toBuilderEvent(edit, ROOT, AT)).toEqual({ ignored: "irrelevant-tool" });
  });
});

describe("toBuilderEvent properties", () => {
  it("never throws, whatever it is given", () => {
    fc.assert(
      fc.property(fc.anything(), fc.string(), (payload, root) => {
        const result = toBuilderEvent(payload as HookPayload, root, AT);
        expect(typeof result).toBe("object");
      }),
    );
  });

  it("never throws on payload-shaped objects with random field values", () => {
    const payloadLike = fc.record(
      {
        hook_event_name: fc.oneof(fc.constantFrom("PostToolUse", "Stop", "UserPromptSubmit", "Other"), fc.anything()),
        cwd: fc.oneof(fc.constant(ROOT), fc.string(), fc.anything()),
        tool_name: fc.oneof(fc.constantFrom("Edit", "Write", "MultiEdit", "Bash"), fc.anything()),
        tool_input: fc.oneof(fc.record({ file_path: fc.oneof(fc.string(), fc.anything()) }), fc.anything()),
        prompt: fc.anything(),
        last_assistant_message: fc.anything(),
      },
      { requiredKeys: [] },
    );
    fc.assert(
      fc.property(payloadLike, (payload) => {
        const result = toBuilderEvent(payload as HookPayload, ROOT, AT);
        if (!("ignored" in result)) expect(check(BuilderEvent, result).ok).toBe(true);
      }),
    );
  });

  const segment = fc.stringMatching(/^[a-z0-9._-]{1,6}$/);
  const absolutePath = fc.array(fc.oneof(segment, fc.constantFrom("..", ".", "")), { minLength: 0, maxLength: 5 }).map((parts) => `/${parts.join("/")}`);

  it("the repo filter is exact: outside-repo exactly when the normalized cwd is not the root or under it", () => {
    fc.assert(
      fc.property(absolutePath, absolutePath, (root, cwd) => {
        const prompt = { ...recordedPayload("user-prompt-submit"), cwd } as HookPayload;
        const result = toBuilderEvent(prompt, root, AT);
        const expectedInside = referenceInside(cwd, root);
        expect("ignored" in result ? result.ignored : "accepted").toBe(expectedInside ? "accepted" : "outside-repo");
        expect(isInsideRepo(cwd, root)).toBe(expectedInside);
      }),
    );
  });

  it("a repo-relative path never starts with '/' or '..'", () => {
    fc.assert(
      fc.property(absolutePath, absolutePath, (root, path) => {
        const relative = repoRelativePath(path, root);
        if (relative !== undefined) {
          expect(relative.startsWith("/")).toBe(false);
          expect(relative === ".." || relative.startsWith("../")).toBe(false);
        }
      }),
    );
  });
});

/** An independent statement of the repo filter: split into segments, resolve '.' and '..', compare prefixes. */
function referenceInside(path: string, root: string): boolean {
  const resolve = (p: string) =>
    p.split("/").reduce<string[]>((out, part) => {
      if (part === "" || part === ".") return out;
      if (part === "..") return out.slice(0, -1);
      return [...out, part];
    }, []);
  const r = resolve(root);
  const p = resolve(path);
  return r.length <= p.length && r.every((part, i) => p[i] === part);
}

describe("mergeActivity", () => {
  const changed = (filePath: string): BuilderEventType => ({ kind: "file-changed", filePath, toolName: "Edit", at: AT });
  const prompt = (text: string): BuilderEventType => ({ kind: "prompt-sent", prompt: text, at: AT });
  const ended = (testRuns: { command: string; exitCode: number; output: string }[] = []): BuilderEventType => ({
    kind: "turn-ended",
    endMessage: "done",
    testRuns,
    at: AT,
  });

  it("merges pending events into one builder-activity trigger", () => {
    const run = { command: "npm test", exitCode: 1, output: "1 failed" };
    expect(mergeActivity([prompt("add rooms"), changed("server.js"), changed("rooms.js"), changed("server.js"), ended([run])])).toEqual({
      kind: "builder-activity",
      fileChanges: ["server.js", "rooms.js"],
      prompts: ["add rooms"],
      turnEnded: true,
      testRuns: [run],
      endMessages: ["done"],
    });
  });

  it("gives an empty trigger for no events", () => {
    expect(mergeActivity([])).toEqual({ kind: "builder-activity", fileChanges: [], prompts: [], turnEnded: false, testRuns: [], endMessages: [] });
  });

  it("keeps Claude's end-of-turn messages in order, without empty ones (FR-1.5, U3)", () => {
    const end = (endMessage: string): BuilderEventType => ({ kind: "turn-ended", endMessage, testRuns: [], at: AT });
    expect(mergeActivity([end("Added rooms."), end("  "), end(""), end("Fixed the test.")]).endMessages).toEqual(["Added rooms.", "Fixed the test."]);
  });

  const event: fc.Arbitrary<BuilderEventType> = fc.oneof(
    fc.constantFrom("a.js", "b.js", "c/d.ts", "e.tsx").map(changed),
    fc.string().map(prompt),
    fc.array(fc.record({ command: fc.string(), exitCode: fc.integer({ min: 0, max: 255 }), output: fc.string() }), { maxLength: 2 }).map(ended),
  );

  it("keeps file changes in first-seen order, each once", () => {
    fc.assert(
      fc.property(fc.array(event), (events) => {
        const files = events.flatMap((e) => (e.kind === "file-changed" ? [e.filePath] : []));
        expect(mergeActivity(events).fileChanges).toEqual([...new Set(files)]);
      }),
    );
  });

  it("keeps prompts and test runs in order, and turnEnded is true exactly when a turn ended", () => {
    fc.assert(
      fc.property(fc.array(event), (events) => {
        const merged = mergeActivity(events);
        expect(merged.prompts).toEqual(events.flatMap((e) => (e.kind === "prompt-sent" ? [e.prompt] : [])));
        expect(merged.testRuns).toEqual(events.flatMap((e) => (e.kind === "turn-ended" ? e.testRuns : [])));
        expect(merged.turnEnded).toBe(events.some((e) => e.kind === "turn-ended"));
      }),
    );
  });

  it("counts a file once however often the same events are merged (idempotent counts)", () => {
    fc.assert(
      fc.property(fc.array(event), (events) => {
        const once = mergeActivity(events);
        const twice = mergeActivity([...events, ...events]);
        expect(twice.fileChanges).toEqual(once.fileChanges);
        expect(twice.turnEnded).toBe(once.turnEnded);
      }),
    );
  });

  it("merging in two batches gives the same files as merging all at once", () => {
    fc.assert(
      fc.property(fc.array(event), fc.array(event), (first, second) => {
        const all = mergeActivity([...first, ...second]);
        const firstFiles = mergeActivity(first).fileChanges;
        expect(all.fileChanges.slice(0, firstFiles.length)).toEqual(firstFiles);
      }),
    );
  });

  it("every merged trigger passes the Trigger schema", async () => {
    const { Trigger } = await import("../../shared/schemas");
    fc.assert(
      fc.property(fc.array(event), (events) => {
        expect(check(Trigger, mergeActivity(events)).ok).toBe(true);
      }),
    );
  });
});
