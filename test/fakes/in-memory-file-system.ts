import { posix } from "node:path";
import { FileSystemError, type DirEntry, type FileStat, type FileSystem } from "../../src/main/ports";

type Node =
  | { kind: "file"; data: Uint8Array; mode: number; mtimeMs: number }
  | { kind: "directory"; mode: number; mtimeMs: number }
  | { kind: "symlink"; target: string; mode: number; mtimeMs: number };

export type FileSystemOperation = keyof Omit<FileSystem, "realpath"> | "realpath";

export interface RecordedWrite {
  readonly op: "writeFile" | "appendFile" | "mkdir" | "rename" | "remove" | "chmod";
  readonly path: string;
}

const MAX_SYMLINK_HOPS = 40;
const FILE_MODE = 0o100644;
const DIR_MODE = 0o040755;
const LINK_MODE = 0o120777;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * A FileSystem held in memory, with POSIX paths, directories and symlinks. It passes the same
 * contract suite as NodeFileSystem. Tests can seed files, inject one-off failures (`failNext`) and
 * inspect every write (`writes`), for example to prove nothing touched the student's repo.
 */
export class InMemoryFileSystem implements FileSystem {
  readonly writes: RecordedWrite[] = [];
  private readonly nodes = new Map<string, Node>([["/", { kind: "directory", mode: DIR_MODE, mtimeMs: 0 }]]);
  private readonly failures: { op: FileSystemOperation; code: string }[] = [];
  private clockMs = 0;

  constructor(seed: Readonly<Record<string, string | Uint8Array>> = {}) {
    for (const [path, content] of Object.entries(seed)) {
      this.ensureDirectory(posix.dirname(this.absolute(path)));
      this.nodes.set(this.absolute(path), this.fileNode(content, FILE_MODE));
    }
  }

  /** Makes the next call of `op` fail with `code` (for example ENOSPC for a full disk). */
  failNext(op: FileSystemOperation, code: string): this {
    this.failures.push({ op, code });
    return this;
  }

  /** Creates a symbolic link at `path` pointing to `target` (absolute, or relative to the link's directory). */
  symlink(target: string, path: string): void {
    const abs = this.absolute(path);
    this.ensureDirectory(posix.dirname(abs));
    this.nodes.set(abs, { kind: "symlink", target, mode: LINK_MODE, mtimeMs: this.tick() });
  }

  /** Every file path currently stored, sorted. */
  files(): string[] {
    return [...this.nodes.entries()]
      .filter(([, node]) => node.kind === "file")
      .map(([path]) => path)
      .sort();
  }

  async readFile(path: string): Promise<Uint8Array> {
    this.maybeFail("readFile", path);
    const node = this.nodes.get(this.resolve(path));
    if (node === undefined) throw this.error("ENOENT", "open", path);
    if (node.kind !== "file") throw this.error("EISDIR", "read", path);
    return node.data.slice();
  }

  async readText(path: string): Promise<string> {
    this.maybeFail("readText", path);
    return decoder.decode(await this.readFile(path));
  }

  async writeFile(path: string, data: string | Uint8Array, options?: { mode?: number }): Promise<void> {
    this.maybeFail("writeFile", path);
    const target = this.resolveForWrite(path);
    const existing = this.nodes.get(target);
    if (existing?.kind === "directory") throw this.error("EISDIR", "open", path);
    const mode = options?.mode !== undefined ? 0o100000 | options.mode : (existing?.mode ?? FILE_MODE);
    this.nodes.set(target, this.fileNode(data, mode));
    this.writes.push({ op: "writeFile", path: target });
  }

  async appendFile(path: string, data: string): Promise<void> {
    this.maybeFail("appendFile", path);
    const target = this.resolveForWrite(path);
    const existing = this.nodes.get(target);
    if (existing?.kind === "directory") throw this.error("EISDIR", "open", path);
    const before = existing?.kind === "file" ? existing.data : new Uint8Array();
    const added = encoder.encode(data);
    const combined = new Uint8Array(before.length + added.length);
    combined.set(before);
    combined.set(added, before.length);
    this.nodes.set(target, { kind: "file", data: combined, mode: existing?.mode ?? FILE_MODE, mtimeMs: this.tick() });
    this.writes.push({ op: "appendFile", path: target });
  }

