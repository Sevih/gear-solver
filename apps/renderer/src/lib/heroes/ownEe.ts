/**
 * A hero's own Exclusive Equipment: the one worn, else the most upgraded of
 * those free in the bag — no other hero can wear it (sevih, 30/12: heroes he
 * takes the gear off were solved without it, silently). Said on screen
 * (`EE_NOT_WORN`), since the app doesn't put it on. Pure.
 */
import type { Character, GearPiece } from "@gear-solver/core";

export const EE_NOT_WORN = "Its EE isn't worn: equip it in the game";

type Owner = Pick<Character, "uid" | "charId" | "fusionCharId">;
/** What is read of an inventory; without its heroes, the EE worn alone. */
export interface EeInventory { gear: readonly GearPiece[]; characters?: readonly Owner[] }

const better = (a: GearPiece, b: GearPiece | undefined): boolean =>
  !b || a.enhanceLevel > b.enhanceLevel || (a.enhanceLevel === b.enhanceLevel && a.uid < b.uid);

/** Every hero's own EE, by hero uid. */
export function ownEes({ gear, characters = [] }: EeInventory): Map<string, GearPiece> {
  const out = new Map<string, GearPiece>();
  const free = new Map<number, GearPiece>();
  for (const g of gear) {
    if (g.slot !== "exclusive") continue;
    if (g.equippedBy) { if (!out.has(g.equippedBy)) out.set(g.equippedBy, g); }
    else if (g.itemId && better(g, free.get(g.itemId))) free.set(g.itemId, g);
  }
  for (const c of characters) {
    if (out.has(c.uid)) continue;
    const [own, fused] = [free.get(c.charId), c.fusionCharId ? free.get(c.fusionCharId) : undefined];
    const ee = fused && better(fused, own) ? fused : own;
    if (ee) out.set(c.uid, ee);
  }
  return out;
}

export function ownEe(inventory: EeInventory, heroUid: string): GearPiece | null {
  const hero = inventory.characters?.find((c) => c.uid === heroUid);
  return ownEes({ gear: inventory.gear, characters: hero ? [hero] : [] }).get(heroUid) ?? null;
}
