import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cardView, snapshotOf } from "../../../test/support/card-view";
import type { CardState, Grade } from "../../shared/schemas";
import { MultipleChoiceCard } from "./Card";
import type { MultipleChoiceFields } from "./schema";

const fields: MultipleChoiceFields = {
  question: 'Sam opens the chat in two tabs. What does `clients.get("sam")` hold?',
  options: ["One socket. The second tab replaced the first.", "A Set with two sockets, one per tab.", "Two separate Map entries.", "Nothing until Sam sends a message."],
  correctIndex: 1,
  explanation: "`clients.get(id).add(ws)` adds each new socket to Sam's existing Set.",
  needsBuilderVerification: false,
  codeRef: { filePath: "server/hub.js", startLine: 12, endLine: 18 },
};
const snapshot = snapshotOf("server/hub.js", 12, 18, "clients.get(id).add(ws);");
const wrong: Grade = { kind: "right-wrong", correct: false, correctAnswer: fields.options[1]!, explanation: fields.explanation };
const right: Grade = { ...wrong, correct: true };

function show(state: Partial<CardState> = {}, f: MultipleChoiceFields = fields, codeChanged = false) {
  const respond = vi.fn();
  const act = vi.fn();
  const utils = render(<MultipleChoiceCard card={cardView("multiple-choice", f, { snapshot, codeChanged, isExercise: true, state })} respond={respond} act={act} />);
  return { respond, act, ...utils };
}

const option = (letter: string) => screen.getAllByRole("button").find((b) => b.querySelector("b")?.textContent === letter)!;

describe("multiple-choice card, before answering (US-18)", () => {
  it("shows the tag, the concept and file, the question and options A to D", () => {
    show();
    expect(screen.getByText("Multiple choice")).toBeTruthy();
    expect(screen.getByText("Connection registry")).toBeTruthy();
    expect(screen.getByText("server/hub.js")).toBeTruthy();
    expect(screen.getByRole("heading").textContent).toBe('Sam opens the chat in two tabs. What does clients.get("sam") hold?');
    expect(["A", "B", "C", "D"].map((l) => option(l).textContent)).toEqual([
      "AOne socket. The second tab replaced the first.",
      "BA Set with two sockets, one per tab.",
      "CTwo separate Map entries.",
      "DNothing until Sam sends a message.",
    ]);
  });

  it("sends the picked option, once, even when the student clicks twice quickly", () => {
    const { respond } = show();
    fireEvent.click(option("B"));
    fireEvent.click(option("C"));
    expect(respond).toHaveBeenCalledTimes(1);
    expect(respond).toHaveBeenCalledWith({ choice: 1 });
  });

  it("offers Not now, which skips", () => {
    const { act } = show();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(act).toHaveBeenCalledWith("skip");
  });

  it("shows the code it asks about on request, from the stored snippet", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "View the code, lines 12–18" }));
    expect(screen.getByText("clients.get(id).add(ws);")).toBeTruthy();
  });

  it("notes that the code has since changed, and keeps the question as asked (US-23)", () => {
    show({}, fields, true);
    expect(screen.getByRole("note").textContent).toMatch(/code has changed/);
    expect(screen.getByRole("heading").textContent).toContain("Sam opens the chat");
  });
});

