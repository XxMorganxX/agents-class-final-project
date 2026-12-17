import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canWriteTo } from "./data-folder";

describe("canWriteTo (SET-8)", () => {
  let root: string;
  beforeEach(() => void (root = mkdtempSync(join(tmpdir(), "pi-data-"))));
  afterEach(() => {
    chmodSync(root, 0o700);
    rmSync(root, { recursive: true, force: true });
  });

  it("creates a missing folder", () => {
    const folder = join(root, "a", "Pi");
    expect(canWriteTo(folder)).toBe(true);
    expect(existsSync(folder)).toBe(true);
  });

  it.skipIf(process.getuid?.() === 0)("says no to a folder it can't write to, or can't create", () => {
    chmodSync(root, 0o500);
    expect(canWriteTo(root)).toBe(false);
    expect(canWriteTo(join(root, "Pi"))).toBe(false);
  });

  it("says no when a file is in the way", () => {
    writeFileSync(join(root, "Pi"), "");
    expect(canWriteTo(join(root, "Pi"))).toBe(false);
  });
});
