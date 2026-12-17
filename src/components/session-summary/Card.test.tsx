import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cardView } from "../../../test/support/card-view";
import { SessionSummaryCard } from "./Card";
import type { SessionSummary } from "./schema";

const summary: SessionSummary = {
  durationMs: 38 * 60_000,
  concepts: [
    { concept: "connection-registry", label: "solid", before: "wrong", after: "right" },
    { concept: "broadcast", label: "shaky", before: "no-result", after: "skipped" },
    { concept: "heartbeat", label: "not-yet-shown", before: "not-asked", after: "not-asked" },
  ],
  stillWeak: ["broadcast", "heartbeat"],
  disputes: [{ cardId: "card-7", concept: "broadcast", type: "multiple-choice" }],
  cardsAnswered: 9,
  modelName: "Haiku",
  metrics: {
    prediction: { beforeRight: 1, afterRight: 3, pairs: 3 },
    comprehension: { teachBacks: 4, gotItOrPartly: 3 },
    interruption: { medianOpenMs: 42_000, skipped: 2, cardsPerTurn: 1.5 },
    efficiency: { haikuUsd: 0.0612, builderCalls: 4, videos: 0, predictionGain: 0.667 },
  },
};

const zero: SessionSummary = {
  durationMs: 0,
  concepts: [],
  stillWeak: [],
  disputes: [],
  cardsAnswered: 0,
  modelName: "Haiku",
  metrics: {
    prediction: { beforeRight: 0, afterRight: 0, pairs: 0 },
    comprehension: { teachBacks: 0, gotItOrPartly: 0 },
    interruption: { medianOpenMs: 0, skipped: 0, cardsPerTurn: 0 },
    efficiency: { haikuUsd: 0, builderCalls: 0, videos: 0, predictionGain: 0 },
  },
};

function show(fields: SessionSummary) {
  const act = vi.fn();
  const utils = render(<SessionSummaryCard card={cardView("session-summary", fields)} respond={vi.fn()} act={act} />);
  return { act, ...utils };
}

describe("session-summary card (US-31)", () => {
  it("lists each concept covered with its label and before-and-after results", () => {
    show(summary);
    expect(screen.getByText("Session summary")).toBeTruthy();
    expect(screen.getByText("38 min")).toBeTruthy();
    expect(screen.getByText("Connection registry")).toBeTruthy();
    expect(screen.getByText("Solid").className).toContain("solid");
    expect(screen.getByText("Shaky").className).toContain("partly");
    expect(screen.getByText("Not yet shown").className).toContain("none");
    expect(screen.getByText("Before: wrong · after: right")).toBeTruthy();
    expect(screen.getByText("Before: no result · after: skipped")).toBeTruthy();
  });

  it("names the concepts still weak and the disputed grades (US-26)", () => {
    show(summary);
    expect(screen.getByText(/Still weak: Broadcast, Heartbeat \(ping and pong\)/)).toBeTruthy();
    expect(screen.getByText(/Disputed: 1 grade \(Broadcast\)/)).toBeTruthy();
  });

  it("reports the four metrics", () => {
    show(summary);
    expect(screen.getByText("1 of 3")).toBeTruthy();
    expect(screen.getByText("predictions right before")).toBeTruthy();
    expect(screen.getByText("3 of 3")).toBeTruthy();
    expect(screen.getByText(/3 of 4 teach-backs got it or partly/)).toBeTruthy();
    expect(screen.getByText(/9 cards answered, 2 skipped\. Skips don’t count against you\./)).toBeTruthy();
    expect(screen.getByText(/Cards stayed open 42 s \(median\), 1\.5 cards per Claude turn/)).toBeTruthy();
    expect(screen.getByText(/Haiku \$0\.06, 4 Builder calls, 0 videos, prediction gain \+67 points/)).toBeTruthy();
  });

  it("names the model that ran, so it is right on OpenAI too (SUM-2)", () => {
    show({ ...summary, modelName: "Model" });
    expect(screen.getByText(/^Model \$0\.06, 4 Builder calls/)).toBeTruthy();
    expect(screen.queryByText(/Haiku/)).toBeNull();
  });

  it("says so when no concepts were taught, with every metric at zero and nothing broken", () => {
    const { container } = show(zero);
    expect(screen.getByText("No concepts were taught this session.")).toBeTruthy();
    expect(screen.getAllByText("0 of 0")).toHaveLength(2);
    expect(container.textContent).not.toMatch(/NaN|Infinity|undefined/);
    expect(screen.getByText(/Haiku \$0\.00, 0 Builder calls, 0 videos, prediction gain 0 points/)).toBeTruthy();
  });

  it("closes with Done", () => {
    const { act } = show(summary);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(act).toHaveBeenCalledWith("close");
  });
});
