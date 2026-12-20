/**
 * The PEN a hero's attacks carry on their own — kit (`characters.json` `kitPen`)
 * and worn EE (`eePen`). The game puts it on when the attack starts and takes it
 * off after: it adds to the sheet's PEN for that hit, 100 % at most in all, and
 * never shows on the sheet. PEN gear is worth less on a hero who has it.
 *
 * Two steps, like `dmgRatesOf`: `launchPensOf` keeps the buffs the hero has (by
 * stars, by the enhancement of the EE worn), `launchPenOf` what they bring to
 * the two hits the ratings score against a target.
 *
 * Out, for want of a place to say so: the buffs that ask for a state of the
 * fight (`state`). The long Increased Penetration effect, chains and Dual
 * Attacks aren't in the data.
 *
 * Pure.
 */
import type { CharacterDef, GearPiece, LaunchPenBonus, LaunchSkill } from "@gear-solver/core";
import { turnShares } from "./dmgRate.js";
import { hasAdvantage, type DamageTarget, type TargetHero } from "./solver/target.js";

/** In PEN points, as the sheet shows them. */
export interface LaunchPen {
  /** On the best skill's hit. */
  hit: number;
  /** On each skill of the rotation, with its share of a turn's damage. */
  turn: ReadonlyArray<{ share: number; pen: number }>;
}

/** The launch PEN buffs of a hero with `stars` wearing `ee` (null: none worn). */
export function launchPensOf(
  def: Pick<CharacterDef, "kitPen" | "eePen">, stars: number, ee: Pick<GearPiece, "enhanceLevel"> | null,
): LaunchPenBonus[] {
  return [
    ...(def.kitPen ?? []).filter((b) => stars >= (b.minStars ?? 0)),
    ...(ee ? def.eePen ?? [] : []).filter((b) => b.levelThreshold <= 1 || ee!.enhanceLevel >= b.levelThreshold),
  ];
}

/** Whether `b` counts against `target`. Without one the reference enemy is a
 *  boss, of no element nor class. Every target is a Dimensional Singularity
 *  boss today, and none is a Healer, the one class the data asks for. */
function applies({ state, target: need }: LaunchPenBonus, hero: TargetHero, target: DamageTarget | null | undefined): boolean {
  if (state) return false;
  if (!need) return true;
  if (need.boss === false || need.class) return false;
  if (need.singularity && !target) return false;
  if (need.element && need.element !== target?.element) return false;
  return !need.weak || (!!target && hasAdvantage(hero.element, target.element));
}

/** The PEN of one skill, ‰: the entries of one buff (`id`) don't add up, nor do
 *  two Increased Penetration (`shared`) — the strongest stays. */
function penOf(skill: LaunchSkill | null, buffs: readonly LaunchPenBonus[]): number {
  const best = new Map<string, number>();
  for (const b of buffs) {
    if (b.skills && !(skill && b.skills.includes(skill))) continue;
    const key = b.shared ? "shared" : `id:${b.id}`;
    best.set(key, Math.max(best.get(key) ?? 0, b.value));
  }
  return [...best.values()].reduce((n, v) => n + v, 0);
}

/** What `pens` bring against `target`; undefined when that is nothing. */
export function launchPenOf(
  pens: readonly LaunchPenBonus[],
  hero: TargetHero & Pick<CharacterDef, "bestSkill" | "rotation">,
  target?: DamageTarget | null,
): LaunchPen | undefined {
  const buffs = pens.filter((b) => applies(b, hero, target));
  if (buffs.length === 0) return undefined;
  const { bestSkill: best } = hero;
  const hit = penOf(best ? (best.burst ? `B${best.burst}` : best.slot) : null, buffs) / 10;
  const shares = turnShares(hero.rotation);
  const turn = shares ? shares.map(({ skill, share }) => ({ share, pen: penOf(skill, buffs) / 10 })) : [{ share: 1, pen: hit }];
  return hit || turn.some((t) => t.pen) ? { hit, turn } : undefined;
}
