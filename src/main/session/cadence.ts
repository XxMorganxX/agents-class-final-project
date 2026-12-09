/**
 * Cadence (FR-3.3, US-16; FD rule 5), pure. C9 keeps a TurnState per Claude turn and asks `mayShow`
 * before a Builder-activity card reaches the feed.
 *
 * - Exercises only after Claude's turn ends (`Stop`), at most `cadence.exercisesPerTurn` per turn.
 * - Display-only cards (explanations, diagrams, charts) may show live while Claude works, at most
 *   `cadence.liveExplanationsPerTurn` per turn; after `Stop` they are not limited.
 * - Team decision D-88 (J1 step 3, US-14 vs FR-5.1): with `cadence.allowLiveBeforePrediction`, a
 *   "before" prediction on a new concept may show while Claude works. It is diagnostic and about code
 *   already written, so it counts toward the live limit, not the exercise limit.
 * - Every counter resets on the next `UserPromptSubmit` (the next turn starts).
 * - Cards from student-response and End-session runs don't go through `mayShow` and don't count:
 *   the student asked for them.
 *
 * A live run starts only for a **significant file** (FR-3.3 "while Claude edits significant files"):
 * a source extension from config, not under an ignored folder, not a lockfile or a test file.
 */
import { CONFIG, type PiConfig } from "../../shared/config";
import type { AgentTurnState } from "../tutor/tutor-agent";

export interface TurnState {
  /** Claude's turn has ended (`Stop`) and no new prompt has started the next one. */
  readonly turnEnded: boolean;
  readonly exercisesShown: number;
  /** Display-only cards shown while the turn was still running. */
  readonly liveExplanationsShown: number;
}

export type MayShow = { readonly allowed: true } | { readonly allowed: false; readonly reason: "exercise-before-stop" | "turn-limit" };

export const INITIAL_TURN: TurnState = Object.freeze({ turnEnded: false, exercisesShown: 0, liveExplanationsShown: 0 });

const ALLOWED: MayShow = Object.freeze({ allowed: true });

/** What cadence needs to know of a card. `liveDiagnostic`: a "before" prediction (D-88). */
export interface CadenceCard {
  readonly isExercise: boolean;
  readonly liveDiagnostic?: boolean;
}

/** A card shown while the turn runs that counts as a live card (display-only, or a live before prediction). */
function countsAsLive(card: CadenceCard, turn: TurnState, config: Readonly<PiConfig>): boolean {
  return !turn.turnEnded && (!card.isExercise || (card.liveDiagnostic === true && config.cadence.allowLiveBeforePrediction));
}

export function mayShow(type: CadenceCard, turn: TurnState, config: Readonly<PiConfig> = CONFIG): MayShow {
  if (countsAsLive(type, turn, config)) {
    return turn.liveExplanationsShown < config.cadence.liveExplanationsPerTurn ? ALLOWED : { allowed: false, reason: "turn-limit" };
  }
  if (type.isExercise) {
    if (!turn.turnEnded) return { allowed: false, reason: "exercise-before-stop" };
    return turn.exercisesShown < config.cadence.exercisesPerTurn ? ALLOWED : { allowed: false, reason: "turn-limit" };
  }
  if (turn.turnEnded) return ALLOWED;
  return turn.liveExplanationsShown < config.cadence.liveExplanationsPerTurn ? ALLOWED : { allowed: false, reason: "turn-limit" };
}

export function afterTurnEnded(turn: TurnState): TurnState {
  return { ...turn, turnEnded: true };
}

export function afterPromptSent(_turn: TurnState): TurnState {
  return INITIAL_TURN;
}

/** Counts a Builder-activity card that was shown. */
export function afterCardShown(turn: TurnState, type: CadenceCard, config: Readonly<PiConfig> = CONFIG): TurnState {
  if (countsAsLive(type, turn, config)) return { ...turn, liveExplanationsShown: turn.liveExplanationsShown + 1 };
  if (type.isExercise) return { ...turn, exercisesShown: turn.exercisesShown + 1 };
  return turn.turnEnded ? turn : { ...turn, liveExplanationsShown: turn.liveExplanationsShown + 1 };
}

/** What the agent is told about the turn (D-44). */
export function toAgentTurn(turn: TurnState, config: Readonly<PiConfig> = CONFIG): AgentTurnState {
  const left = turn.turnEnded ? Math.max(0, config.cadence.exercisesPerTurn - turn.exercisesShown) : 0;
  const liveBefore = !turn.turnEnded && config.cadence.allowLiveBeforePrediction && turn.liveExplanationsShown < config.cadence.liveExplanationsPerTurn;
  return liveBefore ? { exercisesAllowed: false, exercisesLeft: 0, liveBeforePrediction: true } : { exercisesAllowed: left > 0, exercisesLeft: left };
}

/** Student-response and End-session runs may always show an exercise (D-44). */
export function unlimitedAgentTurn(config: Readonly<PiConfig> = CONFIG): AgentTurnState {
  return { exercisesAllowed: true, exercisesLeft: config.cadence.exercisesPerTurn };
}

/** A glob-free match of the config's ignored file names: `*.test.*` means a `.test.` part in the name. */
function nameIgnored(name: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => {
    if (!pattern.includes("*")) return name === pattern;
    const inner = pattern.replace(/^\*/, "").replace(/\*$/, "");
    return inner !== "" && name.includes(inner);
  });
}

/** FD rule 5: a source file Claude edited that is worth a live explanation. `path` is repo-relative. */
export function isSignificantFile(path: string, config: Readonly<PiConfig> = CONFIG): boolean {
  const normalized = path.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
  const name = normalized.slice(normalized.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return false;
  if (!config.cadence.significantExtensions.includes(name.slice(dot).toLowerCase())) return false;
  const folders = `/${normalized.slice(0, normalized.length - name.length)}`;
  if (config.cadence.ignoredDirectories.some((dir) => folders.includes(`/${dir.replace(/^\/+/, "")}`))) return false;
  return !nameIgnored(name, config.cadence.ignoredFileNames);
}
