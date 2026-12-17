import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeFileSystemContract } from "../../test/fakes/file-system.contract";
import { FakeClock } from "../../test/fakes/fake-clock";
import { killRunning, NodeFileSystem, nodeSpawn, systemClock, timeoutSignal } from "./ports";

describeFileSystemContract("NodeFileSystem", async () => {
  const root = await mkdtemp(join(tmpdir(), "pi-fs-contract-"));
  return {
    fs: new NodeFileSystem(),
    root,
    symlink: (target, path) => symlink(target, path),
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
});

const node = process.execPath;
const options = { cwd: tmpdir(), timeoutMs: 10_000 };

describe("NodeFileSystem.writeFile with a mode", () => {
  it("applies the mode before writing, so an old wider mode never exposes the new contents", async () => {
    // A read-only file can only be overwritten if the mode is applied first; this pins the order.
    const root = await mkdtemp(join(tmpdir(), "pi-fs-mode-"));
    try {
      const fs = new NodeFileSystem();
      await fs.writeFile(`${root}/runtime.json`, "old", { mode: 0o444 });
      await fs.writeFile(`${root}/runtime.json`, "new token", { mode: 0o600 });
      expect(await fs.readText(`${root}/runtime.json`)).toBe("new token");
      expect(((await fs.stat(`${root}/runtime.json`))?.mode ?? 0) & 0o777).toBe(0o600);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("nodeSpawn", () => {
  it("returns exit code, stdout and stderr", async () => {
    const result = await nodeSpawn(node, ["-e", "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)"], options);
    expect(result).toEqual({ kind: "exited", exitCode: 3, stdout: "out", stderr: "err" });
  });

  it("passes arguments literally, with no shell to expand them", async () => {
    const tricky = "$(echo pwned); `id` && rm -rf / ; 'quote\" *";
    const result = await nodeSpawn(node, ["-e", "process.stdout.write(process.argv[1])", tricky], options);
    expect(result).toMatchObject({ kind: "exited", exitCode: 0, stdout: tricky });
  });

  it("writes stdin to the child", async () => {
    const result = await nodeSpawn(node, ["-e", "process.stdin.pipe(process.stdout)"], { ...options, stdin: "piped in" });
    expect(result).toMatchObject({ kind: "exited", stdout: "piped in" });
  });

  it("runs in the given working directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pi-spawn-cwd-"));
    try {
      const result = await nodeSpawn(node, ["-e", "process.stdout.write(process.cwd())"], { ...options, cwd: dir });
      expect(result.kind === "exited" && result.stdout.endsWith(dir.split("/").pop() ?? "")).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("replaces the environment when one is given, so a secret can be left out", async () => {
    process.env["PI_TEST_SECRET"] = "should-not-leak";
    try {
      const result = await nodeSpawn(node, ["-e", "process.stdout.write(String(process.env.PI_TEST_SECRET))"], {
        ...options,
        env: { PATH: process.env["PATH"] ?? "" },
      });
      expect(result).toMatchObject({ stdout: "undefined" });
    } finally {
      delete process.env["PI_TEST_SECRET"];
    }
  });

  it("reports a missing command as not-found instead of throwing", async () => {
    expect(await nodeSpawn("pi-no-such-command-xyz", [], options)).toEqual({ kind: "not-found" });
  });

  it("kills a child that runs past its timeout", async () => {
    const started = Date.now();
    const result = await nodeSpawn(node, ["-e", "setTimeout(() => {}, 60000)"], { ...options, timeoutMs: 200 });
    expect(result.kind).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("kills a child when the signal aborts", async () => {
    const controller = new AbortController();
    const pending = nodeSpawn(node, ["-e", "setTimeout(() => {}, 60000)"], { ...options, signal: controller.signal });
    setTimeout(() => controller.abort(), 100);
    expect((await pending).kind).toBe("aborted");
  });

  it("SIGKILLs a child that ignores SIGTERM once the grace period ends", async () => {
    const started = Date.now();
    const stubborn = "process.on('SIGTERM', () => {}); process.stdout.write('ready'); setInterval(() => {}, 1000)";
    const result = await nodeSpawn(node, ["-e", stubborn], { ...options, timeoutMs: 300, killGraceMs: 200 });
    expect(result.kind).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("killRunning, called when the app quits, ends a child that ignores SIGTERM (WIN-9)", async () => {
    const stop = new AbortController();
    const stubborn = "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)";
    const started = Date.now();
    const result = nodeSpawn(node, ["-e", stubborn], { ...options, timeoutMs: 20_000, killGraceMs: 20_000, signal: stop.signal });
    await new Promise((resolve) => setTimeout(resolve, 500));
    stop.abort();
    await new Promise((resolve) => setTimeout(resolve, 100));
    killRunning();
    expect((await result).kind).toBe("aborted");
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(process.listeners("exit")).toContain(killRunning);
  }, 30_000);

  it("settles soon after the command exits, even if a program it started still holds the output open", async () => {
    const started = Date.now();
    const result = await nodeSpawn("/bin/sh", ["-c", "printf out; sleep 8 & exit 3"], options);
    expect(result).toEqual({ kind: "exited", exitCode: 3, stdout: "out", stderr: "" });
    expect(Date.now() - started).toBeLessThan(5_000);
  }, 15_000);

  it("keeps output that arrives after the command exits", async () => {
    const result = await nodeSpawn("/bin/sh", ["-c", "(sleep 0.2; printf late) & printf early"], options);
    expect(result).toMatchObject({ kind: "exited", exitCode: 0, stdout: "earlylate" });
  });

  it("a program that keeps printing after the command exits can't hold Pi past the time limit", async () => {
    const started = Date.now();
    const result = await nodeSpawn("/bin/sh", ["-c", "(i=0; while [ $i -lt 60 ]; do echo x; i=$((i+1)); sleep 0.1; done) & exit 0"], { ...options, timeoutMs: 1_000 });
    expect(result).toMatchObject({ kind: "exited", exitCode: 0 });
    expect(Date.now() - started).toBeLessThan(4_000);
  }, 15_000);

  it("keeps every byte of a large output", async () => {
    const result = await nodeSpawn(node, ["-e", "process.stdout.write('x'.repeat(900000))"], options);
    expect(result.kind === "exited" && result.stdout.length).toBe(900_000);
  });

  it("caps captured output at maxOutputBytes", async () => {
    const result = await nodeSpawn(node, ["-e", "process.stdout.write('x'.repeat(10000))"], { ...options, maxOutputBytes: 100 });
    expect(result.kind === "exited" && result.stdout.length).toBe(100);
  });
});

describe("systemClock", () => {
  it("tells the real time as epoch ms and ISO text", () => {
    const before = Date.now();
    const now = systemClock.now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(new Date(systemClock.nowIso()).getTime()).toBeGreaterThanOrEqual(before);
  });

  it("runs a timer, and a cleared timer never runs", async () => {
    const fired: string[] = [];
    systemClock.setTimeout(() => fired.push("kept"), 5);
    const cleared = systemClock.setTimeout(() => fired.push("cleared"), 5);
    systemClock.clearTimeout(cleared);
    await systemClock.sleep(30);
    expect(fired).toEqual(["kept"]);
  });

  it("sleep resolves false when aborted early", async () => {
    const controller = new AbortController();
    const pending = systemClock.sleep(10_000, controller.signal);
    controller.abort();
    expect(await pending).toBe(false);
  });
});

describe("timeoutSignal", () => {
  it("aborts after the given time on the injected clock", async () => {
    const clock = new FakeClock();
    const { signal } = timeoutSignal(clock, 1_000);
    await clock.advance(999);
    expect(signal.aborted).toBe(false);
    await clock.advance(1);
    expect(signal.aborted).toBe(true);
  });

  it("aborts when the parent signal aborts", () => {
    const clock = new FakeClock();
    const parent = new AbortController();
    const { signal } = timeoutSignal(clock, 1_000, parent.signal);
    parent.abort();
    expect(signal.aborted).toBe(true);
  });

  it("leaves no timer behind once the parent aborts", () => {
    const clock = new FakeClock();
    const parent = new AbortController();
    timeoutSignal(clock, 1_000, parent.signal);
    parent.abort();
    expect(clock.pendingTimerCount()).toBe(0);
  });

  it("sets no timer when the parent has already aborted", () => {
    const clock = new FakeClock();
    const parent = new AbortController();
    parent.abort();
    const { signal } = timeoutSignal(clock, 1_000, parent.signal);
    expect(signal.aborted).toBe(true);
    expect(clock.pendingTimerCount()).toBe(0);
  });

  it("never aborts once cancelled", async () => {
    const clock = new FakeClock();
    const { signal, cancel } = timeoutSignal(clock, 1_000);
    cancel();
    await clock.advance(5_000);
    expect(signal.aborted).toBe(false);
  });
});
