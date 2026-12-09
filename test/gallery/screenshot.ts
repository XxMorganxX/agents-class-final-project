/**
 * Screenshots the built card gallery in headless Chromium under the window's strict CSP.
 * Usage: node test/gallery/screenshot.ts <built gallery dir> <png path>
 * Set PI_CHROMIUM to a Chromium executable when Playwright's own browser isn't downloaded.
 *
 * Files are served from disk through request routing on a fake origin (no server process). Any
 * request elsewhere is aborted and reported, as is every CSP violation, so Mermaid's behaviour under
 * the CSP is visible.
 */
import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const [dir, png] = process.argv.slice(2);
if (dir === undefined || png === undefined) throw new Error("usage: screenshot.ts <dir> <png>");

const ORIGIN = "http://pi.test";
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
};

const browser = await chromium.launch({ executablePath: process.env["PI_CHROMIUM"] });
const offOrigin: string[] = [];
const violations: string[] = [];
const errors: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1860, height: 1000 } });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) {
      offOrigin.push(url.href);
      return route.abort();
    }
    const path = normalize(join(dir, decodeURIComponent(url.pathname)));
    try {
      const body = await readFile(path);
      return route.fulfill({ body, contentType: TYPES[extname(path)] ?? "application/octet-stream" });
    } catch {
      return route.fulfill({ status: 404, body: "" });
    }
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => console.log(`CSP-VIOLATION ${e.violatedDirective} ${e.blockedURI}`));
  });
  page.on("console", (message) => {
    if (message.text().startsWith("CSP-VIOLATION")) violations.push(message.text());
    else if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto(`${ORIGIN}/index.html`);
  await page.waitForFunction(() => document.querySelectorAll(".card").length > 0 && document.querySelectorAll('[role="status"]').length === 0, null, {
    timeout: 30_000,
  });
  await page.waitForTimeout(500);
  const diagrams = await page.$$eval("img.diagram", (imgs) => imgs.map((img) => ({ width: (img as HTMLImageElement).naturalWidth, ok: (img as HTMLImageElement).complete })));
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
  await page.screenshot({ path: png, fullPage: true });
  // Group repeated messages so a noisy renderer doesn't hide the rest.
  const counted = (lines: readonly string[]) => {
    const counts = new Map<string, number>();
    for (const line of lines) counts.set(line.slice(0, 110), (counts.get(line.slice(0, 110)) ?? 0) + 1);
    return [...counts].map(([line, count]) => `${count}x ${line}`);
  };
  console.log(JSON.stringify({ diagrams, fonts: [...new Set(fonts)], violations: counted(violations), offOrigin, errors: counted(errors) }, null, 2));
} finally {
  await browser.close();
}
