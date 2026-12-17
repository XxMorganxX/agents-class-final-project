import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { CONFIG } from "../../shared/config";
import { check, RuntimeFile } from "../../shared/schemas";
import { EventLog } from "../event-log/event-log";
import { countPiEntries, piHookEntries, type JsonObject } from "./hook-entries";
import { HookInstaller } from "./hook-installer";

const APP_DATA = "/home/sam/.pi-sidecar";
const SETTINGS = "/home/sam/.claude/settings.json";
const SCRIPT_SOURCE = "/opt/pi/resources/pi-hook.mjs";
const SCRIPT_TEXT = "// pi-hook.mjs\n";
const USER_SETTINGS = `{
    "model": "opus",
    "hooks": {
        "Stop": [{ "hooks": [{ "type": "command", "command": "say done" }] }]
    }
}`;

function harness(seed: Record<string, string> = {}) {
  const fs = new InMemoryFileSystem({ [SCRIPT_SOURCE]: SCRIPT_TEXT, [`${APP_DATA}/.keep`]: "", ...seed });
  const log = new EventLog({ dir: APP_DATA, debug: () => false, fs, clock: new FakeClock() });
  let next = 0;
  const installer = new HookInstaller({
    settingsPath: SETTINGS,
    appDataDir: APP_DATA,
    scriptSource: SCRIPT_SOURCE,
    fs,
    log,
    pid: 4242,
    randomToken: (bytes) => (next++ % 16).toString(16).repeat(bytes * 2),
  });
  const read = (path = SETTINGS) => fs.readText(path);
  /** Writes outside Pi's app-data folder (the event log lives there). */
  const outsideWrites = () => fs.writes.filter((w) => !w.path.startsWith(APP_DATA));
  return { fs, installer, read, outsideWrites };
}

describe("HookInstaller preview (US-04)", () => {
  it("shows Pi's three exact entries and writes nothing", async () => {
    const { fs, installer } = harness({ [SETTINGS]: USER_SETTINGS });
    expect(await installer.preview()).toEqual({ ok: true, value: piHookEntries(APP_DATA) });
    expect(fs.writes).toEqual([]);
  });
});

