/**
 * Builder right sidebar — save / preset actions and the per-hero library.
 */
import { useState, type ReactNode } from "react";
import { cx } from "../../design/cx.js";
import { useConfirmClick } from "../../design/settings/useConfirmClick.js";
import type { SavedBuild } from "../../lib/storage/savedBuilds.js";
import type { FilterPreset } from "../../lib/storage/filterPresets.js";
import { LOCAL_PRESET_NAME_MAX, validLocalPresetName } from "../../lib/storage/localPresets.js";
import { Panel } from "./Panel.js";
import { CloseIcon } from "../../design/Icons.js";

function ActionButton({
  children, tone = "neutral", onClick, disabled, title,
}: { children: ReactNode; title?: string; tone?: "primary" | "neutral"; onClick?: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cx(
        "rounded-md border px-2 py-1.5 text-[12.5px] font-medium transition-colors",
        tone === "primary"
          ? "border-cyan-400/40 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25"
          : "border-white/8 bg-white/4 text-white hover:bg-white/8",
        "disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent",
      )}
    >
      {children}
    </button>
  );
}

/* ─────────────────────────────────────────────────────────────────────────
 * Right sidebar — Save build / save preset actions + per-hero library
 * ───────────────────────────────────────────────────────────────────────── */
export function RightSidebar({
  canSave,
  onSaveBuild,
  onSaveFilters,
  onSaveLocalPreset,
  canGetPreset, onGetPreset, recoBusy, recoStatus,
  savedBuilds, onRestoreBuild, onRemoveBuild,
  presets, onLoadPreset, onRemovePreset,
}: {
  canSave: boolean;
  onSaveBuild: () => void;
  /** Save the filters as they are, no build needed; null without a hero. */
  onSaveFilters: (() => void) | null;
  /** Save the selected build's pieces as a local preset under `name` (Presets
   *  tab, never sent to the game). Returns the saved name, null if refused. */
  onSaveLocalPreset?: (name: string) => string | null;
  canGetPreset: boolean;
  onGetPreset: () => void;
  recoBusy: boolean;
  /** Inline result of the last Get-preset attempt (error / none / warnings). */
  recoStatus: { tone: "ok" | "warn" | "error"; text: string } | null;
  savedBuilds: ReadonlyArray<SavedBuild>;
  onRestoreBuild: (b: SavedBuild) => void;
  onRemoveBuild: (id: string) => void;
  presets: ReadonlyArray<FilterPreset>;
  onLoadPreset: (p: FilterPreset) => void;
  onRemovePreset: (id: string) => void;
}) {
  return (
    <aside className="flex w-full shrink-0 flex-col gap-2">
      <Panel foldId="library" title="Library" hint="Load reco pulls the outerpedia build reco for this hero (mains / sets / effects / substat priority). Save build also saves its filter set under the same name; Save filters keeps the filters alone, solved or not. Kept per hero, on this PC." width="w-full">
        <div className="grid grid-cols-2 gap-1.5 [&>:first-child]:col-span-2 [&>:nth-child(n+4)]:col-span-2">
          <ActionButton tone="primary" disabled={!canGetPreset || recoBusy} onClick={onGetPreset}>
            {recoBusy ? "Loading reco…" : "Load reco"}
          </ActionButton>
          <ActionButton disabled={!canSave} onClick={onSaveBuild} title="Keeps the selected build and the filters in use, under one name">Save build</ActionButton>
          <ActionButton disabled={!onSaveFilters} onClick={onSaveFilters ?? undefined}>Save filters</ActionButton>
          {onSaveLocalPreset && <SaveLocalPreset canSave={canSave} onSave={onSaveLocalPreset} />}
        </div>
        <RecoStatusLines recoStatus={recoStatus} />
      </Panel>

      <Panel foldId="saved" title="Saved builds" hint="Click a build to load it into the table + bottom band. ✕, clicked twice, removes it permanently." width="w-full">
        {savedBuilds.length === 0 ? (
          <div className="text-[12px] text-white/65">No saved builds for this hero.</div>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {savedBuilds.map((b) => (
              <LibraryRow
                key={b.id}
                title={b.name}
                subtitle={`${b.mode === "cp" ? "CP" : "Score"} ${b.mode === "cp" ? (b.build.cp ?? "—") : Math.round(b.build.score)}${b.build.noGems ? " · no gems" : ""} · ${formatTimeAgo(b.createdAt)}`}
                onClick={() => onRestoreBuild(b)}
                onDelete={() => onRemoveBuild(b.id)}
              />
            ))}
          </ul>
        )}
      </Panel>

      <Panel foldId="filterSets" title="Filter sets" hint="Load a saved filter set into the panels. Useful to switch between e.g. 'CHC build' and 'tank build' without re-clicking every chip." width="w-full">
        {presets.length === 0 ? (
          <div className="text-[12px] text-white/65">No filter sets for this hero.</div>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {presets.map((p) => (
              <LibraryRow
                key={p.id}
                title={p.name}
                subtitle={formatTimeAgo(p.createdAt)}
                onClick={() => onLoadPreset(p)}
                onDelete={() => onRemovePreset(p.id)}
              />
            ))}
          </ul>
        )}
      </Panel>
    </aside>
  );
}

