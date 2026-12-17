import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cardView, snapshotOf } from "../../../test/support/card-view";
import { CONFIG } from "../../shared/config";
import type { CardState } from "../../shared/schemas";
import { PredictionCard } from "./Card";
import type { PredictionFields } from "./schema";

const numbers: PredictionFields = {
  phase: "before",
  situation: 'Ana and Sam join #general, and Sam has two tabs open. Ana sends "hi". How many sockets receive it?',
  options: ["1", "2", "3", "4"],
  codeRef: { filePath: "server/rooms.js", startLine: 4, endLine: 19 },
};
const sentences: PredictionFields = { ...numbers, options: ["Only Ana's tab", "Every socket in the room", "Only Sam's newest tab"] };
const freeText: PredictionFields = { ...numbers, phase: "after", options: undefined };

function show(fields: PredictionFields, state: Partial<CardState> = {}, withResultField = true) {
  const respond = vi.fn();
  const act = vi.fn();
  const addActualResult = vi.fn();
  const card = cardView("prediction", fields, { snapshot: snapshotOf("server/rooms.js", 4, 19, "room.forEach(send)"), isExercise: true, state });
  const utils = render(<PredictionCard card={card} respond={respond} act={act} addActualResult={withResultField ? addActualResult : undefined} />);
  return { respond, act, addActualResult, ...utils };
}

describe("prediction card, making the prediction (US-21, US-29)", () => {
  it("labels the phase", () => {
    show(numbers);
    expect(screen.getByText("Prediction · before")).toBeTruthy();
  });

  it("draws short options as number tiles, and locks in the picked one", () => {
    const { respond } = show(numbers);
    const lock = screen.getByRole("button", { name: /^Lock in/ });
    expect(lock.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    expect(screen.getByRole("button", { name: "3" }).className).toContain("sel");
    const lockThree = screen.getByRole("button", { name: "Lock in 3" });
    fireEvent.click(lockThree);
    fireEvent.click(lockThree);
    expect(respond.mock.calls).toEqual([[{ choice: 2 }]]);
  });

  it("draws longer options as A-D rows", () => {
    const { respond } = show(sentences);
    fireEvent.click(screen.getByRole("button", { name: /Every socket in the room/ }));
    fireEvent.click(screen.getByRole("button", { name: "Lock in B" }));
    expect(respond).toHaveBeenCalledWith({ choice: 1 });
  });

  it("takes a short written prediction when there are no options", () => {
    const { respond } = show(freeText);
    expect(screen.getByText("Prediction · after")).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Your prediction" }), { target: { value: "Three sockets" } });
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    expect(respond).toHaveBeenCalledWith({ text: "Three sockets" });
  });

  it("offers Not now, which skips", () => {
    const { act } = show(numbers);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(act).toHaveBeenCalledWith("skip");
  });
});

describe("prediction card, adding the actual result (US-21, US-29)", () => {
  it("shows the locked-in prediction and takes the actual result from the student", () => {
    const { addActualResult } = show(numbers, { phase: "answered", response: { choice: 2 } });
    expect(screen.getByRole("button", { name: "3" }).className).toContain("sel");
    expect(screen.getByRole("button", { name: "3" }).hasAttribute("disabled")).toBe(true);
    const add = screen.getByRole("button", { name: "Add the result" });
    expect(add.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "What actually happened?" }), { target: { value: "3" } });
    fireEvent.click(add);
    fireEvent.click(add);
    expect(addActualResult.mock.calls).toEqual([[{ text: "3" }]]);
  });

  it("has no result field when the window can't take one", () => {
    show(numbers, { phase: "answered", response: { choice: 2 } }, false);
    expect(screen.queryByRole("textbox", { name: "What actually happened?" })).toBeNull();
  });

  it("shows the prediction and the actual result side by side, with the judgement", () => {
    show(numbers, {
      phase: "answered",
      response: { choice: 2 },
      actualResult: { text: "3", source: "builder-test-run" },
      grade: { kind: "prediction", outcome: "right" },
      offeredActions: ["dispute"],
    });
    expect(screen.getByText("You predicted")).toBeTruthy();
    expect(screen.getByText("What happened")).toBeTruthy();
    expect(screen.getByText("From Claude’s test run")).toBeTruthy();
    expect(screen.getByText("Right").className).toContain("solid");
    expect(screen.queryByRole("textbox", { name: "What actually happened?" })).toBeNull();
  });

  it("shows a free-text prediction beside a result the student entered", () => {
    show(freeText, {
      phase: "answered",
      response: { text: "Two sockets" },
      actualResult: { text: "Three sockets", source: "student" },
      grade: { kind: "prediction", outcome: "wrong" },
    });
    expect(screen.getByText("Two sockets")).toBeTruthy();
    expect(screen.getByText("Three sockets")).toBeTruthy();
    expect(screen.getByText("You entered this")).toBeTruthy();
    expect(screen.getByText("Not this time")).toBeTruthy();
  });

  it("shows a skipped prediction as skipped", () => {
    show(freeText, { phase: "answered", grade: { kind: "skipped", reason: "student" } });
    expect(screen.getByText(/Skipped/)).toBeTruthy();
  });
});

