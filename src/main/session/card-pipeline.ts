/**
 * C10 Card Pipeline (S2; FR-2.4, FR-3.1, FR-4.5, US-13, US-17, US-23, US-24): turns a component the
 * agent proposed into a card, or drops it. It runs inside the `show_component` tool call and hands
 * the CardRecord back; C9 applies cadence and shows it (dependency rule 4: C9 is the only feed writer).
 *
 * Steps, in order:
 * 1. Concept check: a concept not on the config list drops the card (`unknown-concept`).
 * 2. Validation: the registry checks the fields, and a code reference must name lines that exist,
 *    in order, not too many, in an allowed file. On failure the agent's `regenerate` is asked once
 *    with the problems; a second failure drops the card (`invalid-twice`).
 * 3. Snapshot: the exact lines and the file's hash, taken in step 2 (Q14 A).
 * 4. Answer-key check (Q9 C): a receipt from this trigger on that covers the final question and
 *    key needs no call; a flagged card without one goes to the Builder Bridge, within what is left
 *    of the 60 s limit. Types in `agent.alwaysBuilderCheckedTypes` go to it even when not flagged
 *    (PIP-5); for those, a Builder that can't check leaves the card unchecked instead of dropping it.
 *    Disagrees, timeout, cap and any other Builder failure drop the card. The student sees nothing.
 * 5. The file is hashed again, so code edited during the answer-key check gives the card its
 *    "changed" note from the start (PIP-7).
 * 6. Latency: a card not ready within 15 s (60 s once the run started a Builder check) is dropped.
 *
 * Every drop and every ready card is logged as metadata (US-17: the timings are logged).
 * Nothing here writes to the repo.
 */
import { CONFIG, conceptIds, type PiConfig } from "../../shared/config";
import { err, ok, type Result } from "../../shared/result";
import { check, CodeRef, type CardPatch, type CodeSnapshot, type ComponentType, type ConceptId, type Iso, type SchemaError } from "../../shared/schemas";
import type { ComponentRegistry } from "../../components/registry/component-registry";
import { hashAnswerKey, receiptCovers } from "../builder-bridge/answer-key";
import type { BridgeError, BuilderBridge, VerificationReceipt } from "../builder-bridge/builder-bridge";
import type { EventLog } from "../event-log/event-log";
import { timeoutSignal, type Clock } from "../ports";
import type { RepoReader, RepoReadError } from "../repo-tools/repo-reader";

export { hashAnswerKey, receiptCovers } from "../builder-bridge/answer-key";

export interface ProposedComponent {
  readonly type: ComponentType;
  readonly concept: ConceptId;
  readonly fields: unknown;
  readonly codeRef?: CodeRef;
  readonly needsBuilderVerification: boolean;
  readonly verificationReceiptId?: string;
}

/**
 * Why a card was dropped. `builder-failed` is added to the design's list: a Builder that is missing,
 * logged out or broken also means the key can't be confirmed, so the card is held back.
 */
export type DropReason =
  | "invalid-twice"
  | "builder-disagrees"
  | "builder-timeout"
  | "builder-cap"
  | "builder-failed"
  | "latency-limit"
  | "unknown-concept"
  | "project-changed"
  | "cadence";

export interface CardRecord {
  readonly cardId: string;
  readonly type: ComponentType;
  readonly concept: ConceptId;
  readonly fields: unknown;
  readonly snapshot?: CodeSnapshot;
  readonly receipt?: VerificationReceipt;
  readonly codeChanged: boolean;
  readonly shownAt: Iso;
  /** The Builder confirmed this card's key (its latency limit was the 60 s one). */
  readonly builderChecked: boolean;
}

export interface ProposeContext {
  /** When the trigger that started the run arrived; the latency limits count from here. */
  readonly triggerAt: Iso;
  /** One regeneration with the problems found. Null when none could be made. */
  regenerate(errors: SchemaError[]): Promise<ProposedComponent | null>;
  readonly signal: AbortSignal;
  /** Called just before a Builder check starts, so the run gets the Builder-checked latency limit (C11). */
  onBuilderCheck?(): void;
  /** A Builder check already started in this run (ask_builder), so the 60 s limit applies to its card (PIP-9). */
  builderCheckStarted?(): boolean;
  /** The folder watched when the run started; a card proposed after a move is about the other project (BND-3). */
  readonly startedIn?: { readonly root: string | undefined };
}

