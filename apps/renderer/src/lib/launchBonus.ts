/**
 * What a hero's attacks carry on their own — kit (`characters.json` `kitPen`,
 * `kitDmg`) and worn EE (`eePen`, `eeDmg`): PEN added to the sheet's, 100 % at
 * most in all, and damage added to the rate, beside DMG+; also the element
 * advantage some always have (`advantage`, `eeAdvantage`). The game puts it on
 * when the attack starts and takes it off after: it never shows on the sheet.
 * PEN and DMG+ gear are worth less on a hero who has it.
 *
 * Two steps, like `dmgRatesOf`: `launchBuffsOf` keeps the buffs the hero has (by
 * stars, by the enhancement of the EE worn), `launchOf` what they bring to the
 * two hits the ratings score against a target.
 *
 * A buff that asks for a state of the fight (`state`) counts when the Target
 * says it is met, so never without one; one counted per ally missing (`per`),
 * as many times as the Target says. The long Increased Penetration effect, chains and Dual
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
  /** Multiplies the hit: 1 but for an advantage the hero's element lacks. */
  mult: number;
}

/** On the best skill's hit, and on each skill of the rotation with its share of
 *  a turn's damage. */
export interface Launch extends Bonus {
  turn: ReadonlyArray<Bonus & { share: number }>;
}

/** `launchBuffsOf`. */
export interface LaunchBuffs { pen: readonly LaunchBonus[]; dmg: readonly LaunchBonus[]; advantage: readonly LaunchRule[] }
type LaunchRule = Omit<LaunchBonus, "value">;

/** The fields and the enemy's conditions this version reads. */
const FIELDS = new Set(["id", "value", "skills", "shared", "target", "state", "minStars", "minFusion", "levelThreshold", "per"]);
const PER = new Set(["missing_ally"]);
const TARGETS = new Set(["boss", "element", "class", "weak", "singularity", "irregular", "broken"]);

/** Whether every condition of `b` is one we read. Newer data may carry another:
 *  the buff is then left out, never taken as always on. */
const known = (b: LaunchRule): boolean =>
  Object.keys(b).every((k) => FIELDS.has(k)) && (b.per === undefined || PER.has(b.per)) && Object.keys(b.target ?? {}).every((k) => TARGETS.has(k));

/** The launch buffs of a hero with `stars` wearing `ee` (null: none worn), at
 *  Core Fusion level `fusion`: 0, unknown, reads the top one like the sheet. */
export function launchBuffsOf(
  def: Pick<CharacterDef, "kitPen" | "eePen" | "kitDmg" | "eeDmg" | "advantage" | "eeAdvantage">, stars: number, ee: Pick<GearPiece, "enhanceLevel"> | null, fusion = 0,
): LaunchBuffs {
  const active = <T extends LaunchRule>(kit: ReadonlyArray<T & { minStars?: number; minFusion?: number }> = [], own: ReadonlyArray<T & { levelThreshold: number }> = []): T[] => [
    ...kit.filter((b) => known(b) && stars >= (b.minStars ?? 0) && (fusion <= 0 || fusion >= (b.minFusion ?? 0))),
    ...(ee ? own : []).filter((b) => known(b) && (b.levelThreshold <= 1 || ee!.enhanceLevel >= b.levelThreshold)),
  ];
  return { pen: active(def.kitPen, def.eePen), dmg: active(def.kitDmg, def.eeDmg), advantage: active<LaunchRule>(def.advantage, def.eeAdvantage) };
}

/** Whether `b` adds nothing to an entry of its `id` that is always on: same
 *  enemy, its attacks among those, no more. Dahlia at 9★ has her state for good. */
const always = (b: LaunchRule, list: readonly LaunchRule[]): boolean => list.some((c) =>
  c.id === b.id && !c.state && !c.per && JSON.stringify(c.target ?? {}) === JSON.stringify(b.target ?? {})
  && (!c.skills || (!!b.skills && b.skills.every((s) => c.skills!.includes(s))))
  && ((c as Partial<LaunchBonus>).value ?? 0) >= ((b as Partial<LaunchBonus>).value ?? 0));

/** The states of the fight `buffs` ask for and a Dimensional Singularity boss can
 *  meet, one entry per state; none for what is always on anyway. */
