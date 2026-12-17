import { act as flush, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cardView, snapshotOf } from "../../../test/support/card-view";
import { CONFIG } from "../../shared/config";
import type { CardState } from "../../shared/schemas";
import { QuickTimeCard } from "./Card";
import type { QuickTimeFields } from "./schema";

const fields: QuickTimeFields = {
  question: "One socket in the room just closed. What happens when `broadcast()` calls `ws.send()` on it?",
  options: ["send() throws, the loop stops.", "Message waits for a reconnect.", "Socket is skipped quietly.", "Everyone gets it twice."],
  correctIndex: 2,
  explanation: "broadcast() checks readyState first.",
  needsBuilderVerification: false,
  codeRef: { filePath: "server/hub.js", startLine: 30, endLine: 38 },
};
const seconds = CONFIG.cadence.quickTimeCountdownSeconds;

function show(state: Partial<CardState> = {}) {
  const respond = vi.fn();
  const act = vi.fn();
  const card = cardView("quick-time", fields, { snapshot: snapshotOf("server/hub.js", 30, 38, "for (const ws of room) ws.send(m);"), isExercise: true, state });
  const utils = render(<QuickTimeCard card={card} respond={respond} act={act} />);
  return { respond, act, ...utils };
}
const tick = (ms: number) => flush(() => vi.advanceTimersByTime(ms));
const option = (letter: string) => screen.getAllByRole("button").find((b) => b.querySelector("b")?.textContent === letter)!;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("quick-time card (US-20)", () => {
  it("counts down from the configured length", () => {
    show();
    expect(screen.getByRole("timer").textContent).toBe(String(seconds));
    expect(screen.getByRole("timer").getAttribute("aria-label")).toBe(`${seconds} seconds left`);
    tick(3_000);
    expect(screen.getByRole("timer").textContent).toBe(String(seconds - 3));
    expect(screen.getByText("Quick-time").className).toContain("hot");
  });

  it("sends the option picked before the countdown ends, and then stops the clock", () => {
    const { respond } = show();
    tick(2_000);
    fireEvent.click(option("C"));
    tick(seconds * 1_000);
    expect(respond.mock.calls).toEqual([[{ choice: 2 }]]);
  });

  it("sends a timeout exactly once when the countdown ends with no answer", () => {
    const { respond } = show();
    tick(seconds * 1_000 - 1);
    expect(respond).not.toHaveBeenCalled();
    tick(1);
    tick(5_000);
    expect(respond.mock.calls).toEqual([[{ timedOut: true }]]);
    expect(option("A").hasAttribute("disabled")).toBe(true);
  });

  it("offers Skip, which skips", () => {
    const { act } = show();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(act).toHaveBeenCalledWith("skip");
  });

  it("sends nothing after it leaves the screen", () => {
    const { respond, unmount } = show();
    unmount();
    tick(seconds * 1_000);
    expect(respond).not.toHaveBeenCalled();
  });

  it("runs no clock on a card that is already answered", () => {
    const { respond } = show({ phase: "answered", grade: { kind: "skipped", reason: "timeout" } });
    expect(screen.queryByRole("timer")?.textContent ?? "0").toBe("0");
    tick(seconds * 1_000);
    expect(respond).not.toHaveBeenCalled();
  });

  it("says a timeout counts as skipped, not wrong", () => {
    show({ phase: "answered", grade: { kind: "skipped", reason: "timeout" } });
    expect(screen.getByText(/Time’s up\. That counts as skipped, not wrong\./)).toBeTruthy();
  });

  it("grades like multiple choice once answered", () => {
    show({
      phase: "answered",
      response: { choice: 0 },
      grade: { kind: "right-wrong", correct: false, correctAnswer: fields.options[2]!, explanation: fields.explanation },
      offeredActions: ["show-answer", "drill-down", "dispute"],
    });
    expect(option("A").className).toContain("wrong");
    expect(screen.getByRole("button", { name: "Drill down" })).toBeTruthy();
  });
});

describe("quick-time card, skipped (verification of U4)", () => {
  it("stops the clock and sends no timeout after Skip (FR-3.5: one skip, not two records)", () => {
    const { respond, act } = show();
    tick(2_000);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    tick(seconds * 1_000);
    expect(act.mock.calls).toEqual([["skip"]]);
    expect(respond).not.toHaveBeenCalled();
    expect(screen.getByRole("timer").textContent).toBe(String(seconds - 2));
  });

  it("sends no answer after Skip", () => {
    const { respond } = show();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    fireEvent.click(option("C"));
    expect(respond).not.toHaveBeenCalled();
  });
});

describe("quick-time card in a hidden window (CRD-7)", () => {
  const visibility = vi.spyOn(document, "visibilityState", "get");
  const setVisible = (visible: boolean) => {
    visibility.mockReturnValue(visible ? "visible" : "hidden");
    flush(() => void document.dispatchEvent(new Event("visibilitychange")));
  };
  afterEach(() => void visibility.mockReturnValue("visible"));

  it("doesn't start the clock until the window is seen", () => {
    visibility.mockReturnValue("hidden");
    const { respond } = show();
    tick((seconds + 5) * 1_000);
    expect(respond).not.toHaveBeenCalled();
    expect(screen.getByRole("timer").textContent).toBe(String(seconds));
    setVisible(true);
    tick(seconds * 1_000);
    expect(respond.mock.calls).toEqual([[{ timedOut: true }]]);
  });

  it("stands still while hidden and goes on from where it was", () => {
    visibility.mockReturnValue("visible");
    const { respond } = show();
    tick(5_000);
    setVisible(false);
    tick(60_000);
    setVisible(true);
    tick(2_000);
    expect(screen.getByRole("timer").textContent).toBe(String(seconds - 7));
    expect(respond).not.toHaveBeenCalled();
  });
});
