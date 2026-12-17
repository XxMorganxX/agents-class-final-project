/**
 * SettingsPanel (C20): debug logging, the watched folder, the hooks' status with Remove Pi hooks
 * (US-05), and the setup screen again (US-02). No video toggle: the video plug-in isn't in this
 * build (reading R7, `videosInBuild: false`).
 */
import { useEffect, useState } from "react";
import { CONFIG } from "../shared/config";
import type { PiApi, SettingsView } from "../shared/schemas";
import { Sheet } from "./chrome";

const HOOKS_TEXT: Record<SettingsView["hooks"], string> = {
  installed: "Installed",
  "not-installed": "Not installed",
  partial: "Partly installed",
};

export function SettingsPanel(props: { readonly api: PiApi; onClose(): void; onOpenSetup(): void }) {
  const { api } = props;
  const [settings, setSettings] = useState<SettingsView | undefined>(undefined);
  const [message, setMessage] = useState<string | undefined>(undefined);

  const refresh = () =>
    api.settings.get().then(
      (view) => setSettings(view),
      () => undefined,
    );
  useEffect(() => {
    void refresh();
  }, [api]);

  const remove = async () => {
    setMessage(undefined);
    const result = await api.hooks.remove().catch(() => undefined);
    if (result === undefined || !result.ok) setMessage("Vibe Killer couldn't change the settings file, so nothing was removed.");
    else setMessage(result.value.removed === 0 ? "No Vibe Killer hooks found." : `Removed ${result.value.removed} Vibe Killer hook ${result.value.removed === 1 ? "entry" : "entries"}.`);
    void refresh();
  };

  const debug = settings?.debug ?? false;
  return (
    <Sheet title="Settings" onClose={props.onClose}>
      <div className="setting">
        <span className="setting-label">Watched folder</span>
        {settings?.repoPath === undefined ? <span className="setting-value">None chosen</span> : <code className="step-path">{settings.repoPath}</code>}
      </div>
      <div className="setting">
        <span className="setting-label">Claude Code hooks</span>
        <span className="setting-value">{settings === undefined ? "…" : HOOKS_TEXT[settings.hooks]}</span>
        <button type="button" className="chip" onClick={() => void remove()}>
          Remove Vibe Killer hooks
        </button>
        {message === undefined ? null : (
          <p className="setting-help" role="status">
            {message}
          </p>
        )}
      </div>
      <div className="setting">
        <div className="setting-row">
          <span className="setting-label" id="debug-label">
            Debug logging
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={debug}
            aria-label="Debug logging"
            className={debug ? "switch on" : "switch"}
            onClick={() => {
              setSettings((s) => (s === undefined ? s : { ...s, debug: !debug }));
              void api.settings.setDebug(!debug).catch(() => undefined);
            }}
          >
            <span aria-hidden="true" />
          </button>
        </div>
        <p className="setting-help">{CONFIG.windowText.debugHelp}</p>
      </div>
      <button type="button" className="big" onClick={props.onOpenSetup}>
        Open setup again
      </button>
    </Sheet>
  );
}
