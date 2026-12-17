// Pi's hook in the /pi plugin. Same job as resources/pi-hook.mjs, but it finds Pi through the pairing
// file under HOME instead of a runtime file next to itself, because the plugin lives in Claude Code's
// plugin folder, not in Pi's app-data.
//
// It must never slow or break Claude Code: it sends the fields Pi uses to 127.0.0.1 with this launch's
// token and exits without waiting for Pi's answer. It gives up after TIMEOUT_MS, swallows every error
// and always exits 0. When Pi isn't running there is no pairing file and it exits at once. Pi drops
// events from sessions /pi didn't bind.
//
// It runs under plain `node` and can't import Pi's config, so these values are copies.
// plugin.test.ts checks each one equals config, and that the code from `done` on is the same as in
// resources/pi-hook.mjs.
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

const TIMEOUT_MS = 75; // config-ok: copy of timeouts.hookScriptMs (checked by plugin.test.ts)
const PAIRING_FILE = [".pi-sidecar", "runtime.json"];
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
  return join(homedir(), ...PAIRING_FILE);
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
