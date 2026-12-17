/**
 * A scripted `window.pi` (C19) for the window's tests (U6): records every call, answers from
 * settable values, and pushes events the way main's IPC gateway does.
 */
import { ok, type Result } from "../../src/shared/result";
import type {
  ActionError,
  CardAction,
  CardPatch,
  CardView,
  FeedSnapshot,
  Grade,
  HookEntryPreview,
  InstallerError,
  PiApi,
  ResponseError,
  SettingsView,
  SetupStep,
  StatusView,
  StepResult,
  WindowControl,
} from "../../src/shared/schemas";

export const FAKE_STATUS: StatusView = {
  preparing: false,
  waiting: 0,
  modelUnavailable: false,
  capsReached: [],
  budget: { haikuUsd: { used: 0.06, limit: 0.25 }, builderCalls: { used: 1, limit: 15 }, videos: { used: 0, limit: 3 } },
  sessionEnded: false,
  logWriteFailed: false,
  modelName: "Haiku",
};

export const PASSING_SETUP: StepResult[] = [
  { step: "repo", status: "pass" },
  { step: "hooks", status: "pass" },
  { step: "claude-code", status: "pass" },
  { step: "api-key", status: "pass" },
];

type Listener<T> = (value: T) => void;

export class FakePiApi implements PiApi {
  readonly calls: { method: string; args: unknown[] }[] = [];
  setupResults: StepResult[] = PASSING_SETUP.map((r) => ({ ...r }));
  snapshot: FeedSnapshot = { cards: [], status: FAKE_STATUS };
  previewEntries: HookEntryPreview[] = [
    { event: "PostToolUse", matcher: "Edit|Write|MultiEdit", command: "test -f '/app-data/pi-hook.mjs' && node '/app-data/pi-hook.mjs' PostToolUse >/dev/null 2>&1; exit 0" },
    { event: "Stop", command: "test -f '/app-data/pi-hook.mjs' && node '/app-data/pi-hook.mjs' Stop >/dev/null 2>&1; exit 0" },
    { event: "UserPromptSubmit", command: "test -f '/app-data/pi-hook.mjs' && node '/app-data/pi-hook.mjs' UserPromptSubmit >/dev/null 2>&1; exit 0" },
  ];
  settingsView: SettingsView = { debug: false, repoPath: "/home/student/chat-app", hooks: "installed", videosInBuild: false };
  removeResult: Result<{ removed: number }, InstallerError> = ok({ removed: 3 });
  installResult: Result<void, InstallerError> = ok(undefined);
  /** Called with the step when a step is run, so a test can change what it returns. */
  onStep: (step: SetupStep) => StepResult = (step) => this.setupResults.find((r) => r.step === step) ?? { step, status: "not-run" };

  private readonly listeners = {
    card: new Set<Listener<CardView<unknown>>>(),
    patch: new Set<Listener<CardPatch>>(),
    status: new Set<Listener<StatusView>>(),
    setup: new Set<Listener<StepResult[]>>(),
    reset: new Set<Listener<void>>(),
  };

  readonly window: PiApi["window"];

  constructor(options: { drawsOwnControls?: boolean } = {}) {
    this.window = {
      drawsOwnControls: options.drawsOwnControls ?? false,
      control: async (action: WindowControl) => this.record("window.control", action),
    };
  }

  private record(method: string, ...args: unknown[]): void {
    this.calls.push({ method, args });
  }

  called(method: string): unknown[][] {
    return this.calls.filter((c) => c.method === method).map((c) => c.args);
  }

  async getSnapshot(): Promise<FeedSnapshot> {
    this.record("getSnapshot");
    return structuredClone(this.snapshot);
  }

  async respond(cardId: string, response: unknown): Promise<Result<Grade, ResponseError>> {
    this.record("respond", cardId, response);
    return ok({ kind: "right-wrong", correct: true, correctAnswer: "B", explanation: "e" });
  }

  async act(cardId: string, action: CardAction): Promise<Result<void, ActionError>> {
    this.record("act", cardId, action);
    return ok(undefined);
  }

  async addActualResult(cardId: string, result: { text: string }): Promise<Result<Grade, ResponseError>> {
    this.record("addActualResult", cardId, result);
    return ok({ kind: "prediction", outcome: "right" });
  }

  async endSession(): Promise<void> {
    this.record("endSession");
  }

  readonly setup = {
    runAll: async (): Promise<StepResult[]> => {
      this.record("setup.runAll");
      return this.setupResults.map((r) => this.onStep(r.step));
    },
    runStep: async (step: SetupStep): Promise<StepResult> => {
      this.record("setup.runStep", step);
      return this.onStep(step);
    },
    chooseRepo: async (): Promise<StepResult> => {
      this.record("setup.chooseRepo");
      return this.onStep("repo");
    },
  };

  readonly hooks = {
    preview: async (): Promise<Result<HookEntryPreview[], InstallerError>> => {
      this.record("hooks.preview");
      return ok(this.previewEntries);
    },
    install: async (): Promise<Result<void, InstallerError>> => {
      this.record("hooks.install");
      return this.installResult;
    },
    remove: async (): Promise<Result<{ removed: number }, InstallerError>> => {
      this.record("hooks.remove");
      return this.removeResult;
    },
  };

  readonly settings = {
    get: async (): Promise<SettingsView> => {
      this.record("settings.get");
      return { ...this.settingsView };
    },
    setDebug: async (on: boolean): Promise<void> => {
      this.record("settings.setDebug", on);
      this.settingsView = { ...this.settingsView, debug: on };
    },
  };

  onCardAdded(callback: Listener<CardView<unknown>>): () => void {
    return this.listen(this.listeners.card, callback);
  }

  onCardUpdated(callback: Listener<CardPatch>): () => void {
    return this.listen(this.listeners.patch, callback);
  }

  onStatus(callback: Listener<StatusView>): () => void {
    return this.listen(this.listeners.status, callback);
  }

  onSetup(callback: Listener<StepResult[]>): () => void {
    return this.listen(this.listeners.setup, callback);
  }

  onFeedReset(callback: () => void): () => void {
    return this.listen(this.listeners.reset, callback);
  }

  /** Main starting a fresh session: set `snapshot` first. */
  pushReset(): void {
    for (const listener of this.listeners.reset) listener();
  }

  /** Main pushing `card:added`. */
  pushCard(card: CardView<unknown>): void {
    for (const listener of this.listeners.card) listener(card);
  }

  pushPatch(patch: CardPatch): void {
    for (const listener of this.listeners.patch) listener(patch);
  }

  pushStatus(status: Partial<StatusView>): void {
    for (const listener of this.listeners.status) listener({ ...FAKE_STATUS, ...status });
  }

  pushSetup(results: StepResult[]): void {
    for (const listener of this.listeners.setup) listener(results);
  }

  listenerCount(): number {
    return Object.values(this.listeners).reduce((sum, set) => sum + set.size, 0);
  }

  private listen<T>(set: Set<Listener<T>>, callback: Listener<T>): () => void {
    set.add(callback);
    return () => set.delete(callback);
  }
}
