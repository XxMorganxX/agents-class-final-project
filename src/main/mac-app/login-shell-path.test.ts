import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { RecordedSpawns } from "../../../test/fakes";
import { CONFIG } from "../../shared/config";
import { nodeSpawn, type SpawnResult } from "../ports";
import { loginShellPath } from "./login-shell-path";

const MARK = CONFIG.macApp.pathMarker;
const exited = (stdout: string, exitCode = 0): SpawnResult => ({ kind: "exited", exitCode, stdout, stderr: "" });

describe("loginShellPath (installed Mac app)", () => {
  it("asks the user's login shell for its PATH, from their home folder", async () => {
    const recorded = new RecordedSpawns(exited(`${MARK}/opt/homebrew/bin:/usr/bin${MARK}`));
    expect(await loginShellPath({ spawn: recorded.spawn, userShell: "/bin/zsh", home: "/Users/sam" })).toBe("/opt/homebrew/bin:/usr/bin");
    expect(recorded.calls[0]).toMatchObject({ command: "/bin/zsh", args: [...CONFIG.macApp.loginShellArgs, expect.stringContaining("PATH")], options: { cwd: "/Users/sam", timeoutMs: CONFIG.macApp.loginShellTimeoutMs } });
  });

  it("ignores whatever the shell's startup files print around the PATH", async () => {
    const recorded = new RecordedSpawns(exited(`Welcome back!\n${MARK}/Users/sam/.local/bin:/bin${MARK}\nbye`));
    expect(await loginShellPath({ spawn: recorded.spawn, userShell: "/bin/bash", home: "/Users/sam" })).toBe("/Users/sam/.local/bin:/bin");
  });

  it("uses the fallback shell when SHELL isn't set", async () => {
    const recorded = new RecordedSpawns(exited(`${MARK}/bin${MARK}`));
    await loginShellPath({ spawn: recorded.spawn, userShell: undefined, home: "/Users/sam" });
    expect(recorded.calls[0]?.command).toBe(CONFIG.macApp.fallbackShell);
  });

  it("gives up, so the app keeps its own PATH, when the shell fails, hangs or prints no PATH", async () => {
    for (const result of [exited("", 1), { kind: "timeout", stdout: "", stderr: "" } as SpawnResult, { kind: "not-found" } as SpawnResult, exited("no markers here"), exited(`${MARK}${MARK}`)]) {
      expect(await loginShellPath({ spawn: new RecordedSpawns(result).spawn, userShell: "/bin/zsh", home: "/Users/sam" })).toBeUndefined();
    }
  });

  const withHome = async (file: string, text: string, use: (home: string) => Promise<void>) => {
    const home = mkdtempSync(join(tmpdir(), "pi-login-shell-"));
    try {
      mkdirSync(join(home, file, ".."), { recursive: true });
      writeFileSync(join(home, file), text);
      await use(home);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  };
  const spawnIn = (home: string): typeof nodeSpawn => (command, args, options) => nodeSpawn(command, args, { ...options, env: { HOME: home, PATH: "/usr/bin:/bin" } });

  it.skipIf(process.platform === "win32")("doesn't wait for a program a startup file leaves running", async () => {
    await withHome(".bash_profile", "export PATH=/student/bin:$PATH\nsleep 8 &\n", async (home) => {
      const started = Date.now();
      const path = await loginShellPath({ spawn: spawnIn(home), userShell: "/bin/bash", home });
      expect(path?.split(":")[0]).toBe("/student/bin");
      expect(Date.now() - started).toBeLessThan(CONFIG.macApp.loginShellTimeoutMs);
    });
  }, 20_000);

  // fish keeps PATH as a list, so "$PATH" would come back joined with spaces. Needs FISH=/path/to/fish.
  const fish = process.env["FISH"];
  it.skipIf(fish === undefined)("reads the PATH a fish login shell builds", async () => {
    await withHome(".config/fish/config.fish", "set -gx PATH /student/bin $PATH\n", async (home) => {
      expect((await loginShellPath({ spawn: spawnIn(home), userShell: fish, home }))?.split(":")[0]).toBe("/student/bin");
    });
  });

  it("asks printenv, not the shell, for the PATH, so fish's list comes back with colons", async () => {
    const recorded = new RecordedSpawns(exited(`${MARK}/bin\n${MARK}`));
    expect(await loginShellPath({ spawn: recorded.spawn, userShell: "/usr/bin/fish", home: "/Users/sam" })).toBe("/bin");
    expect(recorded.calls[0]?.args.at(-1)).toContain("; /usr/bin/printenv PATH; ");
  });

  // The fakes above can't catch shell quoting: a marker glued to `$PATH` is read as part of the
  // variable's name. This runs the user's real login shell.
  it.runIf(process.platform === "darwin")("reads a real login shell's PATH", async () => {
    const path = await loginShellPath({ spawn: nodeSpawn, userShell: process.env["SHELL"], home: homedir() });
    expect(path?.split(":")).toContain("/usr/bin");
  });
});
