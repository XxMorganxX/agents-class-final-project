import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { FIXTURE_REPO_ROOT, recordedPayload, recordedSession, recordedTranscript, recordedTranscriptPath, synthetic } from "../../../test/fixtures/hooks";
import { CONFIG } from "../../shared/config";
import type { BuilderEvent } from "../../shared/schemas";
import { EventLog } from "../event-log/event-log";
import { HookIntake } from "./hook-intake";

const APP_DATA = "/appdata/Pi";

/** `null` means no repo chosen yet. */
function setup(chosenRepo: string | null = FIXTURE_REPO_ROOT) {
  const repoRoot = chosenRepo ?? undefined;
  const fs = new InMemoryFileSystem({ [recordedTranscriptPath()]: recordedTranscript(), [`${FIXTURE_REPO_ROOT}/add.js`]: "x" });
  const clock = new FakeClock();
  const log = new EventLog({ dir: APP_DATA, debug: () => false, fs, clock });
  const events: BuilderEvent[] = [];
  const intake = new HookIntake({ repoRoot: () => repoRoot, fs, clock, log });
  intake.onEvent((event) => events.push(event));
  const lines = async () => {
    await log.flush();
    return (await fs.readText(`${APP_DATA}/events.jsonl`)).trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  };
  return { fs, clock, log, intake, events, lines };
}

