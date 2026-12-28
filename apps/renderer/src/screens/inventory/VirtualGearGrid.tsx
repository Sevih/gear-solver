/**
 * Inventory gear grid — virtualized grid of gear tiles.
 */
import { memo, useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Character } from "@gear-solver/core";
import { cx } from "../../design/cx.js";
import { CharFace, EquipmentIcon, isFaceMissing } from "../../design/EquipmentIcon.js";
import type { UiPiece } from "../../design/adapter.js";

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

/** Icon-only grid tile — clicking it surfaces the full detail in the left
 *  ItemDetail panel. Keeping the tile down to ~96px lets us pack ~10 columns
 *  on a 1480px window instead of ~6 with the old name+stats card.
 *  Overlays:
 *    - top-left:  the wearer's face (`CharFace`, 35 px, as on the
 *                 Optimizer's result cards), their name on hover; an "E" badge
 *                 (white-on-black) when the wearer is unknown — missing
 *                 from the captured heroes, or no face image.
 *    - bottom-left, above the EquipmentIcon's own T<n> tier badge: the
 *                 in-game CT_Slot_Lock sprite, served at
 *                 /img/ui/inven/CT_Slot_Lock.webp.
 *    - top-right corner: amber check when the piece is in the Scrap value
 *                 card's selection (coexists with the exclusion style; the
 *                 rose "never used" mark steps left of it).
 *  The displayed piece is conveyed by a soft cyan halo (ring + outer glow)
 *  rather than a hard border so the focus reads as ambient light, not a frame. */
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
        "group relative grid place-items-center rounded-lg border-2 p-0 transition-all",
        // Selection halo: thicker (2px) cyan stroke hugging the tile edge,
        // plus a two-layer glow - a tight bright inner bloom for "shine"
        // and a wider soft aura around it. Lateral whitespace between
        // ring and art is removed by sizing the icon to fit the grid
        // column (see size below).
        active
          ? "border-cyan-300 bg-cyan-500/10 shadow-[0_0_8px_0_rgba(34,211,238,0.9),0_0_22px_4px_rgba(34,211,238,0.5)]"
          : highlight
            ? "border-emerald-400 bg-emerald-500/10"
            : excluded
            ? "border-rose-400/60 bg-rose-500/5"
            : "border-white/5 bg-white/[0.012] hover:border-white/15 hover:bg-white/3",
      )}
    >
      {/* Icon size tuned to grid column min (96px) minus the 4px border so
          the cyan stroke sits right on the icon's visual edge with no
          leftover lateral whitespace. Excluded pieces are dimmed. */}
      <EquipmentIcon piece={piece.iconPiece} size={92} className={highlight === false ? "opacity-25" : excluded ? "opacity-40" : undefined} />
      {/* Astral Prisms at stake: a fuchsia frame inside the tile's own border
          and a badge, above the art, so neither the dimming, the green
          highlight, the cyan halo nor the amber tick hides them. */}
      {prisms && (
        <>
          <span className="pointer-events-none absolute inset-0 rounded-md border-[3px] border-fuchsia-500 shadow-[inset_0_0_14px_2px_rgba(217,70,239,0.75)]" />
          <span className="pointer-events-none absolute bottom-0 right-0 z-10 flex h-7 items-center gap-0.5 rounded-br-md rounded-tl-md bg-fuchsia-600 px-1 text-[10px] font-bold leading-none text-white">
            {prismIcon ? <img src={`/img/items/${prismIcon}.webp`} alt="" className="h-5.5 w-5.5 object-contain" /> : "PRISM"}
            {prisms.length > 1 && `×${prisms.length}`}
          </span>
        </>
      )}
      {/* Top-right corner: the selection tick takes the very corner; the
          "never used" mark steps left of it when both show, so neither
          hides the other. The wearer's face lives on the left. */}
      {excluded && (
        <span
          title="Never used (right-click to allow)"
          className={cx("pointer-events-none absolute top-1 grid", selected ? "right-4" : "right-1", "h-4 w-4 place-items-center rounded-full bg-rose-500/85 text-[10px] font-bold leading-none text-white")}
        >
          ⊘
        </span>
      )}
      {selected && (
        <span
          title="Selected"
          className="pointer-events-none absolute -right-0.5 -top-0.5 z-10 grid h-3.5 w-3.5 place-items-center rounded-bl-md rounded-tr-md bg-amber-400 text-[9px] font-bold leading-none text-black"
        >
          ✓
        </span>
      )}
      {/* The wearer's face (35 px) sits on the icon's top-left art area, so
          it reads as an overlay on the gear, not a tile chrome. It stays
          clear of the right-hand corner (set icon, tick, never-used mark)
          and ends just above the lock. */}
      {equippedChar && !faceMissing ? (
        <CharFace
          charId={equippedChar.charId}
          name={wearerName!}
          title={`Equipped on ${wearerName}`}
          size={35}
          className="absolute left-1 top-0.5 rounded-full bg-black/60"
          onMissing={onFaceMissing}
        />
      ) : piece.equippedBy && (
        <span
          title={wearerName ? `Equipped on ${wearerName}` : "Equipped (hero not in the capture)"}
          className="absolute left-2.75 top-1 grid h-4 w-4 place-items-center bg-black/85 font-mono text-[9px] font-bold text-white"
        >
          E
        </span>
      )}
      {/* Lock sits between the wearer's face (bottom edge ~37 px from the
          tile's top) and the EquipmentIcon's own T<n> tier badge (top edge
          ~56 px from the bottom of a 92 px icon with stars): bottom-10 keeps
          it clear of both. */}
      {piece.locked && (
        <img
          src="/img/ui/inven/CT_Slot_Lock.webp"
          alt="Locked"
          className="pointer-events-none absolute left-2.5 bottom-10 h-4.5 w-4.5"
        />
      )}
    </button>
  );
});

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
export const TILE_SIZE = 96;
export const TILE_GAP = 4;
/** Rows mounted past each edge of the visible window. */
export const GRID_OVERSCAN = 4;
/** Column math: same packing logic as the old `repeat(auto-fill, minmax(96px, 1fr))`.
 *  Min 1 column so the math doesn't blow up before the first ResizeObserver
 *  callback fires (width=0 at first paint). */
export function gridColumns(width: number): number {
  return Math.max(1, Math.floor((width + TILE_GAP) / (TILE_SIZE + TILE_GAP)));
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
    estimateSize: () => TILE_SIZE + TILE_GAP,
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
                  height: vrow.size,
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
