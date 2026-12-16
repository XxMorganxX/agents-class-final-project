import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem } from "../../../test/fakes";
import { arbText } from "../../../test/support/arbitraries";
import { CONFIG } from "../../shared/config";
import { EventLog, type AgentRunLog } from "./event-log";

const DIR = "/appdata/Pi";
const META_FILE = `${DIR}/${CONFIG.eventLog.fileName}`;
const DEBUG_FILE = `${DIR}/${CONFIG.eventLog.debugFileName}`;

function setup(debug = false) {
  const fs = new InMemoryFileSystem();
  const clock = new FakeClock();
  let debugOn = debug;
  const log = new EventLog({ dir: DIR, debug: () => debugOn, fs, clock });
  const read = async (file: string) => {
    await log.flush();
    const stat = await fs.stat(file);
    if (stat === undefined) return [];
    return (await fs.readText(file)).trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
  };
  return { fs, clock, log, read, setDebug: (on: boolean) => (debugOn = on) };
}

const RUN: AgentRunLog = {
  runId: "run-1",
  trigger: "builder-activity",
  toolCalls: [
    { name: "read", ms: 12, ok: true },
    { name: "show_component", ms: 40, ok: true },
  ],
  outcome: "shown",
  componentType: "multiple-choice",
  cardId: "card-1",
  ms: 2_300,
  usage: { inputTokens: 1_200, outputTokens: 300, usd: 0.0003 },
};

describe("EventLog.logRun (US-32, FR-0.6)", () => {
  it("logs the trigger, tool calls, the component shown, timings and tokens as one JSON line", async () => {
    const { log, read } = setup();
    log.logRun(RUN);
    expect(await read(META_FILE)).toEqual([
      {
        at: "2026-11-29T12:00:00.000Z",
        kind: "agent-run",
        runId: "run-1",
        trigger: "builder-activity",
        toolCalls: RUN.toolCalls,
        outcome: "shown",
        componentType: "multiple-choice",
        cardId: "card-1",
        ms: 2_300,
        usage: RUN.usage,
      },
    ]);
  });

  it("logs the reason when nothing was shown", async () => {
    const { log, read } = setup();
    log.logRun({ ...RUN, outcome: "nothing-to-teach", reason: "only a rename", componentType: undefined, cardId: undefined });
    const [line] = await read(META_FILE);
    expect(line).toMatchObject({ outcome: "nothing-to-teach", reason: "only a rename" });
    expect(line).not.toHaveProperty("componentType");
  });

  it("drops anything that isn't run metadata, such as tool parameters someone passed by mistake", async () => {
    const { log, read } = setup();
    const sloppy = { ...RUN, toolCalls: [{ name: "read", ms: 1, ok: true, params: { path: "secret.ts" } }], prompt: "the whole prompt" };
    log.logRun(sloppy as AgentRunLog);
    const text = JSON.stringify(await read(META_FILE));
    expect(text).not.toMatch(/secret\.ts|the whole prompt/);
  });
});

describe("EventLog.logEvent (metadata only)", () => {
  it("writes the kind, the time and the metadata", async () => {
    const { log, read } = setup();
    log.logEvent("card-dropped", { reason: "invalid-twice", type: "quick-time", attempt: 2, builderChecked: false });
    expect(await read(META_FILE)).toEqual([
      { at: "2026-11-29T12:00:00.000Z", kind: "card-dropped", reason: "invalid-twice", type: "quick-time", attempt: 2, builderChecked: false },
    ]);
  });

  it("keeps lines in the order they were logged", async () => {
    const { log, read } = setup();
    for (let i = 0; i < 20; i++) log.logEvent("tick", { i });
    expect((await read(META_FILE)).map((l) => l.i)).toEqual([...Array(20).keys()]);
  });

  it("cuts long strings, so a stray piece of content can't fill the log", async () => {
    const { log, read } = setup();
    log.logEvent("x", { note: "y".repeat(5_000) });
    const [line] = await read(META_FILE);
    expect(String(line?.note).length).toBeLessThanOrEqual(CONFIG.eventLog.maxMetaStringChars);
  });

  it("drops values that aren't strings, finite numbers or booleans, and can't overwrite at or kind", async () => {
    const { log, read } = setup();
    log.logEvent("x", { at: "forged", kind: "forged", nested: { a: 1 } as unknown as string, nan: Number.NaN, ok: true });
    const [line] = await read(META_FILE);
    expect(line).toEqual({ at: "2026-11-29T12:00:00.000Z", kind: "x", ok: true });
  });

  it("writes one line per call, whatever the strings contain", () => {
    return fc.assert(
      fc.asyncProperty(fc.string(), fc.dictionary(fc.string(), fc.oneof(fc.string(), fc.integer(), fc.boolean())), async (kind, meta) => {
        const { log, read } = setup();
        log.logEvent(kind, meta);
        expect(await read(META_FILE)).toHaveLength(1);
      }),
      { numRuns: 50 },
    );
  });
});

