/**
 * SetupScreen (C20, US-02, FR-8.2): the four first-run steps in order, each pass or fail. A failed
 * step names what is missing and how to fix it, with its own action: choose the folder, review and
 * install the hooks, or retry. Continue opens the feed once every step passes. Texts from main are
 * shown as plain text; a step result never holds the API key (US-01).
 */
import { useEffect, useState } from "react";
import { CONFIG } from "../shared/config";
import { SETUP_STEPS, type HookEntryPreview, type InstallerError, type PiApi, type SetupStep, type StepResult } from "../shared/schemas";

const STEP_TITLE: Record<SetupStep, string> = {
  repo: "Choose your project folder",
  hooks: "Install Vibe Killer's Claude Code hooks",
  "claude-code": "Claude Code is installed and logged in",
  "api-key": "Your API key works",
};

const INSTALL_PROBLEM: Record<InstallerError, string> = {
  "settings-not-json": CONFIG.setupText.hooksSettingsInvalid.fixHint,
  "write-failed": "Vibe Killer couldn't write the settings file, so nothing changed.",
  cancelled: "Nothing was changed.",
};

/** Showing the preview only reads; it can't have changed anything. */
const PREVIEW_FAILED = "Vibe Killer couldn't show the hook entries right now. Nothing was changed; try again.";

export function allPass(results: readonly StepResult[]): boolean {
  return SETUP_STEPS.every((step) => results.some((r) => r.step === step && r.status === "pass"));
}

export function SetupScreen(props: {
  readonly api: PiApi;
  readonly results: readonly StepResult[];
  /** Merges new step results into what the screen shows. */
  onResults(results: StepResult[]): void;
  onContinue(): void;
}) {
  const { api, results, onResults } = props;
  const [busy, setBusy] = useState<SetupStep | "all" | undefined>(undefined);
  const [preview, setPreview] = useState<HookEntryPreview[] | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [repoPath, setRepoPath] = useState<string | undefined>(undefined);
  const repoPassed = results.some((r) => r.step === "repo" && r.status === "pass");

  useEffect(() => {
    let alive = true;
    api.settings.get().then(
      (view) => alive && setRepoPath(view.repoPath),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [api, repoPassed]);

  async function run(step: SetupStep | "all", work: () => Promise<StepResult[]>) {
    setBusy(step);
    try {
      onResults(await work());
    } catch {
      // The step keeps its last result; the student can try again.
    } finally {
      setBusy(undefined);
    }
  }

  const chooseRepo = () =>
    run("repo", async () => {
      const result = await api.setup.chooseRepo();
      const view = await api.settings.get().catch(() => undefined);
      setRepoPath(view?.repoPath);
      return [result];
    });

  const review = async () => {
    setProblem(undefined);
    const entries = await api.hooks.preview().catch(() => undefined);
    if (entries === undefined || !entries.ok) setProblem(entries === undefined ? PREVIEW_FAILED : INSTALL_PROBLEM[entries.error]);
    else setPreview(entries.value);
  };

  const install = () =>
    run("hooks", async () => {
      // A failure from an earlier try must not outlive a later success.
      setProblem(undefined);
      const installed = await api.hooks.install();
      if (!installed.ok) setProblem(INSTALL_PROBLEM[installed.error]);
      else setPreview(undefined);
      return [await api.setup.runStep("hooks")];
    });

  return (
    <>
      <span className="tag">Setup</span>
      <h3>{CONFIG.windowText.setupHeading}</h3>
      <p className="fb">{CONFIG.windowText.setupIntro}</p>
      <ol className="steps">
        {SETUP_STEPS.map((step, index) => {
          const result = results.find((r) => r.step === step) ?? { step, status: "not-run" as const };
          const running = busy === step || busy === "all";
          return (
            <li key={step} className={`step ${result.status}`} data-step={step} data-status={result.status}>
              <span className="step-mark" aria-hidden="true">
                {result.status === "pass" ? "✓" : result.status === "fail" ? "!" : index + 1}
              </span>
              <div className="step-body">
                <b>{STEP_TITLE[step]}</b>
                {step === "repo" && repoPath !== undefined && result.status === "pass" ? <code className="step-path">{repoPath}</code> : null}
                {result.status === "fail" ? (
                  <>
                    {result.missing === undefined ? null : <p className="step-missing">Missing: {result.missing}</p>}
                    {result.fixHint === undefined ? null : <p className="step-hint">{result.fixHint}</p>}
                  </>
                ) : null}
                <div className="step-actions">
                  {step === "repo" ? (
                    <button type="button" className="chip" disabled={running} onClick={() => void chooseRepo()}>
                      {result.status === "pass" ? "Change folder" : "Choose folder"}
                    </button>
                  ) : null}
                  {step === "hooks" && result.status !== "pass" && preview === undefined ? (
                    <button type="button" className="chip" disabled={running} onClick={() => void review()}>
                      Review hooks
                    </button>
                  ) : null}
                  {(step === "claude-code" || step === "api-key") && result.status === "fail" ? (
                    <button type="button" className="chip" disabled={running} onClick={() => void run(step, async () => [await api.setup.runStep(step)])}>
                      {running ? "Checking…" : "Retry"}
                    </button>
                  ) : null}
                </div>
                {step === "hooks" && preview !== undefined ? (
                  <div className="hook-preview">
                    <p className="step-hint">Vibe Killer adds exactly these entries to your Claude Code settings. Nothing changes until you install them.</p>
                    <div aria-label="Hook entries Vibe Killer adds" role="group" className="hook-entries">
                      {preview.map((entry) => (
                        <pre key={entry.event}>
                          {entry.event}
                          {entry.matcher === undefined ? "" : ` (matcher ${entry.matcher})`}
                          {"\n"}
                          {entry.command}
                        </pre>
                      ))}
                    </div>
                    <div className="step-actions">
                      <button type="button" className="chip primary" disabled={running} onClick={() => void install()}>
                        Install hooks
                      </button>
                      <button type="button" className="lnk" onClick={() => setPreview(undefined)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
                {step === "hooks" && problem !== undefined ? (
                  <p className="step-missing" role="alert">
                    {problem}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      <button type="button" className="big" disabled={!allPass(results) || busy !== undefined} onClick={props.onContinue}>
        Continue
      </button>
      <div className="links">
        <button type="button" className="lnk" disabled={busy !== undefined} onClick={() => void run("all", () => api.setup.runAll())}>
          Check again
        </button>
      </div>
    </>
  );
}
