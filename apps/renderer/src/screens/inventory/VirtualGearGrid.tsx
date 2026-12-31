/**
 * Inventory gear grid — virtualized grid of gear tiles.
 */
import { memo, useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Character } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import { CharFace, EquipmentIcon, isFaceMissing, StatIcon } from "../../design/EquipmentIcon.js";
import type { UiPiece } from "../../design/adapter.js";
import { shortLines } from "../../lib/inventory/sortOutRows.js";
import { statLong } from "../../design/gearCardText.js";
import { LineShort } from "./SortOutView.js";

/** Common props for the grid card — parent passes the resolved
 *  `equippedChar` (looked up once via the `charsByUid` Map in the screen)
 *  + a stable `onSelect(id)` callback so `memo` actually skips renders
 *  when scrolling / filtering / selecting a different row. */
interface GearItemProps {
  piece: UiPiece;
  equippedChar: Character | null;
  active: boolean;
  onSelect: (id: string) => void;
  /** Globally excluded from the solver (right-click toggles it). */
  excluded?: boolean;
  /** Stable handler (App-owned, useCallback) so the memo stays effective. */
  onToggleExclude?: (id: string) => void;
  /** In the Scrap value card's selection (Ctrl+click toggles it). */
  selected?: boolean;
  /** Stable handler (screen-owned, useCallback), same as `onToggleExclude`. */
  onToggleSelect?: (id: string) => void;
  /** While a Scrap rule is highlighted: whether it offers this piece (green
   *  outline) or not (dimmed). Only shown: the clicks don't change. */
  highlight?: boolean;
  /** Warn that the piece carries Astral Prisms (Scrap). */
  warnPrisms?: boolean;
}

/** A piece's card: what tells it apart is written on it, the full detail is one
 *  click away in `ItemDetail`. On top the art, "+15 R9 T4 6★", then its set or
 *  unique effect, its class and the game's lock; the wearer's face (35 px) on
 *  the right, an "E" when the wearer is unknown (missing from the captured
 *  heroes, or no face image). Below, `TileStats`. A Chaos piece has its lines
 *  beside the art instead. The amber tick (selected) and the rose mark (never
 *  used) stand on the same line as the class: nothing covers the art. */
