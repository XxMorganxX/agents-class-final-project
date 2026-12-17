/**
 * The /pi plugin (spike/slash-pi): its files agree with Pi's config, and its real scripts work
 * against a real HookServer, run as Claude Code runs them (plain `node`, HOME pointing at a temp
 * folder that holds the pairing file).
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { EventLog } from "../../src/main/event-log/event-log";
import { HookServer, type BindRequest } from "../../src/main/hook-server/hook-server";
import { nodeSpawn } from "../../src/main/ports";
import { CONFIG } from "../../src/shared/config";
import type { HookPayload } from "../../src/shared/schemas";
import { FakeClock, InMemoryFileSystem } from "../fakes";

const PLUGIN = fileURLToPath(new URL("../../plugin", import.meta.url));
const HOOK = join(PLUGIN, "hooks", "pi-hook.mjs");
const LAUNCHER = join(PLUGIN, "bin", "pi-launch.mjs");
const TOKEN = "ef".repeat(CONFIG.runtimeFile.tokenBytes);
const SESSION = "4f1c2a9e-0b7d-4a35-9d2e-7c1f8b6a3e10";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function read(path: string): string {
  return readFileSync(join(PLUGIN, path), "utf8");
}

async function piWithPairing(options: { bindResult?: boolean } = {}) {
  const home = mkdtempSync(join(tmpdir(), "pi-plugin-home-"));
  cleanups.push(() => rmSync(home, { recursive: true, force: true }));
  const received: HookPayload[] = [];
  const binds: BindRequest[] = [];
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs: new InMemoryFileSystem(), clock: new FakeClock() });
  const server = new HookServer({
    config: CONFIG,
    token: () => TOKEN,
    onPayload: (payload) => received.push(payload),
    onBind: async (request) => (binds.push(request), options.bindResult ?? true),
    log,
    port: 0,
  });
  const started = await server.start();
  if (!started.ok) throw new Error(started.error);
  cleanups.push(() => server.stop());
  mkdirSync(join(home, CONFIG.plugin.pairingFile[0] ?? ""), { recursive: true });
  writeFileSync(join(home, ...CONFIG.plugin.pairingFile), JSON.stringify({ port: started.value.port, token: TOKEN, pid: process.pid }), { mode: 0o600 });
  return { home, received, binds };
}

function run(script: string, args: string[], home: string, stdin?: string) {
  return nodeSpawn(process.execPath, [script, ...args], { cwd: home, env: { PATH: process.env["PATH"] ?? "", HOME: home }, timeoutMs: 10_000, ...(stdin === undefined ? {} : { stdin }) });
}

describe("the /pi plugin's files", () => {
  it("registers the hook for exactly the events Pi uses, through the plugin root, never failing Claude Code", () => {
    const hooks = JSON.parse(read("hooks/hooks.json")) as { hooks: Record<string, { matcher?: string; hooks: { command: string; timeout: number }[] }[]> };
    expect(Object.keys(hooks.hooks).sort()).toEqual(["PostToolUse", "SessionEnd", "Stop", "UserPromptSubmit"]);
    expect(hooks.hooks["PostToolUse"]?.[0]?.matcher).toBe(CONFIG.hookInstaller.postToolUseMatcher);
    for (const groups of Object.values(hooks.hooks)) {
      for (const handler of groups.flatMap((g) => g.hooks)) {
        expect(handler.command).toContain("${CLAUDE_PLUGIN_ROOT}/hooks/pi-hook.mjs");
        expect(handler.command).toMatch(/exit 0$/);
        expect(handler.timeout).toBe(CONFIG.hookInstaller.entryTimeoutSeconds);
      }
    }
  });

  it("passes the session ID and project folder to the launcher from the /pi:start command", () => {
    const command = read("commands/start.md");
    expect(command).toContain('!`node "${CLAUDE_PLUGIN_ROOT}/bin/pi-launch.mjs" "${CLAUDE_SESSION_ID}" "${CLAUDE_PROJECT_DIR}"`');
    expect(command).toMatch(/allowed-tools: Bash\(node \*\)/);
  });

  it("copies Pi's config values exactly", () => {
    const hook = read("hooks/pi-hook.mjs");
    const launcher = read("bin/pi-launch.mjs");
    const pairing = JSON.stringify(CONFIG.plugin.pairingFile).replace(/,/g, ", ");
    expect(hook).toContain(`const TIMEOUT_MS = ${CONFIG.timeouts.hookScriptMs};`);
    for (const source of [hook, launcher]) {
      expect(source).toContain(`const PAIRING_FILE = ${pairing};`);
      expect(source).toContain(`const HOST = "${CONFIG.hookServer.host}";`);
      expect(source).toContain(`const TOKEN_HEADER = "${CONFIG.hookServer.tokenHeader}";`);
    }
    expect(hook).toContain(`const EVENTS_PATH = "${CONFIG.hookServer.path}";`);
    expect(launcher).toContain(`const BIND_PATH = "${CONFIG.plugin.bindPath}";`);
    expect(launcher).toContain(`const BIND_SESSION_ENV = "${CONFIG.plugin.bindSessionEnvVar}";`);
    expect(launcher).toContain(`const DEMO_FILE = "${CONFIG.plugin.demoFileName}";`);
    expect(launcher).toContain(`const BIND_REPO_ENV = "${CONFIG.plugin.bindRepoEnvVar}";`);
  });

  it("uses the same hook script as the installed hooks, apart from how it finds Pi (HKS-6)", () => {
    const installed = readFileSync(fileURLToPath(new URL("../../resources/pi-hook.mjs", import.meta.url)), "utf8");
    const shared = (source: string) => [source.slice(source.indexOf("const FIELDS"), source.indexOf("function runtimePath")), source.slice(source.indexOf("function done()"))];
    expect(shared(installed)[0]).toContain("tool_use_id");
    expect(shared(installed)[1]).toContain("main().then(done, done);");
    expect(shared(read("hooks/pi-hook.mjs"))).toEqual(shared(installed));
  });

  it("lists the plugin in the repo's marketplace", () => {
    const marketplace = JSON.parse(readFileSync(fileURLToPath(new URL("../../.claude-plugin/marketplace.json", import.meta.url)), "utf8")) as { plugins: { name: string; source: string }[] };
    expect(marketplace.plugins).toContainEqual(expect.objectContaining({ name: "pi", source: "./plugin" }));
    expect((JSON.parse(read(".claude-plugin/plugin.json")) as { name: string }).name).toBe("pi");
  });
});

describe("the /pi plugin's scripts against a running Pi", () => {
  it("the hook posts the fields Pi uses and exits 0 silently", async () => {
    const { home, received } = await piWithPairing();
    const payload = { hook_event_name: "SessionEnd", session_id: SESSION, cwd: "/work/chat-app", reason: "prompt_input_exit" };
    // Up to three sends: a busy test machine can use up the script's 75 ms.
    for (let attempt = 0; attempt < 3 && received.length === 0; attempt++) {
      const result = await run(HOOK, [], home, JSON.stringify({ ...payload, permission_mode: "default" }));
      expect(result).toMatchObject({ kind: "exited", exitCode: 0, stdout: "", stderr: "" });
      for (let i = 0; i < 50 && received.length === 0; i++) await new Promise((r) => setTimeout(r, 10));
    }
    expect(received).toEqual([payload]);
  });

  it("the hook exits 0 at once when Pi isn't running", async () => {
    const home = mkdtempSync(join(tmpdir(), "pi-plugin-empty-"));
    cleanups.push(() => rmSync(home, { recursive: true, force: true }));
    expect(await run(HOOK, [], home, "{}")).toMatchObject({ kind: "exited", exitCode: 0, stdout: "" });
  });

  it("the launcher binds a running Pi to this session and folder", async () => {
    const { home, binds } = await piWithPairing();
    const result = await run(LAUNCHER, [SESSION, "/work/chat-app"], home);
    expect(result).toMatchObject({ kind: "exited", exitCode: 0 });
    expect(result.kind === "exited" ? result.stdout : "").toMatch(/now following this session in \/work\/chat-app/);
    expect(binds).toEqual([{ sessionId: SESSION, repoRoot: "/work/chat-app" }]);
  });

  it("the launcher says so when Pi refuses the folder", async () => {
    const { home } = await piWithPairing({ bindResult: false });
    const result = await run(LAUNCHER, [SESSION, "/"], home);
    expect(result.kind === "exited" ? result.stdout : "").toMatch(/can't watch \//);
  });

  it("the launcher opens the installed Pi.app bound to this session when Pi isn't running", async () => {
    const home = mkdtempSync(join(tmpdir(), "pi-plugin-app-"));
    cleanups.push(() => rmSync(home, { recursive: true, force: true }));
    mkdirSync(join(home, "Applications", "Pi.app"), { recursive: true });
    // A stand-in `open` that records its arguments, first on PATH.
    const bin = join(home, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "open"), `#!/bin/sh\nprintf '%s\\n' "$@" > "${join(home, "open-args")}"\n`);
    chmodSync(join(bin, "open"), 0o755);
    const result = await nodeSpawn(process.execPath, [LAUNCHER, SESSION, "/work/chat-app"], { cwd: home, env: { PATH: `${bin}:${process.env["PATH"] ?? ""}`, HOME: home }, timeoutMs: 10_000 });
    expect(result.kind === "exited" ? result.stdout : "").toMatch(/opening beside this session and will follow it in \/work\/chat-app/);
    const args = readFileSync(join(home, "open-args"), "utf8").trim().split("\n");
    expect(args[0]).toBe("-a");
    expect(args[1]).toMatch(/\/Pi\.app$/);
    expect(args.slice(2)).toEqual(["--env", `${CONFIG.plugin.bindSessionEnvVar}=${SESSION}`, "--env", `${CONFIG.plugin.bindRepoEnvVar}=/work/chat-app`]);
    expect(existsSync(join(home, ".pi-sidecar", "launch.log"))).toBe(false);
  });

  it.each([["Library", "Application Support", "Pi"], [".config", "Pi"]])("the launcher says the demo must be closed first, and still opens the app so its window comes forward (BND-7, %s)", async (...folder) => {
    const home = mkdtempSync(join(tmpdir(), "pi-plugin-demo-"));
    cleanups.push(() => rmSync(home, { recursive: true, force: true }));
    mkdirSync(join(home, "Applications", "Pi.app"), { recursive: true });
    mkdirSync(join(home, ...folder), { recursive: true });
    const marker = join(home, ...folder, CONFIG.plugin.demoFileName);
    writeFileSync(marker, JSON.stringify({ pid: process.pid }));
    const bin = join(home, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "open"), `#!/bin/sh\ntouch "${join(home, "opened")}"\n`);
    chmodSync(join(bin, "open"), 0o755);
    const launch = async () => {
      const result = await nodeSpawn(process.execPath, [LAUNCHER, SESSION, "/work/chat-app"], { cwd: home, env: { PATH: `${bin}:${process.env["PATH"] ?? ""}`, HOME: home }, timeoutMs: 10_000 });
      return result.kind === "exited" ? result.stdout : "";
    };
    const said = await launch();
    expect(said).toMatch(/demo is open.*Close its window, then run \/pi:start again/);
    expect(said).not.toMatch(/will follow/);
    expect(existsSync(join(home, "opened"))).toBe(true);
    // A marker left by a demo that crashed names no live process, so it is ignored.
    writeFileSync(marker, JSON.stringify({ pid: 2 ** 30 }));
    expect(await launch()).toMatch(/will follow/);
  });

  it("the launcher refuses a session ID that isn't one, without starting anything", async () => {
    const { home, binds } = await piWithPairing();
    const result = await run(LAUNCHER, ["$(rm -rf ~)", "/work/chat-app"], home);
    expect(result.kind === "exited" ? result.stdout : "").toMatch(/couldn't read this session's ID/);
    expect(binds).toEqual([]);
  });
});
