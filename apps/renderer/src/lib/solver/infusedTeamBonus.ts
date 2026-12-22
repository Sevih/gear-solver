/**
 * A hero given the day's Quirk Infusion counts the stat bonuses THEY give the
 * team twice in a fight, for themselves alone: their Talisman's main stat and
 * their transcendence's team bonus. Measured in game on 2026-12-20 on HP, a
 * 17.5 % Talisman: 62 042 HP in the fight without the infusion, 67 353 with it.
 * The other stats follow the same rule, not measured. Most likely a bug of the
 * game: the day it is fixed, delete this file and what reads `twice` (the hero's
 * fight, the target, the composer).
 *
 * EFF, RES and damage taken are left out: no damage rating reads them, but for
 * the Effectiveness a Mage's Chaos Module compares.
 *
 * Pure.
 */
import type { Character, CharacterDef, GearPiece } from "@gear-solver/core";

/** What a fight adds to a hero's stats, in display units (`ScalingMap.fight`). */
export type FightBonus = Partial<Record<"vsAtkPct" | "vsDefPct" | "vsHpPct" | "vsSpd" | "vsCritRate" | "vsCritDmg" | "vsPen" | "vsDmg" | "vsEffPct" | "vsEff", number>>;

const MAIN: Readonly<Record<string, keyof FightBonus>> = {
  atkPct: "vsAtkPct", defPct: "vsDefPct", hpPct: "vsHpPct", critRate: "vsCritRate", critDmg: "vsCritDmg", dmgUp: "vsDmg",
};
/** By `TeamPassive.effect`, with the way it has to add up. */
const PASSIVE: Readonly<Record<string, { ap: "add" | "rate"; stat: keyof FightBonus; unit: number }>> = {
  atk: { ap: "rate", stat: "vsAtkPct", unit: 10 }, def: { ap: "rate", stat: "vsDefPct", unit: 10 }, hp: { ap: "rate", stat: "vsHpPct", unit: 10 },
  spd: { ap: "add", stat: "vsSpd", unit: 1 }, chc: { ap: "add", stat: "vsCritRate", unit: 10 }, chd: { ap: "add", stat: "vsCritDmg", unit: 10 },
  pen: { ap: "add", stat: "vsPen", unit: 10 }, dmg_up: { ap: "add", stat: "vsDmg", unit: 10 },
};

/** The transcendence bonus on the hero's own sheet that the whole team gets. */
export function ownTeamBonus(def: Pick<CharacterDef, "teamPassives" | "element" | "cls">, { stars }: Pick<Character, "stars">): FightBonus {
  const best = new Map<string, { need: number; stat: keyof FightBonus; value: number }>();
  for (const p of def.teamPassives ?? []) {
    const to = PASSIVE[p.effect];
    const need = p.minStars ?? 0;
    if (p.from !== "transcend" || !p.inSheet || p.to !== "team" || p.when || p.dualOnly || !to || to.ap !== p.ap || stars < need) continue;
    if ((p.class && p.class !== def.cls) || (p.element && p.element !== def.element)) continue;
    // The tiers of one bonus replace each other.
    const key = [p.effect, p.class, p.element].join("|");
    if (need >= (best.get(key)?.need ?? 0)) best.set(key, { need, stat: to.stat, value: p.value / to.unit });
  }
  const out: FightBonus = {};
  for (const { stat, value } of best.values()) out[stat] = (out[stat] ?? 0) + value;
  return out;
}

/** The Talisman's main stat, once more: lines to add to the piece. */
export function talismanTwice(piece: GearPiece): Array<{ stat: keyof FightBonus; value: number }> {
  if (piece.slot !== "ooparts") return [];
  return piece.main.flatMap((m) => {
    const stat = m.combatOnly || (m.source ?? "option") !== "option" || !m.percent ? undefined : MAIN[m.stat];
    return stat ? [{ stat, value: m.value }] : [];
  });
}
