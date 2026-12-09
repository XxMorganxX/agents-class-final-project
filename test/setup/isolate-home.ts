import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

// Every test worker gets a throwaway HOME, so nothing a test builds from os.homedir()
// (for example the default ~/.claude/settings.json path) can reach the real file.
const fakeHome = mkdtempSync(join(tmpdir(), "pi-test-home-"));
process.env["HOME"] = fakeHome;
process.env["USERPROFILE"] = fakeHome;

afterAll(() => {
  rmSync(fakeHome, { recursive: true, force: true });
});
