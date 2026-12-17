import fc from "fast-check";
import type { TSchema } from "typebox";
import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";
import {
  arbBuilderEvent,
  arbCardPatch,
  arbCardView,
  arbCodeRef,
  arbCodeSnapshot,
  arbFeedSnapshot,
  arbGrade,
  arbHookPayload,
  arbIpcActualResultRequest,
  arbIpcEvent,
  arbIpcRequest,
  arbOversizedIpcActualResultRequest,
  arbRuntimeFile,
  arbStatusView,
  arbStepResult,
  arbTrigger,
} from "../../../test/support/arbitraries";
import { CONFIG } from "../config";
import {
  BuilderEvent,
  CardPatch,
  CardView,
  CodeRef,
  CodeSnapshot,
  FeedSnapshot,
  Grade,
  HookPayload,
  IPC_EVENT_CHANNELS,
  IPC_REQUEST_CHANNELS,
  IpcEvent,
  IpcRequest,
  RuntimeFile,
  StatusView,
  StepResult,
  Trigger,
  check,
} from "./index";

const cases: [name: string, schema: TSchema, arbitrary: fc.Arbitrary<unknown>][] = [
  ["CodeRef", CodeRef, arbCodeRef],
  ["CodeSnapshot", CodeSnapshot, arbCodeSnapshot],
  ["Grade", Grade, arbGrade],
  ["BuilderEvent", BuilderEvent, arbBuilderEvent],
  ["Trigger", Trigger, arbTrigger],
  ["HookPayload", HookPayload, arbHookPayload],
  ["RuntimeFile", RuntimeFile, arbRuntimeFile],
  ["CardView", CardView, arbCardView],
  ["CardPatch", CardPatch, arbCardPatch],
  ["StatusView", StatusView, arbStatusView],
  ["FeedSnapshot", FeedSnapshot, arbFeedSnapshot],
  ["StepResult", StepResult, arbStepResult],
  ["IpcRequest", IpcRequest, arbIpcRequest],
  ["IpcEvent", IpcEvent, arbIpcEvent],
];

describe.each(cases)("%s schema", (_name, schema, arbitrary) => {
  it("accepts every valid value", () => {
    fc.assert(
      fc.property(arbitrary, (value) => {
        expect(check(schema, value).ok).toBe(true);
      }),
    );
  });

  it("round-trips through encode, JSON and decode unchanged", () => {
    fc.assert(
      fc.property(arbitrary, (value) => {
        const wire = JSON.stringify(Value.Encode(schema, value));
        expect(Value.Decode(schema, JSON.parse(wire))).toEqual(value);
      }),
    );
  });

  it("passes through JSON and check() unchanged, which is how IPC and HTTP bodies cross the boundary", () => {
    fc.assert(
      fc.property(arbitrary, (value) => {
        const result = check(schema, JSON.parse(JSON.stringify(value)));
        expect(result).toEqual({ ok: true, value });
      }),
    );
  });

  it("never throws on arbitrary input", () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        expect(typeof check(schema, value).ok).toBe("boolean");
      }),
    );
  });
});

describe("discriminated unions", () => {
  const unions: [string, TSchema, fc.Arbitrary<Record<string, unknown>>, string][] = [
    ["Grade", Grade, arbGrade as fc.Arbitrary<Record<string, unknown>>, "kind"],
    ["BuilderEvent", BuilderEvent, arbBuilderEvent as fc.Arbitrary<Record<string, unknown>>, "kind"],
    ["Trigger", Trigger, arbTrigger as fc.Arbitrary<Record<string, unknown>>, "kind"],
    ["HookPayload", HookPayload, arbHookPayload as fc.Arbitrary<Record<string, unknown>>, "hook_event_name"],
    ["IpcRequest", IpcRequest, arbIpcRequest as fc.Arbitrary<Record<string, unknown>>, "channel"],
    ["IpcEvent", IpcEvent, arbIpcEvent as fc.Arbitrary<Record<string, unknown>>, "channel"],
  ];

  it.each(unions)("%s rejects an unknown discriminator", (_name, schema, arbitrary, key) => {
    fc.assert(
      fc.property(arbitrary, (value) => {
        expect(check(schema, { ...value, [key]: "not-a-real-kind" }).ok).toBe(false);
      }),
    );
  });
});