describe("HookInstaller install (US-04, FD rule 8)", () => {
  it("adds only Pi's entries and keeps every other key and hook", async () => {
    const { installer, read } = harness({ [SETTINGS]: USER_SETTINGS });
    expect((await installer.install(true)).ok).toBe(true);
    const after = JSON.parse(await read()) as JsonObject;
    expect(after.model).toBe("opus");
    expect(JSON.stringify(after)).toContain("say done");
    expect(countPiEntries(after)).toBe(3);
    expect(await installer.status()).toBe("installed");
  });

  it("keeps the file's own indent", async () => {
    const { installer, read } = harness({ [SETTINGS]: USER_SETTINGS });
    await installer.install(true);
    expect((await read()).split("\n")[1]).toMatch(/^ {4}"model"/);
  });

  it("refuses a settings file that isn't valid JSON and writes nothing at all", async () => {
    const { installer, read, outsideWrites } = harness({ [SETTINGS]: "{ not json" });
    expect(await installer.install(true)).toEqual({ ok: false, error: "settings-not-json" });
    expect(outsideWrites()).toEqual([]);
    expect(await read()).toBe("{ not json");
  });

  it("takes a byte-exact backup of the file before install, owner-only", async () => {
    const { fs, installer } = harness({ [SETTINGS]: USER_SETTINGS });
    const installed = await installer.install(true);
    expect(installed.ok).toBe(true);
    if (!installed.ok) return;
    expect(installed.value.backupPath.startsWith(APP_DATA)).toBe(true);
    expect(await fs.readText(installed.value.backupPath)).toBe(USER_SETTINGS);
    expect(((await fs.stat(installed.value.backupPath))?.mode ?? 0) & 0o777).toBe(0o600);
  });

  it("creates the settings file (and ~/.claude) when there is none", async () => {
    const { installer, read } = harness();
    expect((await installer.install(true)).ok).toBe(true);
    expect(countPiEntries(JSON.parse(await read()) as JsonObject)).toBe(3);
  });

  it("copies the hook script into app-data, where the entries run it", async () => {
    const { fs, installer } = harness({ [SETTINGS]: USER_SETTINGS });
    await installer.install(true);
    expect(await fs.readText(`${APP_DATA}/${CONFIG.hookInstaller.scriptFileName}`)).toBe(SCRIPT_TEXT);
  });

  it("writes the settings file through a temporary file renamed over it", async () => {
    const { fs, installer } = harness({ [SETTINGS]: USER_SETTINGS });
    await installer.install(true);
    const ops = fs.writes.filter((w) => w.path.startsWith("/home/sam/.claude/") && w.op !== "mkdir");
    expect(ops.map((w) => [w.op, w.path])).toEqual([
      ["writeFile", `${SETTINGS}${CONFIG.hookInstaller.tempFileSuffix}`],
      ["rename", SETTINGS],
    ]);
  });

  it("keeps a symlinked settings file a symlink, and writes the file it points to", async () => {
    const { fs, installer } = harness({ "/home/sam/dotfiles/claude.json": USER_SETTINGS });
    fs.symlink("/home/sam/dotfiles/claude.json", SETTINGS);
    await installer.install(true);
    expect(countPiEntries(JSON.parse(await fs.readText("/home/sam/dotfiles/claude.json")) as JsonObject)).toBe(3);
    expect(fs.realpath(SETTINGS)).toBe("/home/sam/dotfiles/claude.json");
  });

  it("reports a failed write and leaves the settings file as it was", async () => {
    const { fs, installer, read } = harness({ [SETTINGS]: USER_SETTINGS });
    fs.failNext("rename", "EACCES");
    expect(await installer.install(true)).toEqual({ ok: false, error: "write-failed" });
    expect(await read()).toBe(USER_SETTINGS);
  });

  it("installing twice adds no second copy", async () => {
    const { installer, read } = harness({ [SETTINGS]: USER_SETTINGS });
    await installer.install(true);
    await installer.install(true);
    expect(countPiEntries(JSON.parse(await read()) as JsonObject)).toBe(3);
  });
});

describe("HookInstaller remove (US-05, FD rule 8)", () => {
  it("gives back the identical file after install then remove", async () => {
    const { installer, read } = harness({ [SETTINGS]: USER_SETTINGS });
    await installer.install(true);
    expect(await installer.remove()).toEqual({ ok: true, value: { removed: 3, restoredFromBackup: true } });
    expect(await read()).toBe(USER_SETTINGS);
  });

  it("removes the file again when Pi created it", async () => {
    const { fs, installer } = harness();
    await installer.install(true);
    expect((await installer.remove()).ok).toBe(true);
    expect(await fs.stat(SETTINGS)).toBeUndefined();
  });

  it("keeps the student's later edits and takes out only Pi's entries", async () => {
    const { fs, installer, read } = harness({ [SETTINGS]: USER_SETTINGS });
    await installer.install(true);
    const edited = JSON.parse(await read()) as JsonObject;
    await fs.writeFile(SETTINGS, JSON.stringify({ ...edited, theme: "dark" }, null, 4));
    expect(await installer.remove()).toEqual({ ok: true, value: { removed: 3, restoredFromBackup: false } });
    const after = JSON.parse(await read()) as JsonObject;
    expect(after.theme).toBe("dark");
    expect(after.model).toBe("opus");
    expect(countPiEntries(after)).toBe(0);
    expect(JSON.stringify(after)).toContain("say done");
  });

  it("says no Pi hooks were found, and changes nothing, when they are already gone", async () => {
    const { installer, read, outsideWrites } = harness({ [SETTINGS]: USER_SETTINGS });
    expect(await installer.remove()).toEqual({ ok: true, value: { removed: 0, restoredFromBackup: false } });
    expect(outsideWrites()).toEqual([]);
    expect(await read()).toBe(USER_SETTINGS);
  });

  it("refuses a settings file that isn't valid JSON", async () => {
    const { installer } = harness({ [SETTINGS]: "[1," });
    expect(await installer.remove()).toEqual({ ok: false, error: "settings-not-json" });
  });

  it("install then remove gives back the same bytes for any settings file (property test)", async () => {
    const value = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => k !== "hooks" && k !== "__proto__"), fc.jsonValue(), { maxKeys: 5 });
    const indent = fc.constantFrom(0, 2, 4, "\t");
    const newline = fc.boolean();
    await fc.assert(
      fc.asyncProperty(value, indent, newline, async (settings, space, finalNewline) => {
        const text = `${JSON.stringify(settings, null, space)}${finalNewline ? "\n" : ""}`;
        const { installer, read } = harness({ [SETTINGS]: text });
        const installed = await installer.install(true);
        expect(installed.ok).toBe(true);
        expect((await installer.remove()).ok).toBe(true);
        expect(await read()).toBe(text);
      }),
      { numRuns: 60 },
    );
  });
});

