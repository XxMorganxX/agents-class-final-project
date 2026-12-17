import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { InMemoryFileSystem } from "../../../test/fakes";
import { recordedTranscript, recordedTranscriptPath } from "../../../test/fixtures/hooks";
import { CONFIG, type PiConfig } from "../../shared/config";
import { check, TestRun } from "../../shared/schemas";
import { isTestCommand, parseTurnDetails, readTurnDetails } from "./turn-details";

/** Synthetic transcript lines in the recorded format (user / assistant lines with message.content). */
const line = {
  prompt: (text: string) => ({ type: "user", isSidechain: false, message: { role: "user", content: text } }),
  say: (text: string) => ({ type: "assistant", isSidechain: false, message: { role: "assistant", content: [{ type: "text", text }] } }),
  bash: (id: string, command: string) => ({
    type: "assistant",
    isSidechain: false,
    message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] },
  }),
  result: (id: string, content: unknown, isError?: boolean) => ({
    type: "user",
    isSidechain: false,
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, ...(isError === undefined ? {} : { is_error: isError }) }] },
  }),
};
const jsonl = (...lines: object[]) => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";

describe("readTurnDetails on the recorded transcript", () => {
  async function recorded() {
    const path = recordedTranscriptPath();
    const fs = new InMemoryFileSystem({ [path]: recordedTranscript() });
    return readTurnDetails(path, fs);
  }

  it("pulls Claude's end-of-turn message", async () => {
    expect((await recorded()).endMessage).toBe(
      "All five steps are done. The add test passes, and the fail test fails as intended with `1 !== 2` (exit code 1).",
    );
  });

  it("pulls both test runs in order: the passing one with exit code 0, the failing one with its exit code", async () => {
    const { testRuns } = await recorded();
    expect(testRuns.map((r) => [r.command, r.exitCode])).toEqual([
      ["node --test add.test.js", 0],
      ["node --test fail.test.js", 1],
    ]);
    expect(testRuns[0]?.output).toMatch(/pass 1/);
    expect(testRuns[1]?.output).toMatch(/1 !== 2/);
    expect(testRuns[1]?.output.startsWith("Exit code")).toBe(false);
  });

  it("skips the command Claude Code refused to run, and doesn't count the request-blob copies twice", async () => {
    const { testRuns } = await recorded();
    expect(testRuns.some((r) => r.command.includes("echo"))).toBe(false);
    expect(testRuns).toHaveLength(2);
  });

  it("reads only the transcript, and writes nothing", async () => {
    const path = recordedTranscriptPath();
    const fs = new InMemoryFileSystem({ [path]: recordedTranscript() });
    await readTurnDetails(path, fs);
    expect(fs.writes).toEqual([]);
  });
});

describe("readTurnDetails when the transcript can't be used", () => {
  it("gives an empty result for a missing transcript instead of throwing", async () => {
    expect(await readTurnDetails("/home/student/.claude/projects/x/missing.jsonl", new InMemoryFileSystem())).toEqual({ endMessage: "", testRuns: [] });
  });

  it("gives an empty result when the read fails", async () => {
    const fs = new InMemoryFileSystem({ "/t/s.jsonl": jsonl(line.prompt("hi"), line.say("done")) }).failNext("readText", "EACCES");
    expect(await readTurnDetails("/t/s.jsonl", fs)).toEqual({ endMessage: "", testRuns: [] });
  });

  it("refuses a path that isn't a .jsonl transcript", async () => {
    const fs = new InMemoryFileSystem({ "/home/student/.ssh/id_rsa": "secret" });
    expect(await readTurnDetails("/home/student/.ssh/id_rsa", fs)).toEqual({ endMessage: "", testRuns: [] });
  });

  it("doesn't read a transcript larger than the configured limit", async () => {
    const config = structuredClone(CONFIG) as PiConfig;
    config.builderEvents.maxTranscriptBytes = 10;
    const fs = new InMemoryFileSystem({ "/t/s.jsonl": jsonl(line.prompt("hi"), line.say("done")) });
    expect(await readTurnDetails("/t/s.jsonl", fs, config)).toEqual({ endMessage: "", testRuns: [] });
  });
});

