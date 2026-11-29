import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const all = { ...pkg.dependencies, ...pkg.devDependencies };

/** docs/technical-environment.md §6. */
const PROHIBITED = [
  /^@anthropic-ai\/sdk$/,
  /^openai$/,
  /^langchain$/,
  /^@langchain\//,
  /^express$/,
  /^socket\.io(-client)?$/,
  /^ws$/,
  /^@electron\/remote$/,
  /^next$/,
  /^axios$/,
  /^node-fetch$/,
  /^zod$/,
  /^prisma$/,
  /^@prisma\//,
  /^jest$/,
  /^lodash(-es)?$/,
  /^moment$/,
  /^shelljs$/,
  /^@sinclair\/typebox$/,
];

describe("package.json", () => {
  it("declares no prohibited library", () => {
    expect(Object.keys(all).filter((name) => PROHIBITED.some((p) => p.test(name)))).toEqual([]);
  });

  it("pins every dependency to an exact version", () => {
    expect(Object.entries(all).filter(([, version]) => !/^\d+\.\d+\.\d+$/.test(version))).toEqual([]);
  });

  it("pins TypeBox to the version the pi SDK 1.4.0 uses", () => {
    expect(all["typebox"]).toBe("1.3.27");
  });
});
