import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { nodeSpawn } from "../ports";
import { CONFIG } from "../../shared/config";
import {
  countPiEntries,
  formatSettings,
  isPiEntry,
  quotedScript,
  mergePiHooks,
  piHookEntries,
  piHookStatus,
  removePiHooks,
  settingsShapeProblem,
  shellQuote,
  type JsonObject,
  type JsonValue,
} from "./hook-entries";

const APP_DATA = "/Users/sam/Library/Application Support/Pi";
const ENTRIES = piHookEntries(APP_DATA);

describe("piHookEntries (FD rule 9)", () => {
  it("is one entry per event, PostToolUse with the Edit|Write|MultiEdit matcher", () => {
    expect(ENTRIES.map((e) => [e.event, e.matcher])).toEqual([
      ["PostToolUse", "Edit|Write|MultiEdit"],
      ["Stop", undefined],
      ["UserPromptSubmit", undefined],
    ]);
  });

  it("runs the script in app-data, quoted, with the event name, and always exits 0 without output", () => {
    expect(ENTRIES[1]?.command).toBe(`test -f '${APP_DATA}/pi-hook.mjs' && node '${APP_DATA}/pi-hook.mjs' Stop >/dev/null 2>&1; exit 0`);
  });

  it("never contains a token or a port (US-04, clarification 1)", () => {
    for (const entry of ENTRIES) {
      expect(entry.command).not.toMatch(/token|x-pi|4780|127\.0\.0\.1/);
    }
  });

  it("leaves out matcher keys it doesn't need, so the preview shows exactly what is written", () => {
    expect(Object.keys(ENTRIES[1] ?? {})).toEqual(["event", "command"]);
  });
});

