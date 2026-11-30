// Pi's hook in the /pi plugin (spike/slash-pi). Same job as resources/pi-hook.mjs, but it finds Pi
// through the pairing file under HOME instead of a runtime file next to itself, because the plugin
// lives in Claude Code's plugin folder, not in Pi's app-data.
//
// It must never slow or break Claude Code: it posts the payload to 127.0.0.1 with this launch's
// token, gives up after TIMEOUT_MS, swallows every error and always exits 0. When Pi isn't running
// there is no pairing file and it exits at once. Pi drops events from sessions /pi didn't bind.
//
// It runs under plain `node` and can't import Pi's config, so these values are copies.
// plugin.test.ts checks each one equals config.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const TIMEOUT_MS = 150; // config-ok: copy of timeouts.hookScriptMs (checked by plugin.test.ts)
const PAIRING_FILE = [".pi-sidecar", "runtime.json"];
const HOST = "127.0.0.1";
const EVENTS_PATH = "/events/claude";
const TOKEN_HEADER = "x-pi-token";

function done() {
  process.exit(0);
}

setTimeout(done, TIMEOUT_MS).unref();
process.on("uncaughtException", done);
process.on("unhandledRejection", done);

function readRuntime() {
  try {
    const runtime = JSON.parse(readFileSync(join(homedir(), ...PAIRING_FILE), "utf8"));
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