describe("check", () => {
  it("keeps keys TypeBox's codec would drop, so model output isn't silently changed", () => {
    const value = JSON.parse('{"cardId":"c","type":"explanation","concept":"broadcast","fields":{"constructor":"x","prototype":1},"codeChanged":false,"isExercise":false,"shownAt":"2026-11-29T12:00:00.000Z","state":{"phase":"open","disputed":false,"offeredActions":[]}}') as unknown;
    const result = check(CardView, value);
    expect(result.ok && (result.value.fields as Record<string, unknown>)["constructor"]).toBe("x");
  });
});

describe("HookPayload", () => {
  it("allows extra fields Claude Code may add, so a newer payload isn't rejected", () => {
    fc.assert(
      fc.property(arbHookPayload, (payload) => {
        expect(check(HookPayload, { ...payload, permission_mode: "default", hook_extra: { a: 1 } }).ok).toBe(true);
      }),
    );
  });

  it("requires transcript_path on Stop, because the end-of-turn details come from it", () => {
    const result = check(HookPayload, { hook_event_name: "Stop", session_id: "s", cwd: "/repo" });
    expect(result.ok).toBe(false);
  });

  it("requires a prompt on UserPromptSubmit", () => {
    const result = check(HookPayload, { hook_event_name: "UserPromptSubmit", session_id: "s", cwd: "/repo", transcript_path: "/t" });
    expect(result.ok).toBe(false);
  });
});

describe("RuntimeFile", () => {
  it("rejects a short or non-hex token", () => {
    expect(check(RuntimeFile, { port: 4780, token: "abc", pid: 10 }).ok).toBe(false);
    expect(check(RuntimeFile, { port: 4780, token: "z".repeat(64), pid: 10 }).ok).toBe(false);
  });

  it("rejects an out-of-range port", () => {
    expect(check(RuntimeFile, { port: 70_000, token: "a".repeat(64), pid: 10 }).ok).toBe(false);
  });
});

describe("IPC channels", () => {
  it("lists exactly the request channels the design names", () => {
    expect([...IPC_REQUEST_CHANNELS].sort()).toEqual(
      [
        "feed:getSnapshot",
        "card:respond",
        "card:act",
        "card:addActualResult",
        "session:end",
        "setup:runAll",
        "setup:runStep",
        "setup:chooseRepo",
        "hooks:preview",
        "hooks:install",
        "hooks:remove",
        "settings:get",
        "settings:setDebug",
        // U6 (D-73): the frameless window's own buttons.
        "window:control",
      ].sort(),
    );
  });

  it("lists exactly the event channels the design names", () => {
    expect([...IPC_EVENT_CHANNELS].sort()).toEqual(["card:added", "card:updated", "feed:reset", "setup:changed", "status:changed"]);
  });

  it("rejects a request with a field of the wrong type", () => {
    expect(check(IpcRequest, { channel: "card:act", cardId: "c1", action: "delete-everything" }).ok).toBe(false);
  });

  it("bounds student-entered prediction results at the configured maximum", () => {
    const text = (length: number) => ({
      channel: "card:addActualResult",
      cardId: "c1",
      result: { text: "x".repeat(length) },
    });

    expect(check(IpcRequest, text(CONFIG.cards.actualResultMaxChars)).ok).toBe(true);
    expect(check(IpcRequest, text(CONFIG.cards.actualResultMaxChars + 1)).ok).toBe(false);
  });

  it("preserves the length bound for generated IPC requests", () => {
    fc.assert(fc.property(arbIpcActualResultRequest, (request) => check(IpcRequest, request).ok));
    fc.assert(fc.property(arbOversizedIpcActualResultRequest, (request) => !check(IpcRequest, request).ok));
  });
});

describe("CodeRef", () => {
  it("rejects line numbers below 1", () => {
    expect(check(CodeRef, { filePath: "/repo/a.ts", startLine: 0, endLine: 3 }).ok).toBe(false);
  });
});
