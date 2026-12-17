/**
 * The user's login-shell PATH, for the installed Mac app.
 *
 * An app opened from Finder, Spotlight or `open` gets launchd's PATH (`/usr/bin:/bin:...`), not the
 * one the user's shell builds, so `claude` (the Builder, `claude auth status`) would not be found.
 * Pi asks the login shell once, at start. Startup files may print anything, so the PATH is read
 * between two markers. Any failure (no shell, a hang past the timeout, no markers) returns
 * undefined and the app keeps the PATH it has.
 *
 * NFR-5.7 exception, on purpose: this is the one place Pi runs a shell, because the login shell is
 * what builds the user's PATH. The command is a fixed string from config; nothing from the repo,
 * the model or the network goes into it, and it is spawned through SpawnFn without `shell: true`.
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import type { SpawnFn } from "../ports";

export interface LoginShellPathDeps {
  readonly spawn: SpawnFn;
  /** `$SHELL`, which launchd does set for apps. */
  readonly userShell: string | undefined;
  readonly home: string;
  readonly config?: Readonly<PiConfig>;
}

export async function loginShellPath(deps: LoginShellPathDeps): Promise<string | undefined> {
  const { loginShellArgs, fallbackShell, pathMarker, pathCommand, loginShellTimeoutMs } = (deps.config ?? CONFIG).macApp;
  const shell = deps.userShell?.trim() || fallbackShell;
  let result;
  try {
    result = await deps.spawn(shell, [...loginShellArgs, `printf '%s' ${pathMarker}; ${pathCommand}; printf '%s' ${pathMarker}`], { cwd: deps.home, timeoutMs: loginShellTimeoutMs, stdin: "" });
  } catch {
    return undefined;
  }
  if (result.kind !== "exited" || result.exitCode !== 0) return undefined;
  const start = result.stdout.indexOf(pathMarker);
  const end = result.stdout.indexOf(pathMarker, start + pathMarker.length);
  if (start < 0 || end < 0) return undefined;
  const path = result.stdout.slice(start + pathMarker.length, end).trim();
  return path === "" ? undefined : path;
}
