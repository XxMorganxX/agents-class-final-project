/**
 * U3 verification: patterns from the model must never freeze Pi's main process (NFR-3.2), and the
 * guard must judge only the part of a path inside the repo.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { CONFIG } from "../../shared/config";
import { EventLog } from "../event-log/event-log";
import type { AgentTool } from "../tutor/tutor-model";
import { guardPath } from "./guard-path";
import { linearMatcher } from "./linear-regexp";
import { createRepoTools } from "./repo-tools";

/**
 * Catastrophic-backtracking inputs: runs of "a" that fail at the very end. Sized so the old,
 * backtracking matcher takes over a second on each (seen red), not hours.
 */
const RUN = "a".repeat(27);
const LONG_NAME = "a".repeat(30);

function setup(files: Record<string, string> = {}) {
  const fs = new InMemoryFileSystem({
    "/repo/src/hub.js": `export const hub = new Map();\nconst x = "${RUN}!";\n`,
    [`/repo/src/${LONG_NAME}.js`]: "export {};\n",
    ...files,
  });
  const clock = new FakeClock();
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock, config: CONFIG });
  const tools = createRepoTools("/repo", { fs, log, config: CONFIG });
  const call = (name: string, params: unknown) => (tools.find((t) => t.name === name) as AgentTool).execute(params as never, new AbortController().signal);
  return { call };
}

async function timed<T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const started = performance.now();
  const value = await work();
  return { value, ms: performance.now() - started };
}

describe("model-supplied patterns can't freeze the main process (NFR-3.2)", () => {
  it("grep answers a catastrophic regular expression at once", async () => {
    const { call } = setup();
    const { value, ms } = await timed(() => call("grep", { pattern: "(a+)+$" }));
    expect(ms).toBeLessThan(500);
    expect(value.isError).not.toBe(true);
  });

  it("grep answers a catastrophic pattern at once when ignoring case too", async () => {
    const { call } = setup();
    const { ms } = await timed(() => call("grep", { pattern: "(A+)+$", ignoreCase: true }));
    expect(ms).toBeLessThan(500);
  });

  it("still ignores case: an upper-case pattern finds lower-case code, and escapes keep their meaning", async () => {
    const { call } = setup();
    expect((await call("grep", { pattern: "NEW MAP", ignoreCase: true })).text).toContain("src/hub.js:1:");
    expect((await call("grep", { pattern: "HUB\\s=", ignoreCase: true })).text).toContain("src/hub.js:1:");
    expect((await call("grep", { pattern: "\\W", ignoreCase: true })).text).toContain("src/hub.js:1:");
  });

  it("refuses a pattern that can only run by backtracking (a back-reference) as a tool error", async () => {
    const { call } = setup();
    const result = await call("grep", { pattern: "(a)\\1" });
    expect(result.isError).toBe(true);
    expect(result.text).toBe(CONFIG.toolMessages.badPattern);
  });

  it("find answers a catastrophic glob at once", async () => {
    const { call } = setup();
    const { ms } = await timed(() => call("find", { pattern: `${"*a".repeat(12)}*b` }));
    expect(ms).toBeLessThan(500);
  });

  it("grep's file-name glob is safe too", async () => {
    const { call } = setup();
    const { ms } = await timed(() => call("grep", { pattern: "export", glob: `${"*a".repeat(12)}*b` }));
    expect(ms).toBeLessThan(500);
  });

  it("property: grep and find never throw and answer quickly, whatever pattern the model sends", async () => {
    const { call } = setup();
    const piece = fc.constantFrom("a", "a+", "a*", "(", ")", "(a+)+", "(a|a)*", ".*", "\\", "\\1", "[", "]", "{2,}", "?", "*", "**/", "$", "^", "|", "(?=a)", "\\d", "/");
    await fc.assert(
      fc.asyncProperty(fc.array(piece, { minLength: 1, maxLength: 12 }).map((parts) => parts.join("")), fc.boolean(), async (pattern, ignoreCase) => {
        const started = performance.now();
        await call("grep", { pattern, ignoreCase });
        await call("find", { pattern });
        expect(performance.now() - started).toBeLessThan(500);
      }),
      { numRuns: 150 },
    );
  });
});

describe("guardPath judges only the part of an absolute path inside the repo", () => {
  it("allows an absolute path to ordinary code in a repo whose own folder name looks like a secret", () => {
    const fs = new InMemoryFileSystem({ "/home/u/id_card_app/src/app.js": "x\n", "/home/u/id_card_app/.env": "K=1\n" });
    const real = (p: string) => fs.realpath(p);
    expect(guardPath("/home/u/id_card_app", "/home/u/id_card_app/src/app.js", real)).toEqual({ allowed: true, absolutePath: "/home/u/id_card_app/src/app.js" });
    expect(guardPath("/home/u/id_card_app", "src/app.js", real).allowed).toBe(true);
    expect(guardPath("/home/u/id_card_app", "/home/u/id_card_app/.env", real)).toEqual({ allowed: false, reason: "secret-file" });
  });

  it("still refuses a secret name in the requested part, even through a symlink", () => {
    const fs = new InMemoryFileSystem({ "/repo/src/hub.js": "x\n" });
    fs.symlink("src/hub.js", "/repo/.env.alias");
    expect(guardPath("/repo", "/repo/.env.alias", (p) => fs.realpath(p))).toEqual({ allowed: false, reason: "secret-file" });
  });
});

describe("grep and repeat counts (found 2026-12-17)", () => {
  // The linear engine refuses counts above 16. Running them would need the backtracking engine, so
  // the model is told the limit instead and can write another pattern.
  it("runs a repeat of 16 and names that limit when refusing a larger one", () => {
    expect(linearMatcher("a{0,16}b")).toBeTypeOf("function");
    expect(linearMatcher("a{0,17}b")).toBeUndefined();
    expect(CONFIG.toolMessages.badPattern).toContain("can't go above 16");
  });
});
