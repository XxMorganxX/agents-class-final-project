/**
 * C9 Session Orchestrator (services.md S1; Q6 B, Q7 A, Q8 A): the center of one Pi session. It
 * receives every trigger (Builder activity, student responses, End session), runs the Tutor Agent
 * one run at a time, and is the only writer to the feed and to the learning record.
 *
 * - **Run queue:** Builder events merge while a run is busy; student follow-ups and End-session
 *   runs keep their order and go first. `FileChanged` goes straight to C10's `markCodeChanged`.
 * - **Cadence** (`cadence.ts`): exercises only after `Stop`, at most two per turn; explanations (and
 *   a new concept's "before" prediction, D-88) may show live. `mayShow` has the last word on a
 *   Builder-activity card. A Stop run that showed an exercise is followed by one more run while the
 *   turn has exercises left (D-89).
 * - **Types through the registry** (C3, FR-2.6): a type with `judgeActual` is judged once its actual
 *   result arrives; `answerPoints` gives a checklist's full answer. C9 imports no component type.
 * - **Code changes** (D13): Edit and Write events mark cards at once; at each Stop and before grading,
 *   the cards' files are read again, so a change no event reported (Bash, the student's editor, a
 *   deleted file) still gets the note (US-14, US-23).
 * - **Responses:** only the first is graded (US-18). Right/wrong is deterministic; a checklist or a
 *   prediction judge is one `generateJson` call. A grading failure keeps the answer and retries.
 * - **Recovery** (`recovery.ts`): Show me the answer, skip, dispute, the actual result and the
 *   drill-down's step counting run without the agent; only the follow-up, drill questions and the
 *   retest start agent runs (student-response triggers).
 * - **Caps:** no run once the Haiku cap is reached (the notice shows once); End session and the
 *   summary still work, from the record only.
 * - **Status:** "preparing" while a run is busy, the model notice after a failure until the next
 *   success, the budget, the caps reached, and a log write failure (US-32).
 *
 * Nothing here throws into its callers: hook events, the window and the timers all reach it.
 */
