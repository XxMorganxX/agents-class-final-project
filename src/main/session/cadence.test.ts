import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../../shared/config";
import { afterCardShown, afterPromptSent, afterTurnEnded, INITIAL_TURN, isSignificantFile, mayShow, toAgentTurn, type TurnState } from "./cadence";

const exercise = { isExercise: true };
const display = { isExercise: false };
const liveBefore = { isExercise: true, liveDiagnostic: true };
const flag = (on: boolean) => ({ ...CONFIG, cadence: { ...CONFIG.cadence, allowLiveBeforePrediction: on } });
const ended = (exercisesShown = 0): TurnState => ({ turnEnded: true, exercisesShown, liveExplanationsShown: 0 });
const live = (liveExplanationsShown = 0): TurnState => ({ turnEnded: false, exercisesShown: 0, liveExplanationsShown });

describe("mayShow, a live before prediction (team decision D-88, J1 step 3)", () => {
  it("lets a before prediction show while Claude works, counted as a live card, not an exercise", () => {
    expect(mayShow(liveBefore, live(0), flag(true))).toEqual({ allowed: true });
    expect(mayShow(liveBefore, live(CONFIG.cadence.liveExplanationsPerTurn), flag(true))).toEqual({ allowed: false, reason: "turn-limit" });
    const shown = afterCardShown(live(0), liveBefore, flag(true));
    expect(shown).toEqual({ turnEnded: false, exercisesShown: 0, liveExplanationsShown: 1 });
  });

  it("keeps it until Stop when the switch is off", () => {
    expect(mayShow(liveBefore, live(0), flag(false))).toEqual({ allowed: false, reason: "exercise-before-stop" });
  });

  it("tells the agent a live before prediction is allowed only while live cards are left", () => {
    expect(toAgentTurn(live(0), flag(true))).toEqual({ exercisesAllowed: false, exercisesLeft: 0, liveBeforePrediction: true });
    expect(toAgentTurn(live(CONFIG.cadence.liveExplanationsPerTurn), flag(true))).toEqual({ exercisesAllowed: false, exercisesLeft: 0 });
    expect(toAgentTurn(live(0), flag(false))).toEqual({ exercisesAllowed: false, exercisesLeft: 0 });
  });
});

describe("mayShow (FD rule 5, US-16)", () => {
  it("refuses an exercise before Claude's turn ends", () => {
    expect(mayShow(exercise, live())).toEqual({ allowed: false, reason: "exercise-before-stop" });
  });

  it("allows exercises after Stop, up to the per-turn limit from config", () => {
    expect(mayShow(exercise, ended(0))).toEqual({ allowed: true });
    expect(mayShow(exercise, ended(CONFIG.cadence.exercisesPerTurn - 1))).toEqual({ allowed: true });
    expect(mayShow(exercise, ended(CONFIG.cadence.exercisesPerTurn))).toEqual({ allowed: false, reason: "turn-limit" });
  });

  it("allows explanations live, up to the live limit, and any number after Stop", () => {
    expect(mayShow(display, live(0))).toEqual({ allowed: true });
    expect(mayShow(display, live(CONFIG.cadence.liveExplanationsPerTurn))).toEqual({ allowed: false, reason: "turn-limit" });
    expect(mayShow(display, { ...ended(), liveExplanationsShown: CONFIG.cadence.liveExplanationsPerTurn + 5 })).toEqual({ allowed: true });
  });

  it("follows the configured limit", () => {
    const config = { ...CONFIG, cadence: { ...CONFIG.cadence, exercisesPerTurn: 1 } };
    expect(mayShow(exercise, ended(1), config)).toEqual({ allowed: false, reason: "turn-limit" });
  });

  it("property: an exercise is allowed exactly when the turn ended and the limit isn't used", () => {
    const arbTurn = fc.record({ turnEnded: fc.boolean(), exercisesShown: fc.nat({ max: 6 }), liveExplanationsShown: fc.nat({ max: 6 }) });
    fc.assert(
      fc.property(arbTurn, (turn) => {
        expect(mayShow(exercise, turn).allowed).toBe(turn.turnEnded && turn.exercisesShown < CONFIG.cadence.exercisesPerTurn);
        expect(mayShow(display, turn).allowed).toBe(turn.turnEnded || turn.liveExplanationsShown < CONFIG.cadence.liveExplanationsPerTurn);
      }),
    );
  });
});

describe("turn state", () => {
  it("starts with no ended turn, ends on Stop, and resets every counter on the next prompt", () => {
    expect(INITIAL_TURN).toEqual({ turnEnded: false, exercisesShown: 0, liveExplanationsShown: 0 });
    const afterStop = afterTurnEnded(INITIAL_TURN);
    expect(afterStop.turnEnded).toBe(true);
    const busy = afterCardShown(afterCardShown(afterStop, exercise), exercise);
    expect(busy.exercisesShown).toBe(2);
    expect(afterPromptSent(busy)).toEqual(INITIAL_TURN);
  });

  it("counts a display card as live only while the turn is running", () => {
    expect(afterCardShown(INITIAL_TURN, display).liveExplanationsShown).toBe(1);
    expect(afterCardShown(ended(), display).liveExplanationsShown).toBe(0);
  });

  it("maps to the agent's turn state", () => {
    expect(toAgentTurn(live(), flag(false))).toEqual({ exercisesAllowed: false, exercisesLeft: 0 });
    expect(toAgentTurn(ended(1))).toEqual({ exercisesAllowed: true, exercisesLeft: CONFIG.cadence.exercisesPerTurn - 1 });
    expect(toAgentTurn(ended(CONFIG.cadence.exercisesPerTurn))).toEqual({ exercisesAllowed: false, exercisesLeft: 0 });
  });
});

describe("isSignificantFile (FD rule 5)", () => {
  it("accepts source files by extension", () => {
    for (const path of ["src/hub.js", "server.ts", "ui/App.tsx", "lib/a.mjs", "lib/b.cjs", "c.jsx"]) expect(isSignificantFile(path)).toBe(true);
  });

  it("refuses other extensions, ignored folders, lockfiles and tests", () => {
    for (const path of [
      "README.md",
      "package.json",
      "node_modules/ws/index.js",
      "dist/bundle.js",
      "a/build/out.js",
      ".git/hooks/x.js",
      "package-lock.json",
      "src/hub.test.js",
      "src/hub.spec.ts",
      "Makefile",
    ]) {
      expect(isSignificantFile(path), path).toBe(false);
    }
  });
});