export const GearTile = memo(function GearTile({ piece, equippedChar, active, onSelect, excluded, onToggleExclude, selected, onToggleSelect, highlight, warnPrisms }: GearItemProps) {
  // Ctrl+click toggles the selection without touching the panel; a plain
  // click goes to the screen, which decides (selection mode or not).
  const onClick = useCallback((e: MouseEvent) => {
    if (onToggleSelect && (e.ctrlKey || e.metaKey)) onToggleSelect(piece.id);
    else onSelect(piece.id);
  }, [onSelect, onToggleSelect, piece.id]);
  // Right-click toggles global solver exclusion — the discoverable surface is
  // the detail panel's button, this is the power-user shortcut.
  // The face of this wearer failed to load: the "E" stands in for it. Known
  // for the session (`isFaceMissing`, shared by every tile: no new request);
  // the state only re-renders this tile on its own first failure.
  const [missingFaceOf, setMissingFaceOf] = useState<number | null>(null);
  const faceMissing = equippedChar != null && (missingFaceOf === equippedChar.charId || isFaceMissing(equippedChar.charId));
  const wearerCharId = equippedChar?.charId ?? null;
  const onFaceMissing = useCallback(() => setMissingFaceOf(wearerCharId), [wearerCharId]);
  const wearerName = equippedChar ? (equippedChar.name ?? `#${equippedChar.charId}`) : null;
  const onCtx = useCallback((e: MouseEvent) => {
    if (!onToggleExclude) return;
    e.preventDefault();
    onToggleExclude(piece.id);
  }, [onToggleExclude, piece.id]);
  const prisms = warnPrisms ? piece.prisms : undefined;
  const prismIcon = prisms?.find((p) => p.icon)?.icon;
  const chaos = piece.chaosLines != null;
  const effect = piece.effectIcon ?? piece.setIcon;
  const marks = (
    <>
      {effect && <img src={`/img/ui/effect/${effect}.webp`} alt="" className="h-5 w-5 object-contain" loading="lazy" draggable={false} />}
      {piece.classLimit && <img src={`/img/ui/class/IG_Turn_Class_${piece.classLimit}.webp`} alt={piece.classLimit} title={`${piece.classLimit} only`} className="h-5 w-5 object-contain" loading="lazy" draggable={false} />}
      {piece.locked && <img src="/img/ui/inven/CT_Slot_Lock.webp" alt="Locked" title="Locked in the game" className="h-4 w-4 object-contain" />}
      {selected && <span title="Selected" className="grid h-4 w-4 place-items-center rounded-sm bg-amber-400 text-[12px] font-bold leading-none text-black">✓</span>}
      {excluded && <span title="Never used (right-click to allow)" className="grid h-4 w-4 place-items-center rounded-full bg-rose-500 text-[12px] font-bold leading-none text-white">⊘</span>}
    </>
  );
  const face = equippedChar && !faceMissing ? (
    <CharFace charId={equippedChar.charId} name={wearerName!} title={`Equipped on ${wearerName}`} size={35} className="rounded-full bg-black/60" onMissing={onFaceMissing} />
  ) : piece.equippedBy && (
    <span title={wearerName ? `Equipped on ${wearerName}` : "Equipped (hero not in the capture)"} className="grid h-5 w-5 shrink-0 place-items-center rounded-sm bg-white/10 text-[12px] font-bold text-white">
      E
    </span>
  );
  return (
    <button
      onClick={onClick}
      onContextMenu={onCtx}
      title={[
        piece.name,
        prisms && `CARRIES ${prisms.length === 1 ? "AN ASTRAL PRISM" : `${prisms.length} ASTRAL PRISMS`} (${prisms.map((p) => p.title).join(", ")})`,
        !!piece.uses?.length && `in ${piece.uses.join(", ")}`,
        selected && "selected (Ctrl+click to unselect)",
        excluded && "never used (right-click to allow)",
      ].filter(Boolean).join(" — ")}
      className={cx(
        "group relative min-w-0 rounded-lg border-2 px-2 py-1.5 text-left transition-colors",
        active
          ? "border-cyan-300 bg-cyan-500/10"
          : highlight
            ? "border-emerald-400 bg-emerald-500/10"
            : excluded
            ? "border-rose-400/60 bg-rose-500/5"
            : "border-white/7 bg-white/[0.02] hover:border-white/20 hover:bg-white/5",
      )}
    >
      <span className={cx("flex h-full w-full flex-col gap-1.5", highlight === false ? "opacity-25" : excluded && "opacity-50")}>
        <span className="flex items-start gap-2">
          <EquipmentIcon piece={piece.iconPiece} size={44} detail="mini" />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            {!chaos && <TileLevel piece={piece} />}
            {chaos ? <TileChaos piece={piece} /> : <span className="flex items-center gap-1">{marks}</span>}
          </span>
          {face}
        </span>
        {chaos ? <span className="mt-auto flex items-center gap-1">{marks}</span> : <TileStats piece={piece} />}
      </span>
      {/* Astral Prisms at stake: a fuchsia frame inside the tile's own border
          and a badge, above the art, so neither the dimming, the green
          highlight, the cyan halo nor the amber tick hides them. */}
      {prisms && (
        <>
          <span className="pointer-events-none absolute inset-0 rounded-md border-2 border-fuchsia-500 shadow-[inset_0_0_14px_2px_rgba(217,70,239,0.75)]" />
          <span className="pointer-events-none absolute bottom-0 right-0 z-10 flex h-7 items-center gap-0.5 rounded-br-md rounded-tl-md bg-fuchsia-600 px-1 text-[12px] font-bold leading-none text-white">
            {prismIcon ? <img src={`/img/items/${prismIcon}.webp`} alt="" className="h-5.5 w-5.5 object-contain" /> : "PRISM"}
            {prisms.length > 1 && `×${prisms.length}`}
          </span>
        </>
      )}
    </button>
  );
});