import type { ComponentRegistry, MainComponentType } from "../../components/registry/component-registry";
import { CONFIG, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import type {
  ActionError,
  ActualResultView,
  BuilderEvent,
  CardAction,
  CardId,
  CardState,
  CardView,
  ConceptId,
  FeedSnapshot,
  Grade,
  Iso,
  ResponseError,
  StatusView,
  TestRun,
  Trigger,
} from "../../shared/schemas";
import { fillTemplate } from "../../shared/template";
import type { BudgetLedger } from "../budget/budget-ledger";
import { questionKeyOf } from "../builder-bridge/answer-key";
import { mergeActivity } from "../builder-events/to-builder-event";
import type { EventLog } from "../event-log/event-log";
import type { LearningEvent, LearningRecord, PredictionPhase } from "../learning-record/learning-record";
import { buildSummary, conceptsCovered, summarizeForAgent } from "../learning-record/rules";
import type { Clock, TimerHandle } from "../ports";
import type { AgentRunContext, RunOutcome, TutorAgent } from "../tutor/tutor-agent";
import type { ModelError, TutorModel } from "../tutor/tutor-model";
import { afterCardShown, afterPromptSent, afterTurnEnded, INITIAL_TURN, isSignificantFile, mayShow, toAgentTurn, unlimitedAgentTurn, type TurnState } from "./cadence";
import type { CardPipeline, CardRecord } from "./card-pipeline";
import type { FeedSink } from "./feed-sink";
import { INITIAL_RECOVERY, nextRecoveryStep, type RecoveryEvent, type RecoveryState, type RecoveryStep } from "./recovery";
import { RunQueue } from "./run-queue";

export interface SessionOrchestratorDeps {
  readonly agent: TutorAgent;
  readonly pipeline: CardPipeline;
  readonly record: LearningRecord;
  readonly budget: BudgetLedger;
  readonly registry: ComponentRegistry;
  readonly feed: FeedSink;
  readonly log: EventLog;
  readonly clock: Clock;
  /** The budgeted TutorModel, for the graders and the prediction judge (D-65: the design's deps don't name it). */
  readonly model: TutorModel;
  /** The name the summary shows beside the model cost (SUM-2); Haiku when left out. */
  readonly modelName?: string;
  /** The Claude Code session `/pi:start` named, if any (BND-9). */
  readonly boundSessionId?: () => string | undefined;
  readonly config?: Readonly<PiConfig>;
}

type StudentResponseTrigger = Extract<Trigger, { kind: "student-response" }>;
type NextStep = StudentResponseTrigger["nextStep"];

/** What started a card. Recovery cards belong to the card whose miss they work on. */
type Origin =
  | { readonly kind: "builder" }
  | { readonly kind: "recovery"; readonly parentCardId: CardId }
  | { readonly kind: "end-session"; readonly concept: ConceptId }
  | { readonly kind: "summary" };

/** What a grading retry grades again: the response, or the actual result of a prediction. */
type PendingGrade = { readonly kind: "response"; readonly response: unknown } | { readonly kind: "actual"; readonly actual: ActualResultView };

interface CardEntry {
  view: CardView<unknown>;
  readonly record?: CardRecord;
  readonly origin: Origin;
  /** Where its question comes from: only a test run from there can settle it (BND-9). */
  readonly place: Place;
  recovery: RecoveryState;
  /** The recovery card working on this card's miss right now. */
  currentStepCard?: CardId;
  /** For recovery cards: the parent was told this step is finished. */
  stepFinished: boolean;
  answerRecorded: boolean;
  gradingAttempts: number;
  pending?: PendingGrade;
  /** The actual result was written to the record (a Builder test run only once it settles the prediction). */
  actualLogged?: boolean;
  retryTimer?: TimerHandle;
  closed: boolean;
  /** When the student closed it (ms): the next card became the one on screen then. */
  closedAtMs?: number;
}

/** The Claude Code session and folder Pi follows. Before any `/pi:start` there is no session id. */
interface Place {
  readonly sessionId: string | undefined;
  readonly root: string | undefined;
}

type RunItem =
  | { readonly kind: "builder"; readonly events: readonly BuilderEvent[]; readonly place: Place; readonly secondAfterStop?: true }
  | { readonly kind: "recovery"; readonly parentCardId: CardId; readonly nextStep: NextStep }
  | { readonly kind: "end-session"; readonly concept: ConceptId };

const STEP_TO_NEXT: Partial<Record<RecoveryStep, NextStep>> = {
  "agent-follow-up": "partly-follow-up",
  "agent-drill-question": "drill-down-question",
  "agent-retest": "retest",
};

const RECOVERY_OFFERS: readonly CardAction[] = ["show-answer", "drill-down"];

export class SessionOrchestrator {
  private readonly config: Readonly<PiConfig>;
  private readonly cards = new Map<CardId, CardEntry>();
  private readonly queue: RunQueue<RunItem>;
  private readonly lifetime = new AbortController();
  /** Stops the run in progress when End session makes its card useless (END-2). */
  private runStop: AbortController | undefined;
  private readonly inFlight = new Set<Promise<unknown>>();
  private readonly startedAt: Iso;
  /** Prompts wait here until a file change or a turn end starts a run, then join its trigger. */
  private carry: BuilderEvent[] = [];
  /** The project folder `carry` is about. */
  private carryRoot: string | undefined;
  private turn: TurnState = INITIAL_TURN;
  /** The last test run of Claude's latest turn, until the next prompt (TST-2, TST-4). */
  private lastTestRun: TestRun | undefined;
  private preparing = false;
  private modelUnavailable = false;
  private logWriteFailed = false;
  private capNoticeShown = false;
  private sessionEnded = false;
  private ending: Promise<void> | undefined;
  private endRunsDone = false;
  private summaryEndedAt: Iso | undefined;
  private disposed = false;
  private lastStatus = "";
  private readonly unsubscribe: readonly (() => void)[];
  /** The graders' and the judge's model: a successful call clears the model notice (US-28). */
  private readonly gradingModel: TutorModel;

  constructor(private readonly deps: SessionOrchestratorDeps) {
    this.config = deps.config ?? CONFIG;
    this.startedAt = deps.clock.nowIso();
    this.queue = new RunQueue<RunItem>({
      run: (item) => this.runItem(item),
      mergeable: (item) => item.kind === "builder",
      merge: (current, next) =>
        current.kind === "builder" && next.kind === "builder" && current.place.root === next.place.root
          ? { kind: "builder", events: [...current.events, ...next.events], place: next.place }
          : next,
      onChange: () => this.pushStatus(),
    });
    this.unsubscribe = [
      deps.budget.onCapReached(() => this.pushStatus()),
      deps.log.onWriteFailure(() => {
        this.logWriteFailed = true;
        this.pushStatus();
      }),
    ];
    const model = deps.model;
    this.gradingModel = {
      generateJson: async (schema, request, signal) => {
        const result = await model.generateJson(schema, request, signal);
        if (result.ok) this.modelWorks();
        return result;
      },
      runAgent: (request, signal) => model.runAgent(request, signal),
    };
  }

  // -----------------------------------------------------------------------------------------------
  // Triggers
  // -----------------------------------------------------------------------------------------------

  /** Builder activity from the hook intake (S5). Queues or merges a run; never throws. */
  handleBuilderEvent(event: BuilderEvent): void {
    try {
      if (event.kind === "file-changed") {
        // US-23: the note appears at once, without waiting for the queue.
        for (const patch of this.deps.pipeline.markCodeChanged(event.filePath)) this.markCodeChanged(patch.cardId);
      }
      if (this.sessionEnded || this.disposed) {
        this.deps.log.logEvent("builder-event-ignored", { reason: "session-ended", event: event.kind });
        return;
      }
      switch (event.kind) {
        case "prompt-sent":
          this.turn = afterPromptSent(this.turn);
          this.lastTestRun = undefined;
          this.keepForNextRun(event);
          return;
        case "file-changed":
          if (!isSignificantFile(event.filePath, this.config)) {
            this.deps.log.logEvent("builder-event-ignored", { reason: "not-significant", event: event.kind });
            return;
          }
          this.enqueueBuilder(event);
          return;
        case "turn-ended":
          this.turn = afterTurnEnded(this.turn);
          this.deps.record.append({ kind: "turn-ended", at: event.at });
          this.attachTestRun(event.testRuns);
          this.enqueueBuilder(event);
          void this.track(this.recheckCode());
          return;
      }
    } catch (cause) {
      this.logError("builder-event", cause);
    }
  }

  /** `/pi:start` moved Pi to another Claude Code session or folder: what the earlier one did last is over (BND-9). */
  sessionMoved(): void {
    this.lastTestRun = undefined;
    this.carry = [];
  }

  private place(): Place {
    return { sessionId: this.deps.boundSessionId?.(), root: this.deps.pipeline.currentRoot() };
  }

  /** The card was asked in the session and folder Pi follows now. A card from before any `/pi:start` counts by folder alone. */
  private isFollowed(entry: CardEntry): boolean {
    const now = this.place();
    return entry.place.root === now.root && (entry.place.sessionId === undefined || entry.place.sessionId === now.sessionId);
  }

  /** The event joins the next run. Anything kept about another project is dropped (BND-3). */
  private keepForNextRun(event: BuilderEvent): void {
    const root = this.deps.pipeline.currentRoot();
    this.carry = this.carryRoot === root ? [...this.carry, event] : [event];
    this.carryRoot = root;
  }

  private enqueueBuilder(event: BuilderEvent): void {
    const place = this.place();
    const events = [...(this.carryRoot === place.root ? this.carry : []), event];
    this.carry = [];
    this.queue.enqueue({ kind: "builder", events, place });
  }

  /**
   * The window's `respond` (S1 "After a student response"). Only the first response is graded. A card
   * that was on screen before End session still takes its answer (END-1).
   */
  async handleResponse(cardId: CardId, response: unknown): Promise<Result<Grade, ResponseError>> {
    const entry = this.cards.get(cardId);
    if (entry === undefined) return err("unknown-card");
    const def = this.deps.registry.get(entry.view.type);
    if (def === undefined || !def.isExercise || def.response === null) return err("invalid-response");
    const state = entry.view.state;
    if (state.response !== undefined || state.grade !== undefined || state.phase !== "open") return err("already-graded");
    const checked = this.deps.registry.validateResponse(entry.view.type, response);
    if (!checked.ok) return err("invalid-response");
    const value = checked.value;
    this.deps.log.logContent("student-answer", JSON.stringify(value));

    // A prediction is judged only when the actual result arrives (D-35).
    if (def.judgeActual !== undefined) {
      this.recordAnswer(entry);
      const phase = predictionPhaseOf(entry.view.fields);
      if (phase !== undefined) this.append({ kind: "prediction-made", cardId, concept: entry.view.concept, phase, at: this.now() });
      this.setState(entry, { ...state, phase: entry.closed ? "closed" : "answered", response: value, offeredActions: [] });
      this.stepFinished(entry);
      // TST-2: a test Claude's latest turn already ran is the result (at the Haiku cap nothing could judge it).
      if (this.lastTestRun !== undefined && this.isFollowed(entry) && !this.haikuCapReached()) void this.track(this.judge(entry, { text: testRunText(this.lastTestRun, this.config), source: "builder-test-run" }));
      return ok({ kind: "prediction", outcome: "no-result" });
    }

    // Lock the card before the first await, so a second quick response is refused (US-18).
    this.setState(entry, { ...state, phase: "grading", response: value });
    this.recordAnswer(entry);
    return this.track(this.gradeResponse(entry, def, value));
  }

  /** The window's `act`: skip, dispute, Show me the answer, Drill down, close. */
  async handleCardAction(cardId: CardId, action: CardAction): Promise<Result<void, ActionError>> {
    const entry = this.cards.get(cardId);
    if (entry === undefined) return err("unknown-card");
    const state = entry.view.state;
    try {
      switch (action) {
        case "skip":
          if (!entry.view.isExercise || state.phase !== "open" || state.response !== undefined || state.grade !== undefined) return err("not-allowed");
          this.recordSkip(entry, "student");
          return ok(undefined);
        case "dispute":
          if (state.grade === undefined || state.grade.kind === "skipped" || state.disputed) return err("not-allowed");
          this.append({ kind: "disputed", cardId, at: this.now() });
          this.setState(entry, { ...state, disputed: true, offeredActions: state.offeredActions.filter((a) => a !== "dispute") });
          this.maybeShowSummary();
          return ok(undefined);
        case "show-answer":
          if (!state.offeredActions.includes("show-answer") || state.revealed !== undefined) return err("not-allowed");
          this.applyRecovery(entry, { kind: "show-answer" });
          return ok(undefined);
        case "drill-down":
          if (!state.offeredActions.includes("drill-down") || state.revealed !== undefined) return err("not-allowed");
          this.setState(entry, { ...state, offeredActions: state.offeredActions.filter((a) => !RECOVERY_OFFERS.includes(a)) });
          this.applyRecovery(entry, this.sessionEnded || this.haikuCapReached() ? { kind: "cap-reached" } : { kind: "drill-down" });
          return ok(undefined);
        case "close":
          if (entry.closed) return err("not-allowed");
          this.close(entry);
          return ok(undefined);
        case "accept-video":
          return err("not-allowed");
      }
    } catch (cause) {
      this.logError("card-action", cause);
      return err("not-allowed");
    }
  }

  /** The window's `addActualResult` for a prediction card (US-21, US-29). Pi never runs code. */
  async addActualResult(cardId: CardId, result: { readonly text: string }): Promise<Result<Grade, ResponseError>> {
    const entry = this.cards.get(cardId);
    if (entry === undefined) return err("unknown-card");
    if (this.deps.registry.get(entry.view.type)?.judgeActual === undefined) return err("invalid-response");
    const state = entry.view.state;
    if (state.actualResult !== undefined || state.grade !== undefined) return err("already-graded");
    const text = typeof result?.text === "string" ? result.text : "";
    // The window message is bounded here, where it comes in (U4 verification open issue).
    if (state.response === undefined || text.trim() === "" || text.length > this.config.cards.actualResultMaxChars) return err("invalid-response");
    entry.gradingAttempts = 0;
    return this.track(this.judge(entry, { text, source: "student" }));
  }

  /** End session (S1): "after" cards for each covered concept, then the summary once they are done. */
  endSession(): Promise<void> {
    this.ending ??= this.runEndSession();
    return this.ending;
  }

  private async runEndSession(): Promise<void> {
    this.sessionEnded = true;
    this.carry = [];
    this.queue.clear((item) => item.kind === "builder");
    this.runStop?.abort();
    this.pushStatus();
    this.deps.log.logEvent("session-end-requested");
    const covered = conceptsCovered(this.deps.record.events());
    if (this.haikuCapReached()) this.capNotice();
    else for (const concept of covered) this.queue.enqueue({ kind: "end-session", concept });
    await this.queue.onIdle();
    this.endRunsDone = true;
    this.maybeShowSummary();
  }

  /** End session was pressed, or the Claude Code session Pi follows ended. */
  get ended(): boolean {
    return this.sessionEnded;
  }

  snapshot(): FeedSnapshot {
    return { cards: [...this.cards.values()].map((entry) => entry.view), status: this.status() };
  }

  /** Resolves when no run is queued or busy and no grading call is in flight (tests, Quit). */
  async idle(): Promise<void> {
    for (;;) {
      await this.queue.onIdle();
      if (this.inFlight.size === 0) {
        await new Promise((resolve) => setImmediate(resolve));
        if (this.inFlight.size === 0 && this.queue.waiting === 0 && !this.queue.busy) return;
      } else await Promise.allSettled([...this.inFlight]);
    }
  }

  /**
   * Quit, or a fresh session taking over (BND-4): stops the run in progress, drops queued runs and
   * grading retries, and writes nothing more to the feed.
   */
  dispose(): void {
    this.disposed = true;
    for (const off of this.unsubscribe) off();
    this.lifetime.abort();
    this.queue.clear(() => true);
    for (const entry of this.cards.values()) if (entry.retryTimer !== undefined) this.deps.clock.clearTimeout(entry.retryTimer);
  }

  // -----------------------------------------------------------------------------------------------
  // Agent runs
  // -----------------------------------------------------------------------------------------------

  private async runItem(item: RunItem): Promise<void> {
    if (this.disposed || (item.kind === "builder" && this.sessionEnded)) return;
    if (item.kind === "builder" && item.place.root !== this.deps.pipeline.currentRoot()) {
      // BND-3: the student moved Pi to another project while this run waited.
      this.deps.log.logEvent("run-skipped", { reason: "project-changed" });
      return;
    }
    if (item.kind === "recovery" && this.sessionEnded) return this.noCard(item, "unavailable");
    if (this.haikuCapReached()) {
      // US-27: Pi stops intervening; the notice shows once.
      this.capNotice();
      return this.noCard(item, "cap");
    }
    if (item.kind === "builder" && !this.couldShowAnything()) {
      // PACE-3: a run that can't show a card would only cost money. Its news waits for the turn's end.
      this.carry = [...item.events, ...(this.carryRoot === item.place.root ? this.carry : [])];
      this.carryRoot = item.place.root;
      this.deps.log.logEvent("cadence-limit", { reason: "live-limit", liveShown: this.turn.liveExplanationsShown });
      return;
    }
    const context = this.contextFor(item);
    if (context === undefined) return this.noCard(item, "unavailable");
    if (item.kind === "builder" && this.turn.turnEnded && !context.turn.exercisesAllowed) {
      this.deps.log.logEvent("cadence-limit", { reason: "turn-limit", exercisesShown: this.turn.exercisesShown });
    }

    this.preparing = true;
    this.pushStatus();
    const stop = new AbortController();
    if (item.kind !== "end-session") this.runStop = stop;
    let outcome: RunOutcome;
    try {
      outcome = await this.deps.agent.run(context, AbortSignal.any([this.lifetime.signal, stop.signal]));
    } catch (cause) {
      outcome = { kind: "failed", error: { kind: "server", retriable: false, message: cause instanceof Error ? cause.message : String(cause) } };
    }
    this.preparing = false;
    this.runStop = undefined;
    if (this.disposed) return;
    try {
      this.afterRun(item, outcome);
    } catch (cause) {
      this.logError("after-run", cause);
    }
    this.pushStatus();
  }

  private afterRun(item: RunItem, outcome: RunOutcome): void {
    switch (outcome.kind) {
      case "failed":
        // Stopped by End session, or a reply that was cut off (RUN-7): neither means the model is unavailable.
        if (outcome.error.kind === "bad-output") this.modelWorks();
        else if (this.sessionEnded && item.kind !== "end-session") this.deps.log.logEvent("run-stopped", { reason: "session-ended" });
        else this.modelFailed(outcome.error);
        return this.noCard(item, "unavailable");
      case "cap-reached":
        this.capNotice();
        return this.noCard(item, "cap");
      case "shown":
        this.modelWorks();
        if (!this.showFromRun(item, outcome.card)) this.noCard(item, "unavailable");
        else this.maybeSecondRunAfterStop(item, outcome.card);
        return;
      case "dropped":
        // A latency drop says nothing about the model; other drops mean it answered.
        if (outcome.reason !== "latency-limit") this.modelWorks();
        return this.noCard(item, "unavailable");
      case "nothing-to-teach":
      case "step-limit":
        this.modelWorks();
        return this.noCard(item, "unavailable");
    }
  }

  /** Cadence would let some Builder-activity card through right now. */
  private couldShowAnything(): boolean {
    return [{ isExercise: false }, { isExercise: true }, { isExercise: true, liveDiagnostic: true }].some((card) => mayShow(card, this.turn, this.config).allowed);
  }

  /**
   * The limits of PIP-3 count from here, the moment the run starts: a run that waited behind another
   * one still gets its whole time (PIP-8).
   */
  private contextFor(item: RunItem): AgentRunContext | undefined {
    const recordSummary = summarizeForAgent(this.deps.record.events(), this.config);
    switch (item.kind) {
      case "builder":
        return { trigger: mergeActivity(item.events), recordSummary, turn: toAgentTurn(this.turn, this.config), videosAvailable: false, triggerAt: this.now() };
      case "recovery": {
        const parent = this.cards.get(item.parentCardId);
        const grade = parent?.view.state.grade;
        if (parent === undefined || grade === undefined) return undefined;
        return {
          trigger: { kind: "student-response", cardId: parent.view.cardId, grade, nextStep: item.nextStep },
          recordSummary,
          turn: unlimitedAgentTurn(this.config),
          videosAvailable: false,
          triggerAt: this.now(),
          respondingTo: { cardId: parent.view.cardId, type: parent.view.type, concept: parent.view.concept, fields: parent.view.fields },
        };
      }
      case "end-session": {
        const situation = this.beforeSituation(item.concept);
        return {
          trigger: { kind: "end-session", conceptsCovered: [item.concept] },
          recordSummary,
          turn: unlimitedAgentTurn(this.config),
          videosAvailable: false,
          triggerAt: this.now(),
          ...(situation === undefined ? {} : { beforeSituation: situation }),
        };
      }
    }
  }

  /**
   * D-89 (J1 step 7): one Stop gives one run, and one run shows one card. When that card is an
   * exercise and the turn has exercises left, one more run follows for the same turn.
   */
  private maybeSecondRunAfterStop(item: RunItem, card: CardRecord): void {
    if (item.kind !== "builder" || item.secondAfterStop === true || !this.config.cadence.secondRunAfterStop) return;
    if (!item.events.some((event) => event.kind === "turn-ended") || !this.turn.turnEnded) return;
    if (this.deps.registry.get(card.type)?.isExercise !== true || !toAgentTurn(this.turn, this.config).exercisesAllowed) return;
    this.queue.enqueue({ kind: "builder", events: item.events, place: item.place, secondAfterStop: true });
  }

  private judgedByActual(entry: CardEntry): boolean {
    return this.deps.registry.get(entry.view.type)?.judgeActual !== undefined;
  }

  private beforeSituation(concept: ConceptId): string | undefined {
    let situation: string | undefined;
    for (const entry of this.cards.values()) {
      if (!this.judgedByActual(entry) || entry.view.concept !== concept) continue;
      const fields = entry.view.fields as { phase?: unknown; situation?: unknown };
      if (fields.phase === "before" && typeof fields.situation === "string") situation = fields.situation;
    }
    return situation;
  }

  /** A run's card reaches the feed, unless cadence says no (Builder activity only). */
  private showFromRun(item: RunItem, card: CardRecord): boolean {
    const def = this.deps.registry.get(card.type);
    if (def === undefined) return false;
    // A Builder or recovery run still busy when End session was pressed: its card is too late to
    // teach anything, so it never reaches the feed (cards already shown can still be answered, END-1). A drill step
    // then reveals its parent's answer through `noCard`.
    if (this.sessionEnded && item.kind !== "end-session") {
      this.deps.log.logEvent("card-dropped", { reason: "session-ended", componentType: card.type, cardId: card.cardId });
      return false;
    }
    if (item.kind === "builder") {
      const cadenceCard = { isExercise: def.isExercise, liveDiagnostic: def.judgeActual !== undefined && predictionPhaseOf(card.fields) === "before" };
      const verdict = mayShow(cadenceCard, this.turn, this.config);
      if (!verdict.allowed) {
        this.deps.log.logEvent("card-dropped", { reason: "cadence", cadence: verdict.reason, componentType: card.type, cardId: card.cardId });
        return false;
      }
      this.turn = afterCardShown(this.turn, cadenceCard, this.config);
    }
    const origin: Origin =
      item.kind === "builder"
        ? { kind: "builder" }
        : item.kind === "recovery"
          ? { kind: "recovery", parentCardId: item.parentCardId }
          : { kind: "end-session", concept: item.concept };
    const parent = item.kind === "recovery" ? this.cards.get(item.parentCardId) : undefined;
    this.addCard(card, def, origin, item.kind === "builder" ? item.place : (parent?.place ?? this.place()));
    if (parent !== undefined) parent.currentStepCard = card.cardId;
    return true;
  }

  private addCard(card: CardRecord, def: MainComponentType, origin: Origin, place: Place): void {
    const view: CardView<unknown> = {
      cardId: card.cardId,
      type: card.type,
      concept: card.concept,
      fields: card.fields,
      ...(card.snapshot === undefined ? {} : { snapshot: card.snapshot }),
      codeChanged: card.codeChanged,
      isExercise: def.isExercise,
      shownAt: card.shownAt,
      state: { phase: "open", disputed: false, offeredActions: [] },
    };
    this.cards.set(card.cardId, { view, record: card, origin, place, recovery: INITIAL_RECOVERY, stepFinished: false, answerRecorded: false, gradingAttempts: 0, closed: false });
    if (def.isExercise) {
      const question = questionOf(def, card.fields);
      const phase = def.judgeActual !== undefined ? predictionPhaseOf(card.fields) : undefined;
      this.append({
        kind: "question-asked",
        cardId: card.cardId,
        concept: card.concept,
        type: card.type,
        question,
        questionKey: questionKeyOf(question),
        ...(phase === undefined ? {} : { phase }),
        at: card.shownAt,
      });
    } else {
      this.append({ kind: "explained", cardId: card.cardId, concept: card.concept, type: card.type, at: card.shownAt });
    }
    this.emit(() => this.deps.feed.cardAdded(view));
  }

  /** A run that showed nothing: a recovery step moves on (reveal), an End-session concept stays "not asked". */
  private noCard(item: RunItem, why: "cap" | "unavailable"): void {
    if (item.kind !== "recovery") return;
    const parent = this.cards.get(item.parentCardId);
    if (parent !== undefined) this.applyRecovery(parent, why === "cap" ? { kind: "cap-reached" } : { kind: "step-unavailable" });
  }

  // -----------------------------------------------------------------------------------------------
  // Grading
  // -----------------------------------------------------------------------------------------------

  private async gradeResponse(entry: CardEntry, def: MainComponentType, response: unknown): Promise<Result<Grade, ResponseError>> {
    if (def.grade === undefined) return err("invalid-response");
    await this.recheckCode([entry.view.cardId]);
    let graded: Awaited<ReturnType<NonNullable<MainComponentType["grade"]>>>;
    try {
      graded = await def.grade({ fields: entry.view.fields, response, ...(entry.record?.snapshot ? { snapshot: entry.record.snapshot } : {}), model: this.gradingModel, signal: this.lifetime.signal });
    } catch (cause) {
      graded = err({ kind: "model-failed", error: { kind: "server", retriable: false, message: cause instanceof Error ? cause.message : String(cause) } });
    }
    if (this.disposed) return err("grading-pending");
    if (!graded.ok && graded.error.kind === "invalid-response") {
      // The schema passed but the card can't take it (an option it doesn't offer): unlock the card.
      this.setState(entry, { ...entry.view.state, phase: "open", response: undefined });
      this.maybeShowSummary();
      return err("invalid-response");
    }
    if (!graded.ok) return this.gradingFailed(entry, graded.error.kind === "model-failed" ? graded.error.error : undefined, { kind: "response", response });

    const grade = graded.value;
    if (grade.kind === "skipped") {
      this.recordSkip(entry, grade.reason);
      return ok(grade);
    }
    this.append({ kind: "graded", cardId: entry.view.cardId, grade, at: this.now() });
    const offered: CardAction[] = ["dispute"];
    let step: RecoveryStep = "done";
    // Recovery cards don't start a recovery of their own: they are steps of their parent's.
    if (entry.origin.kind !== "recovery") {
      const next = nextRecoveryStep(entry.recovery, { kind: "graded", grade }, this.config);
      entry.recovery = next.state;
      step = next.step;
      if (step === "offer-choice") offered.push(...RECOVERY_OFFERS);
    }
    const { notice: _notice, ...rest } = entry.view.state;
    this.setState(entry, { ...rest, phase: this.restingPhase(entry), grade, offeredActions: offered });
    this.stepFinished(entry);
    if (step !== "offer-choice") this.doStep(entry, step);
    this.maybeShowSummary();
    return ok(grade);
  }

  private async judge(entry: CardEntry, actual: ActualResultView): Promise<Result<Grade, ResponseError>> {
    const def = this.deps.registry.get(entry.view.type);
    if (def?.judgeActual === undefined) return err("invalid-response");
    if (actual.source === "student") this.logActual(entry, actual);
    this.setState(entry, { ...entry.view.state, phase: "grading", actualResult: actual });
    await this.recheckCode([entry.view.cardId]);
    let judged: Awaited<ReturnType<NonNullable<MainComponentType["judgeActual"]>>>;
    try {
      judged = await def.judgeActual({ fields: entry.view.fields, response: entry.view.state.response, actual, model: this.gradingModel, signal: this.lifetime.signal });
    } catch (cause) {
      judged = err({ kind: "model-failed", error: { kind: "server", retriable: false, message: cause instanceof Error ? cause.message : String(cause) } });
    }
    if (this.disposed) return err("grading-pending");
    if (!judged.ok) {
      if (judged.error.kind === "invalid-response") {
        this.setState(entry, { ...entry.view.state, phase: this.restingPhase(entry) });
        this.maybeShowSummary();
        return err("invalid-response");
      }
      return this.gradingFailed(entry, judged.error.error, { kind: "actual", actual });
    }
    const grade = judged.value;
    const { notice: _notice, ...rest } = entry.view.state;
    entry.pending = undefined;
    if (actual.source === "builder-test-run" && grade.kind === "prediction" && grade.outcome === "no-result") {
      // US-21: a test run that doesn't settle the prediction isn't its result. The card keeps
      // waiting for one the student types (or a later test run), and nothing is counted.
      const { actualResult: _actual, ...waiting } = rest;
      this.deps.log.logEvent("test-run-not-a-result", { cardId: entry.view.cardId });
      this.setState(entry, { ...waiting, phase: this.restingPhase(entry) });
      this.maybeShowSummary();
      return ok(grade);
    }
    this.logActual(entry, actual);
    this.append({ kind: "graded", cardId: entry.view.cardId, grade, at: this.now() });
    this.setState(entry, { ...rest, phase: this.restingPhase(entry), grade, offeredActions: ["dispute"] });
    this.maybeShowSummary();
    return ok(grade);
  }

  private logActual(entry: CardEntry, actual: ActualResultView): void {
    if (entry.actualLogged === true) return;
    entry.actualLogged = true;
    this.append({ kind: "actual-result-added", cardId: entry.view.cardId, source: actual.source, at: this.now() });
  }

  /**
   * US-19, US-28: the answer stays; the card says grading will retry, and it does, every
   * `session.gradingRetryMs`, up to `session.gradingMaxRetries` times. At the Haiku cap there is no
   * retry: the answer stays, ungraded.
   */
  private gradingFailed(entry: CardEntry, error: ModelError | undefined, pending: PendingGrade): Result<Grade, ResponseError> {
    entry.pending = pending;
    const { notice: _notice, ...rest } = entry.view.state;
    if (error?.kind === "cap-reached") {
      this.capNotice();
      this.setState(entry, { ...rest, phase: this.restingPhase(entry), offeredActions: [] });
      this.stepFinished(entry);
      this.maybeShowSummary();
      return err("grading-pending");
    }
    this.modelFailed(error);
    entry.gradingAttempts += 1;
    if (entry.gradingAttempts > this.config.session.gradingMaxRetries) {
      this.deps.log.logEvent("grading-gave-up", { cardId: entry.view.cardId, attempts: entry.gradingAttempts });
      // A test run nobody could judge isn't the result: the student can still type one (TST-5).
      if (pending.kind === "actual" && pending.actual.source === "builder-test-run") {
        entry.pending = undefined;
        delete rest.actualResult;
      }
      this.setState(entry, { ...rest, phase: this.restingPhase(entry), offeredActions: [] });
      this.stepFinished(entry);
      this.maybeShowSummary();
      return err("grading-pending");
    }
    this.setState(entry, { ...rest, phase: "grading", notice: "grading-will-retry" });
    entry.retryTimer = this.deps.clock.setTimeout(() => {
      entry.retryTimer = undefined;
      if (this.disposed) return;
      void this.track(this.retryGrading(entry));
    }, this.config.session.gradingRetryMs);
    this.pushStatus();
    return err("grading-pending");
  }

  private async retryGrading(entry: CardEntry): Promise<unknown> {
    const pending = entry.pending;
    if (pending === undefined) return undefined;
    if (pending.kind === "actual") return this.judge(entry, pending.actual);
    const def = this.deps.registry.get(entry.view.type);
    return def === undefined ? undefined : this.gradeResponse(entry, def, pending.response);
  }

  /** FR-5.3: a test run the Builder already did is the actual result of every prediction still waiting for one. */
  private attachTestRun(testRuns: readonly TestRun[]): void {
    const run = testRuns.at(-1);
    if (run === undefined) return;
    this.lastTestRun = run;
    const text = testRunText(run, this.config);
    for (const entry of this.cards.values()) {
      const state = entry.view.state;
      if (!this.judgedByActual(entry) || !this.isFollowed(entry) || state.response === undefined || state.actualResult !== undefined || state.grade !== undefined) continue;
      void this.track(this.judge(entry, { text, source: "builder-test-run" }));
    }
  }

  // -----------------------------------------------------------------------------------------------
  // Skips, recovery, closing
  // -----------------------------------------------------------------------------------------------

  private recordSkip(entry: CardEntry, reason: "student" | "timeout"): void {
    this.append({ kind: "skipped", cardId: entry.view.cardId, reason, at: this.now() });
    this.setState(entry, { ...entry.view.state, phase: this.restingPhase(entry), grade: { kind: "skipped", reason }, offeredActions: [] });
    this.stepFinished(entry);
    this.maybeShowSummary();
  }

  private applyRecovery(entry: CardEntry, event: RecoveryEvent): void {
    const next = nextRecoveryStep(entry.recovery, event, this.config);
    entry.recovery = next.state;
    this.doStep(entry, next.step);
  }

  private doStep(entry: CardEntry, step: RecoveryStep): void {
    if (step === "reveal-answer") return this.reveal(entry);
    const nextStep = STEP_TO_NEXT[step];
    if (nextStep === undefined) return;
    if (this.sessionEnded) return this.applyRecovery(entry, { kind: "step-unavailable" });
    this.queue.enqueue({ kind: "recovery", parentCardId: entry.view.cardId, nextStep });
  }

  /** Show me the answer (US-25): the answer and why it is right. */
  private reveal(entry: CardEntry): void {
    const grade = entry.view.state.grade;
    let revealed: CardState["revealed"];
    if (grade?.kind === "right-wrong") revealed = { correctAnswer: grade.correctAnswer, explanation: grade.explanation };
    else if (grade?.kind === "checklist") {
      const checklist = this.deps.registry.get(entry.view.type)?.answerPoints?.(entry.view.fields) ?? [...grade.hit, ...grade.missed];
      revealed = { correctAnswer: checklist.join(this.config.sessionText.checklistRevealSeparator), explanation: this.config.sessionText.checklistRevealExplanation };
    }
    const state = entry.view.state;
    const offeredActions = state.offeredActions.filter((action) => !RECOVERY_OFFERS.includes(action));
    this.setState(entry, { ...state, offeredActions, ...(revealed === undefined ? {} : { revealed }) });
  }

  /** A recovery card is done: the parent's next step can start (once per card). */
  private stepFinished(entry: CardEntry): void {
    if (entry.origin.kind !== "recovery" || entry.stepFinished) return;
    entry.stepFinished = true;
    const parent = this.cards.get(entry.origin.parentCardId);
    if (parent !== undefined && parent.currentStepCard === entry.view.cardId) this.applyRecovery(parent, { kind: "step-finished" });
  }

  private close(entry: CardEntry): void {
    entry.closed = true;
    if (entry.origin.kind !== "summary") {
      const openMs = Math.max(0, this.deps.clock.now() - this.onScreenSince(entry));
      this.append({ kind: "card-closed", cardId: entry.view.cardId, openMs: Number.isFinite(openMs) ? openMs : 0, at: this.now() });
    }
    entry.closedAtMs = this.deps.clock.now();
    const state = entry.view.state;
    this.setState(entry, { ...state, phase: state.phase === "grading" ? "grading" : "closed" });
    this.stepFinished(entry);
    this.maybeShowSummary();
  }

  /** The window shows one card at a time, so a card's time starts when the last card before it closed. */
  private onScreenSince(entry: CardEntry): number {
    let since = Date.parse(entry.view.shownAt);
    for (const other of this.cards.values()) {
      if (other === entry) break;
      if (other.closedAtMs !== undefined) since = Math.max(since, other.closedAtMs);
    }
    return since;
  }

  /** The phase a card rests in once nothing is pending. */
  private restingPhase(entry: CardEntry): CardState["phase"] {
    return entry.closed ? "closed" : "answered";
  }

  // -----------------------------------------------------------------------------------------------
  // End session and the summary
  // -----------------------------------------------------------------------------------------------

  /** An "after" card is done once it is skipped, judged, given up on, or closed. */
  private afterCardDone(entry: CardEntry): boolean {
    const state = entry.view.state;
    return entry.closed || state.grade !== undefined || (state.response !== undefined && state.phase !== "grading" && state.actualResult !== undefined);
  }

  /** Shows the summary, or updates the one shown when an earlier card changed the record since (LBL-2). */
  private maybeShowSummary(): void {
    if (!this.endRunsDone) return;
    for (const entry of this.cards.values()) {
      if (entry.origin.kind === "end-session" && !this.afterCardDone(entry)) return;
      // An answer still being graded (or waiting for a retry) would change the record after the
      // summary was built. Grading always ends: graded, given up, or stopped by the Haiku cap.
      if (entry.view.state.phase === "grading") return;
    }
    this.summaryEndedAt ??= this.now();
    const events = this.deps.record.events();
    const summary = buildSummary(events, this.deps.budget.snapshot(), { startedAt: this.startedAt, endedAt: this.summaryEndedAt }, this.config, this.deps.modelName);
    const summaryType = this.config.session.summaryComponentType;
    const cardId = `${summaryType}-1`;
    const shown = this.cards.get(cardId);
    if (shown !== undefined) {
      if (JSON.stringify(shown.view.fields) === JSON.stringify(summary)) return;
      const updated = { ...shown.view, fields: summary };
      shown.view = updated;
      // The window replaces a card it already has when one with the same id is added.
      this.emit(() => this.deps.feed.cardAdded(updated));
      return;
    }
    const valid = this.deps.registry.validateFields(summaryType, summary);
    if (!valid.ok) this.deps.log.logEvent("summary-invalid", { problems: valid.error.length });
    const concept = summary.concepts[0]?.concept ?? this.config.concepts[0]?.id ?? summaryType;
    const view: CardView<unknown> = {
      cardId,
      type: summaryType,
      concept,
      fields: summary,
      codeChanged: false,
      isExercise: false,
      shownAt: this.now(),
      state: { phase: "open", disputed: false, offeredActions: [] },
    };
    this.cards.set(view.cardId, { view, origin: { kind: "summary" }, place: this.place(), recovery: INITIAL_RECOVERY, stepFinished: false, answerRecorded: false, gradingAttempts: 0, closed: false });
    this.deps.log.logEvent("summary-shown", { concepts: summary.concepts.length });
    this.emit(() => this.deps.feed.cardAdded(view));
    this.pushStatus();
  }

  // -----------------------------------------------------------------------------------------------
  // Status and helpers
  // -----------------------------------------------------------------------------------------------

  private status(): StatusView {
    const budget = this.deps.budget.snapshot();
    const line = (cap: "haikuUsd" | "builderCalls" | "videos") => ({ used: Math.max(0, budget.used[cap]), limit: budget.limits[cap] });
    return {
      preparing: this.preparing,
      waiting: this.queue.waiting,
      modelUnavailable: this.modelUnavailable,
      capsReached: budget.reached,
      budget: { haikuUsd: line("haikuUsd"), builderCalls: line("builderCalls"), videos: line("videos") },
      sessionEnded: this.sessionEnded,
      logWriteFailed: this.logWriteFailed,
      modelName: this.deps.modelName ?? this.config.model.providers.anthropic.shownAs,
    };
  }

  /** Sends the status when it changed. */
  private pushStatus(): void {
    const status = this.status();
    const key = JSON.stringify(status);
    if (key === this.lastStatus) return;
    this.lastStatus = key;
    this.emit(() => this.deps.feed.statusChanged(status));
  }

  private haikuCapReached(): boolean {
    return this.deps.budget.snapshot().reached.includes("haikuUsd");
  }

  private capNotice(): void {
    if (!this.capNoticeShown) {
      this.capNoticeShown = true;
      this.deps.log.logEvent("haiku-cap-notice");
    }
    this.pushStatus();
  }

  private modelFailed(error: ModelError | undefined): void {
    if (!this.modelUnavailable) this.deps.log.logEvent("model-unavailable", { error: error?.kind ?? "unknown" });
    this.modelUnavailable = true;
    this.pushStatus();
  }

  private modelWorks(): void {
    if (!this.modelUnavailable) return;
    this.modelUnavailable = false;
    this.deps.log.logEvent("model-available");
    this.pushStatus();
  }

  /** D13: reads the cards' files again; a gone or changed file marks its cards (never throws). */
  private async recheckCode(cardIds?: readonly CardId[]): Promise<void> {
    try {
      for (const patch of await this.deps.pipeline.recheckCodeChanged(cardIds)) this.markCodeChanged(patch.cardId);
    } catch (cause) {
      this.logError("code-recheck", cause);
    }
  }

  private markCodeChanged(cardId: CardId): void {
    const entry = this.cards.get(cardId);
    if (entry === undefined || entry.view.codeChanged) return;
    entry.view = { ...entry.view, codeChanged: true };
    this.emit(() => this.deps.feed.cardUpdated({ cardId, codeChanged: true }));
  }

  private setState(entry: CardEntry, next: CardState): void {
    // A closed card being graded says so, or a reopened window would take it for the current card.
    const { closed: _closed, ...rest } = next;
    const state: CardState = entry.closed && next.phase === "grading" ? { ...rest, closed: true } : rest;
    entry.view = { ...entry.view, state };
    const cardId = entry.view.cardId;
    this.emit(() => this.deps.feed.cardUpdated({ cardId, state }));
  }

  private recordAnswer(entry: CardEntry): void {
    if (entry.answerRecorded) return;
    entry.answerRecorded = true;
    this.append({ kind: "answered", cardId: entry.view.cardId, at: this.now() });
  }

  private append(event: LearningEvent): void {
    this.deps.record.append(event);
  }

  private now(): Iso {
    return this.deps.clock.nowIso();
  }

  private track<T>(promise: Promise<T>): Promise<T> {
    this.inFlight.add(promise);
    void promise.finally(() => this.inFlight.delete(promise)).catch(() => undefined);
    return promise;
  }

  private emit(call: () => void): void {
    if (this.disposed) return;
    try {
      call();
    } catch (cause) {
      this.logError("feed", cause);
    }
  }

  private logError(where: string, cause: unknown): void {
    this.deps.log.logEvent("orchestrator-error", { where, error: cause instanceof Error ? cause.name : "unknown" });
  }
}

/**
 * Pure: a test run as a card shows it, within `cards.actualResultMaxChars`. Test tools print their
 * summary last, so a long output loses its beginning (TST-1). A very long command loses its end.
 */
export function testRunText(run: TestRun, config: Readonly<PiConfig> = CONFIG): string {
  const max = config.cards.actualResultMaxChars;
  const fill = (command: string, output: string) => fillTemplate(config.sessionText.testRunResult, { command, exitCode: String(run.exitCode), output });
  const command = run.command.slice(0, Math.floor((max - fill("", "").length) / 2));
  const room = max - fill(command, "").length;
  return fill(command, run.output.slice(Math.max(0, run.output.length - room)));
}

function predictionPhaseOf(fields: unknown): PredictionPhase | undefined {
  const phase = (fields as { phase?: unknown } | null)?.phase;
  return phase === "before" || phase === "after" ? phase : undefined;
}

/** The question as the card asks it (its answer key's question), for "already asked" (FD rule 2). */
function questionOf(def: MainComponentType, fields: unknown): string {
  try {
    const question = def.answerKey?.(fields).question;
    if (typeof question === "string" && question.trim() !== "") return question;
  } catch {
    // Fall through: a card without an answer key is identified by its fields.
  }
  return JSON.stringify(fields);
}