describe("HookInstaller status", () => {
  it("is not-installed, installed, then partial when the student deletes one entry", async () => {
    const { fs, installer, read } = harness({ [SETTINGS]: USER_SETTINGS });
    expect(await installer.status()).toBe("not-installed");
    await installer.install(true);
    expect(await installer.status()).toBe("installed");
    const settings = JSON.parse(await read()) as { hooks: Record<string, unknown> };
    delete settings.hooks.UserPromptSubmit;
    await fs.writeFile(SETTINGS, JSON.stringify(settings));
    expect(await installer.status()).toBe("partial");
  });

  it("says when the settings file isn't valid JSON", async () => {
    const { installer } = harness({ [SETTINGS]: "nope" });
    expect(await installer.inspect()).toBe("settings-not-json");
  });
});

describe("HookInstaller runtime file (US-04, NFR-5.3)", () => {
  it("writes {port, token, pid} owner-only, and the token never reaches settings.json", async () => {
    const { fs, installer, read } = harness({ [SETTINGS]: USER_SETTINGS });
    await installer.install(true);
    const { token, port } = await installer.writeRuntimeFile(51_234);
    const path = `${APP_DATA}/${CONFIG.runtimeFile.fileName}`;
    const runtime: unknown = JSON.parse(await fs.readText(path));
    expect(check(RuntimeFile, runtime).ok).toBe(true);
    expect(runtime).toEqual({ port: 51_234, token, pid: 4242 });
    expect(port).toBe(51_234);
    expect(((await fs.stat(path))?.mode ?? 0) & 0o777).toBe(0o600);
    expect(await read()).not.toContain(token);
  });

  it("makes a new token at every launch", async () => {
    const { installer } = harness();
    const first = await installer.writeRuntimeFile(1_025);
    const second = await installer.writeRuntimeFile(1_025);
    expect(first.token).not.toBe(second.token);
    expect(first.token).toHaveLength(CONFIG.runtimeFile.tokenBytes * 2);
  });

  it("deletes the runtime file at quit", async () => {
    const { fs, installer } = harness();
    await installer.writeRuntimeFile(1_025);
    await installer.deleteRuntimeFile();
    expect(await fs.stat(`${APP_DATA}/${CONFIG.runtimeFile.fileName}`)).toBeUndefined();
  });

  it("uses crypto random bytes by default: two installers never share a token", async () => {
    const fs = new InMemoryFileSystem({ [`${APP_DATA}/.keep`]: "" });
    const log = new EventLog({ dir: APP_DATA, debug: () => false, fs, clock: new FakeClock() });
    const make = () => new HookInstaller({ settingsPath: SETTINGS, appDataDir: APP_DATA, scriptSource: SCRIPT_SOURCE, fs, log });
    const a = await make().writeRuntimeFile(2_000);
    const b = await make().writeRuntimeFile(2_000);
    expect(a.token).toMatch(/^[0-9a-f]+$/);
    expect(a.token).not.toBe(b.token);
  });
});