describe("shellQuote", () => {
  it("passes any path through sh as one literal argument", async () => {
    const paths = ["/a b/c", "/it's/here", "/$(touch x)/`id`/;rm -rf", "/tab\there", '/dq"x', "/new\nline", "/back\\slash"];
    for (const path of paths) {
      const result = await nodeSpawn("/bin/sh", ["-c", `printf '%s' ${shellQuote(path)}`], { cwd: "/", timeoutMs: 5_000 });
      expect(result).toMatchObject({ kind: "exited", exitCode: 0, stdout: path });
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Arbitraries: random Claude Code settings files without Pi's entries.
// ---------------------------------------------------------------------------------------------

const keyArb = fc.oneof(
  fc.constantFrom("permissions", "env", "model", "statusLine", "__proto__", "constructor", "toString", "hooks2", ""),
  fc.string({ maxLength: 8 }),
);
const leafArb: fc.Arbitrary<JsonValue> = fc.oneof(fc.constant(null), fc.boolean(), fc.integer(), fc.string({ maxLength: 12 }));
const jsonArb: fc.Arbitrary<JsonValue> = fc.letrec<{ value: JsonValue }>((tie) => ({
  value: fc.oneof(
    { depthSize: "small" },
    leafArb,
    fc.array(tie("value"), { maxLength: 3 }),
    fc.dictionary(keyArb, tie("value"), { maxKeys: 3 }),
  ),
})).value;

const userCommandArb = fc.string({ maxLength: 20 }).filter((s) => !s.includes(CONFIG.hookInstaller.entryMarker));
const userHandlerArb: fc.Arbitrary<JsonValue> = fc.oneof(
  fc.record({ type: fc.constant("command"), command: userCommandArb }),
  fc.record({ type: fc.constant("command"), command: userCommandArb, timeout: fc.integer({ min: 1, max: 60 }) }),
  fc.record({ type: fc.constantFrom("prompt", "agent"), prompt: fc.string({ maxLength: 10 }) }),
  leafArb,
);
const userGroupArb: fc.Arbitrary<JsonValue> = fc.oneof(
  fc.record({ matcher: fc.string({ maxLength: 10 }), hooks: fc.array(userHandlerArb, { maxLength: 3 }) }),
  fc.record({ hooks: fc.array(userHandlerArb, { maxLength: 3 }) }),
  jsonArb,
);
const eventNameArb = fc.constantFrom("PostToolUse", "Stop", "UserPromptSubmit", "PreToolUse", "SessionStart", "Notification", "__proto__");
/** Every event list non-empty, and `hooks` non-empty when present: an empty container Pi fills can't be told from one Pi made. */
const hooksArb: fc.Arbitrary<JsonObject> = fc.dictionary(eventNameArb, fc.array(userGroupArb, { minLength: 1, maxLength: 3 }), { minKeys: 1, maxKeys: 4 });
const settingsArb: fc.Arbitrary<JsonObject> = fc
  .tuple(fc.dictionary(keyArb.filter((k) => k !== "hooks"), jsonArb, { maxKeys: 4 }), fc.option(hooksArb, { nil: undefined }), fc.boolean())
  .map(([rest, hooks, hooksFirst]) => {
    if (hooks === undefined) return rest;
    // Object.fromEntries defines "__proto__" as an own key, as JSON.parse does.
    return Object.fromEntries(hooksFirst ? [["hooks", hooks], ...Object.entries(rest)] : [...Object.entries(rest), ["hooks", hooks]]) as JsonObject;
  });

/** What JSON.parse would make of it: proves the functions keep "__proto__" as plain data. */
const viaJson = (value: JsonValue) => JSON.stringify(value);

describe("mergePiHooks and removePiHooks (property tests, US-04 and US-05)", () => {
  it("merge then remove gives back the same settings, keys in the same order", () => {
    fc.assert(
      fc.property(settingsArb, (settings) => {
        const merged = mergePiHooks(settings, ENTRIES);
        const { settings: restored, removed } = removePiHooks(merged);
        expect(removed).toBe(3);
        expect(viaJson(restored)).toBe(viaJson(settings));
      }),
      { numRuns: 400 },
    );
  });

  it("merge leaves every other key, event and user hook untouched, and appends Pi's after the user's", () => {
    fc.assert(
      fc.property(settingsArb, (settings) => {
        const merged = mergePiHooks(settings, ENTRIES);
        for (const key of Object.keys(settings)) if (key !== "hooks") expect(viaJson(merged[key] ?? null)).toBe(viaJson(settings[key] ?? null));
        const before = (settings.hooks ?? {}) as JsonObject;
        const after = merged.hooks as JsonObject;
        for (const [event, groups] of Object.entries(before)) {
          const kept = (after[event] as JsonValue[]).slice(0, (groups as JsonValue[]).length);
          expect(viaJson(kept)).toBe(viaJson(groups));
        }
        expect(countPiEntries(merged)).toBe(3);
        expect(piHookStatus(merged)).toBe("installed");
      }),
      { numRuns: 300 },
    );
  });

  it("merge never mutates its input", () => {
    fc.assert(
      fc.property(settingsArb, (settings) => {
        const copy = viaJson(settings);
        mergePiHooks(settings, ENTRIES);
        removePiHooks(mergePiHooks(settings, ENTRIES));
        expect(viaJson(settings)).toBe(copy);
      }),
    );
  });

  it("merging twice is the same as merging once (installing again adds no duplicate entries)", () => {
    fc.assert(
      fc.property(settingsArb, (settings) => {
        const once = mergePiHooks(settings, ENTRIES);
        expect(viaJson(mergePiHooks(once, ENTRIES))).toBe(viaJson(once));
      }),
    );
  });

  it("remove is idempotent, and finds nothing in settings without Pi's entries", () => {
    fc.assert(
      fc.property(settingsArb, (settings) => {
        expect(removePiHooks(settings)).toEqual({ settings, removed: 0 });
        const once = removePiHooks(mergePiHooks(settings, ENTRIES)).settings;
        const twice = removePiHooks(once);
        expect(twice.removed).toBe(0);
        expect(viaJson(twice.settings)).toBe(viaJson(once));
      }),
    );
  });

  it("keeps a user's later edits: remove after the user changed other parts leaves those changes", () => {
    fc.assert(
      fc.property(settingsArb, jsonArb, (settings, edit) => {
        const merged = mergePiHooks(settings, ENTRIES);
        const edited = { ...merged, userAddedLater: edit };
        const { settings: out } = removePiHooks(edited);
        expect(viaJson(out.userAddedLater ?? null)).toBe(viaJson(edit));
        expect(countPiEntries(out)).toBe(0);
      }),
    );
  });

  it("removes a Pi entry a user moved into one of their own groups, and keeps their hooks there", () => {
    const settings: JsonObject = {
      hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }, { type: "command", command: `node '${APP_DATA}/pi-hook.mjs' Stop` }] }] },
    };
    expect(removePiHooks(settings, CONFIG, quotedScript(APP_DATA))).toEqual({ settings: { hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] } }, removed: 1 });
  });
});

