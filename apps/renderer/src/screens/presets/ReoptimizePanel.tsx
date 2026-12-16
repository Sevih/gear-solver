/**
 * The panel of « Re-optimize presets » on the Presets tab: the pass in
 * progress (the preset being solved, Cancel), then the preview — one line per
 * preset reached: its hero, its rule, before → after on the rule, the pieces
 * changed and a checkbox (checked when the new outfit changes something and
 * doesn't do worse: `checkedByDefault`). « Apply » queues the checked outfits
 * in the Worklist, one entry per hero (`reoptimizeWorklist`); nothing is
 * written to the game.
 */
import { useMemo, useState } from "react";
import type { GameData, Inventory } from "@gear-solver/core";
import { CyanButton } from "../../design/Shell.js";
import { cx } from "../../design/cx.js";
import type { PresetEvalContext } from "../../lib/presets/evaluate.js";
import type { PresetRow } from "../../lib/presets/presetRows.js";
import {
  applyPlan, reoptimizeLine, reoptimizeWorklist, type ReoptimizeLine, type ReoptimizeOutcome,
} from "../../lib/presets/reoptimize.js";
import { pickRuleLabel } from "../../lib/solver/pickRule.js";
import type { WorklistEntry } from "../../lib/storage/worklist.js";
import type { ReoptimizeState } from "./useReoptimizePresets.js";

/** What App hands the Presets tab for the pass (`useReoptimizePresets`). */
export interface ReoptimizeHook {
  pass: ReoptimizeState | null;
  outcomes: ReoptimizeOutcome[] | null;
  /** The pass's number: the preview is keyed on it. */
  runId: number;
  /** Why the button is greyed out (another pass, a solve, loading), else null. */
  blocked: string | null;
  onStart: () => void;
  onCancel: () => void;
  onClose: () => void;
  /** Queue the entries (App's team « + Worklist »: one toast). */
  onApply: (name: string, entries: WorklistEntry[]) => void;
}

function fmt(v: number | null): string {
  if (v == null) return "—";
  return Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : String(Math.round(v * 10) / 10);
}

