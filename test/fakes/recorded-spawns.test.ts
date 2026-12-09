import { describe, expect, it } from "vitest";
import { RecordedSpawns } from "./recorded-spawns";

describe("RecordedSpawns", () => {
  it("records each call's command, argument array and options", async () => {
    const spawns = new RecordedSpawns();
    await spawns.spawn("claude", ["-p", "question"], { cwd: "/repo", timeoutMs: 1_000 });
    expect(spawns.calls).toEqual([{ command: "claude", args: ["-p", "question"], options: { cwd: "/repo", timeoutMs: 1_000 } }]);
  });

  it("returns queued results in order, then the default", async () => {
    const spawns = new RecordedSpawns({ kind: "exited", exitCode: 0, stdout: "default", stderr: "" });
    spawns.respondWith({ kind: "timeout", stdout: "", stderr: "" });
    spawns.respondWith({ kind: "not-found" });
    const options = { cwd: "/", timeoutMs: 1 };
    expect((await spawns.spawn("a", [], options)).kind).toBe("timeout");
    expect((await spawns.spawn("a", [], options)).kind).toBe("not-found");
    expect(await spawns.spawn("a", [], options)).toMatchObject({ stdout: "default" });
  });

  it("can answer by looking at the call", async () => {
    const spawns = new RecordedSpawns((call) => ({ kind: "exited", exitCode: 0, stdout: call.args.join(" "), stderr: "" }));
    expect(await spawns.spawn("x", ["a", "b"], { cwd: "/", timeoutMs: 1 })).toMatchObject({ stdout: "a b" });
  });

  it("copies the argument array, so later mutation doesn't change the record", async () => {
    const spawns = new RecordedSpawns();
    const args = ["one"];
    await spawns.spawn("x", args, { cwd: "/", timeoutMs: 1 });
    args.push("two");
    expect(spawns.calls[0]?.args).toEqual(["one"]);
  });
});