/** "+15 R9 T4 6★": enhance, reforges done, breakthrough, stars; what is at zero is left out. */
function TileLevel({ piece }: { piece: UiPiece }) {
  return (
    <span className="flex items-baseline gap-1.5 whitespace-nowrap text-[12.5px] leading-4 text-white/75" title={`+${piece.enhance} · ${piece.reforge.n} of ${piece.reforge.max} reforges · breakthrough ${piece.bt} · ${piece.stars}★${piece.singularity ? " · ascended" : ""}`}>
      <span className={cx("font-semibold", piece.singularity ? "text-fuchsia-300" : "text-white")}>+{piece.enhance}</span>
      {piece.reforge.n > 0 && <span>R{piece.reforge.n}</span>}
      {piece.bt > 0 && <span>T{piece.bt}</span>}
      <span>{piece.stars}★</span>
    </span>
  );
}

const Value = ({ stat, title, main = false, children }: { stat: string; title: string; main?: boolean; children: ReactNode }) => (
  <span title={title} className={cx("flex min-w-0 items-center gap-1 whitespace-nowrap tabular-nums", main ? "font-semibold text-white" : "text-white/85")}>
    <StatIcon stat={stat} size={14} title={null} />
    {children}
  </span>
);

/** The main rolls, then the substats (or the gems of a talisman / EE). */
function TileStats({ piece }: { piece: UiPiece }) {
  if (piece.gemSlots) {
    return (
      <span className="mt-auto flex items-center gap-1 text-[12.5px]">
        {piece.main.map((m, i) => <Value key={i} main stat={m.stat} title={`${m.name ?? statLong(m.stat)} ${m.value}`}>{m.value}</Value>)}
        <span className="flex gap-0.5">
          {piece.gemSlots.map((s, i) => s.gem
            ? <img key={i} src={`/img/items/TI_GEM_${s.gem.type}_${s.gem.level}.webp`} alt="" title={`Lv ${s.gem.level} · ${statLong(s.gem.stat)} +${s.gem.value}${s.gem.percent ? "%" : ""}`} className="h-6 w-6 object-contain" loading="lazy" draggable={false} />
            : <span key={i} title={s.unlocked ? "Empty gem slot" : "Locked: opens at +5"} className={cx("m-0.5 h-5 w-5 rounded-sm border border-dashed", s.unlocked ? "border-white/30" : "border-white/10")} />)}
        </span>
      </span>
    );
  }
  return (
    <span className="mt-auto grid grid-cols-[60px_1fr] gap-1.5 text-[12.5px] leading-[18px]">
      <span className="min-w-0">
        {piece.main.map((m, i) => <Value key={i} main stat={m.stat} title={`${m.name ?? statLong(m.stat)} ${m.value}`}>{m.value}</Value>)}
      </span>
      <span className="grid min-w-0 grid-cols-2 gap-x-1 border-l border-white/10 pl-2">
        {piece.subs.map((s, i) => <Value key={i} stat={s.stat} title={`${statLong(s.stat)} ${s.value}${s.reforges > 0 ? `, ${s.reforges} from reforges` : ""}`}>{s.value}</Value>)}
      </span>
    </span>
  );
}

/** A reactor's lines in short, a module's effect in its own words. */
function TileChaos({ piece }: { piece: UiPiece }) {
  const lines = shortLines(piece);
  if (lines.length === 0) return <span className="text-[12.5px] text-white/65">Not read</span>;
  return (
    <span className="block min-w-0 text-[12.5px] leading-[17px] text-white">
      {lines.map((l, i) => l.label
        ? <LineShort key={i} line={l} />
        : <span key={i} title={l.title} className="line-clamp-3">{l.rank && <b className="mr-1" style={{ color: l.rank.color }}>{l.rank.letter}</b>}{l.title}</span>)}
    </span>
  );
}

// ── virtualized grid ────────────────────────────────────────────────────
/** Row-virtualized tile grid built on @tanstack/react-virtual. Columns are
 *  derived from the live container width (ResizeObserver) so the grid
 *  reflows when the side panels open/close or the window resizes. Only the
 *  visible rows + a small overscan window are mounted as React subtrees,
 *  which keeps DOM/JS footprint flat regardless of inventory size — the
 *  legacy non-virtualized grid mounted every GearTile up-front, which
 *  ballooned past 2k mounted components on heavy inventories. The window is
 *  the scroll container's height, so it needs a bounded parent (App's `main`
 *  has a fixed height): an auto-height container grows to the whole list and
 *  every row is "visible" again. */
