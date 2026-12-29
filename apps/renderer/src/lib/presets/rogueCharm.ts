/**
 * Rogue's Charm and CHC (sevih, 29/12): the talisman gives Chain Points when an
 * attack crits, so a preset that carries one goes for 100 % CHC, whatever its
 * outfit has today.
 */
import type { GearPiece } from "@gear-solver/core";
import type { SolverFilters } from "../solver/builderFilters.js";

/** The talisman's item ids, 4 to 6 stars. */
const ROGUE_CHARM_IDS: readonly number[] = [10003, 10103, 10203];

/** Whether the outfit `filters` ask for carries a Rogue's Charm: the talisman
 *  they require, else the one of the preset's `pieces`. `familyKeys`:
 *  `talismanFamilyKeys`. */
export function asksForRogueCharm(filters: Pick<SolverFilters, "talismanEffectPicks">, pieces: readonly GearPiece[], familyKeys: (itemId: number) => string[]): boolean {
  const keys = new Set(ROGUE_CHARM_IDS.flatMap((id) => familyKeys(id)));
  const picked = (state: string) => Object.entries(filters.talismanEffectPicks).flatMap(([k, v]) => (v === state ? [k] : []));
  const required = picked("required");
  const wanted = required.filter((k) => keys.has(k)).length;
  if (wanted > 0 && wanted === required.length) return true;
  if ((required.length > 0 && wanted === 0) || picked("excluded").some((k) => keys.has(k))) return false;
  return pieces.some((p) => p.slot === "ooparts" && ROGUE_CHARM_IDS.includes(Number(p.itemId)));
}
