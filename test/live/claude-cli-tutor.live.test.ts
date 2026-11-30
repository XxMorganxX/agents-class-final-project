/**
 * Live checks for the CLI tutor spike: Pi's real JSON calls through the real `claude -p` on this
 * machine's Claude Code login (a subscription works; no API key is read). The app is built through
 * `createApp` with PI_JSON_VIA_CLAUDE_CLI=1, so the composition root's wiring is what runs. The key
 * passed in is a placeholder: no card-writing run happens here, so the pi SDK is never called.
 * Run with `npm run test:live:cli`.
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
const appData = mkdtempSync(join(tmpdir(), "pi-cli-live-"));
const timings: Record<string, number> = {};
let app: App | undefined;

async function started(): Promise<App> {
  if (app !== undefined) return app;
  process.env[CONFIG.claudeCliTutor.envFlag] = "1";
  app = createApp({ apiKey: "placeholder-not-used", appDataDir: appData, repoRoot: DEMO_REPO, demoMode: false, hookServerPort: "off" });
  const result = await app.start();
  if (!result.ok) throw new Error(`Pi didn't start: ${JSON.stringify(result.error)}`);
  return app;
}

async function timed<T>(name: string, call: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await call();
  } finally {
    timings[name] = Math.round(performance.now() - start);
  }
}

afterAll(async () => {
  console.log("claude -p call times (ms):", timings);
  await app?.stop();
  rmSync(appData, { recursive: true, force: true });
});

const signal = () => new AbortController().signal;

describe("ClaudeCliTutorModel against the real claude -p (live)", () => {
  it("answers the setup check with schema-valid JSON and charges nothing to the Haiku cap", async () => {
    const core = (await started()).core;
    const result = await timed("setup-check", () =>
      core.tutor.model.generateJson(ApiKeyCheckReply, { system: CONFIG.prompts.apiKeyCheckSystem, user: CONFIG.prompts.apiKeyCheckUser, maxTokens: CONFIG.maxTokens.apiKeyCheck }, signal()),
    );
    expect(result).toEqual({ ok: true, value: expect.objectContaining({ value: { ok: true } }) });
    expect(core.ledger.snapshot().used.haikuUsd).toBe(0);
  });

  it("returns a checklist judgement drawn from the checklist", async () => {
    const { tutor } = (await started()).core;
    const checklist = ["A user can have several tabs open at once", "Each tab is its own socket"];
    const user = fillTemplate(CONFIG.prompts.checklistGradingUser, {
      prompt: "Why does the hub keep a Set of sockets per user?",
      checklist: checklist.map((p) => `- ${p}`).join("\n"),
      filePath: "src/hub.js",
      snippet: "this.byUser = new Map(); // userId -> Set of sockets (one per open tab)",
      answer: "Because one person can have the chat open in a few tabs, and each tab has its own connection.",
    });
    const result = await timed("checklist", () => tutor.model.generateJson(ChecklistJudgement, { system: CONFIG.prompts.checklistGradingSystem, user, maxTokens: CONFIG.maxTokens.checklistGrading }, signal()));
    expect(result.ok).toBe(true);
    if (result.ok) for (const point of [...result.value.value.hit, ...result.value.value.missed]) expect(checklist).toContain(point);
  });

  it("the written-response grader gives got-it to a full answer and not-yet to a wrong one", async () => {
    const core = (await started()).core;
    const grade = core.registry.get("written-response")?.grade;
    if (grade === undefined) throw new Error("written-response has no grader");
    const fields = {
      prompt: "In your own words: why does the hub keep a Set of sockets for each user?",
      checklist: ["A user can have several tabs open at once", "Each tab is its own socket"],
      codeRef: { filePath: "src/hub.js", startLine: 7, endLine: 18 },
    };
    const good = await timed("grade-good", () => grade({ fields, response: { text: "A user may open several tabs, and every tab is a separate socket, so one user needs a set of them." }, model: core.tutor.model, signal: signal() }));
    const bad = await timed("grade-bad", () => grade({ fields, response: { text: "It makes the server faster." }, model: core.tutor.model, signal: signal() }));
    expect(good.ok && good.value).toMatchObject({ kind: "checklist", verdict: "got-it" });
    expect(bad.ok && bad.value).toMatchObject({ kind: "checklist", verdict: "not-yet" });
  });
});
