/**
 * fast-check arbitraries that produce valid values for the C2 schemas. Shared by every unit's
 * property tests, so each unit builds on the same notion of "a valid hook payload" or "a valid card".
 */
import fc from "fast-check";
import type {
  BuilderEvent,
  CapKind,
  CardAction,
  CardPatch,
  CardState,
  CardView,
  CodeRef,
  CodeSnapshot,
  FeedSnapshot,
  Grade,
  HookPayload,
  IpcEvent,
  IpcRequest,
  RuntimeFile,
  SetupStep,
  StatusView,
  StepResult,
  TestRun,
  Trigger,
} from "../../src/shared/schemas";
import { CONFIG } from "../../src/shared/config";

/** -0 doesn't survive JSON, and no schema here cares about it. */
const noNegativeZero = (n: number) => n + 0;

/**
 * Any JSON value, normalised through JSON so it survives the wire unchanged (no -0). Keys named
 * `prototype`, `constructor` and `__proto__` are left out: TypeBox's Value.Encode/Decode drop them
 * (a prototype-pollution guard), so they can't round-trip through the codec. `check()` keeps them.
 */
const POLLUTION_KEYS = new Set(["prototype", "constructor", "__proto__"]);
const withoutPollutionKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutPollutionKeys);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !POLLUTION_KEYS.has(key))
        .map(([key, child]) => [key, withoutPollutionKeys(child)]),
    );
  }
  return value;
};
export const arbJson: fc.Arbitrary<unknown> = fc
  .jsonValue()
  .map((v) => withoutPollutionKeys(JSON.parse(JSON.stringify(v)) as unknown));

export const arbIso: fc.Arbitrary<string> = fc
  .date({ min: new Date("2020-01-01T00:00:00.000Z"), max: new Date("2035-12-31T23:59:59.999Z"), noInvalidDate: true })
  .map((d) => d.toISOString());

export const arbText = fc.string({ maxLength: 40 });
export const arbNonEmptyText = fc.string({ minLength: 1, maxLength: 40 });
export const arbCardId = fc.string({ minLength: 1, maxLength: 24 });
export const arbConceptId = fc.constantFrom(...CONFIG.concepts.map((c) => c.id));
export const arbComponentType = fc.constantFrom(
  "explanation",
  "multiple-choice",
  "written-response",
  "quick-time",
  "system-design-graph",
  "data-graphic",
  "prediction",
  "session-summary",
);
export const arbFilePath = fc
  .array(fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/), { minLength: 1, maxLength: 4 })
  .map((parts) => `/repo/${parts.join("/")}.ts`);
export const arbUsd = fc.double({ min: 0, max: 5, noNaN: true }).map(noNegativeZero);

export const arbCodeRef: fc.Arbitrary<CodeRef> = fc
  .record({ filePath: arbFilePath, startLine: fc.integer({ min: 1, max: 500 }), length: fc.integer({ min: 0, max: 60 }) })
  .map(({ filePath, startLine, length }) => ({ filePath, startLine, endLine: startLine + length }));

export const arbCodeSnapshot: fc.Arbitrary<CodeSnapshot> = fc
  .record({ ref: arbCodeRef, snippet: arbText, fileHash: fc.stringMatching(/^[0-9a-f]{64}$/), takenAt: arbIso })
  .map(({ ref, ...rest }) => ({ ...ref, ...rest }));

export const arbGrade: fc.Arbitrary<Grade> = fc.oneof(
  fc.record({ kind: fc.constant("right-wrong" as const), correct: fc.boolean(), correctAnswer: arbText, explanation: arbText }),
  fc.record({
    kind: fc.constant("checklist" as const),
    verdict: fc.constantFrom("got-it" as const, "partly" as const, "not-yet" as const),
    hit: fc.array(arbText, { maxLength: 4 }),
    missed: fc.array(arbText, { maxLength: 4 }),
  }),
  fc.record({ kind: fc.constant("prediction" as const), outcome: fc.constantFrom("right" as const, "wrong" as const, "no-result" as const) }),
  fc.record({ kind: fc.constant("skipped" as const), reason: fc.constantFrom("student" as const, "timeout" as const) }),
);

export const arbCapKind: fc.Arbitrary<CapKind> = fc.constantFrom("haikuUsd", "builderCalls", "videos");