describe("HookInstaller refreshScript (INS-6)", () => {
  const SCRIPT = `${APP_DATA}/${CONFIG.hookInstaller.scriptFileName}`;

  async function installed() {
    const h = harness({ [SETTINGS]: USER_SETTINGS });
    expect((await h.installer.install(true)).ok).toBe(true);
    return h;
  }
  /** The writes since `from`, without the event log's. */
  const writesSince = (fs: InMemoryFileSystem, from: number) => fs.writes.slice(from).filter((w) => !w.path.endsWith(CONFIG.eventLog.fileName));

  it("replaces an out-of-date copy through a temporary file, and never writes settings.json", async () => {
    const { fs, installer, read } = await installed();
    const settings = await read();
    await fs.writeFile(SCRIPT, "// an older version\n");
    const from = fs.writes.length;
    await installer.refreshScript();
    expect(await read(SCRIPT)).toBe(SCRIPT_TEXT);
    expect(writesSince(fs, from).filter((w) => w.op === "writeFile").map((w) => w.path)).toEqual([`${SCRIPT}${CONFIG.hookInstaller.tempFileSuffix}`]);
    expect(writesSince(fs, from).some((w) => w.op === "rename")).toBe(true);
    expect(fs.writes.slice(from).every((w) => w.path.startsWith(APP_DATA))).toBe(true);
    expect(await read()).toBe(settings);
  });

  it("restores a missing copy, also when only some of Pi's entries are left", async () => {
    const { fs, installer, read } = await installed();
    const settings = JSON.parse(await read()) as { hooks: Record<string, unknown> };
    delete settings.hooks["UserPromptSubmit"];
    await fs.writeFile(SETTINGS, JSON.stringify(settings));
    await fs.remove(SCRIPT);
    await installer.refreshScript();
    expect(await read(SCRIPT)).toBe(SCRIPT_TEXT);
  });

  it("writes nothing when the copy is current", async () => {
    const { fs, installer } = await installed();
    const from = fs.writes.length;
    await installer.refreshScript();
    expect(writesSince(fs, from)).toEqual([]);
  });

  it("writes nothing when no Pi hook is installed, or the settings file is missing or isn't JSON", async () => {
    for (const seed of [{ [SETTINGS]: USER_SETTINGS }, {}, { [SETTINGS]: "{ half" }]) {
      const { fs, installer } = harness(seed as Record<string, string>);
      await installer.refreshScript();
      expect(writesSince(fs, 0)).toEqual([]);
    }
  });

  it("logs a failure, keeps the old copy and doesn't throw", async () => {
    const { fs, installer, read } = await installed();
    await fs.writeFile(SCRIPT, "// an older version\n");
    fs.failNext("rename", "EACCES");
    await installer.refreshScript();
    expect(await read(SCRIPT)).toBe("// an older version\n");
    expect(await fs.stat(`${SCRIPT}${CONFIG.hookInstaller.tempFileSuffix}`)).toBeUndefined();
  });
});

describe("HookInstaller and hooks that aren't this Pi's (INS-2, INS-7)", () => {
  const mine = "node ~/.claude/hooks/api-hook.mjs";
  const withMine = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: mine }] }] } });

  it("installing and removing keep a student's hook with a similar file name", async () => {
    const { installer, read } = harness({ [SETTINGS]: withMine });
    await installer.install(true);
    expect(await read()).toContain(mine);
    await installer.remove();
    expect(JSON.parse(await read())).toEqual(JSON.parse(withMine));
  });

  it("hooks that run another folder's script don't count as installed, and installing replaces them", async () => {
    const other = { hooks: Object.fromEntries(piHookEntries("/old/Pi").map((e) => [e.event, [{ ...(e.matcher === undefined ? {} : { matcher: e.matcher }), hooks: [{ type: "command", command: e.command }] }]])) };
    const { installer, read } = harness({ [SETTINGS]: JSON.stringify(other) });
    expect(await installer.status()).toBe("partial");
    expect((await installer.install(true)).ok).toBe(true);
    expect(await installer.status()).toBe("installed");
    expect(await read()).not.toContain("/old/Pi");
  });
});
