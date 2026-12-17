// Pi's Claude Code hook (C6, FR-1.5, US-07, NFR-5.3). The installer copies this file into Pi's
// app-data folder; each hook entry runs `node <app-data>/pi-hook.mjs <EventName>` with Claude Code's
// payload on stdin.
//
// It must never slow or break Claude Code: it reads the runtime file next to it (`{ port, token, pid }`,
// written at each Pi launch), sends the fields Pi uses to 127.0.0.1 with the token, and exits without
// waiting for Pi's answer. It gives up after TIMEOUT_MS, swallows every error, writes nothing and
// always exits 0. When Pi isn't running there is no runtime file and it exits at once.
//
// It runs under plain `node` and can't import Pi's config, so these values are copies.
// pi-hook.test.ts checks each one equals config. From `done` on, the plugin's copy
// (plugin/hooks/pi-hook.mjs) is the same code; plugin.test.ts checks it.
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TIMEOUT_MS = 75; // config-ok: copy of timeouts.hookScriptMs (checked by pi-hook.test.ts)
const RUNTIME_FILE = "runtime.json";
const HOST = "127.0.0.1";
const EVENTS_PATH = "/events/claude";
const TOKEN_HEADER = "x-pi-token";
const FIELDS = [
  "hook_event_name",
  "session_id",
  "cwd",
  "transcript_path",
  "prompt",
  "last_assistant_message",
  "tool_name",
  "tool_use_id",
  "prompt_id",
  "stop_hook_active",
  "reason",
];
const TOOL_INPUT_FIELDS = ["file_path"];

function runtimePath() {
  return join(dirname(fileURLToPath(import.meta.url)), RUNTIME_FILE);
}

function done() {
  process.exit(0);
}

// Whatever happens below, the process is gone by the timeout.
setTimeout(done, TIMEOUT_MS).unref();
process.on("uncaughtException", done);
process.on("unhandledRejection", done);

function readRuntime() {
  try {
    const runtime = JSON.parse(readFileSync(runtimePath(), "utf8"));
    if (typeof runtime?.token !== "string" || !Number.isInteger(runtime?.port)) return undefined;
    return runtime;
  } catch {
    return undefined;
  }
}

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", () => resolve(""));
  });
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick(source, names) {
  return Object.fromEntries(names.filter((name) => Object.hasOwn(source, name)).map((name) => [name, source[name]]));
}

/** The fields Pi uses, so an event stays small whatever Claude wrote (HKS-5). Undefined if it isn't an event. */
function smallEvent(text) {
  const payload = JSON.parse(text);
  if (!isObject(payload)) return undefined;
  const event = pick(payload, FIELDS);
  if (isObject(payload.tool_input)) event.tool_input = pick(payload.tool_input, TOOL_INPUT_FIELDS);
  return event;
}

/** Resolves once the operating system has taken the whole request: it delivers it even after this process exits. */
function send(runtime, event) {
  const body = Buffer.from(JSON.stringify(event), "utf8");
  const head = [
    `POST ${EVENTS_PATH} HTTP/1.1`,
    `host: ${HOST}:${runtime.port}`,
    "content-type: application/json",
    `${TOKEN_HEADER}: ${runtime.token}`,
    `content-length: ${body.length}`,
    "connection: close",
    "",
    "",
  ].join("\r\n");
  return new Promise((resolve) => {
    const socket = connect({ host: HOST, port: runtime.port });
    socket.on("error", resolve);
    socket.write(Buffer.concat([Buffer.from(head, "latin1"), body]), resolve);
  });
}

async function main() {
  const runtime = readRuntime();
  if (runtime === undefined) return;
  const event = smallEvent(await readStdin());
  if (event !== undefined) await send(runtime, event);
}

main().then(done, done);
