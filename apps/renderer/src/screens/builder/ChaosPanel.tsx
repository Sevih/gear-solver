/**
 * Builder Chaos panel — the reactor lines and module effects the solve asks
 * for, as two ordered lists (mock-up validated by sevih, 16/12 14:03; it
 * replaced the T1–T3 tier buttons). Tick what you want; drag the ⠿ handle
 * (or press ↑ / ↓ on it) to order by preference, first = best. The number
 * shown is the place the solve weighs a reactor line by (3, 2, then 1; a
 * reco's tied lines share one; a line not available takes none — R-149) and the
 * order in which it looks for a module effect. The letter is the best rank
 * available to the solve; what no available piece carries sits at the end,
 * greyed, and doesn't move.
 * « Load reco » fills it from the reco's Chaos part alone; Clear empties it.
 */
import { useState, type Dispatch, type DragEvent, type KeyboardEvent } from "react";
import type { GameData } from "@gear-solver/core";
import { GameText } from "../../design/GameText.js";
import { cx } from "../../design/cx.js";
import { CHAOS_CLASS_LABEL } from "../../lib/chaos/chaosView.js";
import {
  chaosPanelRows, dropsBelow, orderAfterDrop, orderAfterStep, type ChaosRanks, type ChaosRow,
} from "../../lib/chaos/chaosPanel.js";
import type { ChaosPrefs } from "../../lib/chaos/chaosPrefs.js";
import type { SolverAction } from "../../lib/solver/builderFilters.js";
import { Panel } from "./Panel.js";

export { reactorTokenLabel } from "../../lib/chaos/chaosPanel.js";

type ListKind = "line" | "module";

const NO_RANKS: ChaosRanks = { reactor: new Map(), module: new Map() };

