import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG, validateConfig, type PiConfig } from "./config";
import { templatePlaceholders } from "./template";

function withChange(mutate: (config: PiConfig) => void): unknown {
  const copy = structuredClone(CONFIG) as PiConfig;
  mutate(copy);
  return copy;
}

function problemPaths(config: unknown): string[] {
  const result = validateConfig(config);
  return result.ok ? [] : result.error.map((p) => p.path);
}

describe("CONFIG", () => {
  it("passes its own validation", () => {
    expect(validateConfig(CONFIG)).toEqual({ ok: true, value: CONFIG });
  });

  it("holds the session caps from NFR-1: $0.25 of Haiku, 15 Builder calls, 3 videos", () => {
    expect(CONFIG.caps).toEqual({ haikuUsd: 0.25, builderCalls: 15, videos: 3 });
  });

  it("holds the timeouts, step limit, exercise limit, countdown and latency limits", () => {
    expect(CONFIG.agent.stepLimit).toBeGreaterThan(0);
    expect(CONFIG.agent.runTimeoutMs).toBeGreaterThan(0);
    expect(CONFIG.timeouts.generateJsonMs).toBeGreaterThan(0);
    expect(CONFIG.timeouts.builderCallMs).toBeGreaterThan(0);
    expect(CONFIG.cadence.exercisesPerTurn).toBe(2);
    expect(CONFIG.cadence.quickTimeCountdownSeconds).toBeGreaterThan(0);
    expect(CONFIG.latency).toEqual({ cardReadyMs: 15_000, builderCheckedCardReadyMs: 60_000 });
  });

  it("holds a fixed list of about 20 concepts with unique ids and definitions", () => {
    expect(CONFIG.concepts.length).toBeGreaterThanOrEqual(15);
    expect(CONFIG.concepts.length).toBeLessThanOrEqual(25);
    const ids = CONFIG.concepts.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const concept of CONFIG.concepts) {
      expect(concept.title.length).toBeGreaterThan(0);
      expect(concept.definition.length).toBeGreaterThan(0);
    }
  });

  it("holds every prompt the design names", () => {
    const names = Object.keys(CONFIG.prompts).sort();
    expect(names).toEqual(
      [
        "agentSystem",
        "apiKeyCheckSystem",
        "apiKeyCheckUser",
        "builderAnswerKeyCheck",
        "checklistGradingSystem",
        "checklistGradingUser",
        "predictionJudgeOptions",
        "predictionJudgeSystem",
        "predictionJudgeUser",
        "refuseAfterPhase",
        "refuseBeforePhase",
        "refuseDiagnoseFirst",
        "refuseEndSession",
        "refuseExercise",
        "refuseExplainFirst",
        "refuseRepeat",
        "refuseRepeatExplanation",
        "regenerateComponentSystem",
        "regenerateComponentUser",
        "toolAskBuilder",
        "toolFind",
        "toolGrep",
        "toolLs",
        "toolRead",
        "toolShowComponent",
        "triggerBuilderActivity",
        "triggerEndSession",
        "triggerStudentResponse",
      ].sort(),
    );
  });

  it("keeps the session summary out of the agent's reach, because the record builds it, never the model (FR-6.3)", () => {
    expect(CONFIG.agent.excludedComponentTypes).toContain("session-summary");
  });

  it("leaves Pi's API key out of every claude -p environment (cost guard)", () => {
    expect(CONFIG.builder.strippedEnvVariables).toContain("ANTHROPIC_API_KEY");
  });

  it("names the demo-mode switch and the bundled demo repo (D-2)", () => {
    expect(CONFIG.demo.envFlag).toBe("PI_FAKE_MODEL");
    expect(CONFIG.demo.repoDir.join("/")).toBe("resources/demo-repo");
  });

  it("tells the agent, in the tool descriptions, how the receipt question and key must be written", () => {
    expect(CONFIG.prompts.toolAskBuilder).toMatch(/"A\. option text"/);
    expect(CONFIG.prompts.toolShowComponent).toMatch(/correctIndex is 0-based/);
  });

  it("tells the student when the debug log is deleted (LOG-8)", () => {
    expect(CONFIG.windowText.debugHelp).toMatch(/deletes that log the next time it starts/);
  });

  it("holds the event log's file names and keeps debug content off by default (US-32)", () => {
    expect(CONFIG.eventLog).toMatchObject({ fileName: "events.jsonl", debugFileName: "debug-content.jsonl", debugByDefault: false });
    expect(CONFIG.eventLog.fileName).not.toBe(CONFIG.eventLog.debugFileName);
  });

  it("holds the Builder-event limits and recognises common test commands (C8)", () => {
    const patterns = CONFIG.builderEvents.testCommandPatterns.map((source) => new RegExp(source));
    const isTest = (command: string) => patterns.some((p) => p.test(command));
    for (const command of ["npm test", "npm run test", "npx vitest run", "node --test add.test.js", "pytest -q", "go test ./...", "cargo test"]) {
      expect(isTest(command), command).toBe(true);
    }
    for (const command of ["ls -la", "cat jest.config.js", "npm install", "git status"]) {
      expect(isTest(command), command).toBe(false);
    }
  });

  it("looks for a second copy of an event for 2 seconds (SRV-5)", () => {
    expect(CONFIG.builderEvents.duplicateWindowMs).toBe(2_000);
    expect(problemPaths(withChange((c) => (c.builderEvents.duplicateWindowMs = 0)))).toContain("builderEvents.duplicateWindowMs");
  });

  it("keeps videos off by default", () => {
    expect(CONFIG.video.enabledByDefault).toBe(false);
  });

  it("binds the hook server to loopback only", () => {
    expect(CONFIG.hookServer.host).toBe("127.0.0.1");
  });

  it("is frozen all the way down", () => {
    expect(Object.isFrozen(CONFIG)).toBe(true);
    expect(Object.isFrozen(CONFIG.caps)).toBe(true);
    expect(Object.isFrozen(CONFIG.concepts)).toBe(true);
    expect(Object.isFrozen(CONFIG.concepts[0])).toBe(true);
  });
});

