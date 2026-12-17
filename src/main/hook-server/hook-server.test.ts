import fc from "fast-check";
import { createServer } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { recordedPayload, recordedSession } from "../../../test/fixtures/hooks";
import { CONFIG, type PiConfig } from "../../shared/config";
import { check, HookPayload } from "../../shared/schemas";
import { EventLog } from "../event-log/event-log";
import { nodeSpawn } from "../ports";
import { HookServer } from "./hook-server";

const TOKEN = "ab".repeat(CONFIG.runtimeFile.tokenBytes);
const URL_PATH = CONFIG.hookServer.path;
const HEADER = CONFIG.hookServer.tokenHeader;

const servers: HookServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s.stop()));
});

function harness(
  options: { token?: string | undefined; onPayload?: (p: HookPayload) => void; config?: Readonly<PiConfig> } = {},
) {
  const fs = new InMemoryFileSystem();
  const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock: new FakeClock() });
  const received: HookPayload[] = [];
  const token = "token" in options ? options.token : TOKEN;
  const server = new HookServer({
    config: options.config ?? CONFIG,
    token: () => token,
    onPayload: options.onPayload ?? ((p) => received.push(p)),
    log,
    port: 0,
  });
  servers.push(server);
  const lines = async () => {
    await log.flush();
    const text = await fs.readText(`/appdata/${CONFIG.eventLog.fileName}`).catch(() => "");
    const all = text.trim() === "" ? [] : text.trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    return all.filter((l) => l.kind !== "hook-server-started");
  };
  return { server, received, lines, fs };
}

async function post(port: number, body: string, headers: Record<string, string> = { [HEADER]: TOKEN, "content-type": "application/json" }) {
  const response = await fetch(`http://127.0.0.1:${port}${URL_PATH}`, { method: "POST", headers, body });
  return { status: response.status, text: await response.text() };
}

async function started(options: Parameters<typeof harness>[0] = {}) {
  const h = harness(options);
  const result = await h.server.start();
  if (!result.ok) throw new Error(result.error);
  return { ...h, port: result.value.port };
}

