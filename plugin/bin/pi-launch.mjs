// The /pi:start launcher (spike/slash-pi). `/pi:start` runs it as `node pi-launch.mjs <session id> <project dir>`
// before Claude sees the command, and its one line of output is what Claude repeats to the user.
//
// - Pi already running (the pairing file names a live process): POST /bind with the launch token, so
//   Pi switches to this session and folder.
// - Otherwise, if Pi is installed as a Mac app (`npm run install:mac`): open it with `open -a`, passing
//   the session and folder with `--env`. The app gets launchd's environment plus those two, so none
//   of Claude Code's own variables reach it.
// - Otherwise: start Pi from this repo (`npm start`, detached) with the session and folder in its
//   environment. Claude Code's own variables are left out of Pi's environment, so Pi's `claude -p`
//   calls don't look like they run inside this session.
//
// It never fails the slash command: every problem becomes a plain sentence and exit code 0.
// It runs under plain `node` and can't import Pi's config, so these values are copies.
// plugin.test.ts checks each one equals config.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PAIRING_FILE = [".pi-sidecar", "runtime.json"];
const LAUNCH_LOG = [".pi-sidecar", "launch.log"];
const HOST = "127.0.0.1";
const BIND_PATH = "/bind";
const TOKEN_HEADER = "x-pi-token";
const BIND_SESSION_ENV = "PI_BIND_SESSION";
const BIND_REPO_ENV = "PI_BIND_REPO";
const BIND_TIMEOUT_MS = 2000;
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/;
const CLAUDE_CODE_ENV = /^(CLAUDECODE$|CLAUDE_CODE_)/;
const APP_BUNDLE = "Pi.app";
const OPEN_TIMEOUT_MS = 10000;

const [sessionId = "", projectDir = ""] = process.argv.slice(2);
const repo = isAbsolute(projectDir) ? projectDir : process.cwd();
const piRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

function say(line) {
  process.stdout.write(`${line}\n`);
}

function readRuntime() {
  try {
    const runtime = JSON.parse(readFileSync(join(homedir(), ...PAIRING_FILE), "utf8"));
    if (typeof runtime?.token !== "string" || !Number.isInteger(runtime?.port) || !Number.isInteger(runtime?.pid)) return undefined;
    process.kill(runtime.pid, 0); // throws when that process is gone
    return runtime;
  } catch {
    return undefined;
  }
}

/** "bound", "refused" (Pi can't use the folder) or "unreachable". */
async function bindRunningPi(runtime) {
  try {
    const response = await fetch(`http://${HOST}:${runtime.port}${BIND_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", [TOKEN_HEADER]: runtime.token },
      body: JSON.stringify({ sessionId, repoRoot: repo }),
      signal: AbortSignal.timeout(BIND_TIMEOUT_MS),
    });
    if (response.status === 200) return "bound";
    if (response.status === 422) return "refused";
    return "unreachable";
  } catch {
    return "unreachable";
  }
}

/** The installed app, system-wide first, then the user's own Applications folder. */
function installedApp() {
  return [join("/Applications", APP_BUNDLE), join(homedir(), "Applications", APP_BUNDLE)].find((path) => existsSync(path));
}

/** Opens the installed app bound to this session. True when `open` reports success. */
function openInstalledApp(app) {
  return new Promise((done) => {
    const child = spawn("open", ["-a", app, "--env", `${BIND_SESSION_ENV}=${sessionId}`, "--env", `${BIND_REPO_ENV}=${repo}`], { stdio: "ignore" });
    const timer = setTimeout(() => (child.kill(), done(false)), OPEN_TIMEOUT_MS);
    child.on("error", () => (clearTimeout(timer), done(false)));
    child.on("exit", (code) => (clearTimeout(timer), done(code === 0)));
  });
}

function startPi() {
  if (!existsSync(join(piRoot, "node_modules"))) {
    say(`Vibe Killer isn't set up on this machine yet. Run \`cd "${piRoot}" && npm run setup\`, then /pi:start again.`);
    return;
  }
  const env = {};
  for (const [name, value] of Object.entries(process.env)) if (!CLAUDE_CODE_ENV.test(name)) env[name] = value;
  env[BIND_SESSION_ENV] = sessionId;
  env[BIND_REPO_ENV] = repo;
  const logPath = join(homedir(), ...LAUNCH_LOG);
  mkdirSync(dirname(logPath), { recursive: true, mode: 0o700 });
  const log = openSync(logPath, "a", 0o600);
  const child = spawn("npm", ["start"], { cwd: piRoot, env, detached: true, stdio: ["ignore", log, log] });
  child.on("error", () => undefined);
  child.unref();
  say(`Vibe Killer is starting beside this session and will follow it in ${repo}. Its window opens in a few seconds.`);
}

async function main() {
  if (!SESSION_ID.test(sessionId)) {
    say("Vibe Killer couldn't read this session's ID, so it didn't open. Update Claude Code and try /pi:start again.");
    return;
  }
  const runtime = readRuntime();
  if (runtime !== undefined) {
    const outcome = await bindRunningPi(runtime);
    if (outcome === "bound") return say(`Vibe Killer is now following this session in ${repo}.`);
    if (outcome === "refused") return say(`Vibe Killer can't watch ${repo}: it isn't a folder Vibe Killer may use.`);
  }
  const app = installedApp();
  if (app !== undefined && (await openInstalledApp(app))) {
    return say(`Vibe Killer is opening beside this session and will follow it in ${repo}.`);
  }
  startPi();
}

main().catch(() => say("Vibe Killer couldn't start. See ~/.pi-sidecar/launch.log."));