describe("validateConfig", () => {
  it("rejects a negative cap and names it", () => {
    expect(problemPaths(withChange((c) => (c.caps.haikuUsd = -1)))).toContain("caps.haikuUsd");
  });

  it("names every invalid setting, not only the first (US-33)", () => {
    const paths = problemPaths(withChange((c) => {
      c.caps.haikuUsd = -1;
      c.agent.stepLimit = 0;
    }));
    expect(paths).toEqual(expect.arrayContaining(["caps.haikuUsd", "agent.stepLimit"]));
  });

  it("names every broken rule between settings, not only the first (US-33)", () => {
    const paths = problemPaths(withChange((c) => {
      c.recovery.maxRetests = 2;
      c.window.minWidth = c.window.width + 1;
    }));
    expect(paths).toEqual(expect.arrayContaining(["recovery.maxRetests", "window.minWidth"]));
  });

  it("uses no provider's name in text the student sees about spending or failures, because either may be running", () => {
    const { modelUnavailable, haikuCapReached, capIdleBody } = CONFIG.windowText;
    const { missing, fixHint } = CONFIG.setupText.keyCapReached;
    for (const text of [modelUnavailable, haikuCapReached, capIdleBody, missing, fixHint]) expect(text).not.toMatch(/haiku|openai/i);
  });

  it("rejects a step limit of zero and names it", () => {
    expect(problemPaths(withChange((c) => (c.agent.stepLimit = 0)))).toContain("agent.stepLimit");
  });

  it("rejects a non-integer Builder-call cap", () => {
    expect(problemPaths(withChange((c) => (c.caps.builderCalls = 1.5)))).toContain("caps.builderCalls");
  });

  it("rejects a missing section and names it", () => {
    expect(
      problemPaths(
        withChange((c) => {
          delete (c as Partial<PiConfig>).latency;
        }),
      ),
    ).toContain("latency");
  });

  it("rejects an unknown key, so a typo can't silently fall back to a default", () => {
    expect(problemPaths(withChange((c) => Object.assign(c.caps, { haikuUSD: 1 })))).toContain("caps.haikuUSD");
  });

  it("rejects duplicate concept ids", () => {
    const paths = problemPaths(
      withChange((c) => {
        const first = c.concepts[0];
        if (first) c.concepts.push({ ...first });
      }),
    );
    expect(paths.some((p) => p.startsWith("concepts"))).toBe(true);
  });

  it("rejects a Builder-checked latency limit shorter than the plain one", () => {
    expect(problemPaths(withChange((c) => (c.latency.builderCheckedCardReadyMs = 1_000)))).toContain(
      "latency.builderCheckedCardReadyMs",
    );
  });

  it("rejects an agent run timeout shorter than the Builder-checked latency limit (U3 verification)", () => {
    // Otherwise a run that asks the Builder is cut off as a model failure before its card's 60 s are up.
    expect(problemPaths(withChange((c) => (c.agent.runTimeoutMs = c.latency.builderCheckedCardReadyMs - 1)))).toContain("agent.runTimeoutMs");
    expect(CONFIG.agent.runTimeoutMs).toBeGreaterThanOrEqual(CONFIG.latency.builderCheckedCardReadyMs);
  });

  it("rejects a Builder call timeout longer than the Builder-checked latency limit (U3 verification)", () => {
    expect(problemPaths(withChange((c) => (c.timeouts.builderCallMs = c.latency.builderCheckedCardReadyMs + 1)))).toContain("timeouts.builderCallMs");
  });

  it("rejects a hook server host other than loopback", () => {
    expect(problemPaths(withChange((c) => ((c.hookServer as { host: string }).host = "0.0.0.0")))).toContain("hookServer.host");
  });

  it("rejects fewer retry delays than retries", () => {
    expect(problemPaths(withChange((c) => (c.retry.backoffMs = [])))).toContain("retry.backoffMs");
  });

  it("rejects an empty prompt", () => {
    expect(problemPaths(withChange((c) => (c.prompts.agentSystem = "")))).toContain("prompts.agentSystem");
  });

  it("rejects a prompt that uses a placeholder its caller doesn't fill", () => {
    expect(problemPaths(withChange((c) => (c.prompts.checklistGradingUser += " {{secretThing}}")))).toContain(
      "prompts.checklistGradingUser",
    );
  });

  it("rejects something that isn't an object at all", () => {
    expect(validateConfig(null).ok).toBe(false);
  });

  it("rejects a timeout longer than a timer can wait, because setTimeout would fire it at once", () => {
    // Node and browsers clamp delays above 2^31 - 1 ms to 1 ms, so this would time out every call.
    expect(problemPaths(withChange((c) => (c.timeouts.generateJsonMs = 3_000_000_000)))).toContain("timeouts.generateJsonMs");
    expect(problemPaths(withChange((c) => (c.retry.backoffMs = [500, 3_000_000_000])))).toContain("retry.backoffMs.1");
  });

  it("rejects a hook script name that doesn't contain the entry marker, or Pi could never find its own hooks", () => {
    expect(problemPaths(withChange((c) => (c.hookInstaller.scriptFileName = "hook.mjs")))).toContain("hookInstaller.entryMarker");
  });

  it("rejects a hook entry command that doesn't run the script, or uses a placeholder the installer doesn't fill (U2)", () => {
    expect(problemPaths(withChange((c) => (c.hookInstaller.entryCommand = "node pi.mjs; exit 0")))).toContain("hookInstaller.entryCommand");
    expect(problemPaths(withChange((c) => (c.hookInstaller.entryCommand = "node {{script}} {{token}}; exit 0")))).toContain("hookInstaller.entryCommand");
  });

  it("rejects a hook entry command that may exit with a failure or print, or Claude Code would be disturbed (US-07)", () => {
    expect(problemPaths(withChange((c) => (c.hookInstaller.entryCommand = "node {{script}} {{event}}")))).toContain("hookInstaller.entryCommand");
  });

  it("rejects a setup message that uses a placeholder other than {{path}} (U2)", () => {
    expect(problemPaths(withChange((c) => (c.setupText.keyMissing.fixHint = "Your key {{key}} is missing")))).toContain("setupText.keyMissing.fixHint");
  });

  it("rejects a hook script abort that isn't shorter than the hook entry's timeout (US-07)", () => {
    expect(problemPaths(withChange((c) => (c.timeouts.hookScriptMs = 1_000)))).toContain("timeouts.hookScriptMs");
  });

  it("rejects a minimum window size larger than the window", () => {
    const paths = problemPaths(
      withChange((c) => {
        c.window.minWidth = c.window.width + 1;
        c.window.minHeight = c.window.height + 1;
      }),
    );
    expect(paths).toEqual(expect.arrayContaining(["window.minWidth", "window.minHeight"]));
  });

  it("rejects a test-command pattern that isn't a valid regular expression, and names it (C8)", () => {
    expect(problemPaths(withChange((c) => (c.builderEvents.testCommandPatterns = ["\\bnpm test", "(unclosed"])))).toEqual([
      "builderEvents.testCommandPatterns.1",
    ]);
  });

  it("rejects an event log whose debug file is the metadata file, so content never mixes into the metadata log (US-32)", () => {
    expect(problemPaths(withChange((c) => (c.eventLog.debugFileName = c.eventLog.fileName)))).toContain("eventLog.debugFileName");
  });

  it("names the exact path of any numeric value set negative (US-33, every tunable)", () => {
    const paths = numericLeafPaths(CONFIG);
    expect(paths.length).toBeGreaterThan(30);
    for (const path of paths) {
      expect(problemPaths(withChange((c) => setAt(c, path, -1))), path).toContain(path);
    }
  });

  it("never throws, whatever it is given", () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        expect(typeof validateConfig(value).ok).toBe("boolean");
      }),
    );
  });
});

