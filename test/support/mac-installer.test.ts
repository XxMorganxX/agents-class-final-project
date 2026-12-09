/**
 * The Mac installer (scripts/install-mac.sh) agrees with the Forge config and Pi's config, and is
 * valid shell. Building and installing the app is checked by running it (tasks/mac-installer.md).
 */
import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import forgeConfig from "../../forge.config";
import { nodeSpawn } from "../../src/main/ports";
import { CONFIG } from "../../src/shared/config";

const SCRIPT = fileURLToPath(new URL("../../scripts/install-mac.sh", import.meta.url));
const script = readFileSync(SCRIPT, "utf8");
const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8")) as { productName: string; scripts: Record<string, string> };

describe("the Mac installer", () => {
  it("is executable, valid bash, and run by npm run install:mac", async () => {
    expect(statSync(SCRIPT).mode & 0o111).not.toBe(0);
    expect(await nodeSpawn("bash", ["-n", SCRIPT], { cwd: process.cwd(), timeoutMs: 10_000 })).toMatchObject({ kind: "exited", exitCode: 0 });
    expect(pkg.scripts["install:mac"]).toBe("bash scripts/install-mac.sh");
    expect(pkg.scripts["dist:mac"]).toContain("--dmg");
  });

  it("uses the app name and bundle ID the Forge config packages with", () => {
    expect(script).toContain(`APP_NAME="${forgeConfig.packagerConfig?.name}"`);
    expect(script).toContain(`BUNDLE_ID="${forgeConfig.packagerConfig?.appBundleId}"`);
    expect(forgeConfig.packagerConfig?.name).toBe(pkg.productName);
  });

  it("puts .env where the installed app reads it: Electron's app-data folder for productName", () => {
    expect(script).toContain('APP_DATA="$HOME/Library/Application Support/$APP_NAME"');
    expect(script).toContain(`ENV_FILE="${CONFIG.setup.envFileName}"`);
  });

  it("packs what an installed Pi needs beside the Vite build", () => {
    const ignore = forgeConfig.packagerConfig?.ignore as (file: string) => boolean;
    for (const kept of ["/.vite/build/electron-main.cjs", "/resources/pi-hook.mjs", "/resources/demo-repo/src/hub.js", "/node_modules/@earendil-works/pi-ai/package.json", "/package.json"]) expect(ignore(kept)).toBe(false);
    for (const left of ["/src/main/app.ts", "/.env", "/test/fakes/index.ts", "/aidlc-docs/audit.md", "/out/Pi.dmg"]) expect(ignore(left)).toBe(true);
  });
});