describe("EventLog.logContent (debug only, NFR-4.2)", () => {
  it("writes nothing at all while debug is off", async () => {
    const { log, fs } = setup(false);
    log.logContent("student-answer", "my secret answer");
    log.logContent("prompt", "the prompt");
    log.logContent("model-output", "the output");
    await log.flush();
    expect(fs.writes).toEqual([]);
  });

  it("writes content to the separate debug file when debug is on, never to the metadata log", async () => {
    const { log, read } = setup(true);
    log.logContent("student-answer", "the server keeps a Map of clients");
    expect(await read(DEBUG_FILE)).toEqual([
      { at: "2026-11-29T12:00:00.000Z", kind: "content", contentKind: "student-answer", content: "the server keeps a Map of clients" },
    ]);
    expect(await read(META_FILE)).toEqual([]);
  });

  it("follows the debug setting as it changes", async () => {
    const { log, read, setDebug } = setup(false);
    log.logContent("prompt", "one");
    setDebug(true);
    log.logContent("prompt", "two");
    expect((await read(DEBUG_FILE)).map((l) => l.content)).toEqual(["two"]);
  });

  it("treats a debug setting that throws as off", async () => {
    const fs = new InMemoryFileSystem();
    const log = new EventLog({ dir: DIR, debug: () => { throw new Error("settings gone"); }, fs, clock: new FakeClock() });
    log.logContent("prompt", "p");
    await log.flush();
    expect(fs.writes).toEqual([]);
  });
});

describe("EventLog storage (NFR-4.3)", () => {
  it("writes only inside its app-data folder, through the injected file system", async () => {
    const { log, fs } = setup(true);
    log.logRun(RUN);
    log.logEvent("e", {});
    log.logContent("prompt", "p");
    await log.flush();
    expect(fs.writes.length).toBeGreaterThan(0);
    for (const write of fs.writes) expect(write.path === DIR || write.path.startsWith(`${DIR}/`), write.path).toBe(true);
  });

  it("creates the folder if it's missing", async () => {
    const { log, fs } = setup();
    log.logEvent("e", {});
    await log.flush();
    expect(await fs.stat(DIR)).toMatchObject({ kind: "directory" });
  });
});

describe("EventLog write failures (US-32)", () => {
  it("never throws, and reports the first failure once", async () => {
    const { log, fs } = setup();
    const reported: Error[] = [];
    log.onWriteFailure((error) => reported.push(error));
    fs.failNext("appendFile", "ENOSPC").failNext("appendFile", "ENOSPC");
    expect(() => log.logEvent("a", {})).not.toThrow();
    log.logEvent("b", {});
    log.logRun(RUN);
    await log.flush();
    expect(reported).toHaveLength(1);
    expect(reported[0]?.message).toMatch(/ENOSPC/);
  });

  it("keeps logging after a failure once the disk recovers", async () => {
    const { log, fs, read } = setup();
    fs.failNext("appendFile", "ENOSPC");
    log.logEvent("lost", {});
    log.logEvent("kept", {});
    expect((await read(META_FILE)).map((l) => l.kind)).toEqual(["kept"]);
  });

  it("tells a listener that subscribes after the failure, once", async () => {
    const { log, fs } = setup();
    fs.failNext("mkdir", "EACCES");
    log.logEvent("a", {});
    await log.flush();
    const late: Error[] = [];
    log.onWriteFailure((error) => late.push(error));
    log.logEvent("b", {});
    await log.flush();
    expect(late).toHaveLength(1);
  });

  it("stops telling a listener once it unsubscribes, and survives a listener that throws", async () => {
    const { log, fs } = setup();
    const seen: Error[] = [];
    const off = log.onWriteFailure((e) => seen.push(e));
    log.onWriteFailure(() => {
      throw new Error("listener broke");
    });
    off();
    fs.failNext("appendFile", "EIO");
    log.logEvent("a", {});
    await expect(log.flush()).resolves.toBeUndefined();
    expect(seen).toEqual([]);
  });

  it("reports a failed debug write too", async () => {
    const { log, fs } = setup(true);
    const reported: Error[] = [];
    log.onWriteFailure((e) => reported.push(e));
    fs.failNext("appendFile", "EROFS");
    log.logContent("prompt", "p");
    await log.flush();
    expect(reported).toHaveLength(1);
  });
});

