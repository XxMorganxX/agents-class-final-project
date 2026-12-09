import { afterEach, describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { CONFIG } from "../../shared/config";
import { EventLog } from "../event-log/event-log";
import { HookServer, type BindRequest } from "./hook-server";

const TOKEN = "cd".repeat(CONFIG.runtimeFile.tokenBytes);
const servers: HookServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s.stop()));
});

async function started(onBind?: (request: BindRequest) => Promise<boolean>) {
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs: new InMemoryFileSystem(), clock: new FakeClock() });
  const server = new HookServer({ config: CONFIG, token: () => TOKEN, onPayload: () => undefined, ...(onBind === undefined ? {} : { onBind }), log, port: 0 });
  servers.push(server);
  const result = await server.start();
  if (!result.ok) throw new Error(result.error);
  return result.value.port;
}

function bind(port: number, body: unknown, token = TOKEN) {
  return fetch(`http://127.0.0.1:${port}${CONFIG.plugin.bindPath}`, {
    method: "POST",
    headers: { [CONFIG.hookServer.tokenHeader]: token, "content-type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => r.status);
}

const GOOD = { sessionId: "4f1c2a9e-0b7d-4a35-9d2e-7c1f8b6a3e10", repoRoot: "/work/chat-app" };

describe("HookServer POST /bind (/pi)", () => {
  it("binds Pi to the session /pi names", async () => {
    const seen: BindRequest[] = [];
    const port = await started(async (request) => (seen.push(request), true));
    expect(await bind(port, GOOD)).toBe(200);
    expect(seen).toEqual([GOOD]);
  });

  it("refuses a request without this launch's token", async () => {
    const seen: BindRequest[] = [];
    const port = await started(async (request) => (seen.push(request), true));
    expect(await bind(port, GOOD, "wrong")).toBe(401);
    expect(seen).toEqual([]);
  });

  it("refuses a malformed request: relative repo, odd session id", async () => {
    const port = await started(async () => true);
    expect(await bind(port, { ...GOOD, repoRoot: "work/chat-app" })).toBe(400);
    expect(await bind(port, { ...GOOD, sessionId: "../../etc" })).toBe(400);
  });

  it("answers 422 when Pi can't use the folder", async () => {
    const port = await started(async () => false);
    expect(await bind(port, GOOD)).toBe(422);
  });

  it("has no bind route when no binder is wired", async () => {
    const port = await started();
    expect(await bind(port, GOOD)).toBe(404);
  });
});