describe("prediction card, verification of U4", () => {
  it("puts the locked-in prediction and the actual result in the two halves of the side-by-side (US-21)", () => {
    const { container } = show(sentences, {
      phase: "answered",
      response: { choice: 1 },
      actualResult: { text: "Every socket in the room, including Ana's", source: "student" },
      grade: { kind: "prediction", outcome: "right" },
    });
    const halves = container.querySelectorAll(".two > div");
    expect(halves).toHaveLength(2);
    expect(halves[0]!.textContent).toContain("Every socket in the room");
    expect(halves[1]!.textContent).toContain("Every socket in the room, including Ana's");
  });

  it("sends no prediction after Not now", () => {
    const { respond, act } = show(numbers);
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    const lock = screen.queryByRole("button", { name: /^Lock in/ });
    if (lock !== null) fireEvent.click(lock);
    expect(act.mock.calls).toEqual([["skip"]]);
    expect(respond).not.toHaveBeenCalled();
  });

  it("bounds the actual result the student can type", () => {
    show(numbers, { phase: "answered", response: { choice: 2 } });
    const field = screen.getByRole("textbox", { name: "What actually happened?" });
    expect(field.getAttribute("maxLength") ?? field.getAttribute("maxlength")).toBe(String(CONFIG.cards.actualResultMaxChars));
  });

  it("gives each open card its own result box, so a label always reaches its own (CRD-5)", () => {
    show(numbers, { phase: "answered", response: { choice: 2 } });
    show(sentences, { phase: "answered", response: { choice: 1 } });
    const boxes = screen.getAllByLabelText("What actually happened?");
    expect(new Set(boxes.map((box) => box.id)).size).toBe(2);
  });
});

describe("prediction card, a result being typed (CRD-6)", () => {
  it("keeps what the student typed while a test run is judged and turns out not to be the result", () => {
    const addActualResult = vi.fn();
    const cardWith = (state: Partial<CardState>) => cardView("prediction", sentences, { isExercise: true, state: { response: { choice: 1 }, ...state } });
    const draw = (state: Partial<CardState>) => <PredictionCard card={cardWith(state)} respond={vi.fn()} act={vi.fn()} addActualResult={addActualResult} />;
    const { rerender } = render(draw({ phase: "answered" }));
    const box = () => screen.getByLabelText("What actually happened?") as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: "It printed 3, beca" } });
    rerender(draw({ phase: "grading", actualResult: { text: "npm run lint", source: "builder-test-run" } }));
    expect(screen.queryByLabelText("What actually happened?")).toBeNull();
    rerender(draw({ phase: "answered" }));
    expect(box().value).toBe("It printed 3, beca");
    fireEvent.click(screen.getByRole("button", { name: "Add the result" }));
    expect(addActualResult).toHaveBeenCalledWith({ text: "It printed 3, beca" });
  });
});