export function ReoptimizePanel({ hook, rows, ctx, inventory, game, heroName }: {
  hook: ReoptimizeHook;
  rows: readonly PresetRow[];
  ctx: PresetEvalContext;
  inventory: Inventory;
  game: GameData | null;
  heroName: (uid: string) => string;
}) {
  const { pass, outcomes } = hook;
  const lines = useMemo<ReoptimizeLine[]>(() => {
    const rowOf = new Map(rows.map((r) => [r.preset.num, r]));
    return (outcomes ?? []).map((o) => reoptimizeLine(o, rowOf.get(o.presetNum), ctx));
  }, [outcomes, rows, ctx]);
  // Unchecked by hand / checked by hand, over the default (adopted by the pass).
  const [overrides, setOverrides] = useState<Record<number, boolean>>({});
  const [applied, setApplied] = useState<string | null>(null);
  const checked = useMemo(
    () => new Set(lines.filter((l) => l.build && (overrides[l.presetNum] ?? l.adopted)).map((l) => l.presetNum)),
    [lines, overrides],
  );
  // A checked line taking a piece of a preset that stays as it is: left out.
  const plan = useMemo(() => applyPlan(lines, checked), [lines, checked]);
  if (!pass && !outcomes) return null;
  // A hero already queued by an earlier checked line: the Worklist keeps one
  // entry per hero, this one is left out.
  const firstOfHero = new Map<string, number>();
  for (const l of lines) if (plan.applied.has(l.presetNum) && !firstOfHero.has(l.heroUid)) firstOfHero.set(l.heroUid, l.presetNum);
  const apply = () => {
    const r = reoptimizeWorklist(lines, plan.applied, inventory, game, () => crypto.randomUUID(), Date.now());
    if (r.entries.length > 0) hook.onApply("Re-optimized presets", r.entries);
    const left = [
      plan.conflicts.size > 0 ? `${plan.conflicts.size} left out (a piece of a preset kept as it is)` : null,
      r.sameHero.length > 0 ? `${r.sameHero.length} left out (same hero as a preset above)` : null,
      r.unchanged.length > 0 ? `${r.unchanged.length} already worn` : null,
    ].filter(Boolean).join(" · ");
    setApplied(`${r.entries.length} outfit${r.entries.length === 1 ? "" : "s"} queued in the Worklist${left ? ` — ${left}` : ""}`);
  };

  return (
    <section aria-label="Re-optimize presets" className="flex flex-col gap-2 rounded-lg border border-cyan-400/25 bg-cyan-500/5 p-3 text-[11.5px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-display text-[13px] font-semibold text-white">Re-optimize presets</span>
        {pass ? (
          <>
            <span className="text-zinc-300" aria-live="polite">
              {pass.stopping ? "Stopping after this preset…" : `Solving ${pass.index + 1} of ${pass.total}${pass.presetName ? ` — ${pass.presetName}` : ""}`}
            </span>
            <button type="button" onClick={hook.onCancel} disabled={pass.stopping} className="ml-auto inline-flex h-7 items-center rounded-md border border-white/8 bg-white/3 px-2 text-[11px] text-zinc-300 hover:text-white disabled:opacity-40">Cancel</button>
          </>
        ) : (
          <>
            <span className="text-zinc-400">Check the outfits to keep, then Apply: they go to the Worklist (one entry per hero). Nothing is written to the game: once a hero wears the new outfit, save the preset again in-game, or the next pass starts from the old one.</span>
            <div className="ml-auto flex items-center gap-2">
              <CyanButton size="sm" disabled={plan.applied.size === 0} onClick={apply}>{`Apply (${plan.applied.size})`}</CyanButton>
              <button type="button" onClick={() => { setOverrides({}); setApplied(null); hook.onClose(); }} className="inline-flex h-7 items-center rounded-md border border-white/8 bg-white/3 px-2 text-[11px] text-zinc-300 hover:text-white">Close</button>
            </div>
          </>
        )}
      </div>
      {applied && <span className="text-emerald-300">{applied}</span>}
      {lines.length > 0 && (
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="text-[10.5px] uppercase tracking-wider text-zinc-400">
              <th className="w-8 py-1 font-normal"><span className="sr-only">Keep</span></th>
              <th className="py-1 font-normal">Preset</th>
              <th className="py-1 font-normal">Hero</th>
              <th className="py-1 font-normal">Rule</th>
              <th className="py-1 text-right font-normal">Before → after</th>
              <th className="py-1 text-right font-normal">Pieces changed</th>
              <th className="py-1 pl-3 font-normal">Note</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const isChecked = checked.has(l.presetNum);
              const better = l.before != null && l.after != null ? l.after - l.before : null;
              const conflict = plan.conflicts.get(l.presetNum);
              const note = !l.build
                ? [l.reason ?? "No build", l.lostNote].filter(Boolean).join(" · ")
                : conflict != null ? `Takes a piece of ${conflict}, kept as it is: left out of the Worklist`
                : l.lostNote != null ? `${l.lostNote}: its new outfit is kept`
                : l.changed === 0 ? "Same outfit"
                : isChecked && firstOfHero.get(l.heroUid) !== l.presetNum ? "Same hero as a preset above: left out of the Worklist"
                : !isChecked && !l.adopted ? "Not better on its rule: the preset stays as it is"
                : null;
              return (
                <tr key={l.presetNum} className="border-t border-white/6">
                  <td className="py-1">
                    {l.build && (
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={pass != null}
                        onChange={(e) => setOverrides((o) => ({ ...o, [l.presetNum]: e.target.checked }))}
                        aria-label={`Keep the new outfit of ${l.presetName || "Unnamed preset"}`}
                      />
                    )}
                  </td>
                  <td className="py-1 text-white">{l.presetName || "Unnamed preset"}</td>
                  <td className="py-1 text-zinc-300">{heroName(l.heroUid)}</td>
                  <td className="py-1 text-zinc-300">{pickRuleLabel(l.rule)}</td>
                  <td className="py-1 text-right font-mono tabular-nums">
                    <span className="text-zinc-400">{fmt(l.before)}</span>
                    {" → "}
                    <span className={cx(better == null ? "text-zinc-200" : better > 0 ? "text-emerald-300" : better < 0 ? "text-rose-300" : "text-zinc-200")}>{fmt(l.after)}</span>
                  </td>
                  <td className="py-1 text-right font-mono tabular-nums text-zinc-200">{l.build ? l.changed : "—"}</td>
                  <td className="py-1 pl-3 text-zinc-400">{note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
