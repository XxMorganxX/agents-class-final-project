/**
 * The real `resources/pi-hook.mjs`, run as Claude Code runs it: `node <app-data>/pi-hook.mjs <Event>`
 * with the payload on stdin (US-07, NFR-5.3).
 */
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { FIXTURE_REPO_ROOT, recordedPayload } from "../../../test/fixtures/hooks";
import { CONFIG } from "../../shared/config";
import type { HookPayload, PostToolUsePayload } from "../../shared/schemas";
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

  /** One delivered event. Sends up to three times, because a busy test machine can use up the script's 75 ms. */
  async function deliver(payload: unknown): Promise<HookPayload | undefined> {
    const { port, received } = await serverWithToken(TOKEN);
    const dir = appDataWithScript();
    writeRuntime(dir, port);
    for (let attempt = 0; attempt < 3 && received.length === 0; attempt++) {
      expect((await runHook(dir, payload)).result).toEqual({ kind: "exited", exitCode: 0, stdout: "", stderr: "" });
      await handedOn(received);
    }
    return received[0];
  }

  const bigWrite = () => {
    const write = recordedPayload("post-tool-use-write") as PostToolUsePayload;
    return { ...write, tool_input: { ...write.tool_input, content: "x".repeat(2_000_000) } }; // config-ok: a 2 MB file, not a tunable
  };

  it("posts a finished turn with this launch's token, keeping only the fields Pi uses (HKS-5)", async () => {
    const stop = recordedPayload("stop") as unknown as Record<string, unknown>;
    expect(Object.keys(stop)).toContain("background_tasks");
    expect(await deliver(stop)).toEqual({
      hook_event_name: "Stop",
      session_id: stop.session_id,
      cwd: stop.cwd,
      transcript_path: stop.transcript_path,
      prompt_id: stop.prompt_id,
      stop_hook_active: false,
      last_assistant_message: stop.last_assistant_message,
    });
  });

  it("sends a file change's path and ids, never the file's contents (HKS-5)", async () => {
    const edit = recordedPayload("post-tool-use-edit") as unknown as Record<string, unknown>;
    expect(await deliver(edit)).toEqual({
      hook_event_name: "PostToolUse",
      session_id: edit.session_id,
      cwd: edit.cwd,
      transcript_path: edit.transcript_path,
      prompt_id: edit.prompt_id,
      tool_name: "Edit",
      tool_input: { file_path: `${FIXTURE_REPO_ROOT}/add.js` },
      tool_use_id: edit.tool_use_id,
    });
  });

  it("delivers a 2 MB write", async () => {
    expect(await deliver(bigWrite())).toMatchObject({ tool_name: "Write", tool_input: { file_path: `${FIXTURE_REPO_ROOT}/add.js` } });
  });

  it("keeps text outside ASCII unchanged", async () => {
    const prompt = "Añade una función — 加法, \u{1F600} \"quoted\"\nand a new line";
    expect(await deliver({ ...recordedPayload("user-prompt-submit"), prompt })).toMatchObject({ prompt });
  });

  it("doesn't wait for a busy Pi, and the event still arrives once Pi is free (HKS-3)", async () => {
    const { port, received } = await serverWithToken(TOKEN);
    const dir = appDataWithScript();
    writeRuntime(dir, port);
    const payloadFile = join(dir, "payload.json");
    writeFileSync(payloadFile, JSON.stringify(bigWrite()));
    for (let attempt = 0; attempt < 3 && received.length === 0; attempt++) {
      // The script reads a file, so it needs nothing from this process, which is also the server's
      // and stays blocked until the script has gone.
      const gone = join(dir, `gone-${attempt}`);
      const running = nodeSpawn("/bin/sh", ["-c", '"$0" "$1" PostToolUse < "$2"; echo "$?" > "$3"', process.execPath, join(dir, CONFIG.hookInstaller.scriptFileName), payloadFile, gone], { cwd: dir, timeoutMs: 10_000 });
      const giveUp = Date.now() + 5_000;
      while (!(existsSync(gone) && readFileSync(gone, "utf8").endsWith("\n")) && Date.now() < giveUp) {
        // Pi's main thread is busy.
      }
      expect(readFileSync(gone, "utf8")).toBe("0\n");
      expect(received).toEqual([]);
      expect(await running).toEqual({ kind: "exited", exitCode: 0, stdout: "", stderr: "" });
      await handedOn(received);
    }
    expect(received).toHaveLength(1);
  });

  it("sends nothing when its input isn't a JSON object (HKS-5)", async () => {
    const requests: string[] = [];
    const listener = createServer((socket) => socket.on("error", () => undefined).on("data", (chunk) => requests.push(chunk.toString("latin1"))));
    await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => new Promise((resolve) => listener.close(() => resolve())));
    const address = listener.address();
    const dir = appDataWithScript();
    writeRuntime(dir, typeof address === "object" && address !== null ? address.port : 0);
    for (const input of ["{ half", "[1]", "null", "42", '"words"', ""]) {
      const run = await nodeSpawn(process.execPath, [join(dir, CONFIG.hookInstaller.scriptFileName), "Stop"], { cwd: dir, timeoutMs: 5_000, stdin: input });
      expect(run, input).toEqual({ kind: "exited", exitCode: 0, stdout: "", stderr: "" });
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests).toEqual([]);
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
