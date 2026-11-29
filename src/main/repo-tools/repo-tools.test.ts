import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { CONFIG, type PiConfig } from "../../shared/config";
import { EventLog } from "../event-log/event-log";
import { NodeFileSystem } from "../ports";
import type { AgentTool } from "../tutor/tutor-model";
import { createRepoReader } from "./repo-reader";
import { createRepoTools, REPO_TOOL_NAMES } from "./repo-tools";

const HUB = ["export class Hub {", "  constructor() {", "    this.byUser = new Map();", "  }", "  join(userId, socket) {", "    const set = this.byUser.get(userId) ?? new Set();", "    set.add(socket);", "    this.byUser.set(userId, set);", "  }", "}", ""].join("\n");

function setup(config: Readonly<PiConfig> = CONFIG) {
  const fs = new InMemoryFileSystem({
    "/repo/src/hub.js": HUB,
    "/repo/src/server.js": "import { Hub } from './hub.js';\nconst hub = new Hub();\n",
    "/repo/test/hub.test.js": "test('join adds a socket', () => {});\n",
    "/repo/.env": "ANTHROPIC_API_KEY=sk-not-real\n",
    "/repo/node_modules/ws/index.js": "export const Map = 1;\n",
    "/repo/README.md": "# chat\n",
    "/outside/notes.txt": "new Map() outside\n",
  });
  fs.symlink("/outside", "/repo/out");
  const clock = new FakeClock();
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock, config });
  const tools = createRepoTools("/repo", { fs, log, config });
  const tool = (name: string) => tools.find((t) => t.name === name) as AgentTool;
  const call = (name: string, params: unknown) => tool(name).execute(params as never, new AbortController().signal);
  const logLines = async () => {
    await log.flush();
    return (await fs.readText("/appdata/events.jsonl").catch(() => "")).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  };
  return { fs, log, tools, call, logLines, clock };
}

