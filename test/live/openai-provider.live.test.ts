/**
 * Live checks for the OpenAI provider spike (spike/openai): PiTutorModel built the way app.ts builds
 * it for `provider: "openai"`, against the real OpenAI API through the pi SDK.
 *
 * - The refused-key check always runs and costs nothing: a made-up key must come back as a
 *   non-retriable server error, which the setup screen shows as "key rejected". It proves pi found
 *   gpt-6-luna, set the key and reached api.openai.com.
 * - The real-call checks run only when `.env` holds OPENAI_API_KEY (read with Pi's own `readEnv`,
 *   never put into process.env). They cost a fraction of a cent.
 * Run with `npm run test:live:openai`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readEnv } from "../../src/main/env";
import { NodeFileSystem, systemClock } from "../../src/main/ports";
import { PiTutorModel } from "../../src/main/tutor/pi-tutor-model";
import { CONFIG } from "../../src/shared/config";
import { ApiKeyCheckReply, ChecklistJudgement } from "../../src/shared/schemas";
import { fillTemplate } from "../../src/shared/template";

const workDir = mkdtempSync(join(tmpdir(), "pi-openai-live-"));
afterAll(() => rmSync(workDir, { recursive: true, force: true }));

const openai = (apiKey: string) =>
  new PiTutorModel({ apiKey, provider: "openai", modelId: CONFIG.model.providers.openai.id, retry: { maxRetries: 0, backoffMs: [] }, workDir, clock: systemClock, config: CONFIG });
const keyCheck = { system: CONFIG.prompts.apiKeyCheckSystem, user: CONFIG.prompts.apiKeyCheckUser, maxTokens: CONFIG.maxTokens.apiKeyCheck };
const signal = () => AbortSignal.timeout(CONFIG.timeouts.generateJsonMs);

const env = await readEnv(join(process.cwd(), CONFIG.setup.envFileName), new NodeFileSystem());
const realKey = env.ok && env.value.provider === "openai" ? env.value.apiKey : undefined;

describe("PiTutorModel on OpenAI (live)", () => {
  it("a made-up key reaches OpenAI and is refused as a non-retriable server error (setup shows: key rejected)", async () => {
    const result = await openai("sk-proj-not-a-real-key-000000000000").generateJson(ApiKeyCheckReply, keyCheck, signal());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      console.log("OpenAI refusal:", result.error.kind, result.error.message.slice(0, 160));
      expect(result.error).toMatchObject({ kind: "server", retriable: false });
      expect(result.error.message).toMatch(/401|api.?key|auth/i);
    }
  });

  it.skipIf(realKey === undefined)("answers the setup key check with schema-valid JSON and a dollar cost", async () => {
    const result = await openai(realKey ?? "").generateJson(ApiKeyCheckReply, keyCheck, signal());
    expect(result).toMatchObject({ ok: true, value: { value: { ok: true } } });
    if (result.ok) console.log("key check usage:", result.value.usage);
  });

  it.skipIf(realKey === undefined)("grades a checklist answer with points drawn from the checklist", async () => {
    const checklist = ["A user can have several tabs open at once", "Each tab is its own socket"];
    const user = fillTemplate(CONFIG.prompts.checklistGradingUser, {
      prompt: "Why does the hub keep a Set of sockets per user?",
      checklist: checklist.map((p) => `- ${p}`).join("\n"),
      filePath: "src/hub.js",
      snippet: "this.byUser = new Map(); // userId -> Set of sockets (one per open tab)",
      answer: "Because one person can have the chat open in a few tabs, and each tab has its own connection.",
    });
    const result = await openai(realKey ?? "").generateJson(ChecklistJudgement, { system: CONFIG.prompts.checklistGradingSystem, user, maxTokens: CONFIG.maxTokens.checklistGrading }, signal());
    expect(result.ok).toBe(true);
    if (result.ok) {
      console.log("grading:", result.value.value, result.value.usage);
      for (const point of [...result.value.value.hit, ...result.value.value.missed]) expect(checklist).toContain(point);
    }
  });
});
