/**
 * US-33: "A test fails if a prompt string or cap value appears outside the config module."
 * The scanner is tested on synthetic files first, then run on every file under src/.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../../src/shared/config";
import { findConfigLeaks, guardedNumbers, type SourceFile } from "./config-leaks";

const file = (path: string, text: string): SourceFile => ({ path, text });

describe("findConfigLeaks", () => {
  it("flags a cap value written into code", () => {
    const leaks = findConfigLeaks([file("src/main/budget/ledger.ts", "export const limit = 0.25;\n")], CONFIG);
    expect(leaks).toEqual([expect.objectContaining({ path: "src/main/budget/ledger.ts", line: 1, kind: "number", value: "0.25" })]);
  });

  it("flags a timeout written with a digit separator", () => {
    const leaks = findConfigLeaks([file("src/main/x.ts", "const t = 1;\nsetTimeout(run, 15_000);\n")], CONFIG);
    expect(leaks).toEqual([expect.objectContaining({ line: 2, value: "15000" })]);
  });

  it("flags the Builder-call cap and the step limit", () => {
    const leaks = findConfigLeaks([file("src/main/x.ts", "if (calls > 15 || steps >= 8) stop();\n")], CONFIG);
    expect(leaks.map((l) => l.value).sort()).toEqual(["15", "8"]);
  });

  it("accepts a value marked with a config-ok reason on the same or previous line", () => {
    const text = "// config-ok: byte length of a SHA-256 hex digest, not a tunable\nconst hexLength = 64;\nconst port = 4780; // config-ok: example in a doc string\n";
    expect(findConfigLeaks([file("src/main/x.ts", text)], CONFIG)).toEqual([]);
  });

  it("ignores small integers that ordinary code uses everywhere", () => {
    expect(findConfigLeaks([file("src/main/x.ts", "const a = [0, 1, 2, 3].slice(1);\nif (parts.length > 1) go();\n")], CONFIG)).toEqual([]);
  });

  it("flags a small limit compared against a name that matches its tunable, like the exercise limit per turn", () => {
    const text = "if (exercisesThisTurn >= 2) drop();\nif (2 <= retries) stop();\nwhile (followUps < 2) ask();\n";
    const leaks = findConfigLeaks([file("src/main/session/cadence.ts", text)], CONFIG);
    expect(leaks.map((l) => `${l.line} ${l.value}`)).toEqual(["1 2", "2 2", "3 2"]);
  });

  it("flags a small limit declared as a constant named after its tunable", () => {
    const leaks = findConfigLeaks([file("src/main/x.ts", "const MAX_RETESTS = 1;\nconst videoCap = 3;\nconst offset = 2;\n")], CONFIG);
    expect(leaks.map((l) => `${l.line} ${l.value}`)).toEqual(["1 1", "2 3"]);
  });

  it("flags a small limit compared against a property access that names its tunable", () => {
    const leaks = findConfigLeaks([file("src/main/x.ts", "if (turn.exercises.length >= 2) drop();\n")], CONFIG);
    expect(leaks.map((l) => l.value)).toEqual(["2"]);
  });

  it("ignores numbers in comments and strings", () => {
    expect(findConfigLeaks([file("src/main/x.ts", '// waits 15000 ms\nconst s = "15000";\n')], CONFIG)).toEqual([]);
  });

  it("flags a line copied from a prompt", () => {
    const leaks = findConfigLeaks(
      [file("src/main/tutor/agent.ts", 'const system = "You grade a student\'s short written explanation against a checklist of points.";\n')],
      CONFIG,
    );
    expect(leaks).toEqual([expect.objectContaining({ kind: "prompt", value: "checklistGradingSystem" })]);
  });

  it("finds a prompt line even when the copy is re-wrapped across lines", () => {
    const text = "const s = `You grade a student's short written\n  explanation against a checklist of points.`;\n";
    expect(findConfigLeaks([file("src/main/x.ts", text)], CONFIG).map((l) => l.kind)).toEqual(["prompt"]);
  });

  it("never scans the config module itself", () => {
    const text = readFileSync("src/shared/config.ts", "utf8");
    expect(findConfigLeaks([file("src/shared/config.ts", text)], CONFIG)).toEqual([]);
  });

  it("guards the caps, timeouts, step limit, exercise limit, countdown and latency limits", () => {
    const guarded = guardedNumbers(CONFIG);
    // 60 000 is both the agent run timeout and the Builder-checked latency limit (U3 verification).
    for (const value of [0.25, 15, 45_000, 15_000, 8, 20, 60_000, CONFIG.agent.runTimeoutMs]) expect(guarded.has(value), String(value)).toBe(true);
  });
});

function sourceFiles(dir: string): SourceFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    if (!/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name) || entry.name.endsWith(".d.ts")) return [];
    return [file(relative(process.cwd(), path), readFileSync(path, "utf8"))];
  });
}

describe("the source tree", () => {
  it("has no prompt string or tunable value outside src/shared/config.ts", () => {
    // resources/ holds pi-hook.mjs (U2), which runs under plain node and can't import config.
    // resources/demo-repo/ is the student project demo mode reads (D-2), not Pi's code.
    const resources = sourceFiles("resources").filter((f) => !f.path.startsWith("resources/demo-repo/"));
    const leaks = findConfigLeaks([...sourceFiles("src"), ...resources], CONFIG);
    expect(leaks.map((l) => `${l.path}:${l.line} ${l.kind} ${l.value}`)).toEqual([]);
  });

  it("keeps the window background in config equal to the stylesheet's surface colour", () => {
    const css = readFileSync("src/renderer/styles.css", "utf8");
    const surface = /--pi-surface:\s*(#[0-9a-fA-F]{6})/.exec(css)?.[1];
    expect(surface?.toLowerCase()).toBe(CONFIG.window.backgroundColor.toLowerCase());
  });
});
