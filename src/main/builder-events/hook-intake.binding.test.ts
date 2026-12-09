import { describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { EventLog } from "../event-log/event-log";
import { HookIntake } from "./hook-intake";

const REPO = "/work/chat-app";

function setup(boundSession: string | undefined) {
  const fs = new InMemoryFileSystem({ [`${REPO}/src/hub.js`]: "x" });
  const clock = new FakeClock();
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock });
  const intake = new HookIntake({ repoRoot: () => REPO, boundSessionId: () => boundSession, fs, clock, log });
  const ended: string[] = [];
  intake.onSessionEnded((sessionId) => ended.push(sessionId));
  return { intake, ended };
}

const prompt = (session_id: string) => ({ hook_event_name: "UserPromptSubmit", session_id, cwd: REPO, prompt: "add a broadcast" });
const sessionEnd = (session_id: string) => ({ hook_event_name: "SessionEnd", session_id, cwd: REPO, reason: "prompt_input_exit" });

describe("HookIntake with a bound session (/pi)", () => {
  it("keeps events from the bound session", async () => {
    const { intake } = setup("session-a");
    expect((await intake.accept(prompt("session-a"))).kind).toBe("event");
  });

  it("ignores events from any other session", async () => {
    const { intake } = setup("session-a");
    expect(await intake.accept(prompt("session-b"))).toEqual({ kind: "ignored", reason: "other-session" });
  });

  it("keeps every session's events when nothing is bound (Pi started without /pi)", async () => {
    const { intake } = setup(undefined);
    expect((await intake.accept(prompt("session-b"))).kind).toBe("event");
  });

  it("announces the end of the bound session", async () => {
    const { intake, ended } = setup("session-a");
    expect(await intake.accept(sessionEnd("session-a"))).toEqual({ kind: "session-ended", sessionId: "session-a" });
    expect(ended).toEqual(["session-a"]);
  });

  it("does not end Pi's session when another session ends, or when nothing is bound", async () => {
    const other = setup("session-a");
    await other.intake.accept(sessionEnd("session-b"));
    expect(other.ended).toEqual([]);
    const unbound = setup(undefined);
    expect(await unbound.intake.accept(sessionEnd("session-b"))).toEqual({ kind: "ignored", reason: "other-session" });
    expect(unbound.ended).toEqual([]);
  });
});