describe("HookIntake", () => {
  it("turns every recorded fixture into a typed event or a logged ignore (U1b integration point)", async () => {
    const { intake, events, lines } = setup();
    const outcomes = [];
    for (const payload of recordedSession()) outcomes.push(await intake.accept(payload));
    expect(outcomes.map((o) => (o.kind === "event" ? o.event.kind : o.kind === "ignored" ? `ignored:${o.reason}` : o.kind))).toEqual([
      "prompt-sent",
      "file-changed",
      "file-changed",
      "file-changed",
      "ignored:irrelevant-tool",
      "file-changed",
      "turn-ended",
    ]);
    expect(events).toHaveLength(6);
    const logged = (await lines()).map((l) => l.kind);
    expect(logged.filter((k) => k === "builder-event")).toHaveLength(6);
    expect(logged.filter((k) => k === "hook-ignored")).toHaveLength(1);
  });

  it("fills a Stop's test runs from the transcript and keeps the payload's end message", async () => {
    const { intake } = setup();
    const outcome = await intake.accept(recordedPayload("stop"));
    expect(outcome.kind).toBe("event");
    if (outcome.kind !== "event" || outcome.event.kind !== "turn-ended") return;
    expect(outcome.event.endMessage).toMatch(/^All five steps are done/);
    expect(outcome.event.testRuns.map((r) => r.exitCode)).toEqual([0, 1]);
    expect(outcome.event.at).toBe("2026-11-29T12:00:00.000Z");
  });

  it("takes the end message from the transcript when the Stop payload has none", async () => {
    const { intake } = setup();
    const { last_assistant_message: _dropped, ...stop } = recordedPayload("stop") as Record<string, unknown>;
    const outcome = await intake.accept(stop);
    expect(outcome.kind === "event" && outcome.event.kind === "turn-ended" && outcome.event.endMessage).toMatch(/^All five steps are done/);
  });

  it("ignores events from outside the repo and logs only that they were ignored, not their content", async () => {
    const { intake, events, lines } = setup();
    expect(await intake.accept(synthetic.promptFromOtherRepo())).toEqual({ kind: "ignored", reason: "outside-repo" });
    expect(events).toEqual([]);
    const [entry] = await lines();
    expect(entry).toMatchObject({ kind: "hook-ignored", reason: "outside-repo", hookEvent: "UserPromptSubmit" });
    expect(JSON.stringify(entry)).not.toMatch(/Do exactly this|other-project/);
  });

  it("never reads the transcript of a Stop from outside the repo", async () => {
    const { intake, fs } = setup();
    fs.failNext("readText", "EACCES");
    const stop = { ...recordedPayload("stop"), cwd: "/home/student/other-project" };
    expect(await intake.accept(stop)).toEqual({ kind: "ignored", reason: "outside-repo" });
    // The injected failure is still pending, so the transcript was never read.
    await expect(fs.readText(recordedTranscriptPath())).rejects.toMatchObject({ code: "EACCES" });
  });

  it("ignores everything until a repo is chosen", async () => {
    const { intake } = setup(null);
    expect(await intake.accept(recordedPayload("post-tool-use-write"))).toEqual({ kind: "ignored", reason: "no-repo" });
  });

  it("rejects a payload that fails the HookPayload schema", async () => {
    const { intake } = setup();
    expect(await intake.accept({ hook_event_name: "Stop", cwd: FIXTURE_REPO_ROOT })).toEqual({ kind: "ignored", reason: "invalid-payload" });
    expect(await intake.accept("not an object")).toEqual({ kind: "ignored", reason: "invalid-payload" });
  });

  it("logs which field of a rejected event failed, and nothing the sender wrote (EVT-7, EVT-8)", async () => {
    const { intake, lines } = setup();
    await intake.accept({ session_id: "s1", cwd: FIXTURE_REPO_ROOT, hook_event_name: "UserPromptSubmit", prompt: 42 });
    await intake.accept({ session_id: "s1", cwd: FIXTURE_REPO_ROOT, hook_event_name: "my private words" });
    const [badPrompt, unknownEvent] = await lines();
    expect(badPrompt).toMatchObject({ kind: "hook-ignored", reason: "invalid-payload", hookEvent: "UserPromptSubmit", field: "prompt" });
    expect(unknownEvent).toMatchObject({ kind: "hook-ignored", reason: "invalid-payload", hookEvent: "unknown", field: "hook_event_name" });
    expect(JSON.stringify(unknownEvent)).not.toMatch(/private/);
  });

  it("matches the repo through symlinks (macOS /tmp is /private/tmp)", async () => {
    const fs = new InMemoryFileSystem({ "/private/tmp/chat/add.js": "x" });
    fs.symlink("/private/tmp", "/tmp");
    const clock = new FakeClock();
    const intake = new HookIntake({ repoRoot: () => "/tmp/chat", fs, clock, log: new EventLog({ dir: APP_DATA, debug: () => false, fs, clock }) });
    const write = { ...recordedPayload("post-tool-use-write"), cwd: "/private/tmp/chat", tool_input: { file_path: "/private/tmp/chat/add.js" } };
    expect(await intake.accept(write)).toMatchObject({ kind: "event", event: { kind: "file-changed", filePath: "add.js" } });
  });

  it("ignores a write through a symlink in the repo that points outside it", async () => {
    const fs = new InMemoryFileSystem({ "/repo/chat/add.js": "x", "/elsewhere/secrets/notes.md": "x" });
    fs.symlink("/elsewhere/secrets", "/repo/chat/linked");
    const clock = new FakeClock();
    const intake = new HookIntake({ repoRoot: () => "/repo/chat", fs, clock, log: new EventLog({ dir: APP_DATA, debug: () => false, fs, clock }) });
    const write = { ...recordedPayload("post-tool-use-write"), cwd: "/repo/chat", tool_input: { file_path: "/repo/chat/linked/notes.md" } };
    expect(await intake.accept(write)).toEqual({ kind: "ignored", reason: "outside-repo" });
  });

  it("keeps going when a listener throws, and logs the failure", async () => {
    const { intake, lines } = setup();
    intake.onEvent(() => {
      throw new Error("boom");
    });
    expect((await intake.accept(recordedPayload("post-tool-use-edit"))).kind).toBe("event");
    expect((await lines()).map((l) => l.kind)).toContain("builder-event-listener-failed");
  });

  it("hands events on in the order they arrived, even while a Stop's transcript is still being read", async () => {
    const { intake, events } = setup();
    const outcomes = await Promise.all([intake.accept(recordedPayload("stop")), intake.accept(recordedPayload("user-prompt-submit")), intake.accept(recordedPayload("post-tool-use-edit"))]);
    expect(outcomes.map((o) => (o.kind === "event" ? o.event.kind : o.kind === "ignored" ? o.reason : o.kind))).toEqual(["turn-ended", "prompt-sent", "file-changed"]);
    expect(events.map((e) => e.kind)).toEqual(["turn-ended", "prompt-sent", "file-changed"]);
  });

  it("keeps accepting events after one fails, and stays in order", async () => {
    const { intake, events, fs } = setup();
    fs.failNext("stat", "EIO");
    await Promise.all([intake.accept(recordedPayload("stop")), intake.accept("not an object"), intake.accept(recordedPayload("user-prompt-submit"))]);
    expect(events.map((e) => e.kind)).toEqual(["turn-ended", "prompt-sent"]);
  });

  it("stops calling a listener once it unsubscribes", async () => {
    const { intake } = setup();
    const seen: BuilderEvent[] = [];
    const off = intake.onEvent((e) => seen.push(e));
    off();
    await intake.accept(recordedPayload("post-tool-use-edit"));
    expect(seen).toEqual([]);
  });
});

