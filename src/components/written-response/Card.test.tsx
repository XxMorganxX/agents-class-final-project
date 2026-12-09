import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cardView, snapshotOf } from "../../../test/support/card-view";
import type { CardState } from "../../shared/schemas";
import { WrittenResponseCard } from "./Card";
import type { WrittenResponseFields } from "./schema";

const fields: WrittenResponseFields = {
  prompt: "When a tab closes, why remove the socket from the Set instead of deleting Sam from the Map?",
  checklist: ["Other tabs for the same user stay connected", "The Map entry goes only when the Set is empty"],
  codeRef: { filePath: "server/hub.js", startLine: 20, endLine: 28 },
};
const answer = "Because Sam might still have another tab open.";

function show(state: Partial<CardState> = {}) {
  const respond = vi.fn();
  const act = vi.fn();
  const card = cardView("written-response", fields, { snapshot: snapshotOf("server/hub.js", 20, 28, "set.delete(ws);"), isExercise: true, state });
  const utils = render(<WrittenResponseCard card={card} respond={respond} act={act} />);
  return { respond, act, ...utils };
}

describe("written-response card (US-19)", () => {
  it("asks the question under an 'Explain it back' tag", () => {
    show();
    expect(screen.getByText("Explain it back")).toBeTruthy();
    expect(screen.getByRole("heading").textContent).toBe(fields.prompt);
  });

  it("sends the typed answer once, and only when something is typed", () => {
    const { respond } = show();
    const submit = screen.getByRole("button", { name: "Check my answer" });
    expect(submit.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "Your answer" }), { target: { value: answer } });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(respond.mock.calls).toEqual([[{ text: answer }]]);
  });

  it("offers Not now, which skips", () => {
    const { act } = show();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(act).toHaveBeenCalledWith("skip");
  });

  it("shows the verdict with the points hit and missed, and keeps the answer on screen", () => {
    show({
      phase: "answered",
      response: { text: answer },
      grade: { kind: "checklist", verdict: "partly", hit: [fields.checklist[0]!], missed: [fields.checklist[1]!] },
      offeredActions: ["dispute"],
    });
    expect(screen.getByText("Partly · 1 of 2").className).toContain("partly");
    expect((screen.getByRole("textbox", { name: "Your answer" }) as HTMLTextAreaElement).value).toBe(answer);
    expect(screen.getByRole("textbox", { name: "Your answer" }).hasAttribute("readonly")).toBe(true);
    expect(screen.getByText(fields.checklist[0]!)).toBeTruthy();
    expect(screen.getByText(fields.checklist[1]!)).toBeTruthy();
    expect(screen.getByText("You got")).toBeTruthy();
    expect(screen.getByText("Still missing")).toBeTruthy();
  });

  it("shows 'got it' and 'not yet' verdicts", () => {
    const { unmount } = show({ phase: "answered", response: { text: answer }, grade: { kind: "checklist", verdict: "got-it", hit: fields.checklist, missed: [] } });
    expect(screen.getByText("Got it · 2 of 2").className).toContain("solid");
    unmount();
    show({ phase: "answered", response: { text: "?" }, grade: { kind: "checklist", verdict: "not-yet", hit: [], missed: fields.checklist } });
    expect(screen.getByText("Not yet · 0 of 2")).toBeTruthy();
  });

  it("makes Drill down the big button after 'not yet', with Show me the answer and Dispute below (US-25)", () => {
    const { act } = show({
      phase: "answered",
      response: { text: "?" },
      grade: { kind: "checklist", verdict: "not-yet", hit: [], missed: fields.checklist },
      offeredActions: ["show-answer", "drill-down", "dispute"],
    });
    const big = screen.getByRole("button", { name: "Drill down" });
    expect(big.className).toBe("big");
    fireEvent.click(screen.getByRole("button", { name: "Show me the answer" }));
    fireEvent.click(screen.getByRole("button", { name: "Dispute grade" }));
    expect(act.mock.calls.map(([a]) => a)).toEqual(["show-answer", "dispute"]);
  });

  it("keeps the answer and says grading will retry when grading failed (US-19, US-28)", () => {
    show({ phase: "grading", response: { text: answer }, notice: "grading-will-retry" });
    expect(screen.getByRole("status").textContent).toMatch(/Your answer is saved, and grading will retry/);
    expect((screen.getByRole("textbox", { name: "Your answer" }) as HTMLTextAreaElement).value).toBe(answer);
    expect(screen.queryByRole("button", { name: "Check my answer" })).toBeNull();
  });

  it("shows checklist points from the model as text (US-10)", () => {
    const { container } = show({
      phase: "answered",
      response: { text: "<script>x()</script>" },
      grade: { kind: "checklist", verdict: "not-yet", hit: [], missed: ["<img src=x onerror=y>"] },
    });
    expect(container.querySelector("script, img")).toBeNull();
    expect(container.textContent).toContain("<img src=x onerror=y>");
  });
});

describe("written-response card, recovery and skip (verification of U4)", () => {
  it("shows the answer and why once Show me the answer reveals it (US-25)", () => {
    show({
      phase: "answered",
      response: { text: answer },
      grade: { kind: "checklist", verdict: "not-yet", hit: [], missed: fields.checklist },
      offeredActions: ["dispute"],
      revealed: { correctAnswer: "Each tab has its own socket in Sam's Set.", explanation: "Deleting Sam would cut off the other tabs." },
    });
    expect(screen.getByText("Each tab has its own socket in Sam's Set.")).toBeTruthy();
    expect(screen.getByText("Deleting Sam would cut off the other tabs.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show me the answer" })).toBeNull();
  });

  it("sends no answer after Not now", () => {
    const { respond, act } = show();
    fireEvent.change(screen.getByRole("textbox", { name: "Your answer" }), { target: { value: answer } });
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    const submit = screen.queryByRole("button", { name: "Check my answer" });
    if (submit !== null) fireEvent.click(submit);
    expect(act.mock.calls).toEqual([["skip"]]);
    expect(respond).not.toHaveBeenCalled();
  });
});