/** The last Load reco's result (the preset's rule is in the line above the
 *  results, `optimizerHeadline.ts`), under the Library's buttons — and under the Optimizer's toolbar while the Library is
 *  folded or the column hidden (R-154), since Load reco also runs from the
 *  priority banner and the Chaos panel. */
export function RecoStatusLines({ recoStatus }: {
  recoStatus: { tone: "ok" | "warn" | "error"; text: string } | null;
}) {
  return (
    <>
      {recoStatus && (
        <div data-reco-status="" className={cx(
          "mt-1.5 text-[12px] leading-snug first:mt-0",
          recoStatus.tone === "ok" && "text-emerald-300/80",
          recoStatus.tone === "warn" && "text-amber-300/80",
          recoStatus.tone === "error" && "text-rose-300/80",
        )}>
          {recoStatus.text}
        </div>
      )}
    </>
  );
}

/** "Save as local preset…" — opens an inline name field (12 characters, the
 *  in-game limit); Save stores the selected build's pieces as a local preset,
 *  listed on the Presets tab. The line under it says what was saved. */
function SaveLocalPreset({ canSave, onSave }: { canSave: boolean; onSave: (name: string) => string | null }) {
  const [name, setName] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const valid = name != null ? validLocalPresetName(name) : null;
  const submit = () => {
    if (!valid) return;
    const done = onSave(valid);
    if (!done) return;
    setSaved(done);
    setName(null);
  };
  if (name == null) {
    return (
      <>
        <ActionButton
          disabled={!canSave}
          onClick={() => { setSaved(null); setName(""); }}
        >Save as local preset…</ActionButton>
        {saved && <div className="text-[12px] leading-snug text-emerald-300/80">Saved as local preset “{saved}” — see the Presets tab.</div>}
      </>
    );
  }
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => { e.preventDefault(); submit(); }}
      title="A local preset is kept in GS only — nothing is sent to the game, and it keeps no piece away from a solve."
    >
      <input
        autoFocus
        value={name}
        maxLength={LOCAL_PRESET_NAME_MAX}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") setName(null); }}
        placeholder={`Name (${LOCAL_PRESET_NAME_MAX} chars max)`}
        aria-label="Local preset name"
        className="min-w-0 flex-1 rounded-md border border-white/8 bg-black/30 px-1.5 py-1 text-[12px] text-white placeholder:text-white/65 focus:border-cyan-400/40 focus:outline-none"
      />
      <button
        type="submit"
        disabled={!valid || !canSave}
        className="rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2 py-1 text-[12px] font-medium text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
      >Save</button>
      <button
        type="button"
        onClick={() => setName(null)}
        title="Cancel"
        className="px-1 text-[12.5px] text-white/65 hover:text-white"
      ><CloseIcon /></button>
    </form>
  );
}

/** Compact row for the Library panels — title (clickable) + small subtitle
 *  + delete affordance on hover or keyboard focus, clicked twice like every
 *  other delete. Same shape for builds and presets. */
export function LibraryRow({
  title, subtitle, onClick, onDelete,
}: { title: string; subtitle: string; onClick: () => void; onDelete: () => void }) {
  const [armed, confirmClick] = useConfirmClick();
  return (
    <li className="group flex items-center justify-between gap-1 rounded px-1 py-0.5 hover:bg-white/4">
      <button
        type="button"
        onClick={onClick}
        className="flex min-w-0 flex-1 flex-col items-start text-left"
        title={title}
      >
        <span className="truncate text-[12px] text-white">{title}</span>
        <span className="truncate text-[12px] text-white/65">{subtitle}</span>
      </button>
      <button
        type="button"
        onClick={() => confirmClick(onDelete)}
        className={cx(
          "shrink-0 px-1 transition-opacity focus-visible:opacity-100 group-hover:opacity-100",
          armed ? "text-[12px] font-semibold text-rose-300" : "text-[12.5px] text-white/65 opacity-0 hover:text-rose-300",
        )}
        title={armed ? "Click again to delete" : "Delete"}
        aria-label={armed ? `Click again to delete ${title}` : `Delete ${title}`}
      >
        {armed ? "Delete?" : <CloseIcon className="h-3 w-3" />}
      </button>
    </li>
  );
}

/** Quick relative-time stamp — "3m ago", "2h ago", "5d ago", else absolute
 *  date. No deps; good enough for a sidebar timestamp. */
function formatTimeAgo(ts: number): string {
  const delta = Math.max(0, Date.now() - ts);
  const min = Math.floor(delta / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}
