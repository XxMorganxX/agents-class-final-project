/**
 * Everything a user reads says "Vibe Killer" (U6 NAM-1). Names other things depend on stay "pi"
 * (NAM-2): /pi:start, pi@pi-sidecar, Pi.app and its data folder, pi-hook.mjs, the PI_ settings.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { describeStartupError } from "../../src/main/app";
import { CONFIG } from "../../src/shared/config";

const NAME = "Vibe Killer";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** The app called "Pi" in running text. The bundle, the data folder and another product's name are fine. */
const oldName = (text: string) => text.replace(/Pi\.app|Application Support\/Pi\b|Pi\.dmg|Pi coding agent/g, "").match(/[^\n]*\bPi\b[^\n]*/g) ?? [];
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

const tsxUnder = (folder: string) =>
  (readdirSync(join(ROOT, folder), { recursive: true }) as string[]).filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx")).map((file) => join(folder, file));

describe("the app's name (NAM-1)", () => {
  it("is in the window's title and top bar", () => {
    expect(CONFIG.window.title).toBe(NAME);
    expect(read("index.html")).toContain(`<title>${NAME}</title>`);
    expect(read("src/renderer/chrome.tsx")).toContain(`<span className="logo">${NAME}</span>`);
  });

  it("is in every window, setup and card text", () => {
    expect(oldName(JSON.stringify([CONFIG.windowText, CONFIG.setupText, CONFIG.sessionText], null, 1))).toEqual([]);
    // main.tsx's only text is a developer's error about the preload script.
    const files = [...tsxUnder("src/renderer"), ...tsxUnder("src/components")].filter((file) => !file.endsWith("main.tsx"));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) expect(oldName(withoutComments(read(file))), file).toEqual([]);
  });

  it("is in every startup error", () => {
    const errors: Parameters<typeof describeStartupError>[0][] = [
      { kind: "config-invalid", problems: ["caps"] },
      { kind: "missing-env", variable: "ANTHROPIC_API_KEY or OPENAI_API_KEY" },
      { kind: "unknown-provider", variable: "PI_MODEL_PROVIDER", value: "x", known: ["anthropic", "openai"] },
      { kind: "port-in-use" },
      { kind: "hook-server-failed" },
      { kind: "app-data-unavailable", path: "/data" },
      { kind: "stopped" },
    ];
    for (const error of errors) {
      expect(describeStartupError(error)).toContain(NAME);
      expect(oldName(describeStartupError(error))).toEqual([]);
    }
    expect(read("src/main/electron-main.ts")).toContain(`"${NAME} can't start"`);
  });

  it("is in what Claude Code shows: the launcher's messages, the command and the plugin's descriptions", () => {
    for (const file of ["plugin/bin/pi-launch.mjs", "plugin/commands/start.md", "plugin/hooks/hooks.json", "plugin/.claude-plugin/plugin.json", ".claude-plugin/marketplace.json"]) {
      expect(read(file), file).toContain(NAME);
      expect(oldName(withoutComments(read(file))), file).toEqual([]);
    }
  });

  it("is in the installer's messages, package.json and .env.example", () => {
    const installer = read("scripts/install-mac.sh").replace(/^#.*$/gm, "").replace('APP_NAME="Pi"', "");
    expect(installer).toContain(`${NAME} is installed`);
    expect(oldName(installer)).toEqual([]);
    const pkg = JSON.parse(read("package.json")) as { description: string; productName: string };
    expect(pkg.description).toContain(NAME);
    expect(pkg.productName).toBe("Pi"); // Pi.app and its data folder keep their name (NAM-2).
    expect(oldName(read(".env.example"))).toEqual([]);
  });

  it("is what the agent is told it is called, with the name the rest of its instructions use (NAM-3)", () => {
    expect(CONFIG.prompts.agentSystem.startsWith(`You are ${NAME} (called Pi in these instructions), a teaching assistant`)).toBe(true);
  });
});
