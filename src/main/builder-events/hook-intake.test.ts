import { describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { FIXTURE_REPO_ROOT, recordedPayload, recordedSession, recordedTranscript, recordedTranscriptPath, synthetic } from "../../../test/fixtures/hooks";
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