export const arbTestRun: fc.Arbitrary<TestRun> = fc.record({
  command: arbNonEmptyText,
  exitCode: fc.integer({ min: 0, max: 255 }),
  output: arbText,
});

export const arbBuilderEvent: fc.Arbitrary<BuilderEvent> = fc.oneof(
  fc.record({ kind: fc.constant("file-changed" as const), filePath: arbFilePath, toolName: fc.constantFrom("Edit" as const, "Write" as const), at: arbIso }),
  fc.record({ kind: fc.constant("turn-ended" as const), endMessage: arbText, testRuns: fc.array(arbTestRun, { maxLength: 3 }), at: arbIso }),
  fc.record({ kind: fc.constant("prompt-sent" as const), prompt: arbText, at: arbIso }),
);

export const arbTrigger: fc.Arbitrary<Trigger> = fc.oneof(
  fc.record({
    kind: fc.constant("builder-activity" as const),
    fileChanges: fc.array(arbFilePath, { maxLength: 4 }),
    prompts: fc.array(arbText, { maxLength: 3 }),
    turnEnded: fc.boolean(),
    testRuns: fc.array(arbTestRun, { maxLength: 3 }),
    endMessages: fc.array(arbText, { maxLength: 2 }),
  }, { requiredKeys: ["kind", "fileChanges", "prompts", "turnEnded", "testRuns"] }),
  fc.record({
    kind: fc.constant("student-response" as const),
    cardId: arbCardId,
    grade: arbGrade,
    nextStep: fc.constantFrom("partly-follow-up" as const, "drill-down-question" as const, "retest" as const),
  }),
  fc.record({ kind: fc.constant("end-session" as const), conceptsCovered: fc.array(arbConceptId, { maxLength: 5 }) }),
);

const arbHookBase = fc.record({
  session_id: arbNonEmptyText,
  cwd: fc.constantFrom("/repo", "/repo/src", "/elsewhere"),
  transcript_path: fc.constant("/home/student/.claude/projects/repo/session.jsonl"),
});

export const arbHookPayload: fc.Arbitrary<HookPayload> = fc.oneof(
  fc
    .record({
      base: arbHookBase,
      tool_name: fc.constantFrom("Edit", "Write", "MultiEdit", "Bash", "Read"),
      tool_input: fc.dictionary(fc.stringMatching(/^[a-z_]{1,10}$/).filter((key) => !POLLUTION_KEYS.has(key)), arbJson, { maxKeys: 3 }),
    })
    .map(({ base, ...rest }) => ({ ...base, hook_event_name: "PostToolUse" as const, ...rest })),
  fc
    .record({ base: arbHookBase, stop_hook_active: fc.boolean() })
    .map(({ base, ...rest }) => ({ ...base, hook_event_name: "Stop" as const, ...rest })),
  fc
    .record({ base: arbHookBase, prompt: arbText })
    .map(({ base, ...rest }) => ({ ...base, hook_event_name: "UserPromptSubmit" as const, ...rest })),
);

export const arbRuntimeFile: fc.Arbitrary<RuntimeFile> = fc.record({
  port: fc.integer({ min: 1, max: 65_535 }),
  token: fc.stringMatching(/^[0-9a-f]{64}$/),
  pid: fc.integer({ min: 1, max: 4_000_000 }),
});

export const arbCardAction: fc.Arbitrary<CardAction> = fc.constantFrom(
  "skip",
  "dispute",
  "show-answer",
  "drill-down",
  "accept-video",
  "close",
);

export const arbCardState: fc.Arbitrary<CardState> = fc.record(
  {
    phase: fc.constantFrom("open" as const, "grading" as const, "answered" as const, "closed" as const),
    grade: arbGrade,
    disputed: fc.boolean(),
    offeredActions: fc.uniqueArray(arbCardAction, { maxLength: 3 }),
    revealed: fc.record({ correctAnswer: arbText, explanation: arbText }),
    actualResult: fc.record({ text: arbText, source: fc.constantFrom("student" as const, "builder-test-run" as const) }),
    notice: fc.constantFrom("grading-will-retry" as const),
    response: arbJson,
  },
  { requiredKeys: ["phase", "disputed", "offeredActions"] },
);

