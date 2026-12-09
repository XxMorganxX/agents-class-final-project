/**
 * Live checks for U3's model side (unit-of-work.md U3 "Live check"): real Haiku 5.5 through
 * BudgetedTutorModel(PiTutorModel). Costs a few cents. Run only with `npm run test:live` (reads .env).
 * Not run in the spike: no key existed when it was written.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createApp, type App } from "../../src/main/app";
import { CONFIG } from "../../src/shared/config";
import { ApiKeyCheckReply, ChecklistJudgement } from "../../src/shared/schemas";
import { fillTemplate } from "../../src/shared/template";

const DEMO_REPO = fileURLToPath(new URL("../../resources/demo-repo", import.meta.url));
const appData = mkdtempSync(join(tmpdir(), "pi-live-"));
let app: App | undefined;

async function started(): Promise<App> {
  if (app !== undefined) return app;
  app = createApp({ apiKey: process.env.ANTHROPIC_API_KEY ?? "", appDataDir: appData, repoRoot: DEMO_REPO, demoMode: false, hookServerPort: "off" });
  const result = await app.start();
  if (!result.ok) throw new Error(`Pi didn't start: ${JSON.stringify(result.error)}`);
  return app;
}

afterAll(async () => {
  await app?.stop();
  rmSync(appData, { recursive: true, force: true });
});

const signal = () => new AbortController().signal;

describe("PiTutorModel against real Haiku (live)", () => {
  it("answers the API-key check with schema-valid JSON", async () => {
    const { tutor } = (await started()).core;
    const result = await tutor.model.generateJson(ApiKeyCheckReply, { system: CONFIG.prompts.apiKeyCheckSystem, user: CONFIG.prompts.apiKeyCheckUser, maxTokens: CONFIG.maxTokens.apiKeyCheck }, signal());
    expect(result).toEqual({ ok: true, value: expect.objectContaining({ value: { ok: true } }) });
  });

  it("generateJson returns a checklist judgement drawn from the checklist (the U4 grader's call)", async () => {
    const { tutor } = (await started()).core;
    const checklist = ["A user can have several tabs open at once", "Each tab is its own socket"];
    const user = fillTemplate(CONFIG.prompts.checklistGradingUser, {
      prompt: "Why does the hub keep a Set of sockets per user?",
      checklist: checklist.map((p) => `- ${p}`).join("\n"),
      filePath: "src/hub.js",
      snippet: "this.byUser = new Map(); // userId -> Set of sockets (one per open tab)",
      answer: "Because one person can have the chat open in a few tabs, and each tab has its own connection.",
    });
    const result = await tutor.model.generateJson(ChecklistJudgement, { system: CONFIG.prompts.checklistGradingSystem, user, maxTokens: CONFIG.maxTokens.checklistGrading }, signal());
    expect(result.ok).toBe(true);
    if (result.ok) for (const point of [...result.value.value.hit, ...result.value.value.missed]) expect(checklist).toContain(point);
  });

  it("the written-response grader gives got-it to a full answer and not-yet to a wrong one (CQ4)", async () => {
    const core = (await started()).core;
    const grade = core.registry.get("written-response")?.grade;
    if (grade === undefined) throw new Error("written-response has no grader");
    const fields = {
      prompt: "In your own words: why does the hub keep a Set of sockets for each user?",
      checklist: ["A user can have several tabs open at once", "Each tab is its own socket"],
      codeRef: { filePath: "src/hub.js", startLine: 7, endLine: 18 },
    };
    const good = await grade({ fields, response: { text: "A user may open several tabs, and every tab is a separate socket, so one user needs a set of them." }, model: core.tutor.model, signal: signal() });
    const bad = await grade({ fields, response: { text: "It makes the server faster." }, model: core.tutor.model, signal: signal() });
    expect(good.ok && good.value).toMatchObject({ kind: "checklist", verdict: "got-it" });
    expect(bad.ok && bad.value).toMatchObject({ kind: "checklist", verdict: "not-yet" });
  });

  it("one agent run on a fixture trigger ends in a defined outcome within the run's budget", async () => {
    const core = (await started()).core;
    const before = core.ledger.snapshot().used.haikuUsd;
    const outcome = await core.tutor.agent.run(
      {
        trigger: { kind: "builder-activity", fileChanges: ["src/hub.js"], prompts: ["Add a broadcast that skips the sender"], turnEnded: true, testRuns: [] },
        recordSummary: { concepts: [], alreadyAsked: [] },
        turn: { exercisesAllowed: true, exercisesLeft: 2 },
        videosAvailable: false,
      },
      signal(),
    );
    expect(["shown", "nothing-to-teach", "dropped", "step-limit"]).toContain(outcome.kind);
    if (outcome.kind === "shown") expect(outcome.card.type).toBe("prediction");
    expect(core.ledger.snapshot().used.haikuUsd - before).toBeLessThanOrEqual(CONFIG.budget.reserveUsd.agentRun * 3);
  });
});
