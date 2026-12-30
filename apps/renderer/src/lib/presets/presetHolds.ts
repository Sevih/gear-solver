/**
 * Which pieces the in-game presets hold, and which of them a solve may take.
 *
 * The rule (on the model of the hero ranks, `heroPriority`): a piece held by a
 * preset P (its Chaos reactor and module included: sevih, 30/12; EE and empty
 * slots left out) leaves the pool when a preset Q is being optimized and P
 * is not STRICTLY lower priority than Q (`isLowerPriority` on the preset
 * ranks, P ≠ Q). Without a target preset (a hero solve from Heroes, the
 * Worklist or a hero picked by hand) nothing leaves. A piece held by several
 * presets: the best-ranked holder other than Q counts. No preset lock any
 * more (sevih, 16/12 17:23). Stacks with the other pool rules (`equippedScope`, hero
 * ranks, `excludedPieceUids`, `worklistClaims`), which are unchanged. The gems
 * follow the same ranks, counted one by one (`presetGemHolds.ts`).
 *
 * A preset without a reactor or a module of its own is read with those its
 * reference hero wears: it holds them too, except from that hero's other
 * presets, read with them as well (R-589, R-599).
 *
 * Pure: the table is plain JSON (it rides in the solve request to the workers).
 */
import { comparePresets, isChaosSlot, type Inventory, type Preset } from "@gear-solver/core";
import { isLowerPriority, rankOrder } from "../storage/rankPriority.js";
import type { PresetRank } from "../storage/presetPriority.js";
import type { HeldGems } from "./presetGemHolds.js";
import { presetId } from "./presetId.js";
import { isEmptyUid } from "./presetRows.js";

export interface PresetHolds {
  /** pieceUid → ids (`presetId`) of the presets holding it (EE and empty slots left out). */
  holders: Record<string, number[]>;
  /** pieceUid → ids of the presets read with it through their hero: a Chaos
   *  slot they leave empty. Absent = none. */
  borrowers?: Record<string, number[]>;
  /** Preset id (as a string) → its reference hero (`presetReferences`). */
  heroes?: Record<string, string>;
  /** The gems each preset holds (`presetGemHolds`). Absent = no gem rule. */
  gems?: readonly HeldGems[];
  /** Preset ranks (`gs.presets.rank`, key = id as a string). */
  rank: PresetRank;
}

/** The holds table of an inventory's presets, with their ranks; `heroOf`:
 *  each preset's reference hero, for the Chaos pieces it counts on them. */
export function presetHolds(inventory: Pick<Inventory, "gear" | "presets">, rank: PresetRank, heroOf?: ReadonlyMap<number, string>): PresetHolds {
  const slotByUid = new Map(inventory.gear.map((g) => [g.uid, g.slot] as const));
  const holders: Record<string, number[]> = {};
  for (const p of inventory.presets) {
    for (const uid of [...p.itemUids, ...(p.chaosUids ?? [])]) {
      if (isEmptyUid(uid) || slotByUid.get(uid) === "exclusive") continue;
      const list = (holders[uid] ??= []);
      const id = presetId(p);
      if (!list.includes(id)) list.push(id);
    }
  }
  if (!heroOf?.size) return { holders, rank };
  const borrowers: Record<string, number[]> = {};
  const wornChaos = inventory.gear.filter((g) => isChaosSlot(g.slot) && g.equippedBy);
  for (const p of inventory.presets) {
    const id = presetId(p);
    const own = new Set((p.chaosUids ?? []).map((u) => slotByUid.get(u)));
    for (const g of wornChaos) if (g.equippedBy === heroOf.get(id) && !own.has(g.slot)) (borrowers[g.uid] ??= []).push(id);
  }
  return { holders, borrowers, heroes: Object.fromEntries(heroOf), rank };
}

/** `holds` without the presets `ids`: « Re-optimize presets » holds the pieces
 *  of those decided in the pass itself. */
export function withoutPresets(holds: PresetHolds, ids: ReadonlySet<number>): PresetHolds {
  const without = (by: Record<string, number[]>) => Object.fromEntries(Object.entries(by).map(([uid, nums]) => [uid, nums.filter((n) => !ids.has(n))]));
  return { ...holds, holders: without(holds.holders), ...(holds.borrowers ? { borrowers: without(holds.borrowers) } : {}) };
}

/** True when preset `holder` keeps its pieces away from a solve aimed at
 *  `targetNum` (null = no target preset). */
function blocks(holds: PresetHolds, holder: number, targetNum: number | null): boolean {
  if (holder === targetNum) return false;
  return targetNum != null && !isLowerPriority(holds.rank, String(holder), String(targetNum));
}

/** Piece uids a solve aimed at `targetNum` (null = no target preset) may not
 *  take — built once per solve, checked in `allow()`. The piece pool only: for
 *  the gems, `heldGemsAgainst`. */
export function presetBlockedUids(holds: PresetHolds | undefined, targetNum: number | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!holds) return out;
  const target = targetNum ?? null;
  if (target == null) return out;
  for (const [uid, nums] of Object.entries(holds.holders)) {
    if (nums.some((n) => blocks(holds, n, target))) out.add(uid);
  }
  const heroOf = (n: number) => holds.heroes?.[String(n)];
  for (const [uid, nums] of Object.entries(holds.borrowers ?? {})) {
    if (nums.some((n) => heroOf(n) !== heroOf(target) && blocks(holds, n, target))) out.add(uid);
  }
  return out;
}

/** The presets other than `targetNum` holding `uid`, best-ranked first — what
 *  the Builder's result cards name ("from preset ‹name›"). */
export function presetHoldersOf(holds: PresetHolds | undefined, uid: string, targetNum: number | null | undefined): number[] {
  const nums = holds?.holders[uid] ?? [];
  return nums
    .filter((n) => n !== targetNum)
    .sort((a, b) => rankOrder(holds!.rank, String(a)) - rankOrder(holds!.rank, String(b)) || a - b);
}

/** Preset keys (id as a string) in the in-game order (`comparePresets`) — the
 *  default rank order of the presets never offered one (`fillUnrankedByOrder`). */
export function presetGameOrder(presets: readonly Preset[]): string[] {
  return [...presets].sort(comparePresets).map((p) => String(presetId(p)));
}

/** The pieces preset `num` holds: a solve aimed at it never cuts them, and
 *  keeps them rather than their twins (`SolveRequest.pinPieceUids`). */
export function presetOwnUids(holds: PresetHolds | undefined, num: number | null | undefined): string[] {
  return holds && num != null ? Object.keys(holds.holders).filter((uid) => holds.holders[uid]!.includes(num)) : [];
}
