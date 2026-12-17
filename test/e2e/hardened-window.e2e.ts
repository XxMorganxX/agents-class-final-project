/**
 * Smoke test for U1a's window: it opens, and it is locked down (NFR-5.1, US-10).
 * U6 adds the demo-flow test (fixture hook event -> quiz card -> answer -> feedback) beside it.
 */
import { _electron as electron, expect, test } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("opens one hardened window with a strict CSP, bundled fonts and no Node in the page", async () => {
  const appData = mkdtempSync(join(tmpdir(), "pi-e2e-appdata-"));
  // Demo mode: without it Pi needs ANTHROPIC_API_KEY in .env and would stop at the missing-key dialog (US-01).
  const app = await electron.launch({ args: ["."], env: { ...process.env, PI_APP_DATA_DIR: appData, PI_FAKE_MODEL: "1" } });
  try {
    const page = await app.firstWindow();
    await expect(page.getByText("Vibe Killer", { exact: true })).toBeVisible();
    expect(await page.title()).toBe("Vibe Killer");

    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|https?:/);

    expect(await page.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe("undefined");
    expect(await page.evaluate(() => typeof (globalThis as { process?: unknown }).process)).toBe("undefined");
    expect(await page.evaluate(() => window.open("https://example.com/") === null)).toBe(true);
    expect(await page.evaluate(() => fetch("https://example.com/").then(() => "fetched", () => "blocked"))).toBe("blocked");

    const fontsLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return ["700 20px 'Bricolage Grotesque'", "400 15px 'DM Sans'"].map((font) => document.fonts.check(font));
    });
    expect(fontsLoaded).toEqual([true, true]);

    // getLastWebPreferences exists at run time but isn't in Electron 45's type definitions.
    const prefs = await app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]?.webContents as unknown as { getLastWebPreferences(): unknown } | undefined;
      return contents?.getLastWebPreferences();
    });
    expect(prefs).toMatchObject({ contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false });

    const before = page.url();
    await page.evaluate(() => {
      window.location.href = "https://example.com/";
    });
    await page.waitForTimeout(500);
    expect(page.url()).toBe(before);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  } finally {
    await app.close();
    rmSync(appData, { recursive: true, force: true });
  }
});