/** Dotted paths of every number in the config outside the content sections. */
function numericLeafPaths(config: Readonly<PiConfig>): string[] {
  const paths: string[] = [];
  const walk = (value: unknown, path: string): void => {
    if (typeof value === "number") paths.push(path);
    else if (value !== null && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
    }
  };
  for (const [section, value] of Object.entries(config)) {
    if (!["concepts", "prompts", "promptPlaceholders"].includes(section)) walk(value, section);
  }
  return paths;
}

function setAt(target: unknown, path: string, value: unknown): void {
  const keys = path.split(".");
  const last = keys.pop() ?? "";
  let node = target as Record<string, unknown>;
  for (const key of keys) node = node[key] as Record<string, unknown>;
  node[last] = value;
}

describe("paths", () => {
  it("names Pi's app-data folder and the Claude Code settings file in config", () => {
    expect(CONFIG.paths.appDataDirName).toBe(".pi-sidecar");
    expect(CONFIG.paths.claudeSettingsFile).toEqual([".claude", "settings.json"]);
  });
});

describe("prompt placeholders", () => {
  it("every placeholder a prompt uses is one its caller is told to fill", () => {
    for (const [name, template] of Object.entries(CONFIG.prompts)) {
      const allowed = CONFIG.promptPlaceholders[name as keyof typeof CONFIG.prompts];
      for (const placeholder of templatePlaceholders(template)) {
        expect(allowed, `${name} uses {{${placeholder}}}`).toContain(placeholder);
      }
    }
  });
});
