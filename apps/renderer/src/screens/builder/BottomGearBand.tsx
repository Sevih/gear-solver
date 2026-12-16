/**
 * Builder bottom gear band — one card per slot of the selected build.
 */
import { useMemo, type ReactNode } from "react";
import type { Character, GameData, GearPiece } from "@gear-solver/core";
import { CHAOS_GRID, GAME_GEAR_GRID, SLOT_BY, toEngineSlot, type SlotId } from "../../design/tokens.js";
import { toUiPiece } from "../../design/adapter.js";
import { GearCardPanel, ResultPairDetail, type ResultPairCell } from "../../design/GearCard.js";
import { HoverCard } from "../../design/HoverCard.js";
import { projectPieceForReforge } from "../../lib/solver/engine.js";
import { rerollPotential } from "../../lib/solver/reroll.js";
import type { SolveBuild } from "../../lib/solver/types.js";
import type { SlotDiff } from "../../lib/buildDiff.js";
import type { ReforgeContext } from "../../lib/solver/reforge.js";
import type { FinalStatsBaseline, ScalingMap } from "../../lib/composeBuild.js";
import { pieceDelta, type PieceDelta } from "../../lib/solver/pieceDelta.js";
import { PieceDeltaTooltip } from "./PieceDeltaTooltip.js";
import { alternativeLines, withAlternatives } from "./AlternativesBadge.js";

/** Hover delay of a card's "why this piece?" popover — long enough that the
 *  pointer crossing the band on its way elsewhere doesn't flash it. */
const WHY_DELAY_MS = 400;
/** The popover's width — room for its five columns. */
const WHY_MAX_W = 320;

/** Compact band order: `GAME_GEAR_GRID` with the EE and the talisman sharing
 *  one card (EE on top) in the EE's place, and the Chaos reactor and module
 *  sharing the last one — eight cells, 4 + 4. */
export const COMPACT_GEAR_GRID: readonly (SlotId | readonly [SlotId, SlotId])[] = [
  "weapon", ["exclusive", "talisman"], "helmet", "armor",
  "accessory", "gloves", "boots", ["reactor", "module"],
];

/* ─────────────────────────────────────────────────────────────────────────
 * Bottom gear band — one card per main slot for the selected result
 * ───────────────────────────────────────────────────────────────────────── */
