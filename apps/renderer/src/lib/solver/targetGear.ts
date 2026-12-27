/**
 * The unique effects of the weapons and accessories a search can take, for the
 * questions the Target asks (`gearConditionsOf`): the pools as the engine opens
 * them, before the prunes, which depend on what the Target says.
 */
import { effectiveCharacter, gameRulesOf } from "@gear-solver/core";
import { openPoolOf, poolAdmission, type AdmissionRequest } from "./poolAdmission.js";

/** By effect id, a piece's name; sorted by name. */
export function targetGearOf(req: AdmissionRequest): Map<string, string> {
  const { game, inventory, heroUid } = req, table = game.gearEffects;
  const hero = inventory.characters.find((c) => c.uid === heroUid);
  if (!table || !hero) return new Map();
  const { allow } = poolAdmission(req, effectiveCharacter(hero, game.characters).def?.cls ?? null, gameRulesOf(game));
  const out = new Map<string, string>();
  for (const slot of ["weapon", "accessory"] as const) for (const g of openPoolOf(req, allow, inventory.gear, slot).pool) {
    if (g.setId && table[g.setId] && !out.has(g.setId)) out.set(g.setId, (g.name ?? g.setId).trim());
  }
  return new Map([...out].sort((a, b) => a[1].localeCompare(b[1])));
}
