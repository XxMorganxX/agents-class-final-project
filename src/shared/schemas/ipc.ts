/**
 * IPC between the window and main (C18, C19, C20). Requests go window -> main through
 * `ipcRenderer.invoke(channel, payload)`; events go main -> window through `webContents.send`.
 * Every incoming request is checked against `IpcRequest` in main (NFR-5.6).
 *
 * The channel names are fixed by component-dependency.md ("Communication channels").
 */
import { Type, type Static, type TSchema } from "typebox";
import { CONFIG } from "../config";
import type { Result } from "../result";
import { CapKind, CardId, CodeSnapshot, ComponentType, ConceptId, Grade, Iso } from "./common";

export const CardAction = Type.Union([
  Type.Literal("skip"),
  Type.Literal("dispute"),
  Type.Literal("show-answer"),
  Type.Literal("drill-down"),
  /** Kept as a plug-in seam; nothing sends it while U7 is out. */
  Type.Literal("accept-video"),
  Type.Literal("close"),
]);
export type CardAction = Static<typeof CardAction>;

export const ActualResult = Type.Object({
  text: Type.String(),
  source: Type.Union([Type.Literal("student"), Type.Literal("builder-test-run")]),
});
export type ActualResultView = Static<typeof ActualResult>;

/** What the window needs to draw a card's controls and feedback. Written only by C9. */
export const CardState = Type.Object({
  phase: Type.Union([Type.Literal("open"), Type.Literal("grading"), Type.Literal("answered"), Type.Literal("closed")]),
  grade: Type.Optional(Grade),
  disputed: Type.Boolean(),
  /**
   * The student's first response, as sent (U4, D-30): the card shows it after grading ("Your
   * answer", the kept written answer, the locked-in prediction). Its shape is the type's response schema.
   */
  response: Type.Optional(Type.Unknown()),
  /** For example Show me the answer and Drill down after a wrong answer (US-25). */
  offeredActions: Type.Array(CardAction),
  revealed: Type.Optional(Type.Object({ correctAnswer: Type.String(), explanation: Type.String() })),
  actualResult: Type.Optional(ActualResult),
  /** US-19: a grading failure keeps the answer and says grading will retry. */
  notice: Type.Optional(Type.Literal("grading-will-retry")),
  /** The student closed the card while it was still being graded (phase stays "grading"). */
  closed: Type.Optional(Type.Literal(true)),
});
export type CardState = Static<typeof CardState>;

export const CardView = Type.Object({
  cardId: CardId,
  type: ComponentType,
  concept: ConceptId,
  /** The component's fields; their shape is the type's own schema (C4), checked in main before sending. */
  fields: Type.Unknown(),
  snapshot: Type.Optional(CodeSnapshot),
  codeChanged: Type.Boolean(),
  isExercise: Type.Boolean(),
  shownAt: Iso,
  state: CardState,
});
export type CardView<F = unknown> = Omit<Static<typeof CardView>, "fields"> & { fields: F };

export const CardPatch = Type.Object({
  cardId: CardId,
  codeChanged: Type.Optional(Type.Boolean()),
  /** Replaces the whole state when present. */
  state: Type.Optional(CardState),
});
export type CardPatch = Static<typeof CardPatch>;

const BudgetLine = Type.Object({ used: Type.Number({ minimum: 0 }), limit: Type.Number({ minimum: 0 }) });

export const StatusView = Type.Object({
  /** "Preparing" indicator (NFR-2.3). */
  preparing: Type.Boolean(),
  /** Cards or runs waiting (the mock-up's "n waiting"). */
  waiting: Type.Integer({ minimum: 0 }),
  /** Model-failure notice (NFR-3.1, US-28). */
  modelUnavailable: Type.Boolean(),
  capsReached: Type.Array(CapKind),
  budget: Type.Object({ haikuUsd: BudgetLine, builderCalls: BudgetLine, videos: BudgetLine }),
  sessionEnded: Type.Boolean(),
  /** US-32: a log write failure is reported once. */
  logWriteFailed: Type.Boolean(),
  /** What the footer calls the model that runs: "Haiku" or "Model" (WIN-4). */
  modelName: Type.String({ minLength: 1 }),
});
export type StatusView = Static<typeof StatusView>;

export const FeedSnapshot = Type.Object({
  cards: Type.Array(CardView),
  status: StatusView,
});
export type FeedSnapshot = Static<typeof FeedSnapshot>;

export const SetupStep = Type.Union([
  Type.Literal("repo"),
  Type.Literal("hooks"),
  Type.Literal("claude-code"),
  Type.Literal("api-key"),
]);
export type SetupStep = Static<typeof SetupStep>;
export const SETUP_STEPS: readonly SetupStep[] = ["repo", "hooks", "claude-code", "api-key"];

/** Never contains the API key's value (US-01). */
export const StepResult = Type.Object({
  step: SetupStep,
  status: Type.Union([Type.Literal("pass"), Type.Literal("fail"), Type.Literal("not-run")]),
  missing: Type.Optional(Type.String()),
  fixHint: Type.Optional(Type.String()),
});
export type StepResult = Static<typeof StepResult>;

export const HookEntryPreview = Type.Object({
  event: Type.Union([Type.Literal("PostToolUse"), Type.Literal("Stop"), Type.Literal("UserPromptSubmit")]),
  matcher: Type.Optional(Type.String()),
  command: Type.String(),
});
export type HookEntryPreview = Static<typeof HookEntryPreview>;

