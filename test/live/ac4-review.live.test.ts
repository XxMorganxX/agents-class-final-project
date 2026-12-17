/**
 * AC-4 generation run (CQ3, US-24 [review]): generate 20 keyed exercises from the recorded hook
 * fixtures with real Haiku and the real Builder, and write a review sheet for teammates to mark.
 * AC-4 itself is the hand review of that sheet (90% or more correct keys); this run only makes it.
 *
 * Repos: the recorded session's repo, rebuilt from its Write and Edit payloads, and the bundled demo
 * repo (the recorded session is small, so it alone gives few exercises). Each repo gets the recorded
 * prompt and its files as one ended turn; the learning record is simulated the way U5 will keep it.
 *
 * Each repo gets its own app and so its own session caps ($0.25 Haiku, 15 Builder calls), and the run
 * stops at MAX_USD of Haiku in all. The small recorded repo gives at most half of the exercises, so
 * it isn't asked the same few things again. Run only with `npm run test:live`.
 * Output: out/ac4/ac4-review-<time>.md (gitignored). Not run in the spike.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createApp, type App } from "../../src/main/app";
import { questionKeyOf } from "../../src/main/builder-bridge/answer-key";
import type { AlreadyAskedQuestion, ConceptSummaryForAgent } from "../../src/main/learning-record/agent-summary";
import { recordedPayload, recordedSession } from "../fixtures/hooks";
import { keyedExercise, materializeRecordedRepo, reviewSheet, type KeyedExercise } from "./ac4-harness";

const TARGET = 20;
const MAX_RUNS_PER_REPO = 45;
const MAX_USD = 0.12;
const DEMO_REPO = fileURLToPath(new URL("../../resources/demo-repo", import.meta.url));
const work = mkdtempSync(join(tmpdir(), "pi-ac4-"));
const apps: App[] = [];

afterAll(async () => {
  for (const app of apps) await app.stop();
  rmSync(work, { recursive: true, force: true });
});

function recordedRepo(): string {
  const root = join(work, "recorded-repo");
  for (const [path, text] of Object.entries(materializeRecordedRepo(recordedSession()))) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function demoRepoCopy(): string {
  const root = join(work, "demo-repo");
  cpSync(DEMO_REPO, root, { recursive: true });
  return root;
}

describe("AC-4 exercise generation (live)", () => {
  it(`generates ${TARGET} keyed exercises from the recorded fixtures and writes the review sheet`, { timeout: 30 * 60_000 }, async () => {
    const prompt = recordedPayload("user-prompt-submit");
    const studentPrompt = prompt.hook_event_name === "UserPromptSubmit" ? prompt.prompt : "";
    const exercises: KeyedExercise[] = [];
    let runs = 0;
    let usd = 0;
    const outcomes: string[] = [];

    for (const [upTo, repoRoot, fileChanges, prompts] of [
      [TARGET / 2, recordedRepo(), Object.keys(materializeRecordedRepo(recordedSession())), [studentPrompt]],
      [TARGET, demoRepoCopy(), ["src/hub.js", "src/server.js", "src/messages.js", "src/heartbeat.js"], ["Build a small WebSocket chat server with a hub"]],
    ] as const) {
      const app = createApp({ apiKey: process.env.ANTHROPIC_API_KEY ?? "", appDataDir: join(work, `appdata-${apps.length}`), repoRoot, demoMode: false, hookServerPort: "off" });
      apps.push(app);
      const started = await app.start();
      if (!started.ok) throw new Error(`Pi didn't start: ${JSON.stringify(started.error)}`);
      const core = app.core;
      const concepts = new Map<string, ConceptSummaryForAgent>();
      const asked: AlreadyAskedQuestion[] = [];

      for (let i = 0; i < MAX_RUNS_PER_REPO && exercises.length < upTo; i++) {
        if (usd + core.ledger.snapshot().used.haikuUsd >= MAX_USD) break;
        runs += 1;
        const outcome = await core.tutor.agent.run(
          {
            trigger: { kind: "builder-activity", fileChanges: [...fileChanges], prompts: [...prompts], turnEnded: true, testRuns: [] },
            recordSummary: { concepts: [...concepts.values()], alreadyAsked: [...asked] },
            turn: { exercisesAllowed: true, exercisesLeft: 2 },
            videosAvailable: false,
          },
          new AbortController().signal,
        );
        if (outcome.kind === "cap-reached") break;
        outcomes.push(outcome.kind === "shown" ? outcome.card.type : outcome.kind === "dropped" ? `dropped:${outcome.reason}` : outcome.kind);
        if (outcome.kind !== "shown") continue;
        const card = outcome.card;
        // A stand-in for U5: a concept seen once is "practice"; every question is "already asked" and
        // answered, so it lets the concept be explained again (RUN-5).
        const isExercise = core.registry.get(card.type)?.isExercise === true;
        const explainedWith = isExercise ? [] : [...(concepts.get(card.concept)?.explainedWith ?? []), card.type];
        concepts.set(card.concept, { concept: card.concept, label: "shaky", nextLessonHint: "practice", explainedWith });
        const key = core.registry.get(card.type)?.answerKey?.(card.fields);
        if (key !== undefined) asked.push({ concept: card.concept, question: key.question, questionKey: questionKeyOf(key.question), skipped: false });
        const exercise = keyedExercise(card, core.registry);
        if (exercise !== undefined) exercises.push(exercise);
      }
      usd += core.ledger.snapshot().used.haikuUsd;
    }

    const outDir = fileURLToPath(new URL("../../out/ac4", import.meta.url));
    mkdirSync(outDir, { recursive: true });
    const generatedAt = new Date().toISOString();
    const sheetPath = join(outDir, `ac4-review-${generatedAt.replace(/[:.]/g, "-")}.md`);
    writeFileSync(sheetPath, reviewSheet(exercises.slice(0, TARGET), { generatedAt, runs, usd }));
    console.log(`AC-4 review sheet: ${sheetPath} (${exercises.length} exercises, ${runs} runs, $${usd.toFixed(4)})`);
    console.log(`Outcomes: ${JSON.stringify(outcomes)}`);
    expect(exercises.length).toBeGreaterThan(0);
  });
});
