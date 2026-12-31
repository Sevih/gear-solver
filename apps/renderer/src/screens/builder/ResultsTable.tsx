/**
 * Builder results table — virtualized, sortable result rows with the column
 * heatmap and the columns menu.
 */
import { targetLabel } from "./TargetPanel.js";
import { GIVEN_BUFFS } from "../../lib/solver/givenBuffs.js";
import { SINGULARITY_MODE, fightOf, passivesAgainst, targetMode } from "../../lib/solver/target.js";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { DEFAULT_RULES, gameRulesOf, type GameData, type GearPiece } from "@gear-solver/core";
import { StatIcon } from "../../design/EquipmentIcon.js";
import { Pill } from "../../design/Chips.js";
import { cx } from "../../design/cx.js";
import type { DmgSkillInfo } from "../../lib/dmgSkill.js";
import type { SolveBuild } from "../../lib/solver/types.js";
import { changedSlotCount } from "../../lib/buildDiff.js";
import type { MinMax } from "../../lib/solver/builderFilters.js";
import { usePersistedState } from "../../hooks/usePersistedState.js";
import { useClickOutside } from "./useClickOutside.js";
import { SOLVER_STATS, SKILL_SCALED_RATINGS, ratingTitle, TABLE_RATINGS, statColumnsOfKey, statHeaderTooltip, visibleStatKey } from "./statColumns.js";
import type { ArmorSetEntry } from "./catalogs.js";
import { critCellParts, critCellTitle, critRawOf } from "./critCell.js";
import type { ReforgeContext } from "../../lib/solver/reforge.js";
import { countedPassivesOfBuild, countedPassivesTitle, type CountedPassive } from "../../lib/singularityPassives.js";
import { num } from "../../lib/format.js";
import { buildTodoOf, buildTodoTitle, type BuildTodo } from "./buildTodo.js";
import { CaretIcon, PinIcon } from "../../design/Icons.js";

/* ─────────────────────────────────────────────────────────────────────────
 * Middle area — results table + right sidebar
 * ───────────────────────────────────────────────────────────────────────── */
/** Header dropdown to show/hide result columns. Stats default to the first 8
 *  visible, ratings + Score + Swaps default on; a column targeted by an active
 *  stat filter is force-shown (locked) so you can't hide what you're filtering
 *  on. Preferences persist via the parent's `colPrefs`. */