describe("createRepoTools", () => {
  it("gives the agent exactly the read-only tools read, grep, find and ls (US-09)", () => {
    const { tools } = setup();
    expect(tools.map((t) => t.name)).toEqual(["read", "grep", "find", "ls"]);
    expect(REPO_TOOL_NAMES).toEqual(["read", "grep", "find", "ls"]);
    for (const t of tools) expect(t.description.length).toBeGreaterThan(20);
  });

  it("takes each description from config", () => {
    const { tools } = setup();
    expect(tools.map((t) => t.description)).toEqual([CONFIG.prompts.toolRead, CONFIG.prompts.toolGrep, CONFIG.prompts.toolFind, CONFIG.prompts.toolLs]);
  });

  describe("read", () => {
    it("returns numbered lines, so the agent can cite exact lines", async () => {
      const { call } = setup();
      const result = await call("read", { path: "src/hub.js", offset: 3, limit: 2 });
      expect(result.isError).toBeFalsy();
      expect(result.text).toContain("3\t    this.byUser = new Map();");
      expect(result.text).toContain("4\t  }");
      expect(result.text).not.toContain("5\t");
      expect(result.text).toMatch(/lines 3-4 of 10/);
    });

    it("never returns more lines than the config allows", async () => {
      const config = structuredClone(CONFIG) as PiConfig;
      config.repoTools.maxReadLines = 2;
      const { call } = setup(config);
      const result = await call("read", { path: "src/hub.js" });
      expect(result.text.split("\n").filter((l) => /^\d+\t/.test(l))).toHaveLength(2);
    });

    it("refuses a secret file and logs the refusal without the path's content", async () => {
      const { call, logLines } = setup();
      const result = await call("read", { path: ".env" });
      expect(result.isError).toBe(true);
      expect(result.text).not.toContain("sk-not-real");
      expect(await logLines()).toContainEqual(expect.objectContaining({ kind: "path-refused", tool: "read", reason: "secret-file" }));
    });

    it("refuses a path outside the repo, through .. or a symlink, and logs it", async () => {
      const { call, logLines } = setup();
      for (const path of ["../outside/notes.txt", "out/notes.txt", "/outside/notes.txt"]) {
        const result = await call("read", { path });
        expect(result.isError, path).toBe(true);
        expect(result.text).not.toContain("outside\n");
      }
      expect((await logLines()).filter((l) => l.kind === "path-refused" && l.reason === "outside-repo")).toHaveLength(3);
    });

    it("says a missing file is missing", async () => {
      const { call } = setup();
      expect((await call("read", { path: "src/nope.js" })).isError).toBe(true);
    });
  });

  describe("grep", () => {
    it("finds matching lines as path:line: text, skipping secrets and dependency folders", async () => {
      const { call } = setup();
      const result = await call("grep", { pattern: "new Map\\(\\)" });
      expect(result.text).toContain("src/hub.js:3:     this.byUser = new Map();");
      expect(result.text).not.toContain("node_modules");
      expect(result.text).not.toContain("outside");
    });

    it("never searches a secret file, even when the pattern would match it", async () => {
      const { call } = setup();
      const result = await call("grep", { pattern: "ANTHROPIC" });
      expect(result.text).not.toContain("sk-not-real");
      expect(result.text).toMatch(/No matches/);
    });

    it("supports a literal pattern, a folder, a file-name glob and ignoring case", async () => {
      const { call } = setup();
      expect((await call("grep", { pattern: "new Hub()", literal: true })).text).toContain("src/server.js:2:");
      expect((await call("grep", { pattern: "join", path: "test" })).text).toContain("test/hub.test.js:1:");
      expect((await call("grep", { pattern: "join", glob: "*.test.js" })).text).not.toContain("src/hub.js");
      expect((await call("grep", { pattern: "HUB", ignoreCase: true })).text).toContain("src/server.js");
    });

    it("reports a bad regular expression as a tool error", async () => {
      const { call } = setup();
      const result = await call("grep", { pattern: "(" });
      expect(result.isError).toBe(true);
    });

    it("stops at the configured number of matches", async () => {
      const config = structuredClone(CONFIG) as PiConfig;
      config.repoTools.maxGrepMatches = 1;
      const { call } = setup(config);
      const result = await call("grep", { pattern: "Hub" });
      expect(result.text.split("\n").filter((l) => /^\S+:\d+:/.test(l))).toHaveLength(1);
      expect(result.text).toMatch(/stopped at 1 match/);
    });

    it("refuses to search outside the repo", async () => {
      const { call } = setup();
      expect((await call("grep", { pattern: "Map", path: "out" })).isError).toBe(true);
    });
  });

  describe("find", () => {
    it("finds repo-relative paths by glob, without secrets or dependency folders", async () => {
      const { call } = setup();
      expect((await call("find", { pattern: "**/*.js" })).text.split("\n")).toEqual(["src/hub.js", "src/server.js", "test/hub.test.js"]);
      expect((await call("find", { pattern: "*.test.js" })).text).toBe("test/hub.test.js");
      expect((await call("find", { pattern: ".env*" })).text).toMatch(/No files/);
    });

    it("searches inside a folder when asked", async () => {
      const { call } = setup();
      expect((await call("find", { pattern: "*.js", path: "src" })).text.split("\n")).toEqual(["src/hub.js", "src/server.js"]);
    });
  });

  describe("ls", () => {
    it("lists a folder with folders marked, and hides secrets", async () => {
      const { call } = setup();
      const lines = (await call("ls", {})).text.split("\n");
      expect(lines).toEqual(expect.arrayContaining(["README.md", "src/", "test/", "node_modules/"]));
      expect(lines).not.toContain(".env");
    });

    it("refuses to list a folder outside the repo", async () => {
      const { call } = setup();
      expect((await call("ls", { path: "out" })).isError).toBe(true);
      expect((await call("ls", { path: ".." })).isError).toBe(true);
    });
  });

  it("writes nothing to the repo, whatever is called (dependency rule 7)", async () => {
    const { call, fs } = setup();
    await call("read", { path: "src/hub.js" });
    await call("grep", { pattern: "Map" });
    await call("find", { pattern: "**/*" });
    await call("ls", { path: "src" });
    await call("read", { path: ".env" });
    expect(fs.writes.filter((w) => w.path.startsWith("/repo"))).toEqual([]);
  });

  it("works with no repo chosen yet: every call refuses", async () => {
    const fs = new InMemoryFileSystem();
    const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock: new FakeClock() });
    const tools = createRepoTools(() => undefined, { fs, log });
    for (const t of tools) expect((await t.execute({ path: "x", pattern: "x" } as never, new AbortController().signal)).isError).toBe(true);
  });
});

