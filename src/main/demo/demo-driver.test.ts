import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeClock } from "../../../test/fakes";
import { CONFIG, type PiConfig } from "../../shared/config";
import { check, HookPayload, type CardView, type FeedSnapshot } from "../../shared/schemas";
import { DEMO_SESSION, DemoDriver, demoTurnPayloads, type DemoTurn } from "./demo-driver";

const REPO = "/app/resources/demo-repo";
const APP_DATA = "/home/student/.pi-sidecar";

function config(): PiConfig {
  const value = structuredClone(CONFIG) as PiConfig;
  value.demo.eventGapMs = 100;
  value.demo.turnGapMs = 1_000;
  value.demo.pollMs = 50;
  return value;
}

const card = (phase: CardView["state"]["phase"]): CardView => ({
  cardId: `c-${phase}`,
  type: "explanation",
  concept: "broadcast",
  fields: {},
  codeChanged: false,
  isExercise: false,
  shownAt: "2026-11-29T12:00:00.000Z",
  state: { phase, disputed: false, offeredActions: [] },
});

function harness(turns: readonly DemoTurn[] = DEMO_SESSION.turns.slice(0, 2)) {
  const clock = new FakeClock();
  const accepted: { at: number; payload: HookPayload }[] = [];
  let snapshot: FeedSnapshot = {
    cards: [],
    status: {
      preparing: false,
      waiting: 0,
      modelUnavailable: false,
      capsReached: [],
      budget: { haikuUsd: { used: 0, limit: 1 }, builderCalls: { used: 0, limit: 1 }, videos: { used: 0, limit: 1 } },
      sessionEnded: false,
      logWriteFailed: false,
      modelName: "Haiku",
    },
  };
  const driver = new DemoDriver({
    intake: { accept: async (payload) => (accepted.push({ at: clock.now(), payload: payload as HookPayload }), { kind: "ignored", reason: "no-repo" }) },
    orchestrator: { snapshot: () => snapshot, idle: async () => undefined },
    clock,
    config: config(),
    repoRoot: REPO,
    appDataDir: APP_DATA,
    turns,
  });
  return {
    clock,
    accepted,
    driver,
    setSnapshot: (change: (s: FeedSnapshot) => FeedSnapshot) => (snapshot = change(snapshot)),
    events: () => accepted.map((a) => a.payload.hook_event_name),
  };
}

describe("demoTurnPayloads", () => {
  it("builds recorded-shaped hook payloads that pass HookPayload, inside the demo repo (property)", () => {
    const arbTurn = fc.record({
      prompt: fc.string(),
      edits: fc.array(fc.record({ tool: fc.constantFrom("Write" as const, "Edit" as const), file: fc.stringMatching(/^[a-z]+(\/[a-z]+)*\.js$/) }), { maxLength: 4 }),
      endMessage: fc.string(),
    });
    fc.assert(
      fc.property(arbTurn, fc.nat(1_000), (turn, n) => {
        const payloads = demoTurnPayloads(turn, n, { repoRoot: REPO, appDataDir: APP_DATA, config: CONFIG });
        expect(payloads.map((p) => p.hook_event_name)).toEqual(["UserPromptSubmit", ...turn.edits.map(() => "PostToolUse"), "Stop"]);
        for (const payload of payloads) {
          expect(check(HookPayload, payload).ok).toBe(true);
          expect(payload.cwd).toBe(REPO);
          if (payload.hook_event_name === "PostToolUse") expect(String(payload.tool_input["file_path"]).startsWith(`${REPO}/`)).toBe(true);
          if (payload.hook_event_name === "Stop") expect(payload.transcript_path.startsWith(`${APP_DATA}/`)).toBe(true);
        }
      }),
    );
  });

  it("every scripted file exists in the bundled demo repo", async () => {
    const { existsSync } = await import("node:fs");
    for (const turn of DEMO_SESSION.turns) for (const edit of turn.edits) expect(existsSync(`resources/demo-repo/${edit.file}`), edit.file).toBe(true);
  });
});

describe("DemoDriver", () => {
  it("plays a turn as Claude Code would: prompt, edits, then Stop, with a pause between events", async () => {
    const { clock, driver, accepted, events } = harness();
    driver.start();
    await clock.advance(0);
    expect(events()).toEqual(["UserPromptSubmit"]);
    await clock.advance(100);
    expect(events()).toEqual(["UserPromptSubmit", "PostToolUse"]);
    await clock.advance(200);
    expect(events()).toEqual(["UserPromptSubmit", "PostToolUse", "PostToolUse", "Stop"]);
    expect(accepted.map((a) => a.at - accepted[0]!.at)).toEqual([0, 100, 200, 300]);
    driver.stop();
  });

  it("waits for the student to close every card before the next turn, then pauses", async () => {
    const { clock, driver, events, setSnapshot } = harness();
    setSnapshot((s) => ({ ...s, cards: [card("open")] }));
    driver.start();
    await clock.advance(300);
    expect(events().filter((e) => e === "Stop")).toHaveLength(1);
    await clock.advance(5_000);
    expect(events().filter((e) => e === "UserPromptSubmit")).toHaveLength(1);
    setSnapshot((s) => ({ ...s, cards: [card("closed")], status: { ...s.status, preparing: true } }));
    await clock.advance(5_000);
    expect(events().filter((e) => e === "UserPromptSubmit")).toHaveLength(1);
    setSnapshot((s) => ({ ...s, status: { ...s.status, preparing: false } }));
    await clock.advance(50);
    await clock.advance(999);
    expect(events().filter((e) => e === "UserPromptSubmit")).toHaveLength(1);
    await clock.advance(1);
    expect(events().filter((e) => e === "UserPromptSubmit")).toHaveLength(2);
    driver.stop();
  });

  it("starts once however often the window opens its feed, and stops at End session", async () => {
    const { clock, driver, events, setSnapshot } = harness();
    driver.start();
    driver.start();
    await clock.advance(300);
    expect(events().filter((e) => e === "UserPromptSubmit")).toHaveLength(1);
    setSnapshot((s) => ({ ...s, status: { ...s.status, sessionEnded: true } }));
    await clock.advance(10_000);
    expect(events().filter((e) => e === "UserPromptSubmit")).toHaveLength(1);
    expect(await driver.finished()).toBe("session-ended");
  });

  it("plays nothing more once stopped (Quit)", async () => {
    const { clock, driver, events } = harness();
    driver.start();
    await clock.advance(0);
    driver.stop();
    await clock.advance(10_000);
    expect(events()).toEqual(["UserPromptSubmit"]);
    expect(await driver.finished()).toBe("stopped");
  });

  it("ends after the last scripted turn", async () => {
    const { clock, driver } = harness(DEMO_SESSION.turns.slice(0, 1));
    driver.start();
    await clock.advance(10_000);
    expect(await driver.finished()).toBe("script-done");
  });
});