export interface CardPipelineDeps {
  readonly registry: ComponentRegistry;
  readonly builder: BuilderBridge;
  readonly repo: RepoReader;
  /** The folder being watched now. A card belongs to the folder it was made in (BND-3). */
  readonly repoRoot?: () => string | undefined;
  readonly clock: Clock;
  readonly log: EventLog;
  readonly config?: Readonly<PiConfig>;
  /** Card ids, unique for the session. Defaults to a counter. */
  readonly newCardId?: () => string;
}

/** Reads `codeRef`, `needsBuilderVerification` and `verificationReceiptId` out of the fields (D-23: they live there). */
export function proposalFrom(component: { readonly type: ComponentType; readonly concept: ConceptId; readonly fields: unknown }): ProposedComponent {
  const fields = component.fields !== null && typeof component.fields === "object" ? (component.fields as Record<string, unknown>) : {};
  const codeRef = check(CodeRef, fields.codeRef);
  const receiptId = fields.verificationReceiptId;
  return {
    type: component.type,
    concept: component.concept,
    fields: component.fields,
    ...(codeRef.ok ? { codeRef: codeRef.value } : {}),
    needsBuilderVerification: fields.needsBuilderVerification === true,
    ...(typeof receiptId === "string" && receiptId.length > 0 ? { verificationReceiptId: receiptId } : {}),
  };
}

/** The problem C10 sends back with the regeneration, in config's words (agentText.codeRefProblems). */
function codeRefProblem(reason: RepoReadError["reason"], config: Readonly<PiConfig>): string {
  const texts = config.agentText.codeRefProblems;
  const byReason: Record<RepoReadError["reason"], string> = {
    "outside-repo": texts.outsideRepo,
    "secret-file": texts.secretFile,
    "not-found": texts.notFound,
    "no-repo": texts.noRepo,
    "bad-range": texts.badRange,
    "too-long": texts.tooLong,
    unreadable: texts.unreadable,
  };
  return byReason[reason];
}

const BRIDGE_DROP: Record<BridgeError, DropReason> = {
  timeout: "builder-timeout",
  "cap-reached": "builder-cap",
  "cli-missing": "builder-failed",
  "not-logged-in": "builder-failed",
  conflicting: "builder-disagrees",
  failed: "builder-failed",
};

type Validated = { readonly ok: true; readonly proposal: ProposedComponent; readonly snapshot?: CodeSnapshot } | { readonly ok: false; readonly errors: SchemaError[] };

export class CardPipeline {
  private readonly config: Readonly<PiConfig>;
  private readonly concepts: ReadonlySet<string>;
  private readonly cards = new Map<string, CardRecord>();
  /** The folder each card's code is in. Only cards of the folder watched now are checked for changes. */
  private readonly roots = new Map<string, string | undefined>();
  private nextCard = 1;

  constructor(private readonly deps: CardPipelineDeps) {
    this.config = deps.config ?? CONFIG;
    this.concepts = new Set(conceptIds(this.config));
  }