export const InstallerError = Type.Union([
  Type.Literal("settings-not-json"),
  Type.Literal("write-failed"),
  Type.Literal("cancelled"),
]);
export type InstallerError = Static<typeof InstallerError>;

export const ResponseError = Type.Union([
  Type.Literal("unknown-card"),
  Type.Literal("already-graded"),
  Type.Literal("invalid-response"),
  /** U5 (D-64): the answer is kept but the grading call failed; grading will retry (US-19, US-28). */
  Type.Literal("grading-pending"),
]);
export type ResponseError = Static<typeof ResponseError>;

export const ActionError = Type.Union([Type.Literal("unknown-card"), Type.Literal("not-allowed")]);
export type ActionError = Static<typeof ActionError>;

export const SettingsView = Type.Object({
  debug: Type.Boolean(),
  repoPath: Type.Optional(Type.String()),
  hooks: Type.Union([Type.Literal("installed"), Type.Literal("not-installed"), Type.Literal("partial")]),
  /** False while the video plug-in isn't in the build (reading R7): the window hides the toggle. */
  videosInBuild: Type.Boolean(),
});
export type SettingsView = Static<typeof SettingsView>;

/**
 * U6 (D-73): the frameless window's own controls. macOS draws its native buttons inside Pi's top
 * bar; on other platforms the window draws them and asks main through this request.
 */
export const WindowControl = Type.Union([Type.Literal("minimize"), Type.Literal("toggle-maximize"), Type.Literal("close")]);
export type WindowControl = Static<typeof WindowControl>;

// ---------------------------------------------------------------------------------------------
// Requests (window -> main) and events (main -> window)
// ---------------------------------------------------------------------------------------------

function Request<C extends string, P extends Record<string, TSchema>>(channel: C, payload: P) {
  return Type.Object({ channel: Type.Literal(channel), ...payload }, { additionalProperties: false });
}

export const IpcRequest = Type.Union([
  Request("feed:getSnapshot", {}),
  Request("card:respond", { cardId: CardId, response: Type.Unknown() }),
  Request("card:act", { cardId: CardId, action: CardAction }),
  Request("card:addActualResult", {
    cardId: CardId,
    result: Type.Object({ text: Type.String({ maxLength: CONFIG.cards.actualResultMaxChars }) }),
  }),
  Request("session:end", {}),
  Request("setup:runAll", {}),
  Request("setup:runStep", { step: SetupStep }),
  Request("setup:chooseRepo", {}),
  Request("hooks:preview", {}),
  Request("hooks:install", {}),
  Request("hooks:remove", {}),
  Request("settings:get", {}),
  Request("settings:setDebug", { on: Type.Boolean() }),
  Request("window:control", { action: WindowControl }),
]);
export type IpcRequest = Static<typeof IpcRequest>;
export type IpcRequestChannel = IpcRequest["channel"];

export const IpcEvent = Type.Union([
  Type.Object({ channel: Type.Literal("card:added"), card: CardView }),
  Type.Object({ channel: Type.Literal("card:updated"), patch: CardPatch }),
  Type.Object({ channel: Type.Literal("status:changed"), status: StatusView }),
  Type.Object({ channel: Type.Literal("setup:changed"), results: Type.Array(StepResult) }),
  /** A fresh session started (U2 BND-4): the window forgets its cards and asks for a new snapshot. */
  Type.Object({ channel: Type.Literal("feed:reset") }),
]);
export type IpcEvent = Static<typeof IpcEvent>;
export type IpcEventChannel = IpcEvent["channel"];

export const IPC_REQUEST_CHANNELS: readonly IpcRequestChannel[] = IpcRequest.anyOf.map(
  (variant) => variant.properties.channel.const,
);
export const IPC_EVENT_CHANNELS: readonly IpcEventChannel[] = IpcEvent.anyOf.map((variant) => variant.properties.channel.const);

/**
 * C19 Preload API, exposed as `window.pi` and nothing else (NFR-5.2). U6 implements it.
 * No `settings.setVideos` while U7 is out of the build.
 */
export interface PiApi {
  getSnapshot(): Promise<FeedSnapshot>;
  respond(cardId: CardId, response: unknown): Promise<Result<Grade, ResponseError>>;
  act(cardId: CardId, action: CardAction): Promise<Result<void, ActionError>>;
  addActualResult(cardId: CardId, result: { text: string }): Promise<Result<Grade, ResponseError>>;
  endSession(): Promise<void>;
  setup: {
    runAll(): Promise<StepResult[]>;
    runStep(step: SetupStep): Promise<StepResult>;
    chooseRepo(): Promise<StepResult>;
  };
  hooks: {
    preview(): Promise<Result<HookEntryPreview[], InstallerError>>;
    install(): Promise<Result<void, InstallerError>>;
    remove(): Promise<Result<{ removed: number }, InstallerError>>;
  };
  settings: {
    get(): Promise<SettingsView>;
    setDebug(on: boolean): Promise<void>;
  };
  /** U6 (D-73): whether the window draws its own close, minimise and expand buttons, and those buttons. */
  window: {
    readonly drawsOwnControls: boolean;
    control(action: WindowControl): Promise<void>;
  };
  onCardAdded(callback: (card: CardView<unknown>) => void): () => void;
  onCardUpdated(callback: (patch: CardPatch) => void): () => void;
  onStatus(callback: (status: StatusView) => void): () => void;
  onSetup(callback: (results: StepResult[]) => void): () => void;
  onFeedReset(callback: () => void): () => void;
}
