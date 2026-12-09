/**
 * The real `resources/pi-hook.mjs`, run as Claude Code runs it: `node <app-data>/pi-hook.mjs <Event>`
 * with the payload on stdin (US-07, NFR-5.3).
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { recordedPayload } from "../../../test/fixtures/hooks";
import { CONFIG } from "../../shared/config";
import type { HookPayload } from "../../shared/schemas";
import { EventLog } from "../event-log/event-log";
import { HookServer } from "../hook-server/hook-server";
import { nodeSpawn } from "../ports";

const SCRIPT = fileURLToPath(new URL("../../../resources/pi-hook.mjs", import.meta.url));
const TOKEN = "cd".repeat(CONFIG.runtimeFile.tokenBytes);
/** US-07: "exits with status 0 and no output, within 200 ms". */
const STORY_LIMIT_MS = 200;

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function appDataWithScript(): string {
  const dir = mkdtempSync(join(tmpdir(), "pi-hook-test-"));
  copyFileSync(SCRIPT, join(dir, CONFIG.hookInstaller.scriptFileName));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeRuntime(dir: string, port: number, token = TOKEN): void {
  writeFileSync(join(dir, CONFIG.runtimeFile.fileName), JSON.stringify({ port, token, pid: process.pid }), { mode: 0o600 });
}

async function runHook(dir: string, payload: unknown = recordedPayload("stop")) {
  const started = performance.now();
  const result = await nodeSpawn(process.execPath, [join(dir, CONFIG.hookInstaller.scriptFileName), "Stop"], {
    cwd: dir,
    timeoutMs: 5_000,
    stdin: JSON.stringify(payload),
  });
  return { result, ms: performance.now() - started };
}

/** The fastest of a few runs, so one slow process start on a busy machine doesn't decide the test. */
async function fastestRun(dir: string) {
  const runs = [await runHook(dir), await runHook(dir), await runHook(dir)];
  for (const run of runs) expect(run.result).toEqual({ kind: "exited", exitCode: 0, stdout: "", stderr: "" });
  return Math.min(...runs.map((r) => r.ms));
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  return typeof address === "object" && address !== null ? address.port : 0;
}

describe("pi-hook.mjs (US-07)", () => {
  it("exits 0 with no output, at once, when Pi isn't running (no runtime file)", async () => {
    const dir = appDataWithScript();
    expect(await fastestRun(dir)).toBeLessThan(STORY_LIMIT_MS);
  });

  it("exits 0 with no output within 200 ms when the runtime file names a port nobody listens on", async () => {
    const dir = appDataWithScript();
    writeRuntime(dir, await freePort());
    expect(await fastestRun(dir)).toBeLessThan(STORY_LIMIT_MS);
  });

  it("gives up after its timeout when Pi accepts the connection but never answers", async () => {
    const dir = appDataWithScript();
    const sockets = new Set<Socket>();
    const silent: Server = createServer((socket) => sockets.add(socket));
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    cleanups.push(
      () =>
        new Promise((resolve) => {
          for (const socket of sockets) socket.destroy();
          silent.close(() => resolve());
        }),
    );
    const address = silent.address();
    writeRuntime(dir, typeof address === "object" && address !== null ? address.port : 0);
    expect(await fastestRun(dir)).toBeLessThan(STORY_LIMIT_MS);
  });

  it("exits 0 with no output when the runtime file is broken", async () => {
    const dir = appDataWithScript();
    writeFileSync(join(dir, CONFIG.runtimeFile.fileName), "{ half a file");
    expect((await runHook(dir)).result).toEqual({ kind: "exited", exitCode: 0, stdout: "", stderr: "" });
  });
});

describe("pi-hook.mjs posting to the hook server (US-06, NFR-5.3)", () => {
  async function serverWithToken(token: string) {
    const fs = new InMemoryFileSystem();
    const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock: new FakeClock() });
    const received: HookPayload[] = [];
    const server = new HookServer({ config: CONFIG, token: () => token, onPayload: (p) => received.push(p), log, port: 0 });
    const started = await server.start();
    if (!started.ok) throw new Error(started.error);
    cleanups.push(() => server.stop());
    return { port: started.value.port, received };
  }

  const handedOn = async (received: HookPayload[]) => {
    for (let i = 0; i < 50 && received.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    return received;
  };

  it("posts the payload from stdin with this launch's token, and the server hands it on", async () => {
    const { port, received } = await serverWithToken(TOKEN);
    const dir = appDataWithScript();
    writeRuntime(dir, port);
    const { result } = await runHook(dir, recordedPayload("stop"));
    expect(result).toEqual({ kind: "exited", exitCode: 0, stdout: "", stderr: "" });
    expect(await handedOn(received)).toEqual([recordedPayload("stop")]);
  });

  it("is refused, and still exits 0 quietly, with an old launch's token", async () => {
    const { port, received } = await serverWithToken(TOKEN);
    const dir = appDataWithScript();
    writeRuntime(dir, port, "ef".repeat(CONFIG.runtimeFile.tokenBytes));
    expect((await runHook(dir)).result).toEqual({ kind: "exited", exitCode: 0, stdout: "", stderr: "" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(received).toEqual([]);
  });
});

describe("pi-hook.mjs constants (US-33: the script can't import config)", () => {
  const source = readFileSync(SCRIPT, "utf8");
  const constant = (name: string) => new RegExp(`const ${name} = ("?)([^";\\n]+)\\1;`).exec(source)?.[2];

  it("matches config: timeout, runtime file, host, path and token header", () => {
    expect(Number(constant("TIMEOUT_MS"))).toBe(CONFIG.timeouts.hookScriptMs);
    expect(constant("RUNTIME_FILE")).toBe(CONFIG.runtimeFile.fileName);
    expect(constant("HOST")).toBe(CONFIG.hookServer.host);
    expect(constant("EVENTS_PATH")).toBe(CONFIG.hookServer.path);
    expect(constant("TOKEN_HEADER")).toBe(CONFIG.hookServer.tokenHeader);
  });

  it("imports nothing from Pi and writes no file", () => {
    expect(source).not.toMatch(/from\s+["']\.\.?\//);
    expect(source).not.toMatch(/writeFile|appendFile|console\.|process\.std(out|err)\.write/);
  });
});
