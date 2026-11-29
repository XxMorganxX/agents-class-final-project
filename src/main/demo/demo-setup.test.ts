import { describe, expect, it } from "vitest";
import { InMemoryFileSystem } from "../../../test/fakes";
import { CONFIG } from "../../shared/config";
import { fillTemplate } from "../../shared/template";
import { piHookEntries } from "../hook-installer/hook-entries";
import { DemoSetup } from "./demo-setup";

const APP_DATA = "/home/student/.pi-sidecar";
const REPO = "/app/resources/demo-repo";
const SANDBOX = `${APP_DATA}/${CONFIG.demo.settingsFileName}`;

async function harness() {
  const fs = new InMemoryFileSystem();
  await fs.mkdir(APP_DATA);
  await fs.mkdir(REPO);
  await fs.writeFile(`${REPO}/README.md`, "demo\n");
  const demo = new DemoSetup({ fs, appDataDir: APP_DATA, repoRoot: REPO, config: CONFIG });
  return { fs, demo };
}

describe("DemoSetup (demo mode's stand-in for C6 and C7)", () => {
  it("runs the four steps in order; only the hooks step fails on a first launch (US-02)", async () => {
    const { demo } = await harness();
    expect(await demo.runAll()).toEqual([
      { step: "repo", status: "pass" },
      { step: "hooks", status: "fail", ...CONFIG.setupText.hooksNotInstalled },
      { step: "claude-code", status: "pass" },
      { step: "api-key", status: "pass" },
    ]);
    expect(demo.currentRepo()).toBe(REPO);
  });

  it("previews the exact entries U2's installer would add, and writes nothing (US-04)", async () => {
    const { fs, demo } = await harness();
    const before = fs.writes.length;
    expect(await demo.preview()).toEqual({ ok: true, value: piHookEntries(APP_DATA, CONFIG) });
    expect(fs.writes.length).toBe(before);
  });

  it("installs into the sandboxed settings file in app-data, never into ~/.claude, and the hooks step then passes", async () => {
    const { fs, demo } = await harness();
    const before = fs.writes.length;
    expect((await demo.install(true)).ok).toBe(true);
    expect(fs.writes.slice(before).map((w) => w.path)).toEqual([SANDBOX]);
    expect(await demo.status()).toBe("installed");
    expect(await demo.runStep("hooks")).toEqual({ step: "hooks", status: "pass" });
    expect(JSON.parse(await fs.readText(SANDBOX)).hooks.Stop).toHaveLength(1);
  });

  it("removes Pi's entries, then says none are left (US-05)", async () => {
    const { demo } = await harness();
    await demo.install(true);
    expect(await demo.remove()).toEqual({ ok: true, value: { removed: 3, restoredFromBackup: false } });
    expect(await demo.remove()).toEqual({ ok: true, value: { removed: 0, restoredFromBackup: false } });
    expect(await demo.status()).toBe("not-installed");
  });

  it("refuses a sandbox file that isn't JSON and leaves it byte-for-byte unchanged", async () => {
    const { fs, demo } = await harness();
    await fs.writeFile(SANDBOX, "{ not json");
    expect(await demo.install(true)).toEqual({ ok: false, error: "settings-not-json" });
    expect(await fs.readText(SANDBOX)).toBe("{ not json");
    expect(await demo.runStep("hooks")).toEqual({ step: "hooks", status: "fail", ...CONFIG.setupText.hooksSettingsInvalid });
  });

  it("keeps watching the bundled demo repo when the student picks another folder (its lessons are about that repo)", async () => {
    const { demo } = await harness();
    expect(await demo.chooseRepo("/home/student/elsewhere")).toEqual({ step: "repo", status: "pass" });
    expect(demo.currentRepo()).toBe(REPO);
  });

  it("fails the repo step, naming the folder, when the demo repo is gone (US-03)", async () => {
    const fs = new InMemoryFileSystem();
    await fs.mkdir(APP_DATA);
    const demo = new DemoSetup({ fs, appDataDir: APP_DATA, repoRoot: REPO, config: CONFIG });
    expect(await demo.runStep("repo")).toEqual({
      step: "repo",
      status: "fail",
      missing: fillTemplate(CONFIG.setupText.repoGone.missing, { path: REPO }),
      fixHint: fillTemplate(CONFIG.setupText.repoGone.fixHint, { path: REPO }),
    });
  });
});
