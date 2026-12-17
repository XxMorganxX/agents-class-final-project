import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { InMemoryFileSystem } from "../../test/fakes";
import { readEnv } from "./env";

const ENV = "/opt/pi/.env";
const KEY = "sk-ant-test-0123456789";
const OPENAI_KEY = "sk-proj-test-9876543210";
const EITHER = "ANTHROPIC_API_KEY or OPENAI_API_KEY";

describe("readEnv (US-01, FR-8.1)", () => {
  it("reads ANTHROPIC_API_KEY and the optional VIDEO_ENGINE_DIR from .env", async () => {
    const fs = new InMemoryFileSystem({ [ENV]: `# Pi\nANTHROPIC_API_KEY=${KEY}\nVIDEO_ENGINE_DIR=/opt/feynman\n` });
    expect(await readEnv(ENV, fs)).toEqual({ ok: true, value: { provider: "anthropic", apiKey: KEY, videoEngineDir: "/opt/feynman" } });
  });

  it("accepts quotes, an export prefix and spaces around the value", async () => {
    const fs = new InMemoryFileSystem({ [ENV]: `export ANTHROPIC_API_KEY="  ${KEY}  "\n` });
    expect(await readEnv(ENV, fs)).toEqual({ ok: true, value: { provider: "anthropic", apiKey: KEY } });
  });

  it("names both key variables when .env is missing", async () => {
    expect(await readEnv(ENV, new InMemoryFileSystem())).toEqual({ ok: false, error: { kind: "missing", variable: EITHER } });
  });

  it("names both key variables when every key is empty or only spaces, as in .env.example", async () => {
    for (const text of ["ANTHROPIC_API_KEY=\n", "OPENAI_API_KEY=\nANTHROPIC_API_KEY=   ", "OTHER=1\n", ""]) {
      expect(await readEnv(ENV, new InMemoryFileSystem({ [ENV]: text }))).toEqual({ ok: false, error: { kind: "missing", variable: EITHER } });
    }
  });

  describe("choosing the model provider (spike/openai)", () => {
    const read = (text: string) => readEnv(ENV, new InMemoryFileSystem({ [ENV]: text }));

    it("uses OpenAI when only OPENAI_API_KEY is set", async () => {
      expect(await read(`OPENAI_API_KEY=${OPENAI_KEY}\n`)).toEqual({ ok: true, value: { provider: "openai", apiKey: OPENAI_KEY } });
    });

    it("prefers Anthropic when both keys are set and no provider is chosen", async () => {
      expect(await read(`OPENAI_API_KEY=${OPENAI_KEY}\nANTHROPIC_API_KEY=${KEY}\n`)).toEqual({ ok: true, value: { provider: "anthropic", apiKey: KEY } });
    });

    it("uses the provider PI_MODEL_PROVIDER names, in any case", async () => {
      expect(await read(`PI_MODEL_PROVIDER= OpenAI \nOPENAI_API_KEY=${OPENAI_KEY}\nANTHROPIC_API_KEY=${KEY}\n`)).toEqual({ ok: true, value: { provider: "openai", apiKey: OPENAI_KEY } });
    });

    it("requires the chosen provider's own key, never falling back to the other account", async () => {
      expect(await read(`PI_MODEL_PROVIDER=openai\nANTHROPIC_API_KEY=${KEY}\n`)).toEqual({ ok: false, error: { kind: "missing", variable: "OPENAI_API_KEY" } });
    });

    it("refuses a provider it doesn't know, and never repeats the value, which may be a pasted key (SET-7)", async () => {
      const result = await read(`PI_MODEL_PROVIDER=gemini\nANTHROPIC_API_KEY=${KEY}\n`);
      expect(result).toEqual({ ok: false, error: { kind: "unknown-provider", variable: "PI_MODEL_PROVIDER", known: ["anthropic", "openai"] } });
      expect(JSON.stringify([result, await read(`PI_MODEL_PROVIDER=${KEY}\n`)])).not.toContain(KEY);
    });
  });

  it("names the variable, and never the file's contents, when .env can't be read", async () => {
    const fs = new InMemoryFileSystem({ [ENV]: `ANTHROPIC_API_KEY=${KEY}\n` }).failNext("readText", "EACCES");
    const result = await readEnv(ENV, fs);
    expect(result).toEqual({ ok: false, error: { kind: "missing", variable: EITHER } });
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  it("never puts a key into process.env, so no subprocess inherits it", async () => {
    const before = [process.env.ANTHROPIC_API_KEY, process.env.OPENAI_API_KEY];
    await readEnv(ENV, new InMemoryFileSystem({ [ENV]: `ANTHROPIC_API_KEY=${KEY}\nOPENAI_API_KEY=${OPENAI_KEY}\n` }));
    expect([process.env.ANTHROPIC_API_KEY, process.env.OPENAI_API_KEY]).toEqual(before);
  });

  it("the committed .env.example lists both keys and the provider with no value, and .env is gitignored", async () => {
    const example = readFileSync(".env.example", "utf8");
    for (const name of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "PI_MODEL_PROVIDER"]) expect(example).toMatch(new RegExp(`^${name}=$`, "m"));
    expect(await readEnv("/x/.env", new InMemoryFileSystem({ "/x/.env": example }))).toEqual({ ok: false, error: { kind: "missing", variable: EITHER } });
    expect(readFileSync(".gitignore", "utf8")).toMatch(/^\.env$/m);
  });
});

describe("readEnv and files saved by different editors (SET-6)", () => {
  it.each([
    ["a key that is only spaces, then another key", `ANTHROPIC_API_KEY=  \nOPENAI_API_KEY=${OPENAI_KEY}\n`, { provider: "openai", apiKey: OPENAI_KEY }],
    ["the same with Windows line ends", `ANTHROPIC_API_KEY= \r\nOPENAI_API_KEY=${OPENAI_KEY}\r\n`, { provider: "openai", apiKey: OPENAI_KEY }],
    ["a byte-order mark", `\uFEFFANTHROPIC_API_KEY=${KEY}\n`, { provider: "anthropic", apiKey: KEY }],
  ])("reads %s", async (_name, text, value) => {
    expect(await readEnv(ENV, new InMemoryFileSystem({ [ENV]: text }))).toEqual({ ok: true, value });
  });
});
