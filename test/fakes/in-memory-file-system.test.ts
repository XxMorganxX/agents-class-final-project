import { describe, expect, it } from "vitest";
import { isFileSystemError } from "../../src/main/ports";
import { describeFileSystemContract } from "./file-system.contract";
import { InMemoryFileSystem } from "./in-memory-file-system";

describeFileSystemContract("InMemoryFileSystem", async () => {
  const fs = new InMemoryFileSystem();
  await fs.mkdir("/work");
  return {
    fs,
    root: "/work",
    symlink: async (target, path) => fs.symlink(target, path),
    cleanup: async () => undefined,
  };
});

describe("InMemoryFileSystem", () => {
  it("can be seeded with files, creating their directories", async () => {
    const fs = new InMemoryFileSystem({ "/repo/src/server.ts": "export {};\n" });
    expect(await fs.readText("/repo/src/server.ts")).toBe("export {};\n");
    expect(await fs.stat("/repo/src")).toMatchObject({ kind: "directory" });
  });

  it("rejects relative paths, which are a programmer error", async () => {
    const fs = new InMemoryFileSystem();
    await expect(fs.readText("relative.txt")).rejects.toThrow(/absolute/);
  });

  it("fails an operation on demand with the given code, then recovers", async () => {
    const fs = new InMemoryFileSystem();
    fs.failNext("appendFile", "ENOSPC");
    const first = await fs.appendFile("/log", "x").then(
      () => "ok",
      (error: unknown) => (isFileSystemError(error) ? error.code : "other"),
    );
    expect(first).toBe("ENOSPC");
    await fs.appendFile("/log", "y");
    expect(await fs.readText("/log")).toBe("y");
  });

  it("records every write so tests can prove nothing touched a path", async () => {
    const fs = new InMemoryFileSystem({ "/repo/a.ts": "x", "/appdata/.keep": "" });
    await fs.writeFile("/appdata/runtime.json", "{}");
    await fs.appendFile("/appdata/events.jsonl", "{}\n");
    expect(fs.writes.map((w) => w.path)).toEqual(["/appdata/runtime.json", "/appdata/events.jsonl"]);
    expect(fs.writes.some((w) => w.path.startsWith("/repo/"))).toBe(false);
  });

  it("detects a symlink loop", () => {
    const fs = new InMemoryFileSystem();
    fs.symlink("/b", "/a");
    fs.symlink("/a", "/b");
    expect(() => fs.realpath("/a")).toThrow(expect.objectContaining({ code: "ELOOP" }));
  });

  it("follows relative symlink targets from the link's directory", async () => {
    const fs = new InMemoryFileSystem({ "/repo/real/x.ts": "x" });
    fs.symlink("../real", "/repo/sub/link");
    expect(fs.realpath("/repo/sub/link/x.ts")).toBe("/repo/real/x.ts");
  });
});