export function ChaosPanel({
  chaos, game, heroClass, available = NO_RANKS, owned = available, onLoadReco, dispatch,
}: {
  chaos: ChaosPrefs | undefined;
  game: GameData | null;
  /** The hero's class (`CCT_*`): the module effects offered. Null → every
   *  class's, each row naming its class. */
  heroClass: string | null;
  /** Best rank per reactor line and module effect (`chaosBestRanks`) among the
   *  pieces the solve may take (`availableChaos`), then among all owned. */
  available?: ChaosRanks;
  owned?: ChaosRanks;
  /** Load the reco's Chaos part alone; absent → no button. */
  onLoadReco?: () => void;
  dispatch: Dispatch<SolverAction>;
}) {
  const { lines, modules } = chaosPanelRows(game, heroClass, chaos, available, owned);
  const cls = heroClass ? CHAOS_CLASS_LABEL[heroClass] ?? null : null;
  const [drag, setDrag] = useState<{ kind: ListKind; key: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const reorder = (kind: ListKind, order: string[] | null) => {
    if (!order) return;
    dispatch(kind === "line" ? { type: "setChaosReactorOrder", tokens: order } : { type: "setChaosModuleOrder", effects: order });
  };
  const list = (kind: ListKind, rows: ChaosRow[]) => rows.map((r) => (
    <ChaosRowView
      key={r.key}
      kind={kind}
      row={r}
      dropTarget={drag != null && drag.kind === kind && over === r.key && drag.key !== r.key && r.pos != null
        ? (dropsBelow(rows, drag.key, r.key) ? "below" : "above")
        : null}
      onToggle={() => dispatch(kind === "line" ? { type: "toggleChaosReactorLine", token: r.key } : { type: "toggleChaosModule", effect: r.key })}
      onDragStart={() => setDrag({ kind, key: r.key })}
      onDragOver={() => { if (drag?.kind === kind && over !== r.key) setOver(r.key); }}
      onDrop={() => {
        if (drag?.kind === kind) reorder(kind, orderAfterDrop(rows, drag.key, r.key));
        setDrag(null);
        setOver(null);
      }}
      onDragEnd={() => { setDrag(null); setOver(null); }}
      onStep={(by) => reorder(kind, orderAfterStep(rows, r.key, by))}
      canDrop={drag != null && drag.kind === kind}
    />
  ));

  return (
    <Panel
      title={cls ? `Chaos · ${cls}` : "Chaos"}
      hint="Tick the reactor lines and module effects you want, and drag the ⠿ handle to order them by preference (first = best; ↑ / ↓ on the handle work too). The number is the place the solver weighs a line by: the available reactor whose lines best fill your places wins (place 1 weighs 3, place 2 weighs 2, the others 1; lines a reco put on the same level share a number and weigh the same; a line no available reactor carries takes no place). For the module, the hero's class's module carrying the first effect available, at its best level. The letter is the best rank available for this solve: not on a hero you don't take from, not reserved, not excluded. What isn't available sits at the end, greyed. Nothing ticked: the reactor that scores best for the solve, the module of best level."
      hintWidth={340}
      action={(
        <span className="flex items-center gap-1">
          {onLoadReco && (
            <button
              type="button"
              onClick={onLoadReco}
              title="Fill the Chaos picks from the hero's Outerpedia reco (its Chaos part only)."
              className="rounded-md border border-white/12 px-1.5 py-0.5 text-[10.5px] text-white/85 hover:bg-white/8"
            >
              Load reco
            </button>
          )}
          <button type="button" onClick={() => dispatch({ type: "clearChaos" })} className="px-1 text-[10.5px] text-white/60 hover:text-white">
            Clear
          </button>
        </span>
      )}
      width="w-[40rem]"
    >
      <div className="grid max-h-[70vh] grid-cols-2 gap-3 overflow-y-auto pr-1 text-[11px]">
        <div role="list" aria-label="Reactor lines" className="flex min-w-0 flex-col gap-1">
          <h3 className="text-[10px] font-medium uppercase tracking-wider text-white/80">Reactor lines</h3>
          {list("line", lines)}
        </div>
        <div role="list" aria-label="Module effects" className="flex min-w-0 flex-col gap-1">
          <h3 className="text-[10px] font-medium uppercase tracking-wider text-white/80">Module effects</h3>
          {modules.length === 0 ? <p className="text-white/60">No module effect in the game data.</p> : list("module", modules)}
        </div>
      </div>
    </Panel>
  );
}

function ChaosRowView({ kind, row, dropTarget, canDrop, onToggle, onDragStart, onDragOver, onDrop, onDragEnd, onStep }: {
  kind: ListKind;
  row: ChaosRow;
  /** Where the dragged row would land, null when this row isn't a target. */
  dropTarget: "above" | "below" | null;
  canDrop: boolean;
  onToggle: () => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
  onStep: (by: -1 | 1) => void;
}) {
  const plain = kind === "line" ? row.text : row.text.replace(/<[^>]+>/g, "");
  const draggable = row.available;
  const carrier = kind === "line" ? "reactor with this line" : "module with this effect";
  const missing = row.owned
    ? `no ${carrier} is available for this solve${row.ownedRank ? ` (best owned: ${row.ownedRank.letter})` : ""}`
    : `you don't own a ${carrier}`;
  const title = row.orphan
    ? (row.note ? `Wanted, but ${row.note} — untick to drop it` : `Wanted, but ${missing} — untick to drop it`)
    : !row.available ? `${missing[0]!.toUpperCase()}${missing.slice(1)}`
    : `Best available: ${row.rank?.letter ?? "?"}${row.ownedRank ? ` (best owned: ${row.ownedRank.letter}, not available for this solve)` : ""} — drag to reorder, tick to want it`;
  const onKey = (e: KeyboardEvent) => {
    if (row.pos == null) return;
    if (e.key === "ArrowUp") { e.preventDefault(); onStep(-1); }
    else if (e.key === "ArrowDown") { e.preventDefault(); onStep(1); }
  };
  return (
    <div
      role="listitem"
      draggable={draggable}
      onDragStart={(e: DragEvent) => {
        if (!draggable) { e.preventDefault(); return; }
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", row.key);
        onDragStart();
      }}
      onDragOver={(e: DragEvent) => { if (canDrop && row.pos != null) { e.preventDefault(); onDragOver(); } }}
      onDrop={(e: DragEvent) => { e.preventDefault(); onDrop(); }}
      onDragEnd={onDragEnd}
      title={title}
      className={cx(
        "flex items-center gap-1.5 rounded-md border px-1.5",
        kind === "line" ? "h-7" : "min-h-11 py-1",
        dropTarget === "above" ? "border-cyan-300/90 bg-cyan-500/18 shadow-[0_-2px_0_#22d3ee]"
          : dropTarget === "below" ? "border-cyan-300/90 bg-cyan-500/18 shadow-[0_2px_0_#22d3ee]"
          : row.orphan ? "border-amber-400/55 bg-amber-500/10"
          : !row.available ? "border-dashed border-white/10 bg-transparent"
          : row.wanted ? "border-cyan-400/55 bg-cyan-500/10"
          : "border-white/10 bg-white/3",
        draggable ? "cursor-grab" : "cursor-not-allowed",
      )}
    >
      <button
        type="button"
        tabIndex={row.pos != null ? 0 : -1}
        onKeyDown={onKey}
        aria-label={row.pos != null ? `Move ${plain} (place ${row.pos}): arrow up or down` : `${plain}: tick it to place it`}
        className={cx("w-3 shrink-0 text-[12px] leading-none text-white/45", !draggable && "invisible")}
      >
        ⠿
      </button>
      <span className="w-4 shrink-0 text-right font-mono text-[10px] text-white/50">{row.pos ?? ""}</span>
      <input
        type="checkbox"
        checked={row.wanted}
        disabled={!row.available && !row.wanted}
        onChange={onToggle}
        aria-label={`Want ${plain}`}
        className="m-0 shrink-0 accent-cyan-400"
      />
      <span className={cx(
        "min-w-0 flex-1",
        kind === "line" && "truncate",
        row.orphan ? "text-amber-100" : !row.available ? "text-white/40" : row.wanted ? "text-cyan-50" : "text-white/90",
      )}>
        {kind === "line" ? row.text : <GameText text={row.text} />}
        {row.note && <span className="ml-1 text-[10px] italic text-white/50">({row.note})</span>}
      </span>
      <span
        className="min-w-7 shrink-0 text-right font-mono text-[10.5px] font-semibold"
        style={{ color: row.rank ? row.rank.color : "#52525b" }}
      >
        {row.available ? row.rank?.letter ?? "?" : "—"}
      </span>
    </div>
  );
}
