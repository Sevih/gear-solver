/**
 * A result's pieces by slot. The engine writes `SolveBuild.pieceUids` with 8
 * uids when the hero has an EE in the solve (weapon, helmet, armor, gloves,
 * boots, accessory, EE, talisman) and 7 without one (no EE, or the EE left
 * empty by "Empty slots"): the talisman is then 7th, at the EE's index. The
 * talisman is always the last uid.
 *
 * Every reader that goes by position reads through `engineSlotUids`, never
 * `pieceUids[i]`.
 *
 * Pure.
 */
import type { GearSlot } from "@gear-solver/core";
import type { SolveBuild } from "./types.js";

/** The 8 positions of `engineSlotUids`. */
export const ENGINE_SLOTS: readonly GearSlot[] = [
  "weapon", "helmet", "armor", "gloves", "boots", "accessory", "exclusive", "ooparts",
];

const EE_INDEX = ENGINE_SLOTS.indexOf("exclusive");

/** `pieceUids` on the 8 positions of `ENGINE_SLOTS`, `""` where the result
 *  puts nothing: a 7-uid result gets an empty EE and keeps its talisman. */
export function engineSlotUids(pieceUids: readonly string[]): string[] {
  const out = ENGINE_SLOTS.map((_, i) => pieceUids[i] ?? "");
  if (pieceUids.length === ENGINE_SLOTS.length - 1) {
    out[EE_INDEX] = "";
    out[EE_INDEX + 1] = pieceUids[EE_INDEX] ?? "";
  }
  return out;
}

/** The uid a result puts in `slot`, `""` when none. */
export function buildSlotUid(pieceUids: readonly string[], slot: GearSlot): string {
  const i = ENGINE_SLOTS.indexOf(slot);
  return i < 0 ? "" : engineSlotUids(pieceUids)[i]!;
}

/** What tells two results of a solve apart: their pieces, and whether the gems
 *  were picked for a rating column (`SolveBuild.gemsFor`). */
export function buildSig(b: Pick<SolveBuild, "pieceUids" | "gemsFor">): string {
  return `${b.pieceUids.join(",")}|${b.gemsFor ?? ""}`;
}
