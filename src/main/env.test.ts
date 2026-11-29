import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { InMemoryFileSystem } from "../../test/fakes";
import { readEnv } from "./env";

const ENV = "/opt/pi/.env";
const KEY = "sk-ant-test-0123456789";

describe("readEnv (US-01, FR-8.1)", () => {
  it("reads ANTHROPIC_API_KEY and the optional VIDEO_ENGINE_DIR from .env", async () => {
    const fs = new InMemoryFileSystem({ [ENV]: `# Pi\nANTHROPIC_API_KEY=${KEY}\nVIDEO_ENGINE_DIR=/opt/feynman\n` });
    expect(await readEnv(ENV, fs)).toEqual({ ok: true, value: { anthropicApiKey: KEY, videoEngineDir: "/opt/feynman" } });
  });

  it("accepts quotes, an export prefix and spaces around the value", async () => {
    const fs = new InMemoryFileSystem({ [ENV]: `export ANTHROPIC_API_KEY="  ${KEY}  "\n` });
    expect(await readEnv(ENV, fs)).toEqual({ ok: true, value: { anthropicApiKey: KEY } });
  });

  it("names the variable when .env is missing", async () => {
    expect(await readEnv(ENV, new InMemoryFileSystem())).toEqual({ ok: false, error: { missing: "ANTHROPIC_API_KEY" } });
  });

  it("names the variable when the key is empty or only spaces, as in .env.example", async () => {
    for (const text of ["ANTHROPIC_API_KEY=\n", "ANTHROPIC_API_KEY=   \n", "OTHER=1\n", ""]) {
      expect(await readEnv(ENV, new InMemoryFileSystem({ [ENV]: text }))).toEqual({ ok: false, error: { missing: "ANTHROPIC_API_KEY" } });
    }
  });

  it("names the variable, and never the file's contents, when .env can't be read", async () => {
    const fs = new InMemoryFileSystem({ [ENV]: `ANTHROPIC_API_KEY=${KEY}\n` }).failNext("readText", "EACCES");
    const result = await readEnv(ENV, fs);
    expect(result).toEqual({ ok: false, error: { missing: "ANTHROPIC_API_KEY" } });
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  it("never puts the key into process.env, so no subprocess inherits it", async () => {
    const before = process.env.ANTHROPIC_API_KEY;
    await readEnv(ENV, new InMemoryFileSystem({ [ENV]: `ANTHROPIC_API_KEY=${KEY}\n` }));
    expect(process.env.ANTHROPIC_API_KEY).toBe(before);
  });

  it("the committed .env.example lists ANTHROPIC_API_KEY with no value, and .env is gitignored", async () => {
    const example = readFileSync(".env.example", "utf8");
    expect(example).toMatch(/^ANTHROPIC_API_KEY=$/m);
    expect(await readEnv("/x/.env", new InMemoryFileSystem({ "/x/.env": example }))).toEqual({ ok: false, error: { missing: "ANTHROPIC_API_KEY" } });
    expect(readFileSync(".gitignore", "utf8")).toMatch(/^\.env$/m);
  });
});
