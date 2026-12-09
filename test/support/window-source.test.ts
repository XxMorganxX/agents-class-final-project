import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("the window's source (U6)", () => {
  it("never raises OS notifications: new cards show only as an in-window badge (US-16, FR-3.4)", () => {
    const dir = join(process.cwd(), "src/renderer");
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(/\bNotification\b/);
  });
});