  async mkdir(path: string): Promise<void> {
    this.maybeFail("mkdir", path);
    this.ensureDirectory(this.absolute(path));
    this.writes.push({ op: "mkdir", path: this.absolute(path) });
  }

  async readdir(path: string): Promise<DirEntry[]> {
    this.maybeFail("readdir", path);
    const dir = this.resolve(path);
    const node = this.nodes.get(dir);
    if (node === undefined) throw this.error("ENOENT", "scandir", path);
    if (node.kind !== "directory") throw this.error("ENOTDIR", "scandir", path);
    const prefix = dir === "/" ? "/" : `${dir}/`;
    return [...this.nodes.entries()]
      .filter(([p]) => p !== dir && p.startsWith(prefix) && !p.slice(prefix.length).includes("/"))
      .map(([p, n]) => ({ name: p.slice(prefix.length), kind: n.kind }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  async stat(path: string): Promise<FileStat | undefined> {
    this.maybeFail("stat", path);
    let resolved: string;
    try {
      resolved = this.resolve(path);
    } catch (error) {
      if (error instanceof FileSystemError && (error.code === "ENOENT" || error.code === "ENOTDIR")) return undefined;
      throw error;
    }
    const node = this.nodes.get(resolved);
    if (node === undefined) return undefined;
    return {
      kind: node.kind,
      size: node.kind === "file" ? node.data.length : 0,
      mode: node.mode,
      mtimeMs: node.mtimeMs,
    };
  }

  async rename(from: string, to: string): Promise<void> {
    this.maybeFail("rename", from);
    const source = this.resolveEntryOrMissing(from, "rename");
    const node = source === undefined ? undefined : this.nodes.get(source);
    if (source === undefined || node === undefined) throw this.error("ENOENT", "rename", from);
    if (node.kind === "directory") throw this.error("EISDIR", "rename", from);
    const target = this.resolveForWrite(to);
    this.nodes.delete(source);
    this.nodes.set(target, node);
    this.writes.push({ op: "rename", path: target });
  }

  async remove(path: string): Promise<void> {
    this.maybeFail("remove", path);
    const abs = this.resolveEntryOrMissing(path, "rm");
    const node = abs === undefined ? undefined : this.nodes.get(abs);
    if (node === undefined || abs === undefined) return;
    if (node.kind === "directory") throw this.error("EISDIR", "rm", path);
    this.nodes.delete(abs);
    this.writes.push({ op: "remove", path: abs });
  }

  async chmod(path: string, mode: number): Promise<void> {
    this.maybeFail("chmod", path);
    const target = this.resolve(path);
    const node = this.nodes.get(target);
    if (node === undefined) throw this.error("ENOENT", "chmod", path);
    const typeBits = node.mode & ~0o7777;
    this.nodes.set(target, { ...node, mode: typeBits | mode });
    this.writes.push({ op: "chmod", path: target });
  }

  realpath(path: string): string {
    this.maybeFail("realpath", path);
    const resolved = this.resolve(path);
    if (!this.nodes.has(resolved)) throw this.error("ENOENT", "realpath", path);
    return resolved;
  }

  // -------------------------------------------------------------------------------------------

  private absolute(path: string): string {
    if (!posix.isAbsolute(path)) throw new Error(`InMemoryFileSystem needs absolute paths, got "${path}"`);
    return posix.normalize(path).replace(/(.)\/$/, "$1");
  }

  /**
   * Resolves every symlink on the way, including the last component. Throws ENOENT, ENOTDIR or ELOOP.
   * Like realpath(3), `..` is resolved physically: after a symlink it goes to the parent of the
   * link's target, not of the link. So the path is never normalized lexically before walking it.
   */
  private resolve(path: string, hops = 0): string {
    if (!posix.isAbsolute(path)) throw new Error(`InMemoryFileSystem needs absolute paths, got "${path}"`);
    const parts = path.split("/").filter((part) => part !== "" && part !== ".");
    let current = "/";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i] ?? "";
      if (part === "..") {
        current = posix.dirname(current);
        continue;
      }
      const next = current === "/" ? `/${part}` : `${current}/${part}`;
      const node = this.nodes.get(next);
      if (node === undefined) {
        throw this.error("ENOENT", "resolve", path);
      }
      if (node.kind === "symlink") {
        if (hops >= MAX_SYMLINK_HOPS) throw this.error("ELOOP", "resolve", path);
        const target = posix.isAbsolute(node.target) ? node.target : `${current}/${node.target}`;
        const rest = parts.slice(i + 1).join("/");
        return this.resolve(rest ? `${target}/${rest}` : target, hops + 1);
      }
      if (node.kind === "file" && i < parts.length - 1) throw this.error("ENOTDIR", "resolve", path);
      current = next;
    }
    return current;
  }

  /** Resolves the parent directory (which must exist) and follows a symlink at the last component. */
  private resolveForWrite(path: string): string {
    const target = this.resolveEntry(path, "open");
    const node = this.nodes.get(target);
    const parent = posix.dirname(target);
    return node?.kind === "symlink" ? this.resolveForWrite(posix.isAbsolute(node.target) ? node.target : posix.join(parent, node.target)) : target;
  }

  /** The entry itself (a symlink is not followed) inside its resolved parent directory, as rm and rename see it. */
  private resolveEntry(path: string, op: string): string {
    if (!posix.isAbsolute(path)) throw new Error(`InMemoryFileSystem needs absolute paths, got "${path}"`);
    const trimmed = path.replace(/(.)\/+$/, "$1");
    const name = posix.basename(trimmed);
    if (trimmed === "/" || name === "." || name === "..") return this.resolve(trimmed);
    // dirname keeps any `..` in the parent, so resolve() walks it physically.
    const parent = this.resolve(posix.dirname(trimmed));
    if (this.nodes.get(parent)?.kind !== "directory") throw this.error("ENOTDIR", op, path);
    return parent === "/" ? `/${name}` : `${parent}/${name}`;
  }

  /** resolveEntry, but a missing parent directory gives undefined (rm -f and rename report ENOENT themselves). */
  private resolveEntryOrMissing(path: string, op: string): string | undefined {
    try {
      return this.resolveEntry(path, op);
    } catch (error) {
      if (error instanceof FileSystemError && error.code === "ENOENT") return undefined;
      throw error;
    }
  }

  private ensureDirectory(path: string): void {
    const parts = path.split("/").filter(Boolean);
    let current = "";
    for (const part of parts) {
      current = `${current}/${part}`;
      const node = this.nodes.get(current);
      if (node === undefined) this.nodes.set(current, { kind: "directory", mode: DIR_MODE, mtimeMs: this.tick() });
      else if (node.kind === "file") throw this.error("ENOTDIR", "mkdir", path);
      else if (node.kind === "symlink") current = this.resolve(current);
    }
  }

  private fileNode(content: string | Uint8Array, mode: number): Node {
    const data = typeof content === "string" ? encoder.encode(content) : content.slice();
    return { kind: "file", data, mode, mtimeMs: this.tick() };
  }

  private maybeFail(op: FileSystemOperation, path: string): void {
    const index = this.failures.findIndex((failure) => failure.op === op);
    if (index === -1) return;
    const [failure] = this.failures.splice(index, 1);
    if (failure) throw this.error(failure.code, op, path);
  }

  private error(code: string, op: string, path: string): FileSystemError {
    return new FileSystemError(code, `${code}: ${op} '${path}'`);
  }

  private tick(): number {
    return ++this.clockMs;
  }
}
