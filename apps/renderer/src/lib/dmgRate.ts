/**
 * The damage a hero gains from a second stat — kit (`characters.json` `kitDmgSec`,
 * `dmgSec` in an older cache) and worn EE (`eeDmgSec`). In game each is a buff that adds
 * min(stat × ratio, 1000) ‰ to the damage RATE, next to DMG Boost — +100 % at
 * most per buff, never added to ATK. SPD, EFF, ATK, DEF and HP count as the
 * sheet shows them, CHC in ‰ (100 % = 1000).
 *
 * `dmgRatesOf` keeps the buffs a hero has — by stars, by the enhancement of
 * the EE worn — and says what each weighs on the two hits the ratings score:
 * the best skill, and the rotation's average turn. `rateBonus`
 * (`solver/ratings.ts`) reads them.
 */
import type { CharacterDef, DamageSkill, GearPiece, StatDamageBonus } from "@gear-solver/core";

export interface DmgRate {
  stat: StatDamageBonus["stat"];
  ratio: number;
  /** Share of the best skill's hit it applies to: 1 or 0 (absent = 1). */
  hit?: number;
  /** Share of the rotation's damage it applies to, 0 to 1 (absent = 1). */
  turn?: number;
}

const SLOTS = ["S1", "S2", "S3"] as const;

/** Share of a turn's damage dealt by `skills`. Without the skills' own factors
 *  (`rotation.factors`), by casts. No rotation: the ratings use the best skill. */
function turnShare(skills: readonly DamageSkill[], rotation: CharacterDef["rotation"], hit: number): number {
  if (!rotation || rotation.factorPerTurn <= 0) return hit;
  const weight = (s: (typeof SLOTS)[number]) => rotation.uses[s] * (rotation.factors ? rotation.factors[s] : 1);
  const total = SLOTS.reduce((n, s) => n + weight(s), 0);
  return total > 0 ? SLOTS.reduce((n, s) => n + (skills.includes(s) ? weight(s) : 0), 0) / total : hit;
}

/** What `skills` weigh on the two hits the ratings score: the best skill (1 or
 *  0) and the rotation's average turn. */
export function dmgShareOf(skills: readonly DamageSkill[], def: Pick<CharacterDef, "bestSkill" | "rotation">): { hit: number; turn: number } {
  const best = def.bestSkill;
  const hit = !best || skills.includes(best.burst ? "burst" : best.slot) ? 1 : 0;
  return { hit, turn: turnShare(skills, def.rotation, hit) };
}

/** The damage buffs of a hero with `stars` wearing `ee` (null: none worn).
 *  Undefined when there is none. */
export function dmgRatesOf(
  def: Pick<CharacterDef, "kitDmgSec" | "dmgSec" | "eeDmgSec" | "bestSkill" | "rotation">,
  stars: number,
  ee: Pick<GearPiece, "enhanceLevel"> | null,
): DmgRate[] | undefined {
  const kit: readonly StatDamageBonus[] = def.kitDmgSec ?? def.dmgSec ?? [];
  const active: StatDamageBonus[] = [
    ...kit.filter((b) => stars >= (b.minStars ?? 0)),
    ...(ee ? def.eeDmgSec ?? [] : []).filter((b) => b.levelThreshold <= 1 || ee!.enhanceLevel >= b.levelThreshold),
  ];
  const out = active.flatMap(({ stat, ratio, skills }): DmgRate[] => {
    if (!skills) return [{ stat, ratio }];
    const { hit, turn } = dmgShareOf(skills, def);
    return hit || turn ? [{ stat, ratio, hit, turn }] : [];
  });
  return out.length > 0 ? out : undefined;
}
