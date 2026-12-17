import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FakePiApi } from "../../test/fakes/fake-pi-api";
import { cardView, snapshotOf } from "../../test/support/card-view";
import { registerCoreCards } from "../components/core-cards";
import { CardRegistry } from "../components/registry/CardRegistry";
import { CONFIG } from "../shared/config";
import type { CardView, StepResult } from "../shared/schemas";
import { App } from "./App";

function registry(): CardRegistry {
  const cards = new CardRegistry();
  registerCoreCards(cards);
  return cards;
}

const explanation = (id: string, title: string, extra: Partial<CardView> = {}) =>
  cardView("explanation", { title, text: "Claude keyed `clients` by user id.", codeRef: { filePath: "src/hub.js", startLine: 1, endLine: 3 }, terms: [] }, {
    cardId: id,
    concept: "broadcast",
    snapshot: snapshotOf("src/hub.js", 1, 3, "const clients = new Map();"),
    ...extra,
  });

async function launch(api = new FakePiApi()) {
  const utils = render(<App api={api} registry={registry()} />);
  await waitFor(() => expect(api.called("setup.runAll").length).toBeGreaterThan(0));
  return { api, ...utils };
}

async function launchDeck(cards: CardView[] = [], api = new FakePiApi()) {
  api.snapshot = { ...api.snapshot, cards };
  const utils = await launch(api);
  await waitFor(() => expect(api.called("getSnapshot")).toHaveLength(1));
  return utils;
}

const failing = (step: StepResult["step"], missing: string, fixHint: string): StepResult => ({ step, status: "fail", missing, fixHint });

