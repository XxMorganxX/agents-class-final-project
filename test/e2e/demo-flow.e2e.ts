/**
 * U6's end-to-end check: the real Electron app in demo mode (scripted model and Builder, no key),
 * with a throwaway app-data folder. First-run setup with the hooks installed into the sandbox file,
 * then a scripted Claude Code turn (recorded-shaped hook events through C8 and C9) leads to a card in
 * the window, the student answers it, and the feedback shows. Screenshots go to design/actual/ and
 * design/actual-focus-deck.png for comparison with the Focus deck mock-up.
 */
import { _electron as electron, expect, test, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ACTUAL = join("design", "actual");

test("demo mode: setup, then a hook event leads to a card, an answer and feedback", async () => {
  test.setTimeout(90_000);
  const appData = mkdtempSync(join(tmpdir(), "pi-e2e-demo-"));
  mkdirSync(ACTUAL, { recursive: true });
  const app = await electron.launch({ args: ["."], env: { ...process.env, PI_APP_DATA_DIR: appData, PI_FAKE_MODEL: "1" } });
  try {
    const page = await app.firstWindow();

    // Frameless: no OS title bar, so the web contents fill the whole window (frameless requirement).
    const bounds = await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      return window === undefined ? undefined : { outer: window.getBounds(), content: window.getContentBounds() };
    });
    expect(bounds?.content).toEqual(bounds?.outer);

    // First launch: the setup screen, four steps in order; the hooks step fails until installed (US-02, US-04).
    const steps = page.locator("li.step");
    await expect(steps).toHaveCount(4);
    expect(await steps.evaluateAll((items) => items.map((li) => li.getAttribute("data-step")))).toEqual(["repo", "hooks", "claude-code", "api-key"]);
    await expect(page.locator('li.step[data-step="hooks"]')).toHaveAttribute("data-status", "fail");
    await page.getByRole("button", { name: "Review hooks" }).click();
    await expect(page.getByRole("group", { name: "Hook entries Vibe Killer adds" })).toContainText("PostToolUse");
    await page.getByRole("button", { name: "Install hooks" }).click();
    await expect(page.locator('li.step[data-step="hooks"]')).toHaveAttribute("data-status", "pass");
    const sandbox = JSON.parse(readFileSync(join(appData, "claude-settings.demo.json"), "utf8")) as { hooks: Record<string, unknown> };
    expect(Object.keys(sandbox.hooks).sort()).toEqual(["PostToolUse", "Stop", "UserPromptSubmit"]);
    await page.screenshot({ path: join(ACTUAL, "setup.png") });
    await page.getByRole("button", { name: "Continue" }).click();

    // The scripted turn: prompt, edits, Stop -> C8 -> C9 -> the tutor -> one card fills the window.
    const heading = page.getByRole("heading", { name: /Alice and Bob are both connected/ });
    await expect(heading).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("main.card .tag")).toHaveText("Prediction · before");
    await expect(page.getByRole("img", { name: /Card 1 of 1/ })).toBeVisible();
    await page.screenshot({ path: join(ACTUAL, "prediction-open.png") });

    // Answer, add what happened, and see the feedback.
    await page.getByRole("button", { name: /Both/ }).click();
    await page.getByRole("button", { name: "Lock in C" }).click();
    await page.getByLabel("What actually happened?").fill("Both");
    await page.getByRole("button", { name: "Add the result" }).click();
    await expect(page.locator("main.card .pill")).toHaveText("Right");
    await page.screenshot({ path: join(ACTUAL, "prediction-answered.png") });

    // Next card: the deck moves on; the answered card is in the drawer.
    await page.getByRole("button", { name: "Next card" }).click();
    await expect(page.getByRole("button", { name: "Earlier cards (1)" })).toBeVisible();
    await page.getByRole("button", { name: "Earlier cards (1)" }).click();
    await expect(page.getByRole("dialog", { name: "Earlier cards" })).toContainText("Prediction");
    await page.waitForTimeout(400); // let the sheet finish sliding in before the screenshot
    await page.screenshot({ path: join(ACTUAL, "drawer.png") });
    await page.getByRole("dialog", { name: "Earlier cards" }).getByRole("button", { name: "Close" }).click();

    // Later turns: read explanations and set other cards aside until a multiple-choice card comes,
    // then answer it wrong, as in the mock-up's main window.
    await untilMultipleChoice(page);
    await page.locator("main.card .opt").first().click();
    await expect(page.getByRole("button", { name: "Drill down" }).first()).toBeVisible();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300); // let the answer states finish their transition
    await page.screenshot({ path: join(ACTUAL, "multiple-choice-answered.png") });
    // The mock-up's main window is a multiple-choice card answered wrong: compare with this one.
    await page.screenshot({ path: join("design", "actual-focus-deck.png") });
    await captureNativeWindow(app, join(ACTUAL, "window-native.png"));

    // Settings: the watched folder, the sandboxed hooks, debug logging, no video toggle (R7).
    await page.getByRole("button", { name: "Settings" }).click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    await expect(settings).toContainText("demo-repo");
    await expect(settings).toContainText("Installed");
    await expect(settings).not.toContainText(/video/i);
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(ACTUAL, "settings.png") });
    await settings.getByRole("button", { name: "Close" }).click();
  } finally {
    await app.close();
    rmSync(appData, { recursive: true, force: true });
  }
});

async function untilMultipleChoice(page: Page): Promise<void> {
  const deadline = Date.now() + 45_000;
  for (;;) {
    if (Date.now() > deadline) throw new Error("no multiple-choice card arrived");
    const tag = (await page.locator("main.card .tag").first().textContent({ timeout: 1_000 }).catch(() => null)) ?? "";
    if (tag === "Multiple choice") return;
    const gotIt = page.getByRole("button", { name: "Got it", exact: true });
    const notNow = page.getByRole("button", { name: /^(Not now|Skip)$/ });
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
    else if (await notNow.first().isVisible().catch(() => false)) await notNow.first().click();
    else await page.waitForTimeout(250);
  }
}

/**
 * Best effort: a screenshot of the whole native window, so the macOS buttons inside Pi's top bar
 * show (a page screenshot holds only the web contents). Needs screen-recording permission for the
 * terminal; without it nothing is written and the test goes on.
 */
async function captureNativeWindow(app: Awaited<ReturnType<typeof electron.launch>>, path: string): Promise<void> {
  if (process.platform !== "darwin") return;
  const sourceId = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getMediaSourceId());
  const windowId = /^window:(\d+):/.exec(sourceId ?? "")?.[1];
  if (windowId !== undefined) spawnSync("screencapture", ["-x", "-o", `-l${windowId}`, path], { timeout: 5_000 });
}