/** The narrowest card: mains beside four substats. */
export const TILE_WIDTH = 212;
export const TILE_HEIGHT = 104;
export const TILE_GAP = 6;
/** Rows mounted past each edge of the visible window. */
export const GRID_OVERSCAN = 4;
/** Column math: same packing logic as the old `repeat(auto-fill, minmax(212px, 1fr))`.
 *  Min 1 column so the math doesn't blow up before the first ResizeObserver
 *  callback fires (width=0 at first paint). */
export function gridColumns(width: number): number {
  return Math.max(1, Math.floor((width + TILE_GAP) / (TILE_WIDTH + TILE_GAP)));
}
/** The row holding `id`, -1 when it isn't listed. */
export function gridRowOf(items: readonly { id: string }[], id: string, cols: number): number {
  const i = items.findIndex((p) => p.id === id);
  return i < 0 ? -1 : Math.floor(i / cols);
}
export function VirtualGearGrid({
  items, selectedId, onSelect, charsByUid, excludedPieces, onToggleExclude, selection, onToggleSelect, highlighted, warnPrisms, scrollTo = null, onScrolled,
}: {
  items: UiPiece[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  charsByUid: Map<string, Character>;
  excludedPieces?: Set<string>;
  onToggleExclude?: (id: string) => void;
  selection?: Set<string>;
  onToggleSelect?: (id: string) => void;
  /** The pieces of the highlighted Scrap rule, the others dimmed; absent = none highlighted. */
  highlighted?: Set<string>;
  /** Mark the pieces carrying Astral Prisms (Scrap). */
  warnPrisms?: boolean;
  /** A piece to bring into view once, then `onScrolled`. */
  scrollTo?: string | null;
  onScrolled?: () => void;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // ResizeObserver keeps `width` synced to the scroll container. We can't
  // rely on a one-shot measurement because layout shifts (filter modal
  // open/close, devtools dock toggle, …) all change available space.
  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const obs = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const cols = gridColumns(width);
  const rowCount = Math.ceil(items.length / cols);
  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => TILE_HEIGHT + TILE_GAP,
    overscan: GRID_OVERSCAN,
  });
  // Once the width is known: the columns, so the piece's row, depend on it.
  useEffect(() => {
    if (!scrollTo || width === 0) return;
    const row = gridRowOf(items, scrollTo, cols);
    if (row >= 0) virtualizer.scrollToIndex(row, { align: "center" });
    onScrolled?.();
  }, [scrollTo, width, items, cols, virtualizer, onScrolled]);

  return (
    <div ref={parentRef} className="mt-2 flex-1 min-h-0 overflow-y-auto pr-1">
      {items.length === 0 ? (
        <div className="rounded-lg border border-white/5 bg-white/[0.012] px-6 py-12 text-center text-[13px] text-white">
          No piece matches the current filters.
        </div>
      ) : (
        <div style={{ height: `${virtualizer.getTotalSize()}px`, position: "relative", width: "100%" }}>
          {virtualizer.getVirtualItems().map((vrow) => {
            const start = vrow.index * cols;
            const rowItems = items.slice(start, start + cols);
            return (
              <div
                key={vrow.key}
                style={{
                  position: "absolute",
                  top: vrow.start,
                  left: 0,
                  width: "100%",
                  height: TILE_HEIGHT,
                  display: "grid",
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  gap: `${TILE_GAP}px`,
                }}
              >
                {rowItems.map((p) => {
                  const ec = p.equippedBy ? charsByUid.get(p.equippedBy) ?? null : null;
                  return (
                    <GearTile
                      key={p.id}
                      piece={p}
                      equippedChar={ec}
                      active={p.id === selectedId}
                      onSelect={onSelect}
                      excluded={excludedPieces?.has(p.id) ?? false}
                      onToggleExclude={onToggleExclude}
                      selected={selection?.has(p.id) ?? false}
                      onToggleSelect={onToggleSelect}
                      highlight={highlighted?.has(p.id)}
                      warnPrisms={warnPrisms}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