/** Lets the onResponse hand-off run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("HookServer (C5, US-06)", () => {
  it("listens on 127.0.0.1 only", async () => {
    const { server } = await started();
    expect(server.address()).toMatchObject({ address: "127.0.0.1", family: "IPv4" });
  });

  it("answers 202 to each recorded payload carrying this session's token, and hands it on", async () => {
    const { port, received } = await started();
    for (const payload of recordedSession()) expect((await post(port, JSON.stringify(payload))).status).toBe(202);
    await settle();
    expect(received.map((p) => p.hook_event_name)).toEqual(recordedSession().map((p) => p.hook_event_name));
    expect(received[0]).toEqual(recordedPayload("user-prompt-submit"));
  });

  it("answers 401 to a missing or wrong token, hands nothing on and logs the rejection without the token", async () => {
    const { port, received, lines } = await started();
    const body = JSON.stringify(recordedPayload("stop"));
    expect((await post(port, body, { "content-type": "application/json" })).status).toBe(401);
    expect((await post(port, body, { [HEADER]: "cd".repeat(CONFIG.runtimeFile.tokenBytes), "content-type": "application/json" })).status).toBe(401);
    expect((await post(port, body, { [HEADER]: TOKEN.slice(1), "content-type": "application/json" })).status).toBe(401);
    await settle();
    expect(received).toEqual([]);
    const rejected = (await lines()).filter((l) => l.kind === "hook-rejected");
    expect(rejected.map((l) => l.reason)).toEqual(["no-token", "bad-token", "bad-token"]);
    expect(JSON.stringify(await lines())).not.toContain("cdcd");
  });

  it("refuses every event while there is no token yet (before the runtime file is written)", async () => {
    const { port, received } = await started({ token: undefined });
    expect((await post(port, JSON.stringify(recordedPayload("stop")), { [HEADER]: "", "content-type": "application/json" })).status).toBe(401);
    expect((await post(port, JSON.stringify(recordedPayload("stop")))).status).toBe(401);
    await settle();
    expect(received).toEqual([]);
  });

  it("checks the token before reading the body", async () => {
    const { port, lines } = await started();
    expect((await post(port, "not json", { "content-type": "application/json" })).status).toBe(401);
    expect((await lines()).map((l) => l.reason)).toEqual(["no-token"]);
  });

  it("answers 400 to a payload that fails its schema, and to a body that isn't JSON, and logs each", async () => {
    const { port, received, lines } = await started();
    expect((await post(port, JSON.stringify({ hook_event_name: "Stop", cwd: "/x" }))).status).toBe(400);
    expect((await post(port, "{not json")).status).toBe(400);
    expect((await post(port, JSON.stringify({ ...recordedPayload("stop"), hook_event_name: "PreToolUse" }))).status).toBe(400);
    await settle();
    expect(received).toEqual([]);
    expect((await lines()).map((l) => [l.kind, l.reason])).toEqual([
      ["hook-rejected", "bad-schema"],
      ["hook-rejected", "bad-json"],
      ["hook-rejected", "bad-schema"],
    ]);
  });

  it("logs which field failed, and the event name only if Pi knows it (SRV-4)", async () => {
    const { port, lines } = await started();
    const prompt = recordedPayload("user-prompt-submit");
    await post(port, JSON.stringify({ ...prompt, prompt: undefined }));
    await post(port, JSON.stringify({ ...prompt, hook_event_name: "my private words" }));
    await post(port, "[1]");
    await post(port, "{not json");
    await settle();
    expect((await lines()).map(({ reason, hookEvent, field }) => ({ reason, hookEvent, field }))).toEqual([
      { reason: "bad-schema", hookEvent: "UserPromptSubmit", field: "prompt" },
      { reason: "bad-schema", hookEvent: "unknown", field: "hook_event_name" },
      { reason: "bad-schema", hookEvent: "unknown", field: "(whole message)" },
      { reason: "bad-json", hookEvent: "unknown", field: undefined },
    ]);
  });

  it("never logs a name or value the sender chose (SRV-4, property test)", async () => {
    const { port, lines } = await started();
    const secret = fc.stringMatching(/^[a-z]{8}$/).map((word) => `SECRET${word}`);
    const body = fc.oneof(
      fc.record({ hook_event_name: secret, session_id: secret, cwd: secret }),
      fc.record({ hook_event_name: fc.constantFrom("Stop", "PostToolUse", "UserPromptSubmit", "SessionEnd"), session_id: secret, cwd: secret, tool_name: secret, tool_input: secret, prompt: fc.constant(4) }),
      fc.dictionary(secret, secret, { maxKeys: 3 }),
      fc.array(secret, { maxLength: 3 }),
    );
    await fc.assert(
      fc.asyncProperty(body, async (value) => {
        await post(port, JSON.stringify(value));
        await settle();
        expect(JSON.stringify(await lines())).not.toContain("SECRET");
      }),
      { numRuns: 40 },
    );
    expect((await lines()).length).toBeGreaterThan(0);
  });

  it("logs only metadata: never the prompt, a path or file contents", async () => {
    const { port, lines } = await started();
    await post(port, JSON.stringify(recordedPayload("user-prompt-submit")));
    await post(port, JSON.stringify({ ...recordedPayload("user-prompt-submit"), prompt: 42 }));
    await settle();
    const text = JSON.stringify(await lines());
    expect(text).not.toContain("chat-app");
    expect(text).not.toContain((recordedPayload("user-prompt-submit") as { prompt: string }).prompt.slice(0, 20));
  });

  it("answers 413 to a body over the size limit, and 404 elsewhere, with the token checked first", async () => {
    const config: Readonly<PiConfig> = {
      ...CONFIG,
      hookServer: { ...CONFIG.hookServer, bodyLimitBytes: 64 },
    };
    const { port, lines } = await started({ config });
    const huge = JSON.stringify({ ...recordedPayload("user-prompt-submit"), prompt: "x".repeat(64) });
    expect(huge.length).toBeGreaterThan(config.hookServer.bodyLimitBytes);
    expect((await post(port, huge)).status).toBe(413);
    const other = await fetch(`http://127.0.0.1:${port}/other`, { method: "POST", headers: { [HEADER]: TOKEN }, body: "{}" });
    expect(other.status).toBe(404);
    const noToken = await fetch(`http://127.0.0.1:${port}/other`);
    expect(noToken.status).toBe(401);
    expect((await lines()).map((l) => l.reason)).toEqual(["too-large", "not-found", "no-token"]);
  });

  it("replies 202 before the payload is handed on (US-07): a hand-off that blocks main doesn't hold up the hook", { timeout: 20_000 }, async () => {
    // A long block, so a busy machine's slow process start and connect (seen at up to ~900 ms when
    // four suites ran at once) can't look like the reply waiting for the hand-off.
    const BLOCK_MS = 3_000;
    const { port } = await started({
      onPayload: () => {
        const until = Date.now() + BLOCK_MS;
        while (Date.now() < until) {
          // Stands in for slow teaching work on the main thread.
        }
      },
    });
    // A separate process plays Claude Code's hook, so its clock isn't frozen by the busy main thread.
    const client = `const t=Date.now();fetch("http://127.0.0.1:${port}${URL_PATH}",{method:"POST",headers:{"${HEADER}":"${TOKEN}","content-type":"application/json"},body:process.argv[1]}).then(r=>console.log(JSON.stringify({status:r.status,ms:Date.now()-t})))`;
    const result = await nodeSpawn(process.execPath, ["-e", client, JSON.stringify(recordedPayload("stop"))], { cwd: "/", timeoutMs: 10_000 });
    expect(result.kind).toBe("exited");
    const reply = JSON.parse(result.kind === "exited" ? result.stdout : "{}") as { status: number; ms: number };
    expect(reply.status).toBe(202);
    expect(reply.ms).toBeLessThan(BLOCK_MS);
  });

  it("keeps answering when the hand-off throws, and logs that it did", async () => {
    const { port, lines } = await started({
      onPayload: () => {
        throw new Error("orchestrator broke");
      },
    });
    expect((await post(port, JSON.stringify(recordedPayload("stop")))).status).toBe(202);
    expect((await post(port, JSON.stringify(recordedPayload("stop")))).status).toBe(202);
    await settle();
    expect((await lines()).filter((l) => l.kind === "hook-handoff-failed")).toHaveLength(2);
  });

  it("hands on exactly the payloads that pass the HookPayload schema (property test, random payloads)", async () => {
    const { port, received } = await started();
    const fields = fc.record(
      {
        hook_event_name: fc.oneof(fc.constantFrom("PostToolUse", "Stop", "UserPromptSubmit", "PreToolUse"), fc.anything()),
        session_id: fc.oneof(fc.string(), fc.integer()),
        cwd: fc.oneof(fc.constantFrom("/home/student/chat-app", ""), fc.anything()),
        transcript_path: fc.oneof(fc.string({ minLength: 1 }), fc.anything()),
        tool_name: fc.oneof(fc.constantFrom("Edit", "Write"), fc.anything()),
        tool_input: fc.oneof(fc.dictionary(fc.string(), fc.jsonValue()), fc.anything()),
        prompt: fc.oneof(fc.string(), fc.anything()),
      },
      { requiredKeys: [] },
    );
    await fc.assert(
      fc.asyncProperty(fc.oneof(fields, fc.jsonValue()), async (value) => {
        const body = JSON.stringify(value) ?? "null";
        const valid = check(HookPayload, JSON.parse(body)).ok;
        const before = received.length;
        const { status } = await post(port, body);
        await settle();
        expect(status).toBe(valid ? 202 : 400);
        expect(received.length - before).toBe(valid ? 1 : 0);
      }),
      { numRuns: 60 },
    );
  });

  it("reports a port already in use, and stops cleanly", async () => {
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    const taken = (blocker.address() as { port: number }).port;
    try {
      const fs = new InMemoryFileSystem();
      const log = new EventLog({ dir: "/appdata", debug: () => false, fs, clock: new FakeClock() });
      const server = new HookServer({ config: CONFIG, token: () => TOKEN, onPayload: () => undefined, log, port: taken });
      expect(await server.start()).toEqual({ ok: false, error: "port-in-use" });
      await server.stop();
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }
  });

  it("can be stopped twice, and before it starts", async () => {
    const { server } = harness();
    await server.stop();
    const { server: running } = await started();
    await running.stop();
    await running.stop();
  });
});