export function statesOf(buffs: LaunchBuffs): Array<{ text: string; ids: string[]; pen: number; dmg: number }> {
  const out = new Map<string, { text: string; ids: string[]; pen: number; dmg: number }>();
  const read = (list: readonly LaunchRule[], on: "pen" | "dmg" | null) => {
    for (const b of list) {
      if (!b.state || b.target?.class || b.target?.irregular || b.target?.boss === false || always(b, list)) continue;
      const row = out.get(b.state.en) ?? { text: b.state.en, ids: [], pen: 0, dmg: 0 };
      if (!row.ids.includes(b.id)) row.ids.push(b.id);
      const value = (b as Partial<LaunchBonus>).value ?? 0;
      if (on && Math.abs(value) > Math.abs(row[on])) row[on] = value;
      out.set(b.state.en, row);
    }
  };
  read(buffs.pen, "pen");
  read(buffs.dmg, "dmg");
  read(buffs.advantage, null);
  return [...out.values()];
}

/** Most allies a team of four can miss. */
export const MOST_MISSING = 3;

/** The counts of the fight `buffs` ask for (`per`), one entry per buff. */
export function countsOf(buffs: LaunchBuffs): Array<{ id: string; value: number; max: number }> {
  const out = new Map<string, { id: string; value: number; max: number }>();
  for (const b of buffs.dmg) if (b.per && !out.has(b.id)) out.set(b.id, { id: b.id, value: b.value, max: MOST_MISSING });
  return [...out.values()];
}

/** How many times `b` counts against `target`: 1 but for a count. */
const timesOf = (b: Pick<LaunchBonus, "id" | "per">, target: DamageTarget | null | undefined): number =>
  b.per ? Math.max(0, Math.min(MOST_MISSING, Math.floor(target?.on[b.id] ?? 0))) : 1;

/** Whether `b` counts against `target`. Without one the reference enemy is a
 *  boss, of no element nor class, not broken. Every target is a Dimensional
 *  Singularity boss today, and none is a Healer, the one class the data asks for. */
function applies({ id, state, target: need }: LaunchRule, hero: TargetHero, target: DamageTarget | null | undefined, forced = false): boolean {
  if (state && !target?.on[id]) return false;
  if (!need) return true;
  if (need.boss === false || need.class || need.irregular) return false;
  if (need.singularity && !target) return false;
  if (need.broken && !target?.broken) return false;
  if (need.element && need.element !== target?.element) return false;
  return !need.weak || forced || (!!target && hasAdvantage(hero.element, target.element));
}

const servesOn = (b: LaunchRule, skill: LaunchSkill | null) => !b.skills || (!!skill && b.skills.includes(skill));

/** What `buffs` add to one skill, ‰: the entries of one buff (`id`) don't add
 *  up, nor do two Increased Penetration (`shared`) — the strongest stays. */
function sumOn(skill: LaunchSkill | null, buffs: readonly LaunchBonus[]): number {
  const best = new Map<string, number>();
  for (const b of buffs) {
    if (!servesOn(b, skill)) continue;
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
  const on = (skill: LaunchSkill | null): Bonus => {
    const forced = !!target?.forced && buffs.advantage.some((b) => servesOn(b, skill) && applies(b, hero, target));
    const sum = (list: readonly LaunchBonus[]) => sumOn(skill, list.flatMap((b) => {
      const n = applies(b, hero, target, forced) ? timesOf(b, target) : 0;
      return n === 0 ? [] : [n === 1 ? b : { ...b, value: b.value * n }];
    }));
    return {
      pen: sum(buffs.pen) / 10,
      dmg: sum(buffs.dmg) / 1000 + (forced ? target!.forced!.rate : 0),
      mult: forced ? target!.forced!.mult : 1,
    };
  };
  const { bestSkill: best } = hero;
  const hit = on(best ? (best.burst ? `B${best.burst}` : best.slot) : null);
  const turn = turnShares(hero.rotation)?.map(({ skill, share }) => ({ share, ...on(skill) })) ?? [{ share: 1, ...hit }];
  return [hit, ...turn].some((b) => b.pen || b.dmg || b.mult !== 1) ? { ...hit, turn } : undefined;
}
