/**
 * « Re-optimize order » (sevih 16/12), in Settings › Presets & heroes since 30/12: the
 * preset ranks in a list of their own, the cards staying in the game's order. Drag the ⠿ handle, or
 * arrow up / down on it, as in the Chaos panel; ✕ unranks. Rows and moves
 * from `lib/presets/reoptimizeOrder.ts`. While it follows the preset order
 * (the default) the list only shows it.
 */
import { useState, type DragEvent, type KeyboardEvent } from "react";
import { cx } from "../../design/cx.js";
import { Switch } from "../../design/settings/SettingsControls.js";
import { dropsBelow, rankAfterDrop, rankAfterStep, type OrderRow } from "../../lib/presets/reoptimizeOrder.js";
import { presetIdNum } from "../../lib/presets/presetId.js";
import { PresetNumber, presetNumberTitle } from "./PresetNumber.js";
import { reorderRank, type PriorityRank } from "../../lib/storage/rankPriority.js";
import { CloseIcon } from "../../design/Icons.js";

export const REOPTIMIZE_ORDER_HINT =
  "The order Re-optimize presets solves your presets in, after the hero ranks (a better-ranked hero's presets go first); Optimize preset → never takes a piece from a preset above. Drag the ⠿ handle (↑ / ↓ on it work too); ✕ unranks; unranked ones come last.";

export const FOLLOWS_HINT =
  "Presets are processed in the order of the Presets tab, the game's: favorites first, then your own order. It follows every change you make in the game. A hero's presets go together, at the place of the first one. Turn this off to set another order here.";
export const DIFFERS_TEXT = "This is not your preset order.";

/** Where the drop marker shows on row `key` while `drag` is over `over`: on
 *  the target, above or below as the drop lands; over an unranked row, under
 *  the last ranked one — the drop ranks it last (R-158). */
export function dropMarker(rows: readonly OrderRow[], drag: string | null, over: string | null, key: string): "above" | "below" | null {
  if (drag == null || over == null || drag === over) return null;
  const at = rows.find((r) => r.key === over);
  if (!at) return null;
  if (at.rank == null) {
    const lastRanked = [...rows].reverse().find((r) => r.rank != null && r.key !== drag);
    if (lastRanked) return key === lastRanked.key ? "below" : null;
    return key === over ? "above" : null;
  }
  return key === over ? (dropsBelow(rows, drag, over) ? "below" : "above") : null;
}

export function ReoptimizeOrderPanel({ follows, onFollowsChange, differs, rows, numbered, rank, onRankChange, heroName }: {
  /** The order is the preset order (on): the list can't be edited. */
  follows: boolean;
  onFollowsChange: (next: boolean) => void;
  /** The player's own order isn't the preset order. */
  differs: boolean;
  rows: readonly OrderRow[];
  /** The presets whose number shows (`numberedPresets`). */
  numbered: ReadonlySet<number>;
  rank: PriorityRank;
  onRankChange: (next: PriorityRank) => void;
  heroName: (uid: string) => string;
}) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const apply = (next: PriorityRank | null) => { if (next) onRankChange(next); };
  const markerOf = (key: string) => dropMarker(rows, drag, over, key);
  const end = () => { setDrag(null); setOver(null); };

  return (
    <section aria-label="Re-optimize order" className="flex flex-col gap-2 rounded-lg border border-cyan-400/25 bg-cyan-500/5 p-3 text-[12.5px]">
      <div className="text-zinc-400">Re-optimize order</div>
      <div className="flex items-center gap-2 text-white">
        <Switch checked={follows} onToggle={() => onFollowsChange(!follows)} label="Same order as the presets" />
        <span aria-hidden="true">Same order as the presets</span>
        {differs && <span className="text-amber-300">{DIFFERS_TEXT}</span>}
      </div>
      <p className="text-zinc-400">{follows ? FOLLOWS_HINT : REOPTIMIZE_ORDER_HINT}</p>
      {rows.length === 0 ? (
        <span className="italic text-zinc-400">No in-game preset.</span>
      ) : (
        // Following the presets, the list only repeats the Presets tab: folded.
        <details key={String(follows)} open={!follows}>
        <summary className="mb-1 w-fit cursor-pointer text-zinc-300 hover:text-white">{`${rows.length} preset${rows.length === 1 ? "" : "s"} in order`}</summary>
        <div role="list" className="flex flex-col gap-1">
          {rows.map((r) => {
            const target = markerOf(r.key);
            const name = r.name.trim() || "(unnamed)", label = `#${presetIdNum(r.num)} ${name}`;
            const onKey = (e: KeyboardEvent) => {
              if (e.key === "ArrowUp") { e.preventDefault(); apply(rankAfterStep(rank, rows, r.key, -1)); }
              else if (e.key === "ArrowDown") { e.preventDefault(); apply(rankAfterStep(rank, rows, r.key, 1)); }
            };
            return (
              <div
                key={r.key}
                role="listitem"
                draggable={!follows}
                data-order-row={r.key}
                onDragStart={(e: DragEvent) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", r.key);
                  setDrag(r.key);
                }}
                onDragOver={(e: DragEvent) => { if (drag != null) { e.preventDefault(); if (over !== r.key) setOver(r.key); } }}
                onDrop={(e: DragEvent) => {
                  e.preventDefault();
                  if (drag != null) apply(rankAfterDrop(rank, rows, drag, r.key));
                  end();
                }}
                onDragEnd={end}
                className={cx(
                  "relative flex h-7 items-center gap-1.5 rounded-md border px-1.5",
                  !follows && "cursor-grab",
                  target === "above" ? "border-cyan-300/90 bg-cyan-500/18 shadow-[0_-2px_0_#22d3ee]"
                    : target === "below" ? "border-cyan-300/90 bg-cyan-500/18 shadow-[0_2px_0_#22d3ee]"
                    : r.rank == null ? "border-dashed border-white/10 bg-transparent"
                    : "border-white/10 bg-white/3",
                )}
              >
                {!follows && (
                  <button
                    type="button"
                    onKeyDown={onKey}
                    aria-label={r.rank != null ? `Move ${label} (place ${r.rank}): arrow up or down` : `${label}, unranked: arrow up to rank it`}
                    className="w-3 shrink-0 text-[12.5px] leading-none text-white/65"
                  >
                    ⠿
                  </button>
                )}
                <span className="w-5 shrink-0 text-right text-[12px] text-white/65">{r.rank ?? "—"}</span>
                <span className={cx("min-w-0 flex-1 truncate", r.rank == null ? "text-white/65" : "text-white/90")} title={presetNumberTitle(presetIdNum(r.num))}>
                  <PresetNumber num={presetIdNum(r.num)} shown={numbered.has(r.num)} /> {name}
                </span>
                <span className={cx("shrink-0 truncate text-[12px]", r.heroUid ? "text-zinc-400" : "italic text-zinc-400")}>
                  {r.heroUid ? heroName(r.heroUid) : "no reference — not re-optimized"}
                </span>
                {!follows && r.rank != null && (
                  <button
                    type="button"
                    onClick={() => onRankChange(reorderRank(rank, r.key, null))}
                    aria-label={`Unrank ${label}`}
                    title="Unrank — last, with the lowest priority"
                    className="shrink-0 px-0.5 text-[12px] text-white/65 hover:text-white/80"
                  >
                    <CloseIcon className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        </details>
      )}
    </section>
  );
}
