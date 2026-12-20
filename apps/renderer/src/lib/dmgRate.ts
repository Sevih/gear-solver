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
import type { ChaosDamage, CharacterDef, DamageSkill, GearPiece, LaunchSkill, StatDamageBonus } from "@gear-solver/core";

export interface DmgRate {
  stat: StatDamageBonus["stat"];
  ratio: number;
  /** Share of the best skill's hit it applies to: 1 or 0 (absent = 1). */
  hit?: number;
  /** Share of the rotation's damage it applies to, 0 to 1 (absent = 1). */
  turn?: number;
}

const SLOTS = ["S1", "S2", "S3"] as const;

/** The share of each skill cast in the rotation, 0 to 1, in a turn's damage.
 *  Without the skills' own factors (`rotation.factors`), by casts. Null without
 *  a rotation: the ratings use the best skill. */
export function turnShares(rotation: CharacterDef["rotation"]): Array<{ skill: (typeof SLOTS)[number]; share: number }> | null {
  if (!rotation || rotation.factorPerTurn <= 0) return null;
  const weights = SLOTS.map((skill) => ({ skill, weight: rotation.uses[skill] * (rotation.factors ? rotation.factors[skill] : 1) }));
  const total = weights.reduce((n, w) => n + w.weight, 0);
  return total > 0 ? weights.filter((w) => w.weight > 0).map(({ skill, weight }) => ({ skill, share: weight / total })) : null;
}

/** Share of a turn's damage dealt by `skills`; `hit` without a rotation. */
function turnShare(skills: readonly DamageSkill[], rotation: CharacterDef["rotation"], hit: number): number {
  return turnShares(rotation)?.reduce((n, s) => n + (skills.includes(s.skill) ? s.share : 0), 0) ?? hit;
}

/** What `skills` weigh on the two hits the ratings score: the best skill (1 or
 *  0) and the rotation's average turn. */
export function dmgShareOf(skills: readonly DamageSkill[], def: Pick<CharacterDef, "bestSkill" | "rotation">): { hit: number; turn: number } {
  const best = def.bestSkill;
  const hit = !best || skills.includes(best.burst ? "burst" : best.slot) ? 1 : 0;
  return { hit, turn: turnShare(skills, def.rotation, hit) };
}

/** The same of a Chaos Module's damage: by the attacks it names, or by how many
 *  enemies they hit. Nothing when the data doesn't say how many. */
export function moduleShareOf(b: ChaosDamage, def: Pick<CharacterDef, "bestSkill" | "rotation" | "attackRange">): { hit: number; turn: number } {
  const best = def.bestSkill;
  const on = (skill: LaunchSkill): number => ((!b.skills || b.skills.includes(skill)) && (!b.range || def.attackRange?.[skill] === b.range) ? 1 : 0);
  const hit = best ? on(best.burst ? `B${best.burst}` : best.slot) : 0;
  return { hit, turn: turnShares(def.rotation)?.reduce((n, s) => n + s.share * on(s.skill), 0) ?? hit };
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
