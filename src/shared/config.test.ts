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
        "predictionJudgeSystem",
        "predictionJudgeUser",
        "triggerBuilderActivity",
        "triggerEndSession",
        "triggerStudentResponse",
      ].sort(),
    );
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