  async propose(proposal: ProposedComponent, ctx: ProposeContext): Promise<Result<CardRecord, DropReason>> {
    if (!this.concepts.has(proposal.concept)) return this.drop("unknown-concept", proposal);
    const root = this.currentRoot();
    if (ctx.startedIn !== undefined && ctx.startedIn.root !== root) return this.drop("project-changed", proposal);

    let validated = await this.validate(proposal);
    if (!validated.ok) {
      let again: ProposedComponent | null;
      try {
        again = await ctx.regenerate(validated.errors);
      } catch {
        again = null;
      }
      if (again === null) return this.drop("invalid-twice", proposal);
      if (!this.concepts.has(again.concept)) return this.drop("unknown-concept", again);
      validated = await this.validate(again);
      if (!validated.ok) return this.drop("invalid-twice", again);
    }
    const { proposal: final, snapshot } = validated;

    let checkStarted = false;
    const keyed = await this.checkAnswerKey(final, snapshot, {
      ...ctx,
      onBuilderCheck: () => {
        checkStarted = true;
        ctx.onBuilderCheck?.();
      },
    });
    if (!keyed.ok) return this.drop(keyed.error, final);
    const receipt = keyed.value;
    const builderChecked = receipt !== undefined;

    const elapsed = this.elapsedSince(ctx.triggerAt);
    const limit = builderChecked || checkStarted || ctx.builderCheckStarted?.() === true ? this.config.latency.builderCheckedCardReadyMs : this.config.latency.cardReadyMs;
    if (elapsed > limit) return this.drop("latency-limit", final);

    const card: CardRecord = {
      cardId: this.deps.newCardId?.() ?? `card-${this.nextCard++}`,
      type: final.type,
      concept: final.concept,
      fields: final.fields,
      ...(snapshot === undefined ? {} : { snapshot }),
      ...(receipt === undefined ? {} : { receipt }),
      // In another folder now, the same path is other code: there is nothing to compare (BND-3).
      codeChanged: root === this.currentRoot() && (await this.changedSince(snapshot)),
      shownAt: this.deps.clock.nowIso(),
      builderChecked,
    };
    this.cards.set(card.cardId, card);
    this.roots.set(card.cardId, root);
    this.deps.log.logEvent("card-ready", { componentType: card.type, cardId: card.cardId, ms: elapsed, builderChecked });
    return ok(card);
  }

  /** Patches for every card on `filePath` (repo-relative) not yet marked; each card is marked once. */
  markCodeChanged(filePath: string): CardPatch[] {
    const path = normalizeRelative(filePath);
    const patches: CardPatch[] = [];
    for (const card of this.cards.values()) {
      if (card.codeChanged || !this.isHere(card.cardId) || card.snapshot === undefined || normalizeRelative(card.snapshot.filePath) !== path) continue;
      this.cards.set(card.cardId, { ...card, codeChanged: true });
      patches.push({ cardId: card.cardId, codeChanged: true });
    }
    return patches;
  }

  /** Compares the stored file hash with a fresh read. A file that can't be read any more counts as changed. */
  async hasCodeChanged(card: CardRecord): Promise<boolean> {
    return this.changedSince(card.snapshot);
  }

  private async changedSince(snapshot: CodeSnapshot | undefined): Promise<boolean> {
    if (snapshot === undefined) return false;
    const now = await this.deps.repo.hashFile(snapshot.filePath);
    return !now.ok || now.value !== snapshot.fileHash;
  }

  /** The card's code is in the folder watched now. */
  private isHere(cardId: string): boolean {
    return this.roots.get(cardId) === this.currentRoot();
  }

  /** The folder watched now, as far as this pipeline knows. */
  currentRoot(): string | undefined {
    return this.deps.repoRoot?.();
  }

  /** A fresh session starts (BND-4): earlier cards are gone from the window. Card ids go on counting. */
  forgetCards(): void {
    this.cards.clear();
    this.roots.clear();
  }

  /**
   * D13 at grading and at each Stop: re-reads the files of the cards not yet marked (all of them, or
   * only `cardIds`) and marks every card whose file is gone or no longer has its stored hash. Catches
   * changes no Edit or Write event reported (Bash, a formatter, the student's own editor; US-23).
   */
  async recheckCodeChanged(cardIds?: readonly string[]): Promise<CardPatch[]> {
    const patches: CardPatch[] = [];
    const wanted = cardIds === undefined ? [...this.cards.keys()] : cardIds;
    for (const cardId of wanted) {
      const card = this.cards.get(cardId);
      if (card === undefined || card.codeChanged || card.snapshot === undefined || !this.isHere(cardId)) continue;
      if (!(await this.hasCodeChanged(card))) continue;
      this.cards.set(cardId, { ...card, codeChanged: true });
      patches.push({ cardId, codeChanged: true });
    }
    return patches;
  }

  get(cardId: string): CardRecord | undefined {
    return this.cards.get(cardId);
  }

