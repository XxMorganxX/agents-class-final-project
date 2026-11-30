// Pi's Claude Code hook (C6, FR-1.5, US-07, NFR-5.3). The installer copies this file into Pi's
// app-data folder; each hook entry runs `node <app-data>/pi-hook.mjs <EventName>` with Claude Code's
// payload on stdin.
//
// It must never slow or break Claude Code: it reads the runtime file next to it (`{ port, token, pid }`,
// written at each Pi launch), posts the payload to 127.0.0.1 with the token, gives up after
// TIMEOUT_MS, swallows every error, writes nothing and always exits 0. When Pi isn't running there is
// no runtime file and it exits at once.
//
// It runs under plain `node` and can't import Pi's config, so these values are copies.
// pi-hook.test.ts checks each one equals config.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const TIMEOUT_MS = 150; // config-ok: copy of timeouts.hookScriptMs (checked by pi-hook.test.ts)
const RUNTIME_FILE = "runtime.json";
const HOST = "127.0.0.1";
const EVENTS_PATH = "/events/claude";
const TOKEN_HEADER = "x-pi-token";

function done() {
  process.exit(0);
}

// Whatever happens below, the process is gone by the timeout.
setTimeout(done, TIMEOUT_MS).unref();
process.on("uncaughtException", done);
process.on("unhandledRejection", done);

function readRuntime() {
  try {
    const runtime = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), RUNTIME_FILE), "utf8"));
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

async function main() {
  const runtime = readRuntime();
  if (runtime === undefined) return;
  const body = await readStdin();
  if (body.trim() === "") return;
  await fetch(`http://${HOST}:${runtime.port}${EVENTS_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json", [TOKEN_HEADER]: runtime.token },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

main().then(done, done);
