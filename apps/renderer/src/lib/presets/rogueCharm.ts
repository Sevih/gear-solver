/**
 * Rogue's Charm and CHC (sevih, 29/12): the talisman gives Chain Points when an
 * attack crits, so a preset that carries one goes for 100 % CHC, whatever its
 * outfit has today. So does any talisman with that effect (Sharp Adventurer's
 * Talisman…): it is told by the effect, not by the name.
 */
import type { GameData, GearPiece } from "@gear-solver/core";
import type { SolverFilters } from "../solver/builderFilters.js";

/** The effect's name in the game (`multi-tier-passives.json`), the same at every star. */
export const CRIT_CHAIN_POINTS = "Chain Point Generation: Critical Hit";

/** The item ids of the talismans with that effect. */
export function critChainTalismans(game: Pick<GameData, "equipment" | "multiTierPassives">): ReadonlySet<number> {
  return new Set(Object.entries(game.multiTierPassives ?? {}).flatMap(([id, p]) => (p.name === CRIT_CHAIN_POINTS && game.equipment[id]?.slot === "ooparts" ? [Number(id)] : [])));
}

/** Whether the outfit `filters` ask for carries one of `ids`
 *  (`critChainTalismans`): the talisman they require, else the one of the
 *  preset's `pieces`. `familyKeys`: `talismanFamilyKeys`. */
export function asksForRogueCharm(filters: Pick<SolverFilters, "talismanEffectPicks">, pieces: readonly GearPiece[], ids: ReadonlySet<number>, familyKeys: (itemId: number) => string[]): boolean {
  const keys = new Set([...ids].flatMap((id) => familyKeys(id)));
  const picked = (state: string) => Object.entries(filters.talismanEffectPicks).flatMap(([k, v]) => (v === state ? [k] : []));
  const required = picked("required");
  const wanted = required.filter((k) => keys.has(k)).length;
  if (wanted > 0 && wanted === required.length) return true;
  if ((required.length > 0 && wanted === 0) || picked("excluded").some((k) => keys.has(k))) return false;
  return pieces.some((p) => p.slot === "ooparts" && ids.has(Number(p.itemId)));
}
