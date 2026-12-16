/**
 * Build vs current loadout — the ONE "slot changed" rule shared by the
 * Builder's Equip button (moving / stolen counts), "+ Worklist" (the queued
 * per-slot changes) and the bottom gear band (piece per slot).
 *
 * The rule is the engine's `upg` (`finalizeBuilds`): a slot changes when its
 * proposed piece is not currently equipped on the hero — physical `equippedBy`,
 * not Worklist reservations (a piece the Worklist reserved for this hero still
 * has to be put on). So `changed` count === `build.upg` for a build solved
 * against the same inventory — but `build.upg` is frozen at solve time, so the
 * results table's `upg` column and the Worklist entry's `upg` read this live
 * diff instead (an Equip + re-import changes the loadout under the results).
 */
import type { GearPiece, GearSlot } from "@gear-solver/core";

export interface SlotDiff {
  /** Engine slot of the proposed piece. */
  slot: GearSlot;
  /** Piece the build puts in this slot. */
  proposed: GearPiece;
  /** Piece the hero currently wears in this slot, if any. */
  worn: GearPiece | null;
  /** The proposed piece is not on the hero today — the engine's `upg` rule. */
  changed: boolean;
}

/** The pieces a build takes off the hero: what they wear today in a slot the
 *  build leaves empty (`SolveBuild.emptySlots`, `options.emptySlots`) —
 *  Equip unequips them, "+ Worklist" queues a "take off" line for each. */
export function takeOffsOf(
  emptySlots: readonly string[] | undefined,
  heroUid: string,
  pieceByUid: ReadonlyMap<string, GearPiece>,
): GearPiece[] {
  if (!emptySlots?.length) return [];
  const out: GearPiece[] = [];
  for (const g of pieceByUid.values()) {
    if (g.equippedBy === heroUid && g.slot && emptySlots.includes(g.slot)) out.push(g);
  }
  return out;
}

/** One entry per build piece found in `pieceByUid` (a uid missing from the
 *  current inventory — e.g. a saved build after the piece was sold — or a
 *  piece without a slot is skipped), in the build's `pieceUids` order. */
export function diffBuildVsLoadout(
  pieceUids: readonly string[],
  heroUid: string,
  pieceByUid: ReadonlyMap<string, GearPiece>,
): SlotDiff[] {
  // Worn side indexed once from the build's own lookup — the hero's equipped
  // pieces are in `pieceByUid` like every other piece.
  const worn = new Map<GearSlot, GearPiece>();
  for (const g of pieceByUid.values()) {
    if (g.equippedBy === heroUid && g.slot) worn.set(g.slot, g);
  }
  const out: SlotDiff[] = [];
  for (const uid of pieceUids) {
    const proposed = pieceByUid.get(uid);
    if (!proposed?.slot) continue;
    out.push({
      slot: proposed.slot,
      proposed,
      worn: worn.get(proposed.slot) ?? null,
      changed: proposed.equippedBy !== heroUid,
    });
  }
  return out;
}

/** `diffBuildVsLoadout(…).filter((d) => d.changed).length` without the diff:
 *  the same rule (a build piece found in `pieceByUid`, with a slot, not on the
 *  hero today) read on the build's own uids — O(pieces of the build), not a
 *  scan of the whole inventory. The results table's live `upg` column counts
 *  every build of the solve with it. */
export function changedSlotCount(
  pieceUids: readonly string[],
  heroUid: string,
  pieceByUid: ReadonlyMap<string, GearPiece>,
): number {
  let n = 0;
  for (const uid of pieceUids) {
    const proposed = pieceByUid.get(uid);
    if (proposed?.slot && proposed.equippedBy !== heroUid) n++;
  }
  return n;
}
