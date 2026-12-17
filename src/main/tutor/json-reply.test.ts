import fc from "fast-check";
import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import { parseJsonReply } from "./json-reply";

describe("parseJsonReply", () => {
  it("parses a bare JSON object", () => {
    expect(parseJsonReply('{"verdict":"agrees"}')).toEqual({ ok: true, value: { verdict: "agrees" } });
  });

  it("parses JSON inside a fenced code block, as models often reply", () => {
    expect(parseJsonReply('Here you go:\n```json\n{"hit": ["a"], "missed": []}\n```\n')).toEqual({ ok: true, value: { hit: ["a"], missed: [] } });
  });

  it("parses the object when there is text around it", () => {
    expect(parseJsonReply('The answer is {"outcome": "right"} as far as I can tell.')).toEqual({ ok: true, value: { outcome: "right" } });
  });

  it("fails on text with no JSON object", () => {
    expect(parseJsonReply("I can't tell.").ok).toBe(false);
    expect(parseJsonReply("").ok).toBe(false);
    expect(parseJsonReply("{ not json }").ok).toBe(false);
  });

  // PIP-6: Claude Code often quotes the code before its verdict.
  const Verdict = Type.Object({ verdict: Type.String() });
  const answer = '{"verdict": "disagrees"}';
  it.each([
    ["inline code", `The server sends \`{ type: "join" }\` first.\n\n${answer}`],
    ["two fences", `\`\`\`js\nfor (const s of sockets) { s.send(m); }\n\`\`\`\n\`\`\`json\n${answer}\n\`\`\``],
    ["JSON that isn't a verdict, before and after", `It returns {"user": "Al"}. ${answer} and then {"user": "Bo"}.`],
    ["braces inside strings", `{"note": "a } and { \\" too"} ${answer}`],
    ["code with stray quotes and braces", `The code is \`if (c === '"') { x = {\` so:\n${answer}`],
    ["a plain final answer after a fenced first thought", `\`\`\`json\n{"verdict": "agrees"}\n\`\`\`\nFinal:\n${answer}`],
    ["an unclosed brace first", `if (a) { b(); ${answer}`],
  ])("finds the object that fits the schema after %s", (_name, text) => {
    expect(parseJsonReply(text, Verdict)).toEqual({ ok: true, value: { verdict: "disagrees" } });
  });

  it("takes the last object that fits, because the final answer comes last", () => {
    expect(parseJsonReply('First {"verdict": "agrees"}. On reflection: {"verdict": "disagrees"}', Verdict)).toEqual({ ok: true, value: { verdict: "disagrees" } });
  });

  it("gives back an object that doesn't fit when none does, so the caller can say what is wrong", () => {
    expect(parseJsonReply('{"answer": 1}', Verdict)).toEqual({ ok: true, value: { answer: 1 } });
  });

  it("stays quick on a long reply full of open braces", () => {
    const started = Date.now();
    expect(parseJsonReply("{".repeat(200_000), Verdict).ok).toBe(false);
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it("never throws", () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        expect(typeof parseJsonReply(text).ok).toBe("boolean");
      }),
    );
  });

  it("round-trips any JSON object it is given", () => {
    fc.assert(
      fc.property(fc.dictionary(fc.string(), fc.jsonValue()), (value) => {
        const parsed = parseJsonReply(JSON.stringify(value));
        expect(parsed).toEqual({ ok: true, value: JSON.parse(JSON.stringify(value)) });
      }),
    );
  });
});
