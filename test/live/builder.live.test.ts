/**
 * Live check for C14 (unit-of-work.md U3 "`claude -p` verdicts"): the real, read-only `claude -p`
 * against the bundled demo repo. Uses the student's Claude Code login, never Pi's key (two calls).
 * Run only with `npm run test:live`. Not run in the spike.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createApp, type App } from "../../src/main/app";

const DEMO_REPO = fileURLToPath(new URL("../../resources/demo-repo", import.meta.url));
const appData = mkdtempSync(join(tmpdir(), "pi-live-builder-"));
let app: App | undefined;

async function builder() {
  if (app === undefined) {
    app = createApp({ appDataDir: appData, repoRoot: DEMO_REPO, demoMode: false, hookServerPort: "off" });
    const result = await app.start();
    if (!result.ok) throw new Error(`Pi didn't start: ${JSON.stringify(result.error)}`);
  }
  return app.core.tutor.builder;
}

afterAll(async () => {
  await app?.stop();
  rmSync(appData, { recursive: true, force: true });
});

const question = "Bob has two tabs open and Alice sends one message. How many times is socket.send called?\nA. Once\nB. Twice\nC. Three times\nD. Zero times";

describe("ClaudeCliBuilderBridge against real claude -p (live)", () => {
  it("agrees with a right key and hands back a receipt", async () => {
    const bridge = await builder();
    const result = await bridge.checkAnswerKey({ question, key: "B. Twice", filePaths: ["src/hub.js"] }, new AbortController().signal);
    expect(result.ok && result.value.verdict).toBe("agrees");
    if (result.ok) expect(bridge.getReceipt(result.value.receiptId)).toEqual(result.value);
  });

  it("disagrees with a wrong key", async () => {
    const bridge = await builder();
    const result = await bridge.checkAnswerKey({ question, key: "A. Once", filePaths: ["src/hub.js"] }, new AbortController().signal);
    expect(result.ok && result.value.verdict).toBe("disagrees");
  });
});
