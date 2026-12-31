/**
 * Settings › Advanced — developer toggles (texts in lib/settings.ts), the
 * onboarding reset, then the app journal (`LogsPane`).
 */
import { useEffect, useState } from "react";
import { lastSolveDebug } from "../../lib/solver/lastDebug.js";
import { SETTINGS } from "../../lib/settings.js";
import { SectionStrip, Switch, DataAction } from "./SettingsControls.js";
import { LogsPane } from "./LogsPane.js";

export function AdvancedPane({
  debugStatLocks, onToggleDebugStatLocks, debugSolver, onToggleDebugSolver, onResetOnboarding, log, onClearLog,
}: {
  debugStatLocks: boolean;
  onToggleDebugStatLocks: () => void;
  debugSolver: boolean;
  onToggleDebugSolver: () => void;
  onResetOnboarding: () => void;
  log: string[];
  onClearLog: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <SectionStrip title="Developer" />
      <ToggleAction
        label={SETTINGS.debugStatLocks.label}
        description={SETTINGS.debugStatLocks.help}
        checked={debugStatLocks}
        onToggle={onToggleDebugStatLocks}
      />
      <ToggleAction
        label={SETTINGS.debugSolver.label}
        description={SETTINGS.debugSolver.help}
        checked={debugSolver}
        onToggle={onToggleDebugSolver}
      />
      {debugSolver && <CopyDebugInfo />}
      <DataAction
        label="Reset onboarding prompt"
        description="Show this Settings modal automatically on next launch as the setup wizard."
        onClick={onResetOnboarding}
      />
      <LogsPane lines={log} onClear={onClearLog} />
    </div>
  );
}

interface ToggleActionProps {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

function ToggleAction({ label, description, checked, onToggle }: ToggleActionProps) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-white/7 bg-zinc-900/40 px-3 py-2.5">
      <div className="min-w-0 max-w-95">
        <div className="text-[13px] font-medium text-white">{label}</div>
        <div className="text-[11.5px] leading-snug text-zinc-400">{description}</div>
      </div>
      <Switch checked={checked} onToggle={onToggle} />
    </div>
  );
}

/** "Copy debug info" — copies the last solve's diagnostic snapshot as pretty
 *  JSON to the clipboard. Shown when « Solver fan-out logging » is on: the in-app alternative to digging the
 *  console: one click, paste into a bug report. Splits precompute vs search so
 *  a slow solve is attributable without re-running. */
function CopyDebugInfo() {
  const [copied, setCopied] = useState(false);
  // "Copied" reverts after 1.5 s — the timer is cleared on unmount (the button
  // unmounts as soon as a new solve starts).
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);
  const copy = () => {
    const text = JSON.stringify(lastSolveDebug(), null, 2);
    const done = () => setCopied(true);
    const fallback = () => {
      // Clipboard API blocked (insecure context / no permission) — hidden
      // textarea + execCommand so the button still works in the Electron shell.
      try {
        const ta = document.createElement("textarea");
        ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select(); document.execCommand("copy");
        document.body.removeChild(ta); done();
      } catch { /* give up silently — nothing else to try */ }
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  };
  const info = lastSolveDebug();
  return (
    <DataAction
      label="Copy debug info"
      actionLabel={copied ? "Copied" : "Copy"}
      description={info ? "The last solve's timings, pool sizes and counts, as text to paste in a bug report." : "Run a solve first: the last one's timings, pool sizes and counts, as text to paste in a bug report."}
      onClick={copy}
      disabled={!info}
    />
  );
}