describe("parseTurnDetails", () => {
  it("looks only at the latest turn, which starts at the last real prompt", () => {
    const text = jsonl(
      line.prompt("first"),
      line.bash("t1", "npm test"),
      line.result("t1", "ok", false),
      line.say("first done"),
      line.prompt("second"),
      line.bash("t2", "npx vitest run"),
      line.result("t2", "Exit code 1\n2 failed", true),
      line.say("second done"),
    );
    expect(parseTurnDetails(text)).toEqual({ endMessage: "second done", testRuns: [{ command: "npx vitest run", exitCode: 1, output: "2 failed" }] });
  });

  it("ignores Bash commands that aren't test runs", () => {
    const text = jsonl(line.prompt("p"), line.bash("t1", "ls -la"), line.result("t1", "files", false), line.say("done"));
    expect(parseTurnDetails(text).testRuns).toEqual([]);
  });

  it("skips a test command that has no result yet", () => {
    const text = jsonl(line.prompt("p"), line.bash("t1", "npm test"), line.say("still running"));
    expect(parseTurnDetails(text).testRuns).toEqual([]);
  });

  it("reads a tool result given as text parts", () => {
    const text = jsonl(line.prompt("p"), line.bash("t1", "npm test"), line.result("t1", [{ type: "text", text: "all passed" }]), line.say("ok"));
    expect(parseTurnDetails(text).testRuns).toEqual([{ command: "npm test", exitCode: 0, output: "all passed" }]);
  });

  it("keeps the end of long test output, where runners print the summary", () => {
    const output = `${"x".repeat(CONFIG.builderEvents.maxTestOutputChars)}SUMMARY: 3 failed`;
    const text = jsonl(line.prompt("p"), line.bash("t1", "npm test"), line.result("t1", output, false), line.say("ok"));
    const [run] = parseTurnDetails(text).testRuns;
    expect(run?.output.length).toBeLessThanOrEqual(CONFIG.builderEvents.maxTestOutputChars);
    expect(run?.output.endsWith("SUMMARY: 3 failed")).toBe(true);
  });

  it("keeps only the last test runs of a turn, up to the configured number", () => {
    const max = CONFIG.builderEvents.maxTestRunsPerTurn;
    const lines: object[] = [line.prompt("p")];
    for (let i = 0; i < max + 3; i++) lines.push(line.bash(`t${i}`, `npm test -- run${i}`), line.result(`t${i}`, "ok", false));
    const runs = parseTurnDetails(jsonl(...lines)).testRuns;
    expect(runs).toHaveLength(max);
    expect(runs.at(-1)?.command).toBe(`npm test -- run${max + 2}`);
  });

  it("ignores sidechain (subagent) lines", () => {
    const sidechain = { ...line.say("subagent text"), isSidechain: true };
    expect(parseTurnDetails(jsonl(line.prompt("p"), line.say("main"), sidechain)).endMessage).toBe("main");
  });

  it("skips lines that aren't JSON", () => {
    expect(parseTurnDetails(`not json\n${jsonl(line.prompt("p"), line.say("done"))}{broken`).endMessage).toBe("done");
  });

  it("reads an exit code only from a failed result, so output that starts with 'Exit code' doesn't fake one", () => {
    const text = jsonl(line.prompt("p"), line.bash("t1", "npm test"), line.result("t1", "Exit code 3 is what the CLI prints for bad flags\nall passed", false), line.say("ok"));
    expect(parseTurnDetails(text).testRuns).toEqual([{ command: "npm test", exitCode: 0, output: "Exit code 3 is what the CLI prints for bad flags\nall passed" }]);
  });

  it("skips a failed result whose exit code is too large to be one, instead of returning an invalid test run", () => {
    const text = jsonl(line.prompt("p"), line.bash("t1", "npm test"), line.result("t1", `Exit code ${"9".repeat(400)}\nboom`, true), line.say("ok"));
    const { testRuns } = parseTurnDetails(text);
    for (const run of testRuns) expect(check(TestRun, run).ok).toBe(true);
    expect(testRuns).toEqual([]);
  });

  it("never throws and always returns schema-valid test runs, whatever the text", () => {
    const anyLine = fc.oneof(
      fc.string(),
      fc.jsonValue().map((v) => JSON.stringify(v)),
      fc.constantFrom(...[line.prompt("p"), line.say("s"), line.bash("a", "npm test"), line.result("a", "Exit code 2\nx", true), line.result("a", `Exit code ${"7".repeat(320)}`, true), line.result("a", null)].map((l) => JSON.stringify(l))),
    );
    fc.assert(
      fc.property(fc.array(anyLine, { maxLength: 12 }), (lines) => {
        const details = parseTurnDetails(lines.join("\n"));
        expect(typeof details.endMessage).toBe("string");
        for (const run of details.testRuns) expect(check(TestRun, run).ok).toBe(true);
      }),
    );
  });
});

describe("isTestCommand", () => {
  it("recognises the recorded node --test commands", () => {
    expect(isTestCommand("node --test add.test.js")).toBe(true);
    expect(isTestCommand('node --test fail.test.js; echo "exit=$?"')).toBe(true);
  });

  it("doesn't count ordinary commands", () => {
    expect(isTestCommand("node server.js")).toBe(false);
    expect(isTestCommand("npm install ws")).toBe(false);
  });

  it.each([
    "npm install --save-dev vitest",
    "pip install pytest",
    "python3 -m pip install pytest",
    "grep -rn jest package.json",
    "git commit -m 'make npm test pass'",
    "git add . && git commit -m \"fix; npm test is green\"",
    "cat > README.md <<'EOF'\nRun it:\nnpm test\nEOF",
    "which pytest",
    "# npm test",
  ])("doesn't count a command that only mentions a test tool: %s (EVT-9)", (command) => {
    expect(isTestCommand(command)).toBe(false);
  });

  it.each([
    "npm test",
    "npm install && npm test",
    "cd server && CI=1 npm run test -- --run 2>&1 | tail -20",
    "npx --yes vitest run",
    "git stash; pytest -q",
    "bash -c 'cd app && npm test'",
    "time go test ./...",
    "npm install --save-dev vitest\nnpx vitest run",
    "docker compose exec app pytest",
    "cat > a.test.js <<EOF\nx\nEOF\nnode --test a.test.js",
  ])("still counts: %s (EVT-9)", (command) => {
    expect(isTestCommand(command)).toBe(true);
  });
});
