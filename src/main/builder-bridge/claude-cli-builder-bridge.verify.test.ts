/**
 * U3 verification: the Builder's own `claude -p` run happens in the student's repo with the user's
 * Claude Code settings, where C6 installs Pi's hooks. Without care, its UserPromptSubmit and Stop
 * reach Pi's hook intake as if the student's Claude had sent the answer-key prompt (U1b's recording
 * shows `claude -p` fires both), and any project hook could write in the repo.
 */
import { describe, expect, it } from "vitest";
import { FakeClock, InMemoryFileSystem, RecordedSpawns } from "../../../test/fakes";
import { CONFIG, type PiConfig } from "../../shared/config";
import { BudgetLedger } from "../budget/budget-ledger";
import { EventLog } from "../event-log/event-log";
import type { SpawnResult } from "../ports";
import { builderSettings, ClaudeCliBuilderBridge } from "./claude-cli-builder-bridge";

const REQUEST = { question: "What does broadcast skip?\nA. Nobody\nB. The sender", key: "B. The sender", filePaths: [] };
const reply: SpawnResult = {
  kind: "exited",
  exitCode: 0,
  stdout: JSON.stringify({ type: "result", subtype: "success", is_error: false, result: '{"verdict":"agrees","builderAnswer":"It skips the sender."}' }),
  stderr: "",
};

async function argsOfOneCall(config: PiConfig = CONFIG as PiConfig): Promise<readonly string[]> {
  const recorded = new RecordedSpawns(reply);
  const fs = new InMemoryFileSystem();
  const clock = new FakeClock();
  const bridge = new ClaudeCliBuilderBridge({
    repoRoot: "/home/student/chat-app",
    spawn: recorded.spawn,
    budget: new BudgetLedger(config.caps),
    log: new EventLog({ dir: "/appdata", debug: () => false, fs, clock, config }),
    clock,
    config,
    env: { PATH: "/usr/bin" },
  });
  await bridge.checkAnswerKey(REQUEST, new AbortController().signal);
  return recorded.calls[0]?.args ?? [];
}

function settingsOf(args: readonly string[]): { disableAllHooks?: unknown; permissions?: { deny?: unknown } } {
  const at = args.indexOf("--settings");
  expect(at).toBeGreaterThan(-1);
  return JSON.parse(args[at + 1] ?? "null") as { disableAllHooks?: unknown; permissions?: { deny?: unknown } };
}

describe("the Builder's own claude -p run", () => {
  it("keeps the design's read-only flags first, in order", async () => {
    const args = await argsOfOneCall();
    expect(args.slice(0, 8)).toEqual(["-p", expect.any(String), "--allowedTools", "Read,Grep,Glob", "--permission-mode", "dontAsk", "--output-format", "json"]);
  });

  it("turns every hook off, so Pi never hears its own Builder check as the student's Claude Code", async () => {
    expect(settingsOf(await argsOfOneCall()).disableAllHooks).toBe(true);
  });

  it("denies reading the secret files Pi's own tools refuse, so a key can't reach the model through the Builder", async () => {
    const deny = settingsOf(await argsOfOneCall()).permissions?.deny;
    expect(deny).toEqual(expect.arrayContaining(["Read(**/.env*)", "Read(**/*.pem)", "Read(**/id_*)", "Read(**/.git/**)"]));
  });

  it("limits the tools that exist to Read, Grep and Glob, not just the ones auto-approved, and skips other MCP servers (security review)", async () => {
    const args = await argsOfOneCall();
    const tools = args.indexOf("--tools");
    expect(tools).toBeGreaterThan(0);
    expect(args[tools + 1]).toBe("Read,Grep,Glob");
    expect(args).toContain("--strict-mcp-config");
  });

  it("denies every tool that can write, run or fetch, so allow rules in the student's settings can't bring one back", async () => {
    const deny = settingsOf(await argsOfOneCall()).permissions?.deny ?? [];
    for (const tool of ["Bash", "Edit", "Write", "MultiEdit", "NotebookEdit", "WebFetch", "WebSearch", "Task"]) expect(deny).toContain(tool);
  });

  it("builds its deny rules from config's secret patterns", () => {
    const config = structuredClone(CONFIG) as PiConfig;
    config.repoTools.secretPatterns = ["*.key", "secrets/"];
    expect(builderSettings(config).permissions.deny).toEqual([...CONFIG.builder.deniedTools, "Read(**/*.key)", "Read(**/secrets/**)"]);
  });

  it("asks about 'the files the question is about' in config's words when no file was named", async () => {
    const args = await argsOfOneCall();
    expect(args[1]).toContain(CONFIG.builder.anyFilesText);
  });
});
