/**
 * U6 verification: every card type the demo reaches, in the real window, screenshotted for comparison
 * with the Focus deck mock-up (design/03-focus-deck.png), plus the narrowest window the config allows.
 * Screenshots go to design/actual/deck-<type>.png. Demo mode, a throwaway app-data folder, no key.
 */
import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG } from "../../src/shared/config";

const ACTUAL = join("design", "actual");
const LESSON_TYPES = ["prediction", "explanation", "multiple-choice", "system-design-graph", "written-response", "data-graphic", "quick-time"];

test("demo mode: every lesson card type, the narrow window, End session and the summary", async () => {
  test.setTimeout(180_000);
  const appData = mkdtempSync(join(tmpdir(), "pi-e2e-cards-"));
  mkdirSync(ACTUAL, { recursive: true });
  const app = await electron.launch({ args: ["."], env: { ...process.env, PI_APP_DATA_DIR: appData, PI_FAKE_MODEL: "1" } });
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Review hooks" }).click();
    await page.getByRole("button", { name: "Install hooks" }).click();
    await page.getByRole("button", { name: "Continue" }).click();

    const seen = new Set<string>();
    let narrowChecked = false;
    const deadline = Date.now() + 120_000;
    while (LESSON_TYPES.some((type) => !seen.has(type))) {
      if (Date.now() > deadline) throw new Error(`timed out; card types seen: ${[...seen].join(", ")}`);
      const type = await currentType(page);
      if (type === undefined) {
        await page.waitForTimeout(250);
        continue;
      }
      if (!seen.has(type)) {
        seen.add(type);
        await settle(page);
        await page.screenshot({ path: join(ACTUAL, `deck-${type}.png`) });
        if (type === "multiple-choice" && !narrowChecked) {
          narrowChecked = true;
          await checkNarrowWindow(app, page);
        }
        if (type === "written-response") {
          await page.getByLabel("Your answer").fill("Each tab has its own socket, so only the closed one goes; the user stays connected.");
          await page.getByRole("button", { name: "Check my answer" }).click();
          await expect(page.locator("main.card .pill")).toBeVisible({ timeout: 15_000 });
          await settle(page);
          await page.screenshot({ path: join(ACTUAL, "deck-written-response-graded.png") });
        }
      }
      await moveOn(page);
    }
    expect([...seen].sort()).toEqual([...LESSON_TYPES].sort());

    // End session: the "after" predictions, then the summary as the last card.
    await page.getByRole("button", { name: "End session" }).click();
    const summaryDeadline = Date.now() + 60_000;
    for (;;) {
      if (Date.now() > summaryDeadline) throw new Error("no summary after End session");
      const type = await currentType(page);
      if (type === "session-summary") break;
      if (type === "prediction" && !seen.has("prediction-after")) {
        seen.add("prediction-after");
        await settle(page);
        await page.screenshot({ path: join(ACTUAL, "deck-prediction-after.png") });
      }
      if (type === undefined) await page.waitForTimeout(250);
      else await moveOn(page);
    }
    await settle(page);
    await page.screenshot({ path: join(ACTUAL, "deck-session-summary.png") });
    await expect(page.getByText("Session ended")).toBeVisible();
  } finally {
    await app.close();
    rmSync(appData, { recursive: true, force: true });
  }
});

async function currentType(page: Page): Promise<string | undefined> {
  const type = await page.locator("main.card[data-card-type]").first().getAttribute("data-card-type", { timeout: 1_000 }).catch(() => null);
  return type ?? undefined;
}

/** Reads, skips or moves past the current card, whichever its controls offer. */
async function moveOn(page: Page): Promise<void> {
  for (const name of ["Got it", "Next card", "Not now", "Skip"]) {
    const button = page.locator("main.card").getByRole("button", { name, exact: true });
    if (await button.first().isVisible().catch(() => false)) {
      await button.first().click();
      return;
    }
  }
  await page.waitForTimeout(250);
}

async function settle(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(350); // let card transitions finish before a screenshot
  await expectFooterItemsUnbroken(page);
}

/**
 * The mock-up's footer is one line: "Earlier cards (n)" and "n waiting · Haiku $x of $y" never
 * break inside themselves, even while the preparing indicator shows beside them.
 */
async function expectFooterItemsUnbroken(page: Page): Promise<void> {
  const broken = await page.evaluate(() =>
    [...document.querySelectorAll(".foot .foot-btn, .foot .foot-right > *")]
      .filter((el) => el.getBoundingClientRect().height > parseFloat(getComputedStyle(el).lineHeight || "18") * 1.5)
      .map((el) => el.textContent ?? ""),
  );
  expect(broken).toEqual([]);
}

/** The narrowest window the config allows: nothing may scroll sideways (D-82 open question). */
async function checkNarrowWindow(app: ElectronApplication, page: Page): Promise<void> {
  const { minWidth, minHeight, width, height } = CONFIG.window;
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(size.w, size.h), { w: minWidth, h: minHeight });
  await page.waitForTimeout(400);
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    const card = document.querySelector("main.card");
    const wide = [...document.querySelectorAll("main.card *")].filter((el) => el.getBoundingClientRect().right > (card?.getBoundingClientRect().right ?? 0) + 1);
    return {
      page: root.scrollWidth - root.clientWidth,
      card: card === null ? 0 : card.scrollWidth - card.clientWidth,
      wide: wide.map((el) => `${el.tagName.toLowerCase()}.${el.className}`).slice(0, 5),
    };
  });
  await page.screenshot({ path: join(ACTUAL, "deck-narrow-multiple-choice.png") });
  expect(overflow).toEqual({ page: 0, card: 0, wide: [] });
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0]?.setSize(size.w, size.h), { w: width, h: height });
  await page.waitForTimeout(400);
}