export function BottomGearBand({
  build, diff, chaosDiff = [], game, reforge, sheet = null, charsByUid, pieceByUid, worklistClaims, presetsOf, excludedPieceUids, onToggleExclude, compact = false,
}: {
  /** Pieces reserved by a Worklist entry, as the solve read them (none in a
   *  team) — "Reserved by …" on an equivalent piece. */
  worklistClaims?: Readonly<Record<string, string>>;
  build: SolveBuild | null;
  /** The build's per-slot diff vs the hero's loadout (`diffBuildVsLoadout`) —
   *  the piece each card shows. */
  diff: SlotDiff[];
  /** The same for the build's Chaos reactor / module (`SolveBuild.chaosUids`). */
  chaosDiff?: SlotDiff[];
  game: GameData | null;
  /** Reforge context the displayed build was solved with — when the mode is
   *  not "disable" (or the Transistone potential is on), each card re-runs the deterministic `projectPieceForReforge`
   *  so its main/substats match the build's projected `finalStats` instead of
   *  the pieces' current rolls (the engine scored the projected clones). */
  reforge: ReforgeContext;
  /** The hero's gearless sheet (the composer's `noGearStats` + `scaling`) —
   *  values each card's piece and the worn one for the "why this piece?"
   *  popover (`pieceDelta`). Null → no popover. */
  sheet?: { baseline: FinalStatsBaseline; scaling: ScalingMap } | null;
  /** Roster indexed by uid — resolves each piece's `equippedBy` to a character. */
  charsByUid: Map<string, Character>;
  /** The inventory by uid — who holds each equivalent piece of the build
   *  (`SolveBuild.alternatives`). Absent → no "+N equivalent" badge. */
  pieceByUid?: ReadonlyMap<string, GearPiece>;
  /** In-game presets holding a piece, other than the one being optimized
   *  (names, best-ranked first) — "preset ‹name›" under its card's Never use. */
  presetsOf?: (uid: string) => string[];
  /** Global exclusion set + toggle — drives the inventory-style card's exclude
   *  footer so a trash roll can be excluded right from the results. */
  excludedPieceUids?: Set<string>;
  onToggleExclude?: (uid: string) => void;
  /** Compact cards (Settings › Display › Compact result cards). */
  compact?: boolean;
}) {
  // Map engine slot → display piece for the selected build (the shared diff
  // already resolved each uid to its piece and slot) and, when a reforge mode
  // is active, swap in the projected clone.
  // `projectPieceForReforge` self-filters (returns the original for Talisman/EE,
  // "disable" mode without the Transistone potential, or when there's nothing
  // left to project), so identity
  // inequality is a reliable "was projected" signal.
  const pieceBySlot = useMemo(() => {
    const map = new Map<string, { piece: GearPiece; equippedBy: string | null; addedTicks: number[]; transistoneTicks: number[]; why: PieceDelta | null }>();
    for (const { slot, proposed: original, worn } of [...diff, ...chaosDiff]) {
      const reroll = reforge.rerollPotential ?? false;
      const project = (p: GearPiece) => game ? projectPieceForReforge(p, game, reforge.reforgeMode, reforge.priority, reforge.tickWeights ?? undefined, reroll) : p;
      const piece = project(original);
      const reforged = piece !== original;
      // Ticks the Transistone potential added (projected first, on the captured
      // piece — the same `rerollPotential` call the projection made).
      const pot = reforged && reroll ? rerollPotential(original, game, { priority: reforge.priority }) : null;
      const transistoneTicks = pot ? original.subs.map((_, i) => (i === pot.index ? pot.ticks : 0)) : [];
      // Per-sub reforge procs the projection added (delta of total ticks vs the
      // captured piece, minus the Transistone ticks) — `simulateReforges` clones
      // subs 1:1 in order, so index alignment holds. Surfaces "which sub got how
      // many extra ticks" on the card instead of just a silently-higher value.
      const addedTicks = reforged && piece.subs.length === original.subs.length
        ? piece.subs.map((s, i) => (s.ticks ?? 0) - (original.subs[i]?.ticks ?? 0) - (transistoneTicks[i] ?? 0))
        : [];
      // "Why this piece?": the projected piece (with the build's gems on the
      // Talisman / EE) vs the worn one, projected the same way — both as the
      // solve would score them, in the solve's priority.
      const candidateGems = slot === "ooparts" ? build?.gemAllocation?.talisman : slot === "exclusive" ? build?.gemAllocation?.ee : undefined;
      const why = sheet
        ? pieceDelta(piece, worn ? project(worn) : null, reforge.priority, { ...sheet, game, candidateGems })
        : null;
      map.set(slot, { piece, equippedBy: original.equippedBy, addedTicks, transistoneTicks, why });
    }
    return map;
  }, [diff, chaosDiff, game, reforge, sheet, build]);

  // Everything a slot's card gets from the selected build.
  const cardOf = (slot: SlotId) => {
    // The diff is keyed by engine slot ("ooparts" for the talisman).
    const engineSlot = toEngineSlot(slot);
    const entry = pieceBySlot.get(engineSlot) ?? null;
    const piece = entry?.piece ?? null;
    // Only Talisman / EE carry gems — surface the build's recommended
    // gem allocation there so the displayed stats (computed WITH those
    // gems in SOLVE CP) are reachable, not silently mismatched against
    // the piece's currently-socketed gems.
    const recommendedGems = slot === "talisman"
      ? build?.gemAllocation?.talisman
      : slot === "exclusive"
        ? build?.gemAllocation?.ee
        : undefined;
    const equippedBy = entry?.equippedBy ?? null;
    // The character currently wearing the piece (any owner) — mirrors the
    // Inventory card's header portrait. Excluded = this piece is in the
    // global "never use" set, for the card's exclude-footer state.
    const equippedChar = equippedBy ? (charsByUid.get(equippedBy) ?? null) : null;
    const excluded = piece ? (excludedPieceUids?.has(piece.uid) ?? false) : false;
    // Talisman / EE: show the SOLVER'S gem allocation (what the displayed
    // stats assume in SOLVE CP), not the captured piece's sockets — override
    // the gem-bearing piece's slots so the inventory-style GemPanel renders
    // the recommendation. (The alloc is slot-aligned, 0 = empty.)
    const pieceForCard = piece && recommendedGems && recommendedGems.some((id) => id > 0)
      ? { ...piece, gemSlots: recommendedGems }
      : piece;
    const fromPresets = piece ? presetsOf?.(piece.uid) : undefined;
    const why = entry?.why ? <PieceDeltaTooltip delta={entry.why} /> : undefined;
    const altUids = piece ? build?.alternatives?.[piece.uid] : undefined;
    const alternatives = altUids && pieceByUid ? alternativeLines(altUids, pieceByUid, charsByUid, game, worklistClaims) : undefined;
    return { piece: pieceForCard, equippedChar, fromPresets, excluded, addedTicks: entry?.addedTicks, transistoneTicks: entry?.transistoneTicks, why, alternatives };
  };
  const pairCell = (slot: SlotId): ResultPairCell => {
    const { why, alternatives, ...c } = cardOf(slot);
    const whyW = whyWrap(why);
    const wrap = alternatives?.length
      ? (card: ReactNode) => withAlternatives(whyW ? whyW(card) : card, alternatives)
      : whyW;
    return { ...c, piece: c.piece && game ? toUiPiece(c.piece, game) : null, onToggleExclude, emptyLabel: emptyLabelOf(slot, build), wrap };
  };

  // All 8 pieces (EE and Talisman are full citizens of the solver scope: their
  // mains contribute via the IOT_BUFF channel) in the order of the game's
  // equipment screen grid, then the Chaos reactor and module (a third row),
  // the EE and the talisman, the reactor and the module sharing one card each
  // in compact (`COMPACT_GEAR_GRID`, 4 + 4). A fluid grid: as many columns as
  // fit at the card's own minimum width (224 px compact, 320 px full), never
  // more than the game's four (the minimum is at least a quarter of the band
  // less its three 8 px gaps), and each card takes its column's width
  // (`fluid`) — narrower, the same order wraps onto more rows. Compact cells
  // and rows don't stretch (`items-start content-start`): each card keeps
  // its own content height.
  return (
    <div className={compact
      ? "grid shrink-0 grid-cols-[repeat(auto-fit,minmax(max(224px,calc((100%_-_24px)/4)),1fr))] items-start content-start gap-2"
      : "grid shrink-0 grid-cols-[repeat(auto-fit,minmax(max(320px,calc((100%_-_24px)/4)),1fr))] gap-2"}>
      {compact
        ? COMPACT_GEAR_GRID.map((cell) => typeof cell === "string"
          ? <GearCard key={cell} slot={cell} game={game} onToggleExclude={onToggleExclude} compact emptyLabel={emptyLabelOf(cell, build)} emptyHint={emptyHintOf(build)} {...cardOf(cell)} />
          : <ResultPairDetail key={cell.join("+")} top={pairCell(cell[0])} bottom={pairCell(cell[1])} game={game} compact fluid dense />)
        : [...GAME_GEAR_GRID, ...CHAOS_GRID].map((slot) => <GearCard key={slot} slot={slot} game={game} onToggleExclude={onToggleExclude} emptyLabel={emptyLabelOf(slot, build)} emptyHint={emptyHintOf(build)} {...cardOf(slot)} />)}
    </div>
  );
}

