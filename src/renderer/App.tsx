/**
 * App (C20): routes between the setup screen and the Focus deck. On launch it runs the four setup
 * steps; the window opens on setup unless every step passes (S4 Launch, step 6). Settings can open
 * setup again (US-02). Everything the window does goes through `window.pi` (C19).
 */
import { useEffect, useState } from "react";
import type { CardRegistry } from "../components/registry/CardRegistry";
import { SETUP_STEPS, type PiApi, type StepResult } from "../shared/schemas";
import { TopBar } from "./chrome";
import { Deck } from "./Deck";
import { allPass, SetupScreen } from "./SetupScreen";

type Screen = "checking" | "setup" | "deck";

/** New results replace old ones step by step, in the steps' fixed order. */
export function mergeResults(previous: readonly StepResult[], update: readonly StepResult[]): StepResult[] {
  return SETUP_STEPS.flatMap((step) => {
    const result = update.find((r) => r.step === step) ?? previous.find((r) => r.step === step);
    return result === undefined ? [] : [result];
  });
}

export function App({ api, registry }: { readonly api: PiApi; readonly registry: CardRegistry }) {
  const [screen, setScreen] = useState<Screen>("checking");
  const [results, setResults] = useState<StepResult[]>([]);
  const [checkRun, setCheckRun] = useState(0);

  useEffect(() => api.onSetup((update) => setResults((previous) => mergeResults(previous, update))), [api]);

  useEffect(() => {
    let alive = true;
    api.setup.runAll().then(
      (all) => {
        if (!alive) return;
        setResults(all);
        setScreen((now) => (now === "deck" || (checkRun === 0 && allPass(all)) ? "deck" : "setup"));
      },
      // The student may have pressed Continue while the checks were still running: they stay in the feed.
      () => alive && setScreen((now) => (now === "deck" ? "deck" : "setup")),
    );
    return () => {
      alive = false;
    };
  }, [api, checkRun]);

  if (screen === "deck") {
    return (
      <div className="deck">
        <Deck
          api={api}
          registry={registry}
          onOpenSetup={() => {
            setScreen("checking");
            setCheckRun((n) => n + 1);
          }}
        />
      </div>
    );
  }

  return (
    <div className="deck">
      <TopBar api={api} />
      <main className="card setup">
        {screen === "checking" && results.length === 0 ? (
          <>
            <p className="meta">Checking setup…</p>
          </>
        ) : (
          <SetupScreen api={api} results={results} onResults={(update) => setResults((previous) => mergeResults(previous, update))} onContinue={() => setScreen("deck")} />
        )}
      </main>
      <footer className="foot">
        <span>Vibe Killer teaches once these four steps pass.</span>
      </footer>
    </div>
  );
}
