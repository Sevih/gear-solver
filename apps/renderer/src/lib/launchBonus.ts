/**
 * What a hero's attacks carry on their own — kit (`characters.json` `kitPen`,
 * `kitDmg`) and worn EE (`eePen`, `eeDmg`): PEN added to the sheet's, 100 % at
 * most in all, and damage added to the rate, beside DMG+. The game puts it on
 * when the attack starts and takes it off after: it never shows on the sheet.
 * PEN and DMG+ gear are worth less on a hero who has it.
 *
 * Two steps, like `dmgRatesOf`: `launchBuffsOf` keeps the buffs the hero has (by
 * stars, by the enhancement of the EE worn), `launchOf` what they bring to the
 * two hits the ratings score against a target.
 *
 * Out, for want of a place to say so: the buffs that ask for a state of the
 * fight (`state`). The long Increased Penetration effect, chains and Dual
 * Attacks aren't in the data.
 *
 * Pure.
 */
import type { CharacterDef, GearPiece, LaunchBonus, LaunchSkill } from "@gear-solver/core";
import { turnShares } from "./dmgRate.js";
import { hasAdvantage, type DamageTarget, type TargetHero } from "./solver/target.js";

interface Bonus {
  /** PEN points, as the sheet shows them. */
  pen: number;
  /** Added to the damage rate, 1 = +100 %. */
  dmg: number;
}

/** On the best skill's hit, and on each skill of the rotation with its share of
 *  a turn's damage. */
export interface Launch extends Bonus {
  turn: ReadonlyArray<Bonus & { share: number }>;
}

/** `launchBuffsOf`. */
export interface LaunchBuffs { pen: readonly LaunchBonus[]; dmg: readonly LaunchBonus[] }

/** The launch buffs of a hero with `stars` wearing `ee` (null: none worn). */
export function launchBuffsOf(
  def: Pick<CharacterDef, "kitPen" | "eePen" | "kitDmg" | "eeDmg">, stars: number, ee: Pick<GearPiece, "enhanceLevel"> | null,
): LaunchBuffs {
  const active = (kit: CharacterDef["kitPen"] = [], own: CharacterDef["eePen"] = []): LaunchBonus[] => [
    ...kit.filter((b) => stars >= (b.minStars ?? 0)),
    ...(ee ? own : []).filter((b) => b.levelThreshold <= 1 || ee!.enhanceLevel >= b.levelThreshold),
  ];
  return { pen: active(def.kitPen, def.eePen), dmg: active(def.kitDmg, def.eeDmg) };
}

/** Whether `b` counts against `target`. Without one the reference enemy is a
 *  boss, of no element nor class, not broken. Every target is a Dimensional
 *  Singularity boss today, and none is a Healer, the one class the data asks for. */
function applies({ state, target: need }: LaunchBonus, hero: TargetHero, target: DamageTarget | null | undefined): boolean {
  if (state) return false;
  if (!need) return true;
  if (need.boss === false || need.class) return false;
  if (need.singularity && !target) return false;
  if (need.broken && !target?.broken) return false;
  if (need.element && need.element !== target?.element) return false;
  return !need.weak || (!!target && hasAdvantage(hero.element, target.element));
}

/** What `buffs` add to one skill, ‰: the entries of one buff (`id`) don't add
 *  up, nor do two Increased Penetration (`shared`) — the strongest stays. */
function sumOn(skill: LaunchSkill | null, buffs: readonly LaunchBonus[]): number {
  const best = new Map<string, number>();
  for (const b of buffs) {
    if (b.skills && !(skill && b.skills.includes(skill))) continue;
    const key = b.shared ? "shared" : `id:${b.id}`;
    best.set(key, Math.max(best.get(key) ?? -Infinity, b.value));
  }
  return [...best.values()].reduce((n, v) => n + v, 0);
}

/** What `buffs` bring against `target`; undefined when that is nothing. */
export function launchOf(
  buffs: LaunchBuffs,
  hero: TargetHero & Pick<CharacterDef, "bestSkill" | "rotation">,
  target?: DamageTarget | null,
): Launch | undefined {
  const pen = buffs.pen.filter((b) => applies(b, hero, target));
  const dmg = buffs.dmg.filter((b) => applies(b, hero, target));
  if (pen.length === 0 && dmg.length === 0) return undefined;
  const on = (skill: LaunchSkill | null): Bonus => ({ pen: sumOn(skill, pen) / 10, dmg: sumOn(skill, dmg) / 1000 });
  const { bestSkill: best } = hero;
  const hit = on(best ? (best.burst ? `B${best.burst}` : best.slot) : null);
  const turn = turnShares(hero.rotation)?.map(({ skill, share }) => ({ share, ...on(skill) })) ?? [{ share: 1, ...hit }];
  return [hit, ...turn].some((b) => b.pen || b.dmg) ? { ...hit, turn } : undefined;
}