/** The "why this piece?" hover around a card (or a pair-card half): opens
 *  after `WHY_DELAY_MS`, closes when the pointer leaves, opens on focus. */
function whyWrap(why: ReactNode | undefined): ((card: ReactNode) => ReactNode) | undefined {
  if (!why) return undefined;
  return (card) => (
    <HoverCard content={why} maxWidth={WHY_MAX_W} delayMs={WHY_DELAY_MS} helpCursor={false} className="h-full rounded-xl focus-visible:ring-1 focus-visible:ring-cyan-400/50">
      {card}
    </HoverCard>
  );
}

/** An empty result card's own state: "No weapon in this build" (EE for the
 *  exclusive), or "No weapon yet" before any build is selected — with
 *  `emptyHintOf` saying how to get one. */
function emptyLabelOf(slot: SlotId, build: SolveBuild | null): string {
  const noun = slot === "exclusive" ? "EE" : (SLOT_BY[slot]?.label ?? slot).toLowerCase();
  // A slot the solve was asked to leave empty (`options.emptySlots`).
  if (build?.emptySlots?.includes(toEngineSlot(slot))) return `${noun === "EE" ? "EE" : noun[0]!.toUpperCase() + noun.slice(1)} left empty`;
  return build ? `No ${noun} in this build` : `No ${noun} yet`;
}
const emptyHintOf = (build: SolveBuild | null): string | undefined =>
  build ? undefined : "Solve, then pick a build in the table.";