export const arbCardView: fc.Arbitrary<CardView> = fc.record(
  {
    cardId: arbCardId,
    type: arbComponentType,
    concept: arbConceptId,
    fields: arbJson,
    snapshot: arbCodeSnapshot,
    codeChanged: fc.boolean(),
    isExercise: fc.boolean(),
    shownAt: arbIso,
    state: arbCardState,
  },
  { requiredKeys: ["cardId", "type", "concept", "fields", "codeChanged", "isExercise", "shownAt", "state"] },
);

export const arbCardPatch: fc.Arbitrary<CardPatch> = fc.record(
  { cardId: arbCardId, codeChanged: fc.boolean(), state: arbCardState },
  { requiredKeys: ["cardId"] },
);

const arbBudgetLine = fc.record({ used: arbUsd, limit: arbUsd });

export const arbStatusView: fc.Arbitrary<StatusView> = fc.record({
  preparing: fc.boolean(),
  waiting: fc.integer({ min: 0, max: 20 }),
  modelUnavailable: fc.boolean(),
  capsReached: fc.uniqueArray(arbCapKind, { maxLength: 3 }),
  budget: fc.record({ haikuUsd: arbBudgetLine, builderCalls: arbBudgetLine, videos: arbBudgetLine }),
  sessionEnded: fc.boolean(),
  logWriteFailed: fc.boolean(),
  modelName: fc.constantFrom("Haiku", "Model"),
});

export const arbFeedSnapshot: fc.Arbitrary<FeedSnapshot> = fc.record({
  cards: fc.array(arbCardView, { maxLength: 4 }),
  status: arbStatusView,
});

export const arbSetupStep: fc.Arbitrary<SetupStep> = fc.constantFrom("repo", "hooks", "claude-code", "api-key");

export const arbStepResult: fc.Arbitrary<StepResult> = fc.record(
  {
    step: arbSetupStep,
    status: fc.constantFrom("pass" as const, "fail" as const, "not-run" as const),
    missing: arbText,
    fixHint: arbText,
  },
  { requiredKeys: ["step", "status"] },
);

export const arbIpcActualResultRequest: fc.Arbitrary<Extract<IpcRequest, { channel: "card:addActualResult" }>> = fc.record({
  channel: fc.constant("card:addActualResult" as const),
  cardId: arbCardId,
  result: fc.record({ text: fc.string({ maxLength: CONFIG.cards.actualResultMaxChars }) }),
});

export const arbOversizedIpcActualResultRequest = fc.record({
  channel: fc.constant("card:addActualResult" as const),
  cardId: arbCardId,
  result: fc.record({
    text: fc.string({
      minLength: CONFIG.cards.actualResultMaxChars + 1,
      maxLength: CONFIG.cards.actualResultMaxChars + 32,
    }),
  }),
});

export const arbIpcRequest: fc.Arbitrary<IpcRequest> = fc.oneof(
  fc.constant({ channel: "feed:getSnapshot" as const }),
  fc.record({ channel: fc.constant("card:respond" as const), cardId: arbCardId, response: arbJson }),
  fc.record({ channel: fc.constant("card:act" as const), cardId: arbCardId, action: arbCardAction }),
  arbIpcActualResultRequest,
  fc.constant({ channel: "session:end" as const }),
  fc.constant({ channel: "setup:runAll" as const }),
  fc.record({ channel: fc.constant("setup:runStep" as const), step: arbSetupStep }),
  fc.constant({ channel: "setup:chooseRepo" as const }),
  fc.constant({ channel: "hooks:preview" as const }),
  fc.constant({ channel: "hooks:install" as const }),
  fc.constant({ channel: "hooks:remove" as const }),
  fc.constant({ channel: "settings:get" as const }),
  fc.record({ channel: fc.constant("settings:setDebug" as const), on: fc.boolean() }),
  fc.record({ channel: fc.constant("window:control" as const), action: fc.constantFrom("minimize" as const, "toggle-maximize" as const, "close" as const) }),
);

export const arbIpcEvent: fc.Arbitrary<IpcEvent> = fc.oneof(
  fc.record({ channel: fc.constant("card:added" as const), card: arbCardView }),
  fc.record({ channel: fc.constant("card:updated" as const), patch: arbCardPatch }),
  fc.record({ channel: fc.constant("status:changed" as const), status: arbStatusView }),
  fc.record({ channel: fc.constant("setup:changed" as const), results: fc.array(arbStepResult, { maxLength: 4 }) }),
);
