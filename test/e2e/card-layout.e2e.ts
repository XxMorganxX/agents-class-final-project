/**
 * UI review: layout cases the demo script doesn't reach, in the real window at its default size.
 * Cards are pushed to the window the way main's IPC gateway pushes them (`card:added`), after the
 * demo's first card is closed on the window side. Screenshots go to test-results/card-layout/.
 */
import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cardView, snapshotOf } from "../support/card-view";

const OUT = join("test-results", "card-layout");
const LONG = "hub.broadcastToEveryoneExceptTheSenderAndAlsoEveryTabTheSenderHasOpenRightNowInThisRoom(roomId)";
const codeRef = { filePath: `src/${"veryLongDirectoryName".repeat(3)}/hub.js`, startLine: 20, endLine: 27 };
const snippet = ["wss.on(\"connection\", (ws, req) => {", "  const id = authenticate(req);", "  if (!clients.has(id))", "    clients.set(id, new Set());", "  clients.get(id).add(ws);", "  ws.on(\"close\", () => clients.get(id).delete(ws));", "  for (const socket of sockets) socket.send(payload); // a long line that must not wrap back to column 0", "});"].join("\n");
const snapshot = snapshotOf(codeRef.filePath, 20, 27, snippet);

async function push(app: ElectronApplication, channel: string, payload: Record<string, unknown>): Promise<void> {
  await app.evaluate(({ BrowserWindow }, message) => BrowserWindow.getAllWindows()[0]?.webContents.send(message.channel, message), { channel, ...payload });
}

/** Waits until the pushed card is the one in the window (its key is the card id). */
async function settleOn(page: Page, cardId: string): Promise<void> {
  const texts: Record<string, RegExp> = { long: /broadcastToEveryone/, tall: /Which approach/, wait: /What reaches each tab/ };
  await expect(page.locator("main.card h3").first()).toHaveText(texts[cardId] ?? /./, { timeout: 10_000 });
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
}

async function measure(page: Page) {
  return page.evaluate(() => {
    const card = document.querySelector("main.card") as HTMLElement;
    const box = card.getBoundingClientRect();
    const big = [...card.querySelectorAll(":scope > .big")].map((b) => b.getBoundingClientRect());
    return {
      sideways: card.scrollWidth - card.clientWidth,
      bigButtons: big.length,
      bigInView: big.every((b) => b.top >= box.top && b.bottom <= box.bottom + 1),
    };
  });
}

test("long model text, a tall answered card, a waiting prediction and the code peek all fit the window", async () => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  const appData = mkdtempSync(join(tmpdir(), "pi-e2e-layout-"));
  const app = await electron.launch({ args: ["."], env: { ...process.env, PI_APP_DATA_DIR: appData, PI_FAKE_MODEL: "1" } });
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Review hooks" }).click();
    await page.getByRole("button", { name: "Install hooks" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    // Pushed at once, before the demo's first scripted turn (which takes seconds), so they come first.
    const long = cardView(
      "multiple-choice",
      { question: `What does ${LONG} return?`, options: [`undefined_because_the_function_has_no_return_statement_at_all_${"x".repeat(40)}`, "A Set", "An array", "Nothing"], correctIndex: 1, explanation: "x", needsBuilderVerification: false, codeRef },
      { cardId: "long", concept: "broadcast", isExercise: true, snapshot },
    );
    const wrong = {
      phase: "answered",
      disputed: false,
      offeredActions: ["dispute", "show-answer", "drill-down"],
      response: { choice: 0 },
      grade: { kind: "right-wrong", correct: false, correctAnswer: "A Set", explanation: "clients.get(id).add(ws) adds each new socket to Sam's existing Set, so both tabs stay connected. ".repeat(3) },
    };
    const tall = cardView(
      "multiple-choice",
      {
        question: "Which approach would you have picked for keeping track of every tab a user has open?",
        options: ["One socket per user, replaced on reconnect.", "A Set of sockets per user.", "A list of sockets, scanned on every send.", "A socket id stored in a cookie."],
        correctIndex: 1,
        explanation: "x",
        needsBuilderVerification: false,
        codeRef,
        architectureCompare: { claudeBuilt: "A Map from user id to a Set of sockets, so each tab is its own entry." },
      },
      { cardId: "tall", concept: "broadcast", isExercise: true, snapshot, state: wrong as never },
    );
    const waiting = cardView(
      "prediction",
      { phase: "before", situation: 'Ana and Sam join #general, and Sam has two tabs open. Ana sends "hi". What reaches each tab?', options: ["Only Ana's tab", "Every socket in the room", "Only Sam's newest tab"], codeRef },
      { cardId: "wait", concept: "broadcast", isExercise: true, snapshot, state: { phase: "answered", response: { choice: 1 } } },
    );
    for (const card of [long, tall, waiting]) await push(app, "card:added", { card });
    const close = (card: { cardId: string; state: unknown }) => push(app, "card:updated", { patch: { cardId: card.cardId, state: { ...(card.state as object), phase: "closed" } } });

    // 1. Long identifiers break inside the card; nothing scrolls sideways.
    await settleOn(page, "long");
    await page.screenshot({ path: join(OUT, "long-text.png") });
    expect((await measure(page)).sideways).toBe(0);

    // 2. The code peek shows the whole snippet; a long line scrolls inside it, keeping its indent.
    await page.getByRole("button", { name: /View the code/ }).click();
    await page.waitForTimeout(200);
    const pre = await page.evaluate(() => {
      const el = document.querySelector("main.card pre") as HTMLElement;
      return { clipped: el.scrollHeight - el.clientHeight, whiteSpace: getComputedStyle(el).whiteSpace };
    });
    await page.screenshot({ path: join(OUT, "code-peek.png") });
    expect(pre).toEqual({ clipped: 0, whiteSpace: "pre" });
    await close(long);

    // 3. A tall answered card keeps its main action in view.
    await settleOn(page, "tall");
    await page.screenshot({ path: join(OUT, "tall-answered.png") });
    expect(await measure(page)).toMatchObject({ sideways: 0, bigButtons: 1, bigInView: true });
    await close(tall);

    // 4. A prediction waiting for its result: one big button, and it fits.
    await settleOn(page, "wait");
    await page.screenshot({ path: join(OUT, "prediction-waiting.png") });
    expect(await measure(page)).toMatchObject({ sideways: 0, bigButtons: 1, bigInView: true });
  } finally {
    await app.close();
    rmSync(appData, { recursive: true, force: true });
  }
});