/** A SOLVE-results gear card: the Inventory's piece panel (`GearCardPanel`:
 *  same container, scroll wrapper, body, exclude footer, empty state), its
 *  effects left to `BuildEffectsPanel`, the projection's ticks marked, in its
 *  denser form (`dense`: no rarity / slot text, "preset ‹names›" under Never
 *  use, quality and the +15 effects on one line). The
 *  piece (already reforge-projected upstream in `BottomGearBand`) goes through
 *  the same `toUiPiece` adapter. */
function GearCard({ piece, game, equippedChar, fromPresets, excluded, onToggleExclude, addedTicks, transistoneTicks, why, alternatives, compact, emptyLabel, emptyHint }: {
  slot: SlotId;
  piece: GearPiece | null;
  game: GameData | null;
  /** Character currently wearing the piece (any owner) — header portrait. */
  equippedChar?: Character | null;
  /** In-game presets the piece comes from — "preset ‹name›" under Never use. */
  fromPresets?: string[];
  /** This piece is in the global exclusion set — exclude-footer state. */
  excluded?: boolean;
  /** Toggle the piece's exclusion (App-owned). Gates the exclude footer. */
  onToggleExclude?: (uid: string) => void;
  /** Per-sub reforge procs the projection added — tick markers on the subs. */
  addedTicks?: number[];
  /** Per-sub ticks the Transistone potential added — their own marker. */
  transistoneTicks?: number[];
  /** "Why this piece?" popover body (`PieceDeltaTooltip`) — on hover/focus. */
  why?: ReactNode;
  /** Who holds each piece equivalent to this one ("+N equivalent"). */
  alternatives?: string[];
  /** Compact card (Settings › Display › Compact result cards). */
  compact?: boolean;
  /** The card's own empty state when the build has no piece there. */
  emptyLabel?: string;
  emptyHint?: string;
}) {
  // Adapt the (reforge-projected) engine piece through the same adapter the
  // Inventory tab uses, then render the shared piece panel.
  const ui = piece && game ? toUiPiece(piece, game) : null;
  const card = (
    <GearCardPanel
      piece={ui}
      equippedChar={equippedChar ?? null}
      fromPresets={fromPresets}
      game={game}
      excluded={excluded}
      onToggleExclude={onToggleExclude}
      projection={{ addedTicks: addedTicks ?? [], transistoneTicks: transistoneTicks ?? [] }}
      effects="none"
      compact={compact}
      fluid
      dense
      emptyLabel={emptyLabel}
      emptyHint={emptyHint}
    />
  );
  const wrap = ui ? whyWrap(why) : undefined;
  return withAlternatives(wrap ? wrap(card) : card, ui ? alternatives : undefined);
}
