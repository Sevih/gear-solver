/**
 * The pieces a hero can wear in a slot, for the equip window of Heroes ›
 * Stats and gear: those of their class or of none, their own Exclusive
 * Equipment only (it carries the hero's id). The one worn first, then the best
 * by quality, then by enhancement.
 *
 * Pure.
 */
import { effectiveCharacter, type Character, type GameData, type GearPiece } from "@gear-solver/core";
import { toEngineSlot, type SlotId } from "../../design/tokens.js";
import { gearPieceQuality } from "../quality.js";

export const SLOT_LABEL: Readonly<Record<SlotId, string>> = {
  weapon: "Weapon", accessory: "Accessory", helmet: "Helmet", armor: "Armor", gloves: "Gloves", boots: "Boots",
  talisman: "Talisman", exclusive: "Exclusive Equipment", reactor: "Chaos reactor", module: "Chaos module",
};

export function slotChoices(gear: readonly GearPiece[], hero: Character, slot: SlotId, game: Pick<GameData, "characters"> | null): GearPiece[] {
  const wire = toEngineSlot(slot);
  const cls = effectiveCharacter(hero, game?.characters).def?.cls;
  const fits = (g: GearPiece): boolean => {
    if (g.slot !== wire) return false;
    if (g.equippedBy === hero.uid) return true;
    if (slot === "exclusive") return g.itemId === hero.charId || (hero.fusionCharId !== 0 && g.itemId === hero.fusionCharId);
    return !g.classLimit || g.classLimit === cls;
  };
  const rank = (g: GearPiece) => gearPieceQuality(g)?.pct ?? 0;
  return gear.filter(fits).sort((a, b) =>
    Number(b.equippedBy === hero.uid) - Number(a.equippedBy === hero.uid)
    || (b.star ?? 0) - (a.star ?? 0) || rank(b) - rank(a) || b.enhanceLevel - a.enhanceLevel || (a.uid < b.uid ? -1 : 1));
}