describe("multiple-choice card, answered", () => {
  it("marks a right answer correct and says why", () => {
    const { act } = show({ phase: "answered", response: { choice: 1 }, grade: right, offeredActions: ["dispute"] });
    expect(option("B").className).toContain("right");
    expect(within(option("B")).getByText("Correct")).toBeTruthy();
    expect(screen.getByText(/adds each new socket/)).toBeTruthy();
    expect(option("A").hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next card" }));
    expect(act).toHaveBeenCalledWith("close");
  });

  it("marks a wrong pick as the student's answer without giving the right one away, and offers the recovery actions (US-25)", () => {
    const { act } = show({ phase: "answered", response: { choice: 0 }, grade: wrong, offeredActions: ["show-answer", "drill-down", "dispute"] });
    expect(option("A").className).toContain("wrong");
    expect(within(option("A")).getByText("Your answer")).toBeTruthy();
    expect(option("B").className).not.toContain("right");
    expect(screen.queryByText(/adds each new socket/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Drill down" }));
    fireEvent.click(screen.getByRole("button", { name: "Show me the answer" }));
    fireEvent.click(screen.getByRole("button", { name: "Dispute grade" }));
    fireEvent.click(screen.getByRole("button", { name: "Next card" }));
    expect(act.mock.calls.map(([a]) => a)).toEqual(["drill-down", "show-answer", "dispute", "close"]);
  });

  it("shows the right answer and why once revealed", () => {
    show({
      phase: "answered",
      response: { choice: 0 },
      grade: wrong,
      offeredActions: ["dispute"],
      revealed: { correctAnswer: fields.options[1]!, explanation: "Each tab adds its own socket to the Set." },
    });
    expect(option("B").className).toContain("right");
    expect(screen.getByText("Each tab adds its own socket to the Set.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show me the answer" })).toBeNull();
  });

  it("shows a disputed grade as disputed and doesn't offer Dispute again (US-26)", () => {
    show({ phase: "answered", response: { choice: 0 }, grade: wrong, offeredActions: ["dispute"], disputed: true });
    expect(screen.getByText("Grade disputed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Dispute grade" })).toBeNull();
  });

  it("says a skip doesn't count against the student", () => {
    show({ phase: "answered", grade: { kind: "skipped", reason: "student" } });
    expect(screen.getByText(/doesn’t count against you/)).toBeTruthy();
  });

  it("locks the options while the answer is being checked", () => {
    show({ phase: "grading", response: { choice: 2 } });
    expect(option("C").hasAttribute("disabled")).toBe(true);
    expect(option("C").className).toContain("picked");
    expect(screen.getByRole("status").textContent).toMatch(/Checking/);
  });
});

describe("architecture-compare question (US-18)", () => {
  const compare: MultipleChoiceFields = {
    ...fields,
    question: "Which approach would you have picked for tracking open sockets?",
    architectureCompare: { claudeBuilt: "A Map from user ID to a Set of sockets." },
  };

  it("doesn't show what Claude built before the student answers", () => {
    show({}, compare);
    expect(screen.queryByText("A Map from user ID to a Set of sockets.")).toBeNull();
  });

  it("shows the student's pick beside what Claude actually built", () => {
    show({ phase: "answered", response: { choice: 2 }, grade: wrong }, compare);
    expect(screen.getByText("Your pick")).toBeTruthy();
    expect(screen.getByText("Claude built")).toBeTruthy();
    expect(screen.getAllByText("Two separate Map entries.").length).toBeGreaterThan(1);
    expect(screen.getByText("A Map from user ID to a Set of sockets.")).toBeTruthy();
  });
});

describe("plain text only (US-10)", () => {
  it("shows a script in the question or an option as text", () => {
    const hostile = { ...fields, question: "<script>alert(1)</script>", options: ["<b>x</b>", "b", "c", "d"] };
    const { container } = show({}, hostile);
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<script>alert(1)</script>");
    expect(container.textContent).toContain("<b>x</b>");
  });
});

describe("multiple-choice card, skipped (verification of U4)", () => {
  it("sends no answer after Not now, even before main has marked the card skipped (FR-3.5, US-22)", () => {
    const { respond, act } = show();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    fireEvent.click(option("B"));
    expect(act.mock.calls).toEqual([["skip"]]);
    expect(respond).not.toHaveBeenCalled();
    expect(option("B").hasAttribute("disabled")).toBe(true);
  });

  it("doesn't skip after an answer was sent", () => {
    const { respond, act } = show();
    fireEvent.click(option("B"));
    expect(screen.queryByRole("button", { name: "Not now" })).toBeNull();
    expect(respond).toHaveBeenCalledTimes(1);
    expect(act).not.toHaveBeenCalled();
  });
});
