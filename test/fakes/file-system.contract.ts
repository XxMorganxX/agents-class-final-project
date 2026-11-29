/**
 * Behaviour every FileSystem must have. Run against the real Node adapter (src/main/ports.test.ts)
 * and the in-memory fake (in-memory-file-system.test.ts), so tests on the fake mean something.
 */
import { describe, expect, it } from "vitest";
import type { FileSystem } from "../../src/main/ports";
import { isFileSystemError } from "../../src/main/ports";

export interface FileSystemUnderTest {
  fs: FileSystem;
  /** An existing, empty, absolute directory to work in. */
  root: string;
  /** Creates a symbolic link at `path` pointing to `target`. */
  symlink(target: string, path: string): Promise<void>;
  cleanup(): Promise<void>;
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return isFileSystemError(error) ? error.code : `not a FileSystemError: ${String(error)}`;
  }
}

export function describeFileSystemContract(name: string, make: () => Promise<FileSystemUnderTest>): void {
  describe(`${name} (FileSystem contract)`, () => {
    async function withFs(body: (t: FileSystemUnderTest) => Promise<void>): Promise<void> {
      const t = await make();
      try {
        await body(t);
      } finally {
        await t.cleanup();
      }
    }

    it("reads back the text it wrote", () =>
      withFs(async ({ fs, root }) => {
        await fs.writeFile(`${root}/a.txt`, "héllo\n");
        expect(await fs.readText(`${root}/a.txt`)).toBe("héllo\n");
      }));

    it("reads back exact bytes", () =>
      withFs(async ({ fs, root }) => {
        const bytes = new Uint8Array([0, 255, 10, 13, 0xc3]);
        await fs.writeFile(`${root}/b.bin`, bytes);
        expect(Array.from(await fs.readFile(`${root}/b.bin`))).toEqual(Array.from(bytes));
      }));

    it("overwrites an existing file", () =>
      withFs(async ({ fs, root }) => {
        await fs.writeFile(`${root}/a.txt`, "one");
        await fs.writeFile(`${root}/a.txt`, "two");
        expect(await fs.readText(`${root}/a.txt`)).toBe("two");
      }));

    it("fails with ENOENT when reading a missing file", () =>
      withFs(async ({ fs, root }) => {
        expect(await codeOf(fs.readText(`${root}/missing.txt`))).toBe("ENOENT");
      }));

    it("fails with ENOENT when writing into a missing directory", () =>
      withFs(async ({ fs, root }) => {
        expect(await codeOf(fs.writeFile(`${root}/no/such/dir/a.txt`, "x"))).toBe("ENOENT");
      }));

    it("gives undefined from stat for a missing path", () =>
      withFs(async ({ fs, root }) => {
        expect(await fs.stat(`${root}/missing`)).toBeUndefined();
      }));

    it("stats files and directories", () =>
      withFs(async ({ fs, root }) => {
        await fs.writeFile(`${root}/a.txt`, "abc");
        await fs.mkdir(`${root}/dir`);
        expect(await fs.stat(`${root}/a.txt`)).toMatchObject({ kind: "file", size: 3 });
        expect(await fs.stat(`${root}/dir`)).toMatchObject({ kind: "directory" });
      }));

    it("writes a file with the requested mode", () =>
      withFs(async ({ fs, root }) => {
        await fs.writeFile(`${root}/secret.json`, "{}", { mode: 0o600 });
        const stat = await fs.stat(`${root}/secret.json`);
        expect((stat?.mode ?? 0) & 0o777).toBe(0o600);
      }));

    it("keeps the requested mode when it overwrites a file that had another one", () =>
      withFs(async ({ fs, root }) => {
        await fs.writeFile(`${root}/secret.json`, "{}", { mode: 0o644 });
        await fs.writeFile(`${root}/secret.json`, "{}", { mode: 0o600 });
        expect(((await fs.stat(`${root}/secret.json`))?.mode ?? 0) & 0o777).toBe(0o600);
      }));

    it("changes a file's mode", () =>
      withFs(async ({ fs, root }) => {
        await fs.writeFile(`${root}/a.txt`, "x");
        await fs.chmod(`${root}/a.txt`, 0o600);
        expect(((await fs.stat(`${root}/a.txt`))?.mode ?? 0) & 0o777).toBe(0o600);
      }));

    it("creates nested directories and doesn't mind if they exist", () =>
      withFs(async ({ fs, root }) => {
        await fs.mkdir(`${root}/x/y/z`);
        await fs.mkdir(`${root}/x/y/z`);
        expect(await fs.stat(`${root}/x/y/z`)).toMatchObject({ kind: "directory" });
      }));

    it("lists a directory's entries with their kinds, sorted by name", () =>
      withFs(async ({ fs, root }) => {
        await fs.writeFile(`${root}/b.txt`, "");
        await fs.mkdir(`${root}/a`);
        expect(await fs.readdir(root)).toEqual([
          { name: "a", kind: "directory" },
          { name: "b.txt", kind: "file" },
        ]);
      }));

    it("appends to a file, creating it first if needed", () =>
      withFs(async ({ fs, root }) => {
        await fs.appendFile(`${root}/log.jsonl`, "1\n");
        await fs.appendFile(`${root}/log.jsonl`, "2\n");
        expect(await fs.readText(`${root}/log.jsonl`)).toBe("1\n2\n");
      }));

    it("renames a file over another", () =>
      withFs(async ({ fs, root }) => {
        await fs.writeFile(`${root}/tmp`, "new");
        await fs.writeFile(`${root}/target`, "old");
        await fs.rename(`${root}/tmp`, `${root}/target`);
        expect(await fs.readText(`${root}/target`)).toBe("new");
        expect(await fs.stat(`${root}/tmp`)).toBeUndefined();
      }));

    it("removes a file, and removing a missing one is not an error", () =>
      withFs(async ({ fs, root }) => {
        await fs.writeFile(`${root}/a.txt`, "x");
        await fs.remove(`${root}/a.txt`);
        await fs.remove(`${root}/a.txt`);
        expect(await fs.stat(`${root}/a.txt`)).toBeUndefined();
      }));

    it("resolves symlinks and '..' in realpath", () =>
      withFs(async ({ fs, root, symlink }) => {
        const realRoot = fs.realpath(root);
        await fs.mkdir(`${root}/real`);
        await fs.writeFile(`${root}/real/file.ts`, "x");
        await symlink(`${root}/real`, `${root}/link`);
        expect(fs.realpath(`${root}/link/file.ts`)).toBe(`${realRoot}/real/file.ts`);
        expect(fs.realpath(`${root}/real/../real/file.ts`)).toBe(`${realRoot}/real/file.ts`);
      }));

    it("resolves '..' after a symlink against the link's target, as the OS does (guardPath relies on it)", () =>
      withFs(async ({ fs, root, symlink }) => {
        const realRoot = fs.realpath(root);
        await fs.mkdir(`${root}/outside/inner`);
        await fs.writeFile(`${root}/outside/secret.txt`, "x");
        await fs.mkdir(`${root}/repo`);
        await symlink(`${root}/outside/inner`, `${root}/repo/link`);
        // Lexically this is <root>/repo/secret.txt; physically it is <root>/outside/secret.txt.
        expect(fs.realpath(`${root}/repo/link/../secret.txt`)).toBe(`${realRoot}/outside/secret.txt`);
      }));

    it("removes and renames a file reached through a symlinked directory", () =>
      withFs(async ({ fs, root, symlink }) => {
        await fs.mkdir(`${root}/real`);
        await fs.writeFile(`${root}/real/a.txt`, "a");
        await fs.writeFile(`${root}/real/b.txt`, "b");
        await symlink(`${root}/real`, `${root}/dir`);
        await fs.rename(`${root}/dir/a.txt`, `${root}/dir/c.txt`);
        await fs.remove(`${root}/dir/b.txt`);
        expect((await fs.readdir(`${root}/real`)).map((e) => e.name)).toEqual(["c.txt"]);
      }));

    it("follows symlinks in stat and readText", () =>
      withFs(async ({ fs, root, symlink }) => {
        await fs.writeFile(`${root}/target.txt`, "through the link");
        await symlink(`${root}/target.txt`, `${root}/link.txt`);
        expect(await fs.stat(`${root}/link.txt`)).toMatchObject({ kind: "file" });
        expect(await fs.readText(`${root}/link.txt`)).toBe("through the link");
      }));

    it("throws ENOENT from realpath for a missing path", () =>
      withFs(async ({ fs, root }) => {
        let code: string | undefined;
        try {
          fs.realpath(`${root}/missing`);
        } catch (error) {
          code = isFileSystemError(error) ? error.code : "other";
        }
        expect(code).toBe("ENOENT");
      }));
  });
}