describe("createRepoReader", () => {
  it("takes a snapshot of the exact lines with the file's hash and the time", async () => {
    const { fs, clock } = setup();
    const reader = createRepoReader("/repo", { fs, clock });
    const result = await reader.readRange({ filePath: "./src/hub.js", startLine: 5, endLine: 8 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ filePath: "src/hub.js", startLine: 5, endLine: 8, takenAt: clock.nowIso() });
    expect(result.value.snippet).toBe(HUB.split("\n").slice(4, 8).join("\n"));
    expect(result.value.fileHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("gives the same hash until the file changes", async () => {
    const { fs, clock } = setup();
    const reader = createRepoReader("/repo", { fs, clock });
    const before = await reader.hashFile("src/hub.js");
    expect(await reader.hashFile("src/hub.js")).toEqual(before);
    await fs.writeFile("/repo/src/hub.js", `${HUB}// changed\n`);
    expect(await reader.hashFile("src/hub.js")).not.toEqual(before);
  });

  it("refuses an inverted range, a range past the end and a range longer than the config allows", async () => {
    const { fs, clock } = setup();
    const reader = createRepoReader("/repo", { fs, clock });
    expect(await reader.readRange({ filePath: "src/hub.js", startLine: 6, endLine: 5 })).toEqual({ ok: false, error: { reason: "bad-range" } });
    expect(await reader.readRange({ filePath: "src/hub.js", startLine: 9, endLine: 40 })).toEqual({ ok: false, error: { reason: "bad-range" } });
    const config = structuredClone(CONFIG) as PiConfig;
    config.cards.snippetMaxLines = 3;
    const short = createRepoReader("/repo", { fs, clock, config });
    expect(await short.readRange({ filePath: "src/hub.js", startLine: 1, endLine: 4 })).toEqual({ ok: false, error: { reason: "too-long" } });
  });

  it("refuses secrets and paths outside the repo, like the tools", async () => {
    const { fs, clock } = setup();
    const reader = createRepoReader("/repo", { fs, clock });
    expect(await reader.readRange({ filePath: ".env", startLine: 1, endLine: 1 })).toEqual({ ok: false, error: { reason: "secret-file" } });
    expect(await reader.readRange({ filePath: "out/notes.txt", startLine: 1, endLine: 1 })).toEqual({ ok: false, error: { reason: "outside-repo" } });
    expect(await reader.hashFile("../outside/notes.txt")).toEqual({ ok: false, error: { reason: "outside-repo" } });
  });
});

describe("the guard on the real file system", () => {
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("refuses a real symlink out of the repo and a real .env, and reads real code", async () => {
    dir = mkdtempSync(join(tmpdir(), "pi-guard-"));
    mkdirSync(join(dir, "repo", "src"), { recursive: true });
    mkdirSync(join(dir, "outside"));
    writeFileSync(join(dir, "repo", "src", "a.js"), "one\ntwo\n");
    writeFileSync(join(dir, "repo", ".env"), "KEY=x\n");
    writeFileSync(join(dir, "outside", "b.txt"), "secret\n");
    symlinkSync(join(dir, "outside"), join(dir, "repo", "out"));
    const fs = new NodeFileSystem();
    const log = new EventLog({ dir: join(dir, "appdata"), debug: () => false, fs, clock: new FakeClock() });
    const tools = createRepoTools(join(dir, "repo"), { fs, log });
    const read = tools[0] as AgentTool;
    const signal = new AbortController().signal;
    expect((await read.execute({ path: "src/a.js" } as never, signal)).text).toContain("2\ttwo");
    expect((await read.execute({ path: "out/b.txt" } as never, signal)).isError).toBe(true);
    expect((await read.execute({ path: ".env" } as never, signal)).isError).toBe(true);
    expect((await read.execute({ path: "src/../../outside/b.txt" } as never, signal)).isError).toBe(true);
    // The refusals are logged asynchronously into the temp folder; finish before afterEach removes it.
    await log.flush();
  });
});