function ColumnsMenu({
  statFilters, colPrefs, onToggle, onReset, open, onOpenChange,
}: {
  statFilters: Record<string, MinMax>;
  colPrefs: Record<string, boolean>;
  onToggle: (key: string, def: boolean) => void;
  onReset: () => void;
  /** Controlled open state — lifted to the table so a right-click on any
   *  column header (not just the toolbar button) can open the menu. */
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const ref = useClickOutside<HTMLDivElement>(open, () => onOpenChange(false));
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onOpenChange(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);
  const items: Array<{ key: string; label: string; iconKey: string | null; def: boolean; forced: boolean }> = [
    { key: "wpn", label: "Weapon effect", iconKey: null, def: true, forced: false },
    { key: "acc", label: "Accessory effect", iconKey: null, def: true, forced: false },
    ...SOLVER_STATS.map((s, i) => {
      const b = statFilters[s.key];
      return { key: s.key, label: s.label, iconKey: s.iconKey, def: i < 8, forced: b != null && (b.min != null || b.max != null) };
    }),
    ...TABLE_RATINGS.map((r) => ({ key: r.key, label: r.label, iconKey: null, def: true, forced: false })),
    { key: "score", label: "Score", iconKey: null, def: true, forced: false },
    { key: "upg", label: "Swaps", iconKey: null, def: true, forced: false },
    { key: "todo", label: "To do", iconKey: null, def: true, forced: false },
  ];
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
        title="Show / hide columns — also opens on right-click of any column header."
        className="flex items-center gap-1 rounded border border-white/10 bg-white/4 px-2 py-0.5 text-[9.5px] uppercase tracking-wider text-white/60 hover:text-white"
      >
        columns <CaretIcon open={open} />
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-44 rounded-lg border border-white/10 bg-bg-elev-1 p-2 shadow-2xl shadow-black/70">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[9px] font-semibold uppercase tracking-wider text-white/65">Visible columns</span>
            <button type="button" onClick={onReset} className="text-[10px] text-cyan-300 hover:text-cyan-200">reset</button>
          </div>
          <div className="max-h-72 overflow-y-auto">
            {items.map((it) => {
              const checked = it.forced || (colPrefs[it.key] ?? it.def);
              return (
                <label
                  key={it.key}
                  title={it.forced ? "Forced visible — an active filter targets this column." : undefined}
                  className={cx(
                    "flex items-center gap-2 rounded px-1 py-0.5 text-[11px]",
                    it.forced ? "opacity-60" : "cursor-pointer hover:bg-white/5",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={it.forced}
                    onChange={() => onToggle(it.key, it.def)}
                    className="h-3 w-3 shrink-0 accent-cyan-400"
                  />
                  {it.iconKey && <StatIcon stat={it.iconKey} size={12} />}
                  <span className="truncate text-white/80">{it.label}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** A right-clicked stat / rating / CP cell — the threshold menu's bound goes
 *  to `setStatFilter` (stat) or `setRatingFilter` (rating, CP included). */
export interface CellMenuCell {
  kind: "stat" | "rating";
  key: string;
  /** The value as the cell prints it (`roundDisplay`) — what the menu shows. */
  value: number;
  /** The unrounded value (crit: the sheet's, bounded at 100 — the one the
   *  engine's `critRate` bound compares); the bound set derives from it
   *  (`cellThresholdBound`). Absent → `value`. */
  raw?: number;
  unit: string;
}
/** Where a right-click on a result row opened its menu: the row (its index in
 *  the original `builds`, the pin payload) and, on a value cell, that cell. */
export interface CellMenuTarget {
  x: number;
  y: number;
  index: number;
  /** Null on a cell without a value (sets, effects, score…): no threshold. */
  cell: CellMenuCell | null;
}
type OpenCellMenu = (e: MouseEvent, index: number, cell: CellMenuCell | null) => void;

/** Right-click menu on a result row: on a value cell "Min ≥ v" / "Max ≤ v"
 *  set that bound on the column (the other bound stays) and re-solve; on any
 *  cell "Pin for compare" pins the row (the pinned row: unpins it). Closes on
 *  Cancel, Escape or an outside click. Fixed at the click point, kept on
 *  screen. */
export function CellMenu({
  target, pinned = false, onPick, onTogglePin, onUseForTeam, onClose,
}: {
  target: CellMenuTarget;
  /** The right-clicked row is the pinned one — the entry unpins it. */
  pinned?: boolean;
  /** Absent → no threshold entries. */
  onPick?: (bound: "min" | "max") => void;
  /** Absent → no pin entry. */
  onTogglePin?: () => void;
  /** Team context: retain the row as the member's build. Absent → no entry. */
  onUseForTeam?: () => void;
  onClose: () => void;
}) {
  const ref = useClickOutside<HTMLDivElement>(true, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const cell = onPick ? target.cell : null;
  const shown = cell ? `${cell.value}${cell.unit}` : "";
  const item = "block w-full rounded px-2 py-0.5 text-left hover:bg-white/8";
  // Kept on screen: 28 px per entry (84 for the three of the threshold menu).
  const height = 28 * ((cell ? 2 : 0) + (onTogglePin ? 1 : 0) + (onUseForTeam ? 1 : 0) + 1);
  // `window` is absent in a static render (tests) — no clamp there.
  const vw = typeof window === "undefined" ? Infinity : window.innerWidth;
  const vh = typeof window === "undefined" ? Infinity : window.innerHeight;
  return (
    <div
      ref={ref}
      role="menu"
      style={{ left: Math.min(target.x, vw - 136), top: Math.min(target.y, vh - height) }}
      className="fixed z-40 w-32 rounded-lg border border-white/10 bg-bg-elev-1 p-1 font-mono text-[11px] tabular-nums text-white/85 shadow-2xl shadow-black/70"
    >
      {cell && onPick && (
        <>
          <button type="button" role="menuitem" className={item} onClick={() => onPick("min")}>Min ≥ {shown}</button>
          <button type="button" role="menuitem" className={item} onClick={() => onPick("max")}>Max ≤ {shown}</button>
        </>
      )}
      {onTogglePin && (
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={pinned}
          className={item}
          title={pinned ? "Unpin this build (closes the comparison)" : "Pin this build, then select another row to compare them side by side. It stays through your next solves: each one keeps its pieces, but picks its gems and Chaos pieces again"}
          onClick={onTogglePin}
        >
          {pinned ? "Unpin compare" : "Pin for compare"}
        </button>
      )}
      {onUseForTeam && (
        <button type="button" role="menuitem" className={item} title="Retain this build for the team member and go back to the Teams tab" onClick={onUseForTeam}>
          Use for team
        </button>
      )}
      <button type="button" role="menuitem" className={cx(item, "text-white/55")} onClick={onClose}>Cancel</button>
    </div>
  );
}

export function ResultsTable({
  builds, selectedIdx, onSelect, solving, error, emptyReason, heldReason = null, setsReason = null, solvedEmpty = false, passivesReason = null, brokenSetsEmpty, filteredOut, statFilters, rows, onRowsChange,
  pieceByUid, heroUid, armorSets, game, heatmap, dmgSkill, reforge, onThreshold, pinned = null, onTogglePin, onUseForTeam,
}: {
  builds: SolveBuild[];
  /** Picked hero's best-skill factor — names the winning skill in the
   *  Dmg/DmgS headers (badge + tooltip), flags the ×1.00 fallback. */
  dmgSkill: DmgSkillInfo | null;
  selectedIdx: number | null;
  onSelect: (i: number | null) => void;
  solving: boolean;
  error: string | null;
  /** Why the last solve returned nothing (e.g. a slot pool collapsed to 0
   *  after filters). Null → show the generic "pick a hero" hint instead. */
  emptyReason: string | null;
  /** The pieces asked for that a preset ranked above holds, when that is why. */
  heldReason?: string | null;
  /** The sets required can't fit in the armor slots left empty
   *  (`emptySlotsSetsReason`). */
  setsReason?: string | null;
  /** A solve went to its end and found nothing (`passivesReason` may say why). */
  solvedEmpty?: boolean;
  /** The last solve found nothing while the team passives count in some
   *  maximums (`passivesOverMax`). */
  passivesReason?: string | null;
  /** The last solve searched every slot but "Allow broken sets" off rejected
   *  every armor loadout (`SolveEmptyCause`) — says so instead of the hint. */
  brokenSetsEmpty: boolean;
  /** The last solve has builds but the post-solve client filter keeps none —
   *  says so instead of the "pick a hero" hint. */
  filteredOut: boolean;
  /** Active stat bands — the table always shows the first 8 stat columns;
   *  any of the remaining stats (dmgRed/eff/res) that carry a live min/max
   *  band get appended so you never filter on an invisible column. */
  statFilters: Record<string, MinMax>;
  /** Viewport height in rows (the parent caps the row's maxHeight to match);
   *  the slider in the header drives it so the bottom gear band stays visible. */
  rows: number;
  onRowsChange: (n: number) => void;
  /** Inventory uid→piece lookup — drives the per-build Set column (the build
   *  only carries piece UIDs; set composition is derived from their armor
   *  set ids). */
  pieceByUid: Map<string, GearPiece>;
  /** The hero the builds were solved for — the `upg` column is re-diffed
   *  against their CURRENT loadout (`build.upg` is frozen at solve time). */
  heroUid: string | null;
  /** Owned armor sets — used as the setId→{name,icon} lookup for the Set cell. */
  armorSets: ArmorSetEntry[];
  /** Game data — resolves a build's weapon/accessory pieces to their effect
   *  (icon + name) for the Weapon/Accessory effect columns. */
  game: GameData | null;
  /** Results-table column heatmap on/off (Settings › Display). */
  heatmap: boolean;
  /** Reforge context of the solve that produced `builds` (not the toolbar's
   *  current one): its mode drives the "to do" column (hidden under
   *  `disable`), its passive picks the "+15" marker of DMG UP% / DMG RED%. */
  reforge: ReforgeContext;
  /** Right-click on a stat / rating / CP cell → set that value as the
   *  column's min or max bound and re-solve. Absent → no cell menu. */
  onThreshold?: (kind: "stat" | "rating", key: string, bound: "min" | "max", value: number, rowPieceUids: readonly string[]) => void;
  /** The build pinned for compare (a ref into `builds`; absent from them →
   *  no row carries the pin), marked "📌" in its first cell. */
  pinned?: SolveBuild | null;
  /** Row menu "Pin for compare" → pin / unpin the row at this index of
   *  `builds`. Absent → no pin entry. */
  onTogglePin?: (i: number) => void;
  /** Row menu "Use for team" (team context) → retain the row at this index
   *  of `builds` as the member's build. Absent → no entry. */
  onUseForTeam?: (i: number) => void;
}) {
  // setId → display meta, for the per-build Set tags.
  const armorSetById = useMemo(() => {
    const m = new Map<string, ArmorSetEntry>();
    for (const s of armorSets) m.set(s.id, s);
    return m;
  }, [armorSets]);
  // Per-build weapon + accessory effect chips (icon + name), resolved from the
  // pieces' equipment defs. Memoized on the result set like the Set tags so the
  // virtualized rows don't recompute on hover/sort.
  const effectByBuild = useMemo(() => {
    const m = new Map<SolveBuild, { weapon: EffectChip | null; accessory: EffectChip | null }>();
    if (!game) return m;
    const resolve = (uid: string | undefined): EffectChip | null => {
      if (!uid) return null;
      const piece = pieceByUid.get(uid);
      if (!piece) return null;
      const def = game.equipment[String(piece.itemId)];
      if (!def?.setId) return null;
      const name = game.equipmentPassives[String(piece.itemId)]?.name ?? def.name ?? def.setId;
      return { icon: def.effectIcon ?? null, name };
    };
    for (const b of builds) {
      let wUid: string | undefined, aUid: string | undefined;
      for (const uid of b.pieceUids) {
        const slot = pieceByUid.get(uid)?.slot;
        if (slot === "weapon") wUid = uid;
        else if (slot === "accessory") aUid = uid;
      }
      m.set(b, { weapon: resolve(wUid), accessory: resolve(aUid) });
    }
    return m;
  }, [builds, pieceByUid, game]);
  // Per-build active set tags: tally each build's pieces by armor set id, keep
  // sets with ≥2 pieces, and render the bonus tier (4 when ≥4 pieces, else 2).
  // Memoized on the result set so 1000 rows don't recompute on every hover.
  const setTagsByBuild = useMemo(() => {
    const m = new Map<SolveBuild, SetTag[]>();
    for (const b of builds) {
      const counts = new Map<string, number>();
      for (const uid of b.pieceUids) {
        const sid = pieceByUid.get(uid)?.armorSetId;
        if (sid) counts.set(sid, (counts.get(sid) ?? 0) + 1);
      }
      const tags: SetTag[] = [];
      for (const [sid, n] of counts) {
        if (n < 2) continue;
        const meta = armorSetById.get(sid);
        if (meta) tags.push({ icon: meta.icon, name: meta.name, count: n >= 4 ? 4 : 2 });
      }
      tags.sort((a, z) => z.count - a.count); // 4pc before 2pc
      if (tags.length > 0) m.set(b, tags);
    }
    return m;
  }, [builds, pieceByUid, armorSetById]);
  // Per-build requested +15 passives the engine counted on the sheet, split by
  // the column they landed in — the "+15" marker and its tooltip. Builds with
  // none are absent (stable `undefined` for the row memo).
  const passivesByBuild = useMemo(() => {
    const m = new Map<SolveBuild, CountedPassivesByStat>();
    const against = reforge.target ? fightOf(targetMode(game, reforge.target.mode), reforge.target)?.boss.element : undefined;
    const singularity = reforge.target?.mode === SINGULARITY_MODE;
    if (!reforge.passivePicks && !against) return m;
    for (const b of builds) {
      const pieces = b.pieceUids.map((uid) => pieceByUid.get(uid));
      // Those in force against the target count in the damage ratings only.
      const vs = against ? passivesAgainst(pieces, against, singularity) : [];
      const list = [...vs, ...countedPassivesOfBuild(pieces, reforge.passivePicks, against, singularity).filter((c) => !vs.some((v) => v.family === c.family))];
      if (list.length === 0) continue;
      const byStat: CountedPassivesByStat = {};
      for (const c of list) (byStat[c.stat] ??= []).push(c);
      m.set(b, byStat);
    }
    return m;
  }, [builds, pieceByUid, reforge.passivePicks, reforge.target, game]);
  // Per-build "to do": pieces still to enhance / reforge / ascend to reach the
  // solve's projection (`pieceReforgePlan` in the solve's mode, on the pieces
  // as they are today). Empty under `disable`.
  const todoByBuild = useMemo(() => {
    const m = new Map<SolveBuild, BuildTodo>();
    if (reforge.reforgeMode === "disable") return m;
    const rules = game ? gameRulesOf(game) : DEFAULT_RULES;
    for (const b of builds) {
      const todo = buildTodoOf(b.pieceUids.map((uid) => pieceByUid.get(uid)), reforge.reforgeMode, rules);
      if (todo) m.set(b, todo);
    }
    return m;
  }, [builds, pieceByUid, game, reforge.reforgeMode]);
  // Column visibility — persisted per-key overrides (key → shown). Stats
  // default to the first 8 visible; ratings + Score + Swaps default visible. A
  // stat with an active filter band is force-shown regardless so you never
  // filter on a hidden column. The "Columns" menu in the header toggles these.
  const [colPrefs, setColPrefs] = usePersistedState<Record<string, boolean>>("gs.builder.cols", {});
  // Columns menu open state lifted here so a right-click on any column header
  // opens the same menu the toolbar "columns" button does.
  const [colsMenuOpen, setColsMenuOpen] = useState(false);
  // Menu of a right-clicked row (thresholds on a value cell, pin, use for team). The opener
  // is stable so it doesn't defeat the row memo. A value cell opens it first;
  // the row's own handler then sees the event handled and skips.
  const [cellMenu, setCellMenu] = useState<CellMenuTarget | null>(null);
  const hasThreshold = onThreshold != null;
  const hasRowEntry = onTogglePin != null || onUseForTeam != null;
  const openCellMenu = useCallback<OpenCellMenu>((e, index, cell) => {
    if (e.isDefaultPrevented()) return;
    const kept = hasThreshold ? cell : null;
    if (!kept && !hasRowEntry) return; // nothing to offer: the native menu stays
    e.preventDefault();
    setCellMenu({ x: e.clientX, y: e.clientY, index, cell: kept ? { ...kept, value: roundDisplay(kept.value), raw: kept.value } : null });
  }, [hasThreshold, hasRowEntry]);
  const closeCellMenu = useCallback(() => setCellMenu(null), []);
  // Memoized on WHICH columns show, not on `statFilters` (a new object at
  // every keystroke in a min / max field): typing a bound keeps the columns,
  // the heatmap ranges and the memoized rows.
  const statColKey = visibleStatKey(statFilters, colPrefs);
  const statCols = useMemo(() => statColumnsOfKey(statColKey), [statColKey]);
  const ratingCols = useMemo(
    () => TABLE_RATINGS.filter((r) => colPrefs[r.key] ?? true),
    [colPrefs],
  );
  // The « @50% » columns (sevih 18/12, choice A): next to ATK, DEF or SPD,
  // only when a result carries Revenge, Patience or Swiftness.
  const halfHpKeys = useMemo(() => halfHpKeysOf(builds), [builds]);
  const showScore = colPrefs["score"] ?? true;
  const showUpg = colPrefs["upg"] ?? true;
  // Nothing to reach without a projection: hidden under `disable`.
  const showTodo = reforge.reforgeMode !== "disable" && (colPrefs["todo"] ?? true);
  const showWpn = colPrefs["wpn"] ?? true;
  const showAcc = colPrefs["acc"] ?? true;
  // Per-column min/max for the heatmap — recomputed when builds (or the set
  // of visible stat columns) change. Stats and ratings computed once; reused
  // across every row. When the heatmap setting is off, empty ranges make
  // `heatStyle` return undefined for every cell (no tint), skipping the scan.
  const ranges = useMemo(
    () => (heatmap ? computeColumnRanges(builds, statCols) : EMPTY_RANGES),
    [builds, statCols, heatmap],
  );
  // Sort state — column key + direction. Default null = solver's native
  // order (Score desc in SOLVE, CP desc in SOLVE CP). Click cycles
  // null → desc → asc → null per column; clicking a different column resets.
  const [sortPick, setSortKey] = useState<string | null>(null);
  const [sortDirPick, setSortDir] = useState<"desc" | "asc">("desc");
  // Solved for a target: its damage column is the order to go back to.
  const sortKey = sortPick ?? reforge.sortBy ?? null;
  const sortDir = sortPick ? sortDirPick : "desc";
  const cycleSort = (key: string) => {
    if (sortKey !== key) { setSortKey(key); setSortDir("desc"); return; }
    if (sortDir === "desc") { setSortDir("asc"); return; }
    setSortKey(null); // back to native order
  };
  // Live `upg`: the engine's count is frozen at solve time, stale after an
  // Equip + re-import — recount each build against the hero's loadout today
  // (the `diffBuildVsLoadout` rule, read on the build's 8 uids).
  const liveUpg = useMemo(() => {
    const m = new Map<SolveBuild, number>();
    if (heroUid) {
      for (const b of builds) m.set(b, changedSlotCount(b.pieceUids, heroUid, pieceByUid));
    }
    return m;
  }, [builds, heroUid, pieceByUid]);
  const sortedBuilds = useMemo(() => {
    if (!sortKey) return builds;
    const get = (b: SolveBuild): number => {
      if (sortKey === "score") return b.score;
      if (sortKey === "upg") return liveUpg.get(b) ?? b.upg;
      if (sortKey === "todo") return todoByBuild.get(b)?.pieces ?? 0;
      if (sortKey === "cp") return b.cp ?? -Infinity;
      if (sortKey === "critRate") return critRawOf(b.finalStats);
      const half = HALF_HP_COL.exec(sortKey);
      if (half) return halfHpValueOf(b, half[1] as HalfHpKey);
      const stat = (b.finalStats as unknown as Record<string, number>)[sortKey];
      if (typeof stat === "number") return stat;
      const rating = (b.ratings as unknown as Record<string, number>)[sortKey];
      if (typeof rating === "number") return rating;
      return 0;
    };
    const sign = sortDir === "desc" ? -1 : 1;
    return [...builds].sort((a, b) => sign * (get(a) - get(b)));
  }, [builds, sortKey, sortDir, liveUpg, todoByBuild]);
  // Map each build to its index in the original `builds` array — used as
  // both the row key and the click payload (selectedIdx points into the
  // ORIGINAL order so it survives a re-sort). Replaces a previous
  // `builds.indexOf(b)` in the render loop that was O(n²) — ~1M ops per
  // re-render at the default topN=1000 (every hover, every sort).
  const buildIndexOf = useMemo(() => {
    const m = new Map<SolveBuild, number>();
    for (let i = 0; i < builds.length; i++) m.set(builds[i]!, i);
    return m;
  }, [builds]);
  const selectedBuildRef = selectedIdx != null ? builds[selectedIdx] : null;

  // Row virtualization — at the default topN=1000 the old table mounted ~1000
  // rows × ~20 cells (~20k DOM nodes) and re-rendered every one on hover/sort.
  // Now only the visible window (+overscan) is mounted; two spacer rows
  // reserve the scroll height so the sticky thead and scrollbar stay correct.
  // Fixed row height (forced on each ResultRow) → estimate == actual, no drift.
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: sortedBuilds.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => RESULT_ROW_H,
    overscan: 12,
  });
  const virtualRows = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const padTop = virtualRows.length > 0 ? virtualRows[0]!.start : 0;
  const padBottom = virtualRows.length > 0 ? totalSize - virtualRows[virtualRows.length - 1]!.end : 0;
  const colSpan = 1 + (showWpn ? 1 : 0) + (showAcc ? 1 : 0) + statCols.length + statCols.filter((c) => halfHpKeys.has(c.key)).length + ratingCols.length + (showScore ? 1 : 0) + (showUpg ? 1 : 0) + (showTodo ? 1 : 0) + 1;
  // The boss of the solve, which the toolbar may have left since.
  const against = builds.length > 0 ? targetLabel(game, reforge.target) : null;
  const buffs = builds.length > 0 ? GIVEN_BUFFS.filter((b) => reforge.buffs?.[b.key]).map((b) => b.name) : [];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-white/8 bg-bg-elev-2">
      <div className="flex shrink-0 items-center justify-between border-b border-white/8 px-3 py-1.5">
        <div className="flex items-baseline gap-3">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/70">Results</span>
          <span className="text-[10.5px] italic text-white/65">
            {solving ? "Solving…" : error ? "Solver error — see below." : "Click a row to see its gear, a column to sort."}
          </span>
          {against && <span className="text-[10.5px] text-cyan-200/90" data-results-target="">Damage against {against}</span>}
          {buffs.length > 0 && <span className="text-[10.5px] text-cyan-200/90" data-results-buffs="" title={`Counted for every build (Context): ${buffs.join(", ")}`}>{`${buffs.length} buff${buffs.length > 1 ? "s" : ""} in force`}</span>}
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5" title="Results table height (rows visible before scrolling) — lower it to keep the gear cards below in view">
            <span className="text-[9.5px] uppercase tracking-wider text-white/65">height</span>
            <input
              type="range"
              min={5}
              max={15}
              step={1}
              value={Math.min(rows, 15)}
              onChange={(e) => onRowsChange(Number(e.target.value))}
              className="w-20 accent-cyan-400"
            />
          </label>
          <ColumnsMenu
            statFilters={statFilters}
            colPrefs={colPrefs}
            onToggle={(key, def) => setColPrefs((p) => ({ ...p, [key]: !(p[key] ?? def) }))}
            onReset={() => setColPrefs({})}
            open={colsMenuOpen}
            onOpenChange={setColsMenuOpen}
          />
          <Pill tone={error ? "rose" : "emerald"}>{num(builds.length)} builds</Pill>
        </div>
      </div>
      {error && (
        <div className="border-b border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-200">{error}</div>
      )}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse font-mono text-[10.5px] tabular-nums">
          <thead className="sticky top-0 z-10 bg-bg-elev-1 text-white/70 [&_th]:bg-bg-elev-1">
            <tr
              className="border-b border-white/8"
              onContextMenu={(e) => { e.preventDefault(); setColsMenuOpen(true); }}
              title="Right-click to show / hide columns"
            >
              <th className="px-1.5 py-1 text-left text-[9.5px] font-semibold uppercase tracking-wider">sets</th>
              {showWpn && <th className="px-1.5 py-1 text-left text-[9.5px] font-semibold uppercase tracking-wider" title="Weapon effect">wpn</th>}
              {showAcc && <th className="px-1.5 py-1 text-left text-[9.5px] font-semibold uppercase tracking-wider" title="Accessory effect">acc</th>}
              {statCols.map((s) => (
                <Fragment key={s.key}>
                  <SortHeader colKey={s.key} title={statHeaderTooltip(s.key, s.label)} sortKey={sortKey} sortDir={sortDir} onClick={cycleSort}>
                    <StatIcon stat={s.iconKey} size={14} title={null} className="inline-block align-middle" />
                  </SortHeader>
                  {halfHpKeys.has(s.key) && (
                    <SortHeader colKey={`${s.key}@50`} title={HALF_HP_TITLE[s.key as HalfHpKey]} sortKey={sortKey} sortDir={sortDir} onClick={cycleSort} className="text-amber-200/80">
                      <span data-half-hp-col={s.key} className="whitespace-nowrap">
                        <StatIcon stat={s.iconKey} size={12} title={null} className="inline-block align-middle" />
                        <span className="ml-0.5 text-[8.5px] normal-case tracking-normal">@50%</span>
                      </span>
                    </SortHeader>
                  )}
                </Fragment>
              ))}
              {ratingCols.map((r) => (
                <SortHeader key={r.key} colKey={r.key} title={ratingTitle(r, dmgSkill, false)} sortKey={sortKey} sortDir={sortDir} onClick={cycleSort}>
                  {r.label.toLowerCase()}
                  {SKILL_SCALED_RATINGS.has(r.key) && dmgSkill && (
                    // Which skill the column is scaled by (S1/S2/S3, "B1..3" =
                    // burst state) — amber "×1" when the hero has no skill data.
                    <span className={cx("ml-0.5 text-[8px] normal-case tracking-normal", dmgSkill.missing ? "text-amber-300" : "text-white/40")}>
                      {dmgSkill.missing ? "×1" : dmgSkill.label}{dmgSkill.form ? ` ${dmgSkill.form}` : ""}
                    </span>
                  )}
                </SortHeader>
              ))}
              {showScore && (
                <SortHeader colKey="score" title="Aggregate priority-weighted score" sortKey={sortKey} sortDir={sortDir} onClick={cycleSort} className="text-amber-300">
                  score
                </SortHeader>
              )}
              {showUpg && (
                <SortHeader colKey="upg" title="Slots that change vs the hero's current loadout — not upgrades to do" sortKey={sortKey} sortDir={sortDir} onClick={cycleSort}>
                  swaps
                </SortHeader>
              )}
              {showTodo && (
                <SortHeader colKey="todo" title="Pieces to enhance, reforge or ascend to reach the build (talisman and EE not counted)" sortKey={sortKey} sortDir={sortDir} onClick={cycleSort}>
                  to do
                </SortHeader>
              )}
              <th className="px-1.5 py-1 text-right text-[9.5px] uppercase tracking-wider">actions</th>
            </tr>
          </thead>
          <tbody>
            {builds.length === 0 && !solving && !error && (
              // colSpan = 1 sets + statCols + N ratings + score + swaps + to do + actions.
              <tr><td colSpan={colSpan} className="px-3 py-12 text-center text-[11px] italic">
                {heldReason ? (
                  <span className="text-amber-300/80" data-held-reason="">
                    No builds — presets ranked above hold what this one asks for.<br />
                    <span className="not-italic text-[10.5px]">{heldReason}</span>
                  </span>
                ) : emptyReason ? (
                  <span className="text-amber-300/80">
                    No builds — a slot has no pieces left after filtering.<br />
                    <span className="not-italic font-mono text-[10.5px]">{emptyReason}</span>
                  </span>
                ) : setsReason ? (
                  <span className="text-amber-300/80">
                    No builds — the sets required can't fit in the armor slots left.<br />
                    <span className="not-italic text-[10.5px]">{setsReason}. Fill a slot again (Empty slots), or ask for a smaller set.</span>
                  </span>
                ) : brokenSetsEmpty ? (
                  <span className="text-amber-300/80">
                    No builds — no armor combination completes its sets with “Allow broken sets” off.<br />
                    <span className="not-italic text-[10.5px]">Turn it on, or raise Top % so more set pieces stay in the pools.</span>
                  </span>
                ) : solvedEmpty ? (
                  <span className="text-amber-300/80">
                    No build found within the filters.
                    {passivesReason && <><br /><span className="not-italic text-[10.5px]">The team passives count in these maximums: {passivesReason}</span></>}
                  </span>
                ) : filteredOut ? (
                  <span className="text-white/65">No build passes the current filter.</span>
                ) : (
                  <span className="text-white/65">Click Solve to see the builds.</span>
                )}
              </td></tr>
            )}
            {/* Spacer rows reserve the offscreen scroll height above/below the
                rendered window so the scrollbar + sticky thead stay accurate. */}
            {padTop > 0 && <tr style={{ height: padTop }}><td colSpan={colSpan} /></tr>}
            {virtualRows.map((vr) => {
              const b = sortedBuilds[vr.index]!;
              const idx = buildIndexOf.get(b) ?? 0;
              return (
                <ResultRow
                  key={idx}
                  build={b}
                  upg={liveUpg.get(b) ?? b.upg}
                  selected={b === selectedBuildRef}
                  pinned={b === pinned}
                  ranges={ranges}
                  statCols={statCols}
                  halfHpKeys={halfHpKeys}
                  ratingCols={ratingCols}
                  showScore={showScore}
                  showUpg={showUpg}
                  showTodo={showTodo}
                  todo={todoByBuild.get(b)}
                  passives={passivesByBuild.get(b)}
                  showWpn={showWpn}
                  showAcc={showAcc}
                  effects={effectByBuild.get(b)}
                  setTags={setTagsByBuild.get(b)}
                  index={idx}
                  onSelect={onSelect}
                  onCellMenu={hasThreshold || hasRowEntry ? openCellMenu : undefined}
                />
              );
            })}
            {padBottom > 0 && <tr style={{ height: padBottom }}><td colSpan={colSpan} /></tr>}
          </tbody>
        </table>
      </div>
      {cellMenu && (
        <CellMenu
          target={cellMenu}
          pinned={pinned != null && builds[cellMenu.index] === pinned}
          onClose={closeCellMenu}
          onPick={onThreshold && cellMenu.cell ? (bound) => {
            const cell = cellMenu.cell!;
            setCellMenu(null);
            onThreshold(cell.kind, cell.key, bound, cellThresholdBound(cell.raw ?? cell.value, bound), builds[cellMenu.index]?.pieceUids ?? []);
          } : undefined}
          onTogglePin={onTogglePin ? () => {
            setCellMenu(null);
            onTogglePin(cellMenu.index);
          } : undefined}
          onUseForTeam={onUseForTeam ? () => {
            setCellMenu(null);
            onUseForTeam(cellMenu.index);
          } : undefined}
        />
      )}
    </div>
  );
}

/** Sortable column header — chevron indicates active sort + direction. */
function SortHeader({
  colKey, title, sortKey, sortDir, onClick, className, children,
}: {
  colKey: string;
  title?: string;
  sortKey: string | null;
  sortDir: "desc" | "asc";
  onClick: (key: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const active = sortKey === colKey;
  const arrow = active ? (sortDir === "desc" ? "▼" : "▲") : "";
  return (
    <th
      onClick={() => onClick(colKey)}
      title={title}
      className={cx(
        "cursor-pointer select-none px-1.5 py-1 text-right text-[9.5px] uppercase tracking-wider hover:text-white",
        active && "text-cyan-300",
        className,
      )}
    >
      {children}{arrow && <span className="ml-0.5 text-[8px]">{arrow}</span>}
    </th>
  );
}

/** Per-column min/max for the heatmap shading. Pre-computed once per
 *  result set so each cell render is just a (v − min) / (max − min) lerp.
 *  Crit reads its raw sum (`critRawOf`): two builds the sheet bounds at 100
 *  still shade apart by their overflow. */
export interface ColumnRanges {
  stat: Record<string, { min: number; max: number }>;
  rating: Record<string, { min: number; max: number }>;
  score: { min: number; max: number };
}
/** Heatmap-off ranges — `score` non-finite + empty stat/rating maps make
 *  `heatStyle` bail (no tint) on every cell. */
const EMPTY_RANGES: ColumnRanges = { stat: {}, rating: {}, score: { min: Infinity, max: -Infinity } };

export function computeColumnRanges(builds: SolveBuild[], statCols: ReadonlyArray<typeof SOLVER_STATS[number]>): ColumnRanges {
  const stat: ColumnRanges["stat"] = {};
  const rating: ColumnRanges["rating"] = {};
  let scoreMin = Infinity, scoreMax = -Infinity;
  for (const b of builds) {
    for (const s of statCols) {
      const v = s.key === "critRate" ? critRawOf(b.finalStats) : (b.finalStats as unknown as Record<string, number>)[s.key];
      if (typeof v !== "number") continue;
      const cur = stat[s.key] ?? { min: Infinity, max: -Infinity };
      if (v < cur.min) cur.min = v;
      if (v > cur.max) cur.max = v;
      stat[s.key] = cur;
    }
    for (const r of TABLE_RATINGS) {
      const v = r.key === "cp" ? (b.cp ?? null) : (b.ratings as unknown as Record<string, number>)[r.key];
      if (v == null) continue;
      const cur = rating[r.key] ?? { min: Infinity, max: -Infinity };
      if (v < cur.min) cur.min = v;
      if (v > cur.max) cur.max = v;
      rating[r.key] = cur;
    }
    if (b.score < scoreMin) scoreMin = b.score;
    if (b.score > scoreMax) scoreMax = b.score;
  }
  return { stat, rating, score: { min: scoreMin, max: scoreMax } };
}

/** The stats a lost-HP set moves (`SolveBuild.halfHp`). */
export type HalfHpKey = "atk" | "def" | "spd";
const HALF_HP_KEYS: readonly HalfHpKey[] = ["atk", "def", "spd"];
const NO_HALF_HP: ReadonlySet<string> = new Set();
const HALF_HP_COL = /^(atk|def|spd)@50$/;
const HALF_HP_TITLE: Record<HalfHpKey, string> = {
  atk: "ATK with the hero at 50% HP: Revenge 4pc counts its buff. Rows without it: —. Filters, bounds, Score and CP read the normal ATK.",
  def: "DEF with the hero at 50% HP: Patience 4pc counts its buff. Rows without it: —. Filters, bounds, Score and CP read the normal DEF.",
  spd: "SPD with the hero at 50% HP: Swiftness 2pc counts its buff. Rows without it: —. Filters, bounds, Score and CP read the normal SPD.",
};

/** The stats with a « @50% » column: those a result's lost-HP set moves. */
export function halfHpKeysOf(builds: readonly SolveBuild[]): ReadonlySet<string> {
  const out = new Set<string>();
  for (const b of builds) {
    if (!b.halfHp) continue;
    for (const k of HALF_HP_KEYS) if (b.halfHp[k] != null) out.add(k);
    if (out.size === HALF_HP_KEYS.length) break;
  }
  return out.size === 0 ? NO_HALF_HP : out;
}

/** A row's stat at 50 % HP, for the sort: its set's value, else the normal
 *  stat (a build without the set reads the same at any HP). */
function halfHpValueOf(b: SolveBuild, k: HalfHpKey): number {
  return b.halfHp?.[k] ?? b.finalStats[k];
}

/** Fixed result-row height (px) — forced on each row so the virtualizer's
 *  size estimate equals the actual height (zero scroll drift). */
export const RESULT_ROW_H = 26;

/** One active armor-set bonus on a build — icon + bonus tier (2 or 4). */
interface SetTag { icon: string; name: string; count: 2 | 4 }

/** A weapon/accessory effect chip on a build — icon (may be null → initials)
 *  + effect name for the tooltip. */
interface EffectChip { icon: string | null; name: string }

/** A build's counted +15 passives keyed by the stat column they landed in
 *  (`dmgUp`, `dmgReduce`). */
export type CountedPassivesByStat = Partial<Record<string, CountedPassive[]>>;

/** Memoized so a hover/sort/selection change only re-renders the rows whose
 *  props actually changed. Requires stable props: `onSelect` is the parent's
 *  memoized `selectBuildAt` (new only with a new result list), `ranges` is memoized, `build` refs are stable. The click
 *  handler is bound to the stable `index` here rather than passed pre-closed. */
export const ResultRow = memo(function ResultRow({
  build, upg, selected, pinned = false, ranges, statCols, halfHpKeys = NO_HALF_HP, ratingCols, showScore, showUpg, showTodo = false, todo, passives, showWpn, showAcc, effects, setTags, index, onSelect, onCellMenu,
}: {
  build: SolveBuild;
  /** Swaps — slots that differ from the hero's current loadout (live, not `build.upg`). */
  upg: number;
  selected?: boolean;
  /** This row is pinned for compare — "📌" in its first cell. */
  pinned?: boolean;
  ranges: ColumnRanges;
  /** Stat columns to render — stable (memoized) reference from ResultsTable
   *  so it doesn't defeat the row memo on hover/sort. */
  statCols: ReadonlyArray<typeof SOLVER_STATS[number]>;
  /** The stats with a « @50% » column after theirs (`halfHpKeysOf`, stable). */
  halfHpKeys?: ReadonlySet<string>;
  /** Visible rating columns — stable (memoized) reference, same rationale. */
  ratingCols: ReadonlyArray<typeof TABLE_RATINGS[number]>;
  showScore: boolean;
  showUpg: boolean;
  /** "to do" column shown (a reforge mode other than `disable`). */
  showTodo?: boolean;
  /** This build's "to do" (stable memoized ref); undefined → 0. */
  todo?: BuildTodo;
  /** Requested +15 passives counted in this build's DMG UP% / DMG RED%
   *  (stable memoized ref); undefined → no marker. */
  passives?: CountedPassivesByStat;
  showWpn: boolean;
  showAcc: boolean;
  /** This build's weapon + accessory effect chips (stable memoized ref). */
  effects: { weapon: EffectChip | null; accessory: EffectChip | null } | undefined;
  /** Active set bonuses for this build (icon + tier), or undefined for none.
   *  Stable reference (from ResultsTable's memoized map) so it doesn't defeat
   *  the row memo. */
  setTags: SetTag[] | undefined;
  index: number;
  onSelect: (i: number) => void;
  /** Right-click on the row → its menu, with the threshold entries on a
   *  stat / rating / CP cell (stable ref from ResultsTable). Undefined → the
   *  row keeps no context menu. */
  onCellMenu?: OpenCellMenu;
}) {
  return (
    <tr
      onClick={() => onSelect(index)}
      onContextMenu={onCellMenu ? (e) => onCellMenu(e, index, null) : undefined}
      style={{ height: RESULT_ROW_H }}
      className={cx(
        "cursor-pointer border-b border-white/4 hover:bg-white/4",
        selected && "bg-rose-900/30 hover:bg-rose-900/40",
      )}
    >
      <td className={cx("px-1.5 py-1 text-left", build.gemsFor && "relative")}>
        {build.gemsFor && <GemsForMark column={build.gemsFor} />}
        {setTags && setTags.length > 0 ? (
          <div className="flex items-center gap-1">
            {pinned && <PinMark />}
            {setTags.map((t, i) => (
              <span key={i} className="inline-flex items-center gap-0.5" title={`${t.name} ·${t.count}pc`}>
                <img src={`/img/ui/effect/${t.icon}.webp`} alt={t.name} className="h-3.5 w-3.5 object-contain" />
                <span className="text-[9px] text-white/60">{t.count}</span>
              </span>
            ))}
          </div>
        ) : (
          pinned
            ? <span className="flex items-center gap-1"><PinMark /><span className="text-white/55">—</span></span>
            : <span className="text-white/55">—</span>
        )}
      </td>
      {showWpn && <EffectCell chip={effects?.weapon ?? null} />}
      {showAcc && <EffectCell chip={effects?.accessory ?? null} />}
      {statCols.map((s) => {
        const v = (build.finalStats as unknown as Record<string, number>)[s.key];
        // Crit past the sheet's 100 bound: "100%" + the raw overflow in amber,
        // shaded on the raw sum. The threshold menu keeps the sheet's value.
        const crit = s.key === "critRate" ? critCellParts(build.finalStats) : null;
        // DMG UP% / DMG RED%: a requested +15 passive counted → "+15" marker,
        // the tooltip listing them.
        const counted = passives?.[s.key];
        const half = halfHpKeys.has(s.key) ? build.halfHp?.[s.key as HalfHpKey] : undefined;
        return (
          <Fragment key={s.key}>
          <td
            style={heatStyle(crit ? critRawOf(build.finalStats) : v, ranges.stat[s.key])}
            className="px-1.5 py-1 text-right text-white"
            title={crit ? critCellTitle(build.finalStats) : counted ? countedPassivesTitle(counted) : undefined}
            onContextMenu={onCellMenu && v != null ? (e) => onCellMenu(e, index, { kind: "stat", key: s.key, value: v, unit: s.unit }) : undefined}
          >
            {fmt(v, s.unit)}
            {crit && crit.over > 0 && <sup className="ml-px text-[8px] leading-none text-amber-300">+{crit.over}</sup>}
            {counted && <sup className="ml-px text-[8px] leading-none text-cyan-300">+15</sup>}
          </td>
          {halfHpKeys.has(s.key) && (
            <td data-half-hp={s.key} className={cx("px-1.5 py-1 text-right", half != null ? "text-amber-200" : "text-white/35")}>
              {half != null ? fmt(half, "") : "—"}
            </td>
          )}
          </Fragment>
        );
      })}
      {ratingCols.map((r) => {
        const v = r.key === "cp" ? build.cp : (build.ratings as unknown as Record<string, number>)[r.key];
        const counted = passives?.[r.key];
        return (
          <td
            key={r.key}
            title={counted ? countedPassivesTitle(counted) : undefined}
            style={heatStyle(v, ranges.rating[r.key])}
            className="px-1.5 py-1 text-right text-white"
            onContextMenu={onCellMenu && v != null ? (e) => onCellMenu(e, index, { kind: "rating", key: r.key, value: v, unit: "" }) : undefined}
          >
            {fmt(v, "")}
            {counted && <sup className="ml-px text-[8px] leading-none text-cyan-300">+15</sup>}
          </td>
        );
      })}
      {showScore && (
        <td style={heatStyle(build.score, ranges.score)} className="px-1.5 py-1 text-right font-semibold text-amber-200">
          {Math.round(build.score)}
        </td>
      )}
      {showUpg && (
        <td className="px-1.5 py-1 text-right text-white/70" title={`${upg} slot(s) change vs the current loadout`}>
          {upg}
        </td>
      )}
      {showTodo && (
        <td className="px-1.5 py-1 text-right text-white/70" title={todo ? buildTodoTitle(todo) : undefined}>
          {todo?.pieces ?? 0}
        </td>
      )}
      <td className="px-1.5 py-1 text-right text-white/70">
        {selected && <span title="Selected">★</span>}
      </td>
    </tr>
  );
});

/** The "pinned for compare" marker of a row's first cell. */
function PinMark() {
  return <span className="text-[10px] leading-none" title="Pinned for compare" data-pin><PinIcon className="h-3 w-3 text-violet-300" /></span>;
}

/** The tag of a row whose gems follow a rating column (`SolveBuild.gemsFor`):
 *  the same pieces can also be listed with the priority's gems. Laid over the
 *  corner of the first cell: the column keeps its width. */
function GemsForMark({ column }: { column: NonNullable<SolveBuild["gemsFor"]> }) {
  const label = TABLE_RATINGS.find((r) => r.key === column)?.label ?? column;
  return (
    <span
      data-gems-for={column}
      className="absolute right-0 top-0 rounded-bl-sm bg-bg-app/85 px-0.5 text-[8px] leading-[9px] text-cyan-300"
      title={`Gems picked for the best ${label}. The same pieces can also be listed with the gems of your priority.`}
    >{`gems: ${label}`}</span>
  );
}

/** Single weapon/accessory effect cell — the effect icon (or initials when the
 *  effect has no curated icon), with the effect name as the hover tooltip. */
function EffectCell({ chip }: { chip: EffectChip | null }) {
  return (
    <td className="px-1.5 py-1 text-left">
      {chip ? (
        <span className="inline-flex items-center" title={chip.name}>
          {chip.icon ? (
            <img src={`/img/ui/effect/${chip.icon}.webp`} alt={chip.name} className="h-4 w-4 object-contain" />
          ) : (
            <span className="text-[9px] font-semibold uppercase text-white/60">{chip.name.slice(0, 2)}</span>
          )}
        </span>
      ) : (
        <span className="text-white/25">—</span>
      )}
    </td>
  );
}

/** Display rounding: integer at |v| ≥ 100, else one decimal. Shared by `fmt`
 *  (the printed value) and `heatStyle` (the shade) so a cell is never tinted
 *  on a precision the user can't see — two cells printing the same number get
 *  the same colour. */
function roundDisplay(v: number): number {
  return Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
}

/** The bound "Min ≥ / Max ≤" sets from a cell of raw value `raw`: the printed
 *  value (`roundDisplay`) when it keeps the row (≤ raw for a Min, ≥ raw for a
 *  Max), else the next value at the same precision on the row's side — a build
 *  at 1 234.6 prints 1235, and "Min ≥ 1235" excluded the very row it was read
 *  on; it sets 1234 (1 234.4 → "Max ≤" 1235, 54.26 → "Min ≥" 54.2). The menu
 *  keeps showing the printed value. */
export function cellThresholdBound(raw: number, bound: "min" | "max"): number {
  const shown = roundDisplay(raw);
  if (bound === "min" ? shown <= raw : shown >= raw) return shown;
  const scale = Math.abs(raw) >= 100 ? 1 : 10;
  return (Math.round(raw * scale) + (bound === "min" ? -1 : 1)) / scale;
}

function fmt(v: number | null | undefined, unit: string): string {
  if (v == null) return "—";
  return `${roundDisplay(v)}${unit}`;
}

/** Continuous heatmap from rose (worst column value) through a transparent
 *  midline to emerald (best). Returns an inline `backgroundColor` rather than
 *  discrete Tailwind bands so the shade interpolates smoothly (no visible
 *  steps between adjacent rows). No style when the column is flat (min === max)
 *  or the value is missing. Shades on the *displayed* (rounded) value so
 *  identically-printed cells never differ in tint. */
const HEAT_EMERALD = [16, 185, 129] as const; // emerald-500
const HEAT_ROSE = [244, 63, 94] as const;     // rose-500
const HEAT_MAX_ALPHA = 0.22;                  // peak tint at the column extremes
function heatStyle(v: number | null | undefined, range: { min: number; max: number } | undefined): CSSProperties | undefined {
  if (v == null || !range || !isFinite(range.min) || range.min === range.max) return undefined;
  const tRaw = (roundDisplay(v) - range.min) / (range.max - range.min);
  const t = tRaw < 0 ? 0 : tRaw > 1 ? 1 : tRaw;
  const d = (t - 0.5) * 2; // -1 (worst) .. +1 (best); 0 at the midline
  const alpha = Math.abs(d) * HEAT_MAX_ALPHA;
  if (alpha < 0.01) return undefined; // mid-band → no tint (keeps the row clean)
  const [r, g, b] = d >= 0 ? HEAT_EMERALD : HEAT_ROSE;
  return { backgroundColor: `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})` };
}