describe("SetupScreen (US-02, FR-8.2)", () => {
  it("opens on setup when a step fails: four steps in order, each with pass or fail", async () => {
    const api = new FakePiApi();
    api.setupResults[1] = failing("hooks", "Vibe Killer's Claude Code hooks", "Review the three hook entries, then install them.");
    await launch(api);
    const steps = await screen.findAllByRole("listitem");
    expect(steps.map((s) => s.getAttribute("data-step"))).toEqual(["repo", "hooks", "claude-code", "api-key"]);
    expect(steps.map((s) => s.getAttribute("data-status"))).toEqual(["pass", "fail", "pass", "pass"]);
    expect(within(steps[1]!).getByText("Missing: Vibe Killer's Claude Code hooks")).toBeTruthy();
    expect(within(steps[1]!).getByText("Review the three hook entries, then install them.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.called("getSnapshot")).toEqual([]);
  });

  it("shows the exact hook entries and installs nothing until the student confirms (US-04)", async () => {
    const api = new FakePiApi();
    api.setupResults[1] = failing("hooks", "Vibe Killer's Claude Code hooks", "Install them.");
    await launch(api);
    fireEvent.click(await screen.findByRole("button", { name: "Review hooks" }));
    const entries = await screen.findByLabelText("Hook entries Vibe Killer adds");
    for (const entry of api.previewEntries) expect(entries.textContent).toContain(entry.command);
    expect(entries.textContent).toContain("Edit|Write|MultiEdit");
    expect(api.called("hooks.install")).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Hook entries Vibe Killer adds")).toBeNull();
    expect(api.called("hooks.install")).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Review hooks" }));
    api.setupResults[1] = { step: "hooks", status: "pass" };
    fireEvent.click(await screen.findByRole("button", { name: "Install hooks" }));
    await waitFor(() => expect(api.called("hooks.install")).toHaveLength(1));
    await waitFor(() => expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("names what is missing and lets the student retry a failed Claude Code step (US-02)", async () => {
    const api = new FakePiApi();
    api.setupResults[2] = failing("claude-code", "a Claude Code login", "Run `claude` in a terminal and log in with /login, then retry.");
    await launch(api);
    const row = (await screen.findAllByRole("listitem"))[2]!;
    expect(within(row).getByText(/a Claude Code login/)).toBeTruthy();
    fireEvent.click(within(row).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(api.called("setup.runStep")).toEqual([["claude-code"]]));
  });

  it("shows an API key failure with its hint and never a key value (US-01, US-02)", async () => {
    const api = new FakePiApi();
    api.setupResults[3] = failing("api-key", "ANTHROPIC_API_KEY", "Copy .env.example to .env, put your Anthropic API key after ANTHROPIC_API_KEY=, then restart Vibe Killer.");
    const { container } = await launch(api);
    await screen.findByText(/Copy .env.example to .env/);
    expect(container.textContent).not.toMatch(/sk-ant/);
  });

  it("chooses the repo through main's folder dialog and shows the chosen path (US-03)", async () => {
    const api = new FakePiApi();
    api.setupResults[0] = failing("repo", "a project folder", "Choose the folder of the project you are building with Claude Code.");
    await launch(api);
    api.setupResults[0] = { step: "repo", status: "pass" };
    fireEvent.click(await screen.findByRole("button", { name: "Choose folder" }));
    await waitFor(() => expect(api.called("setup.chooseRepo")).toHaveLength(1));
    expect(await screen.findByText("/home/student/chat-app")).toBeTruthy();
  });

  it("doesn't check video requirements (US-02)", async () => {
    const api = new FakePiApi();
    api.setupResults[3] = failing("api-key", "x", "y");
    const { container } = await launch(api);
    await screen.findAllByRole("listitem");
    expect(container.textContent).not.toMatch(/video/i);
  });

  it("opens the feed when every step passes and the student continues (US-02)", async () => {
    const api = new FakePiApi();
    api.setupResults[1] = failing("hooks", "h", "i");
    await launch(api);
    api.setupResults[1] = { step: "hooks", status: "pass" };
    act(() => api.pushSetup([{ step: "hooks", status: "pass" }]));
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    await waitFor(() => expect(api.called("getSnapshot")).toHaveLength(1));
    expect(await screen.findByText(CONFIG.windowText.idleHeading)).toBeTruthy();
  });

  it("goes straight to the feed when setup already passes", async () => {
    await launchDeck();
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  });
});

describe("Focus deck (C20)", () => {
  it("shows one card at a time, the first one not yet closed, with progress segments and the footer", async () => {
    await launchDeck([explanation("a", "Done one", { state: { phase: "closed", disputed: false, offeredActions: [] } }), explanation("b", "Why a Map of Sets"), explanation("c", "Later one")]);
    expect(await screen.findByRole("heading", { name: "Why a Map of Sets" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Later one" })).toBeNull();
    const segments = screen.getByRole("img", { name: /Card 2 of 3/ });
    expect([...segments.querySelectorAll("i")].map((i) => i.className)).toEqual(["", "cur", "wait"]);
    expect(screen.getByRole("button", { name: "Earlier cards (1)" })).toBeTruthy();
    expect(screen.getByText("1 waiting · Haiku $0.06 of $0.25")).toBeTruthy();
  });

  it("names the model that is running in the footer (WIN-4)", async () => {
    const { api } = await launchDeck([explanation("a", "First")]);
    act(() => api.pushStatus({ modelName: "Model" }));
    expect(await screen.findByText("0 waiting · Model $0.06 of $0.25")).toBeTruthy();
  });

  it("moves to the next card as soon as the student closes one, before main confirms it", async () => {
    const { api } = await launchDeck([explanation("a", "First"), explanation("b", "Second")]);
    fireEvent.click(await screen.findByRole("button", { name: "Got it" }));
    expect(await screen.findByRole("heading", { name: "Second" })).toBeTruthy();
    expect(api.called("act")).toEqual([["a", "close"]]);
  });

  it("sends answers for the current card through window.pi", async () => {
    const mc = cardView(
      "multiple-choice",
      { question: "How many sends?", options: ["Once", "Twice"], correctIndex: 1, explanation: "e", needsBuilderVerification: false, codeRef: { filePath: "src/hub.js", startLine: 1, endLine: 2 } },
      { cardId: "q1", isExercise: true },
    );
    const { api } = await launchDeck([mc]);
    fireEvent.click(await screen.findByRole("button", { name: /Twice/ }));
    await waitFor(() => expect(api.called("respond")).toEqual([["q1", { choice: 1 }]]));
  });

  it("applies pushed cards and patches: a new card waits with an in-window badge, no OS notification (US-16)", async () => {
    const notification = vi.fn();
    vi.stubGlobal("Notification", notification);
    const { api } = await launchDeck([explanation("a", "First")]);
    await screen.findByRole("heading", { name: "First" });
    act(() => api.pushCard(explanation("b", "Second")));
    expect(await screen.findByText("1 waiting · Haiku $0.06 of $0.25")).toBeTruthy();
    expect(screen.getByText("New")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "First" })).toBeTruthy();
    act(() => api.pushPatch({ cardId: "a", codeChanged: true }));
    expect(await screen.findByRole("note")).toBeTruthy();
    expect(notification).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("shows the preparing indicator, the model notice, the cap notice and a log failure from the status (US-17, US-28, US-27, US-32)", async () => {
    const { api } = await launchDeck();
    act(() => api.pushStatus({ preparing: true }));
    expect(await screen.findAllByText(CONFIG.windowText.preparing)).not.toHaveLength(0);
    act(() => api.pushStatus({ modelUnavailable: true, capsReached: ["haikuUsd"], logWriteFailed: true }));
    expect(await screen.findByText(CONFIG.windowText.modelUnavailable)).toBeTruthy();
    expect(screen.getByText(CONFIG.windowText.haikuCapReached)).toBeTruthy();
    expect(screen.getByText(CONFIG.windowText.logWriteFailed)).toBeTruthy();
    act(() => api.pushStatus({}));
    await waitFor(() => expect(screen.queryByText(CONFIG.windowText.modelUnavailable)).toBeNull());
  });

  it("End session asks main once, then the link gives way to 'Session ended'", async () => {
    const { api } = await launchDeck([explanation("a", "First")]);
    fireEvent.click(await screen.findByRole("button", { name: "End session" }));
    expect(api.called("endSession")).toHaveLength(1);
    act(() => api.pushStatus({ sessionEnded: true }));
    expect(await screen.findByText("Session ended")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "End session" })).toBeNull();
  });

  const question = (id: string) =>
    cardView("multiple-choice", { question: "Who does broadcast skip?", options: ["Nobody", "The sender"], correctIndex: 1, explanation: "Line 7.", needsBuilderVerification: false, codeRef: { filePath: "src/hub.js", startLine: 1, endLine: 3 } }, { cardId: id, concept: "broadcast", isExercise: true });

  it.each([
    ["an answer", "refused", "respond", /The sender/],
    ["an answer", "failed", "respond", /The sender/],
    ["a skip", "refused", "act", "Not now"],
  ] as const)("%s that is %s never leaves the student stuck: the card says so and Next card moves on (WIN-6)", async (_what, how, method, button) => {
    const api = new FakePiApi();
    api[method] = async () => {
      if (how === "failed") throw new Error("no window");
      return { ok: false, error: "unknown-card" as const };
    };
    await launchDeck([question("q"), explanation("b", "The next one")], api);
    fireEvent.click(await screen.findByRole("button", { name: button }));
    expect(await screen.findByText(CONFIG.windowText.responseRefused)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next card" }));
    expect(await screen.findByRole("heading", { name: "The next one" })).toBeTruthy();
    expect(screen.queryByText(CONFIG.windowText.responseRefused)).toBeNull();
  });

  it("shows no refusal once main has updated the card, for example while grading waits to retry", async () => {
    const api = new FakePiApi();
    api.respond = async (cardId, response) => {
      api.pushPatch({ cardId, state: { phase: "grading", disputed: false, offeredActions: [], response, notice: "grading-will-retry" } });
      return { ok: false, error: "grading-pending" as const };
    };
    await launchDeck([question("q")], api);
    fireEvent.click(await screen.findByRole("button", { name: /The sender/ }));
    expect(await screen.findByText(/grading will retry/)).toBeTruthy();
    expect(screen.queryByText(CONFIG.windowText.responseRefused)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Next card" })).toHaveLength(1);
  });

  it("keeps earlier cards in a drawer, where each can be opened again", async () => {
    await launchDeck([explanation("a", "Why a Map of Sets", { state: { phase: "closed", disputed: false, offeredActions: [] } }), explanation("b", "Current")]);
    fireEvent.click(await screen.findByRole("button", { name: "Earlier cards (1)" }));
    const drawer = await screen.findByRole("dialog", { name: "Earlier cards" });
    fireEvent.click(within(drawer).getByRole("button", { name: /Explanation/ }));
    expect(within(drawer).getByRole("heading", { name: "Why a Map of Sets" })).toBeTruthy();
    fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("renders model HTML and script as plain text (US-10)", async () => {
    const { container } = await launchDeck([explanation("x", "<img src=x onerror=alert(1)><script>alert(1)</script>")]);
    expect(await screen.findByRole("heading", { name: "<img src=x onerror=alert(1)><script>alert(1)</script>" })).toBeTruthy();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img[src='x']")).toBeNull();
  });

  it("has no free-text box to talk to Pi, and the summary card is the only view of the record (US-13, US-31)", async () => {
    const { container } = await launchDeck([explanation("a", "First")]);
    await screen.findByRole("heading", { name: "First" });
    expect(container.querySelectorAll("textarea, input[type='text']")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/learning record/i);
  });

  it("says the session is wrapping up after End session, and finished once the summary is closed", async () => {
    const { api } = await launchDeck();
    act(() => api.pushStatus({ sessionEnded: true }));
    expect(await screen.findByText(CONFIG.windowText.wrappingUpHeading)).toBeTruthy();
    const summary = cardView("session-summary", {}, { cardId: "session-summary-1", state: { phase: "closed", disputed: false, offeredActions: [] } });
    act(() => api.pushCard(summary));
    expect(await screen.findByText(CONFIG.windowText.finishedHeading)).toBeTruthy();
  });
});

describe("SettingsPanel (C20)", () => {
  async function openSettings(api = new FakePiApi()) {
    const utils = await launchDeck([], api);
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    const panel = await screen.findByRole("dialog", { name: "Settings" });
    await within(panel).findByText("/home/student/chat-app");
    return { ...utils, panel };
  }

  it("shows the watched folder and the hooks' status, with no video toggle while U7 is out (R7)", async () => {
    const { panel } = await openSettings();
    expect(within(panel).getByText(/installed/i)).toBeTruthy();
    expect(panel.textContent).not.toMatch(/video/i);
  });

  it("turns debug logging on through main", async () => {
    const { panel, api } = await openSettings();
    fireEvent.click(within(panel).getByRole("switch", { name: "Debug logging" }));
    await waitFor(() => expect(api.called("settings.setDebug")).toEqual([[true]]));
  });

  it("removes Pi's hooks and says how many, or that there were none (US-05)", async () => {
    const api = new FakePiApi();
    const { panel } = await openSettings(api);
    fireEvent.click(within(panel).getByRole("button", { name: "Remove Vibe Killer hooks" }));
    expect(await within(panel).findByText("Removed 3 Vibe Killer hook entries.")).toBeTruthy();
    api.removeResult = { ok: true, value: { removed: 0 } };
    fireEvent.click(within(panel).getByRole("button", { name: "Remove Vibe Killer hooks" }));
    expect(await within(panel).findByText("No Vibe Killer hooks found.")).toBeTruthy();
  });

  it("reopens the setup screen (US-02)", async () => {
    const { panel, api } = await openSettings();
    fireEvent.click(within(panel).getByRole("button", { name: "Open setup again" }));
    expect(await screen.findByRole("button", { name: "Continue" })).toBeTruthy();
    await waitFor(() => expect(api.called("setup.runAll").length).toBe(2));
  });
});

describe("window chrome (frameless requirement)", () => {
  it("draws close, minimise and expand left of the logo only where the OS doesn't", async () => {
    const api = new FakePiApi({ drawsOwnControls: true });
    await launchDeck([], api);
    fireEvent.click(await screen.findByRole("button", { name: "Minimise" }));
    fireEvent.click(screen.getByRole("button", { name: "Expand" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Vibe Killer" }));
    expect(api.called("window.control")).toEqual([["minimize"], ["toggle-maximize"], ["close"]]);
  });

  it("leaves room for macOS's own buttons instead", async () => {
    const { container } = await launchDeck();
    await screen.findByText(CONFIG.windowText.idleHeading);
    expect(screen.queryByRole("button", { name: "Minimise" })).toBeNull();
    expect(container.querySelector(".top")?.classList.contains("native-controls")).toBe(true);
  });
});