  private async validate(proposal: ProposedComponent): Promise<Validated> {
    const def = this.deps.registry.get(proposal.type);
    if (def === undefined) return { ok: false, errors: [{ path: "type", message: this.config.agentText.unknownComponentType }] };
    const fields = this.deps.registry.validateFields(proposal.type, proposal.fields);
    if (!fields.ok) return { ok: false, errors: fields.error.map((e) => ({ path: e.path === "" ? "fields" : `fields.${e.path}`, message: e.message })) };

    // The field schemas of types that refer to code require a codeRef, so a valid component of such
    // a type always has one here. Snapshot it only for those types (Q14 A).
    const codeRef = def.refersToCode ? proposalFrom(proposal).codeRef : undefined;
    if (codeRef === undefined) return { ok: true, proposal };
    const snapshot = await this.deps.repo.readRange(codeRef);
    if (!snapshot.ok) return { ok: false, errors: [{ path: "fields.codeRef", message: codeRefProblem(snapshot.error.reason, this.config) }] };
    return { ok: true, proposal, snapshot: snapshot.value };
  }

  private async checkAnswerKey(proposal: ProposedComponent, snapshot: CodeSnapshot | undefined, ctx: ProposeContext): Promise<Result<VerificationReceipt | undefined, DropReason>> {
    const def = this.deps.registry.get(proposal.type);
    const answerKey = def?.answerKey?.(proposal.fields);
    if (answerKey === undefined) return ok(undefined);

    const offered = proposal.verificationReceiptId === undefined ? undefined : this.deps.builder.getReceipt(proposal.verificationReceiptId);
    // A receipt from before this trigger was about older code (receipt ids are easy to guess and
    // last the session), so it covers nothing: the card is checked again (U3 verification).
    if (offered !== undefined && !isBefore(offered.at, ctx.triggerAt)) {
      if (receiptCovers(offered, answerKey)) return ok(offered);
      // The agent's own check of this exact key said no: no second call.
      if (offered.verdict === "disagrees" && offered.answerKeyHash === hashAnswerKey(answerKey)) return err("builder-disagrees");
    }
    const flagged = proposal.needsBuilderVerification;
    if (!flagged && !this.config.agent.alwaysBuilderCheckedTypes.includes(proposal.type)) return ok(undefined);
    // Nobody asked for this check, so when it can't be made the card goes on as an unchecked one (PIP-5).
    const notChecked = (reason: DropReason): Result<undefined, DropReason> => (flagged ? err(reason) : ok(undefined));

    const remaining = this.config.latency.builderCheckedCardReadyMs - this.elapsedSince(ctx.triggerAt);
    if (remaining <= 0) return err("latency-limit");
    ctx.onBuilderCheck?.();
    const limit = timeoutSignal(this.deps.clock, remaining, ctx.signal);
    try {
      const checked = await this.deps.builder.checkAnswerKey(
        { question: answerKey.question, key: answerKey.key, filePaths: snapshot === undefined ? [] : [snapshot.filePath] },
        limit.signal,
      );
      if (!checked.ok && checked.error === "conflicting") return err(BRIDGE_DROP.conflicting);
      if (!checked.ok) return notChecked(BRIDGE_DROP[checked.error] ?? "builder-failed");
      return checked.value.verdict === "agrees" ? ok(checked.value) : err("builder-disagrees");
    } catch {
      return notChecked("builder-failed");
    } finally {
      limit.cancel();
    }
  }

  private elapsedSince(triggerAt: Iso): number {
    const start = Date.parse(triggerAt);
    return Number.isFinite(start) ? Math.max(0, this.deps.clock.now() - start) : 0;
  }

  private drop(reason: DropReason, proposal: ProposedComponent): Result<never, DropReason> {
    // Only a registered type is logged: the model could have written anything there (PIP-4).
    const componentType = this.deps.registry.get(proposal.type) === undefined ? "unknown" : proposal.type;
    this.deps.log.logEvent("card-dropped", { reason, componentType });
    return err(reason);
  }
}

/** `at` is earlier than `than`; an unreadable time counts as earlier, so it is never trusted. */
function isBefore(at: Iso, than: Iso): boolean {
  const a = Date.parse(at);
  const b = Date.parse(than);
  return !Number.isFinite(a) || (Number.isFinite(b) && a < b);
}

function normalizeRelative(path: string): string {
  return path.replace(/^(\.\/)+/, "").replace(/\/+/g, "/");
}