describe("EventLog.deletePreviousContent (LOG-5, LOG-6)", () => {
  async function secondLaunch(debug = true) {
    const first = setup(true);
    first.log.logContent("student-answer", "an old answer");
    first.log.logEvent("old-event");
    await first.log.flush();
    const log = new EventLog({ dir: DIR, debug: () => debug, fs: first.fs, clock: first.clock });
    const text = async (file: string) => {
      await log.flush();
      return (await first.fs.stat(file)) === undefined ? "" : first.fs.readText(file);
    };
    return { fs: first.fs, log, text };
  }

  it("deletes the last launch's content and leaves the metadata log alone", async () => {
    const { fs, log, text } = await secondLaunch(false);
    await log.deletePreviousContent();
    expect(await fs.stat(DEBUG_FILE)).toBeUndefined();
    expect(await text(META_FILE)).toMatch(/old-event/);
  });

  it("keeps content written after the deletion was asked for", async () => {
    const { log, text } = await secondLaunch();
    const deleted = log.deletePreviousContent();
    log.logContent("student-answer", "a new answer");
    await deleted;
    expect(await text(DEBUG_FILE)).toMatch(/a new answer/);
    expect(await text(DEBUG_FILE)).not.toMatch(/an old answer/);
  });

  it("is fine when there is nothing to delete", async () => {
    const { log, read } = setup(true);
    const reported: Error[] = [];
    log.onWriteFailure((e) => reported.push(e));
    await log.deletePreviousContent();
    log.logContent("prompt", "p");
    expect(await read(DEBUG_FILE)).toHaveLength(1);
    expect(reported).toEqual([]);
  });

  it("when the file can't be deleted: never throws, reports it once, writes no content that session, and keeps the metadata log going", async () => {
    const { fs, log, text } = await secondLaunch();
    const reported: Error[] = [];
    log.onWriteFailure((e) => reported.push(e));
    fs.failNext("remove", "EPERM");
    const deleted = log.deletePreviousContent();
    log.logContent("student-answer", "asked for before the failure was known");
    await expect(deleted).resolves.toBeUndefined();
    log.logContent("student-answer", "asked for afterwards");
    log.logEvent("still-logging");
    expect(await text(DEBUG_FILE)).not.toMatch(/asked for/);
    expect(await text(META_FILE)).toMatch(/debug-log-not-deleted/);
    expect(await text(META_FILE)).toMatch(/still-logging/);
    expect(reported).toHaveLength(1);
  });

  it("after a launch, nothing written to the debug file earlier remains, whatever it held", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(arbText, { maxLength: 6 }), fc.array(arbText, { maxLength: 6 }), async (before, after) => {
        const first = setup(true);
        for (const content of before) first.log.logContent("student-answer", content);
        await first.log.flush();
        const log = new EventLog({ dir: DIR, debug: () => true, fs: first.fs, clock: first.clock });
        await log.deletePreviousContent();
        for (const content of after) log.logContent("student-answer", content);
        await log.flush();
        expect((await first.read(DEBUG_FILE)).map((line) => line.content)).toEqual(after);
      }),
    );
  });
});