/** The same event as two hook scripts send it (SRV-5, SRV-5a). */
describe("HookIntake and second copies", () => {
  type Raw = Record<string, unknown>;
  const raw = (name: Parameters<typeof recordedPayload>[0], changes: Raw = {}): Raw => ({ ...(recordedPayload(name) as unknown as Raw), ...changes });
  const without = (payload: Raw, ...names: string[]): Raw => Object.fromEntries(Object.entries(payload).filter(([name]) => !names.includes(name)));
  /** What today's script sends: no file contents, no other extra fields. */
  const slim = (payload: Raw): Raw => ({ ...without(payload, "tool_response", "effort", "permission_mode", "duration_ms"), tool_input: { file_path: (payload.tool_input as { file_path: string }).file_path } });
  const WINDOW_MS = CONFIG.builderEvents.duplicateWindowMs;

  async function kinds(payloads: readonly Raw[]): Promise<string[]> {
    const { intake, events } = setup();
    for (const payload of payloads) await intake.accept(payload);
    return events.map((e) => e.kind);
  }

  it("ignores the second copy of an edit, prompt or finished turn, and logs it as a duplicate", async () => {
    for (const name of ["post-tool-use-edit", "user-prompt-submit", "stop"] as const) {
      const { intake, events, lines } = setup();
      expect((await intake.accept(raw(name))).kind).toBe("event");
      expect(await intake.accept(raw(name))).toEqual({ kind: "ignored", reason: "duplicate" });
      expect(events).toHaveLength(1);
      expect((await lines()).at(-1)).toMatchObject({ kind: "hook-ignored", reason: "duplicate", hookEvent: raw(name).hook_event_name });
    }
  });

  it("recognizes the copy when one script is the old version, which sends the whole event", async () => {
    const edit = raw("post-tool-use-edit");
    expect(await kinds([edit, slim(edit)])).toEqual(["file-changed"]);
    expect(await kinds([slim(edit), edit])).toEqual(["file-changed"]);
  });

  it("keeps two edits to the same file that differ only in their id, however close together", async () => {
    const { intake, events } = setup();
    const edit = raw("post-tool-use-edit");
    await Promise.all([intake.accept(edit), intake.accept({ ...edit, tool_use_id: "toolu_second" })]);
    expect(events.map((e) => e.kind === "file-changed" && e.filePath)).toEqual(["add.js", "add.js"]);
  });

  it("keeps two equal events that carry no id", async () => {
    const edit = without(raw("post-tool-use-edit"), "tool_use_id");
    const prompt = without(raw("user-prompt-submit"), "prompt_id");
    expect(await kinds([edit, edit])).toEqual(["file-changed", "file-changed"]);
    expect(await kinds([prompt, prompt])).toEqual(["prompt-sent", "prompt-sent"]);
    for (const field of ["prompt_id", "stop_hook_active", "last_assistant_message"]) {
      const stop = without(raw("stop"), field);
      expect(await kinds([stop, stop]), field).toEqual(["turn-ended", "turn-ended"]);
    }
  });

  it("handles an event whose id isn't text, every time", async () => {
    for (const id of [4, null, "", {}]) {
      const edit = raw("post-tool-use-edit", { tool_use_id: id });
      expect(await kinds([edit, edit]), String(id)).toEqual(["file-changed", "file-changed"]);
    }
  });

  it("keeps the same prompt sent twice by the student", async () => {
    const prompt = raw("user-prompt-submit");
    expect(await kinds([prompt, { ...prompt, prompt_id: "another" }])).toEqual(["prompt-sent", "prompt-sent"]);
  });

  it("keeps a second Stop with another closing message or stop_hook_active", async () => {
    const stop = raw("stop");
    expect(await kinds([stop, { ...stop, last_assistant_message: "Now it is done." }, { ...stop, stop_hook_active: true }])).toEqual(["turn-ended", "turn-ended", "turn-ended"]);
  });

  it("keeps the same id in another Claude Code session", async () => {
    const edit = raw("post-tool-use-edit");
    expect(await kinds([edit, { ...edit, session_id: "another" }])).toEqual(["file-changed", "file-changed"]);
  });

  it("checks copies only within the window, by the time they arrived", async () => {
    const { intake, clock, events } = setup();
    await intake.accept(raw("post-tool-use-edit"));
    await clock.advance(WINDOW_MS);
    expect((await intake.accept(raw("post-tool-use-edit"))).kind).toBe("ignored");
    await clock.advance(1);
    expect((await intake.accept(raw("post-tool-use-edit"))).kind).toBe("event");
    expect(events).toHaveLength(2);
  });

  it("doesn't count an event Pi ignored as a first copy", async () => {
    let chosen = false;
    const { fs, clock, log } = setup();
    const intake = new HookIntake({ repoRoot: () => (chosen ? FIXTURE_REPO_ROOT : undefined), fs, clock, log });
    expect(await intake.accept(raw("post-tool-use-edit"))).toEqual({ kind: "ignored", reason: "no-repo" });
    chosen = true;
    expect((await intake.accept(raw("post-tool-use-edit"))).kind).toBe("event");
  });

  /** Events with ids from small sets, so that equal and nearly equal events are common. */
  const arbWithIds: fc.Arbitrary<Raw> = fc.oneof(
    fc.record({ id: fc.constantFrom("a", "b", "c"), file: fc.constantFrom("add.js", "add.test.js") }).map(({ id, file }) => raw("post-tool-use-edit", { tool_use_id: `${id}-${file}`, tool_input: { file_path: `${FIXTURE_REPO_ROOT}/${file}` } })),
    fc.constantFrom("a", "b", "c").map((id) => raw("user-prompt-submit", { prompt_id: id })),
    fc.record({ id: fc.constantFrom("a", "b"), message: fc.constantFrom("Done.", "All done."), active: fc.boolean() }).map(({ id, message, active }) => raw("stop", { prompt_id: id, last_assistant_message: message, stop_hook_active: active })),
  );

  it("sending each event twice gives the same Builder events as sending it once (property test)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(arbWithIds, { maxLength: 8, selector: (p) => JSON.stringify(p) }), async (payloads) => {
        expect(await kinds(payloads.flatMap((p) => [p, p]))).toEqual(await kinds(payloads));
        expect(await kinds([...payloads, ...payloads])).toEqual(await kinds(payloads));
        expect(await kinds(payloads)).toHaveLength(payloads.length);
      }),
    );
  });

  it("events with different ids, or with none, are never taken for copies (property test)", async () => {
    const base = fc.constantFrom(raw("post-tool-use-edit"), raw("user-prompt-submit"));
    const ids = fc.uniqueArray(fc.string({ minLength: 1 }), { maxLength: 4 });
    const noId = fc.array(fc.constantFrom<unknown>(undefined, null, 0, "", true), { maxLength: 4 });
    await fc.assert(
      fc.asyncProperty(base, ids, noId, async (payload, different, missing) => {
        const field = payload.hook_event_name === "PostToolUse" ? "tool_use_id" : "prompt_id";
        const sent = [...different, ...missing].map((id) => ({ ...payload, [field]: id }));
        expect(await kinds(sent)).toHaveLength(sent.length);
      }),
    );
  });
});