describe("isPiEntry", () => {
  it("matches each entry Pi writes", () => {
    const merged = mergePiHooks({}, ENTRIES);
    const handlers = Object.values(merged.hooks as JsonObject).flatMap((groups) => (groups as { hooks: JsonValue[] }[]).flatMap((g) => g.hooks));
    expect(handlers).toHaveLength(3);
    for (const handler of handlers) expect(isPiEntry(handler)).toBe(true);
  });

  it("matches no user hook and no other JSON value", () => {
    fc.assert(
      fc.property(fc.oneof(userHandlerArb, jsonArb), (value) => {
        expect(isPiEntry(value)).toBe(false);
      }),
    );
  });

  it("matches Pi's command from another folder: an older or moved copy", () => {
    for (const dir of ["/Users/sam/Library/Application Support/Pi", "/tmp/it's here"]) {
      for (const entry of piHookEntries(dir)) expect(isPiEntry({ type: "command", command: entry.command })).toBe(true);
    }
  });

  it.each(["node ~/.claude/hooks/api-hook.mjs", "node '/Users/sam/hooks/pi-hook.mjs' Stop", "node ./pi-hook.mjs.bak", `shasum '${APP_DATA}/pi-hook.mjs' >> ~/log`])("leaves the student's own hook alone: %s", (command) => {
    expect(isPiEntry({ type: "command", command }, CONFIG, quotedScript(APP_DATA))).toBe(false);
  });

  it("needs a command hook: a prompt hook that mentions the script isn't Pi's", () => {
    expect(isPiEntry({ type: "prompt", prompt: "run pi-hook.mjs" })).toBe(false);
  });
});

describe("piHookStatus", () => {
  it("is not-installed, partial or installed", () => {
    const merged = mergePiHooks({}, ENTRIES);
    expect(piHookStatus({})).toBe("not-installed");
    expect(piHookStatus(merged)).toBe("installed");
    const hooks = merged.hooks as JsonObject;
    expect(piHookStatus({ hooks: { ...hooks, Stop: [] } })).toBe("partial");
  });

  it("is partial when the PostToolUse entry's matcher was changed, because Pi would miss Write events", () => {
    const merged = mergePiHooks({}, ENTRIES);
    const hooks = merged.hooks as { PostToolUse: { matcher: string }[] };
    expect(piHookStatus({ hooks: { ...merged.hooks as JsonObject, PostToolUse: [{ ...hooks.PostToolUse[0], matcher: "Edit" }] } })).toBe("partial");
  });
});

describe("settingsShapeProblem", () => {
  it("accepts any object whose hooks, if present, hold lists for Pi's events", () => {
    fc.assert(
      fc.property(settingsArb, (settings) => {
        expect(settingsShapeProblem(settings)).toBeUndefined();
      }),
    );
  });

  it("refuses a file that isn't an object, a hooks value that isn't an object, and a Pi event that isn't a list", () => {
    expect(settingsShapeProblem([])).toBeDefined();
    expect(settingsShapeProblem(null)).toBeDefined();
    expect(settingsShapeProblem({ hooks: [] })).toBeDefined();
    expect(settingsShapeProblem({ hooks: { Stop: {} } })).toBeDefined();
    expect(settingsShapeProblem({ hooks: { PreToolUse: "odd but not Pi's" } })).toBeUndefined();
  });
});

describe("formatSettings", () => {
  it("keeps the file's indent and final newline", () => {
    expect(formatSettings({ a: [1] }, '{\n    "x": 1\n}\n')).toBe('{\n    "a": [\n        1\n    ]\n}\n');
    expect(formatSettings({ a: 1 }, '{\n\t"x": 1\n}')).toBe('{\n\t"a": 1\n}');
  });

  it("keeps a file written on one line on one line", () => {
    expect(formatSettings({ a: 1, b: [2] }, '{"x":1}')).toBe('{"a":1,"b":[2]}');
  });

  it("writes a new file with the configured indent and a final newline", () => {
    expect(formatSettings({ a: 1 }, undefined)).toBe('{\n  "a": 1\n}\n');
  });
});
