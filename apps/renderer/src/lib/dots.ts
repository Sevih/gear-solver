/**
 * The damage over time a hero's attacks leave on the enemy (`characters.json`
 * `dots`, `dotBoost`), as the damage ratings count it: what one cast deals over
 * the DoT's whole duration. In game each DoT put on ticks on its own at the
 * start of the target's turns, two of one cast included; a tick never crits and
 * reads neither DMG+ nor the element. Burn, Curse and Gnosis Beth's own ignore
 * the target's DEF, the others take DEF, PEN (the sheet's: what an attack adds
 * is gone by then) and the boss's damage reduction.
 *
 * Two steps, like `launchBonus.ts`: `dotKitOf` keeps what the hero has (stars,
 * Core Fusion, EE worn), `dotTermsOf` what it weighs against a target on the
 * best skill's cast and on the rotation's average turn, as a share of their
 * skill factor: the ratings multiply by that factor last.
 *
 * Left out: Curse (a share of the target's HP, the same for every build), DoTs
 * without an end, detonations, those of passives, chains and the EE; the
 * target's resistance isn't rolled. A DoT that replaces itself (`unique`) counts
 * whole at each cast.
 *
 * Pure.
 */
import type { CharacterDef, DotBoost, GearPiece, LaunchSkill, SkillDot } from "@gear-solver/core";
import { hasAdvantage, type DamageTarget, type TargetHero } from "./solver/target.js";

const STATS = ["atk", "def", "hp", "eff"] as const;
type DotStat = (typeof STATS)[number];
const isStat = (s: string): s is DotStat => (STATS as readonly string[]).includes(s);

/** `dotKitOf`. */
export interface DotKit {
  bySkill: Partial<Record<LaunchSkill, readonly SkillDot[]>>;
  boosts: readonly DotBoost[];
}

/** The DoTs reading one stat: that stat × `hit` over the best skill's cast,
 *  × `turn` over an average turn, both to be multiplied by the skill factor. */
export interface DotTerm { stat: DotStat; ignoresDef: boolean; hit: number; turn: number }

/** The fields this version reads. Newer data may carry another: the entry is
 *  then left out, never taken as always on. */
const DOT_FIELDS = new Set(["id", "type", "stat", "rate", "turns", "chance", "stacks", "ignoresDef", "ignoreResist", "unique", "target", "when", "state", "eeFrom", "eeBelow"]);
const BOOST_FIELDS = new Set(["id", "value", "types", "from", "minStars", "minFusion", "levelThreshold", "target", "state"]);
const only = (o: object, keys: ReadonlySet<string>) => Object.keys(o).every((k) => keys.has(k));
const DOT_TARGET = new Set(["boss", "alone"]), BOOST_TARGET = new Set(["boss"]);

/** The DoTs of a hero with `stars` wearing `ee` (null: none worn), at Core
 *  Fusion level `fusion` (0, unknown, reads the top one); undefined for none. */
export function dotKitOf(
  def: Pick<CharacterDef, "dots" | "dotBoost">, stars: number, ee: Pick<GearPiece, "enhanceLevel"> | null, fusion = 0,
): DotKit | undefined {
  // As the data counts it: 1 = worn, from +0 on.
  const level = ee ? Math.max(1, ee.enhanceLevel) : 0;
  const counted = (d: SkillDot): boolean =>
    only(d, DOT_FIELDS) && only(d.target ?? {}, DOT_TARGET) && (d.when === undefined || d.when === "advantage")
    && isStat(d.stat) && d.turns > 0 && level >= (d.eeFrom ?? 0) && level < (d.eeBelow ?? Infinity);
  const bySkill: DotKit["bySkill"] = {};
  for (const [skill, list] of Object.entries(def.dots ?? {}) as Array<[LaunchSkill, SkillDot[]]>) {
    const kept = list.filter(counted);
    if (kept.length) bySkill[skill] = kept;
  }
  if (Object.keys(bySkill).length === 0) return undefined;
  return {
    bySkill,
    boosts: (def.dotBoost ?? []).filter((b) => only(b, BOOST_FIELDS) && only(b.target ?? {}, BOOST_TARGET)
      && stars >= (b.minStars ?? 0) && (fusion <= 0 || fusion >= (b.minFusion ?? 0)) && level >= (b.levelThreshold ?? 0)),
  };
}

/** What `kit` weighs against `target`; without one, on the reference enemy: a
 *  boss, alone, of no element. Undefined when that is nothing. */
export function dotTermsOf(
  kit: DotKit | undefined, hero: TargetHero & Pick<CharacterDef, "bestSkill" | "rotation">, target?: DamageTarget | null,
): DotTerm[] | undefined {
  if (!kit) return undefined;
  const met = (b: Pick<SkillDot, "id" | "state" | "target" | "when">): boolean =>
    (!b.state || !!target?.on[b.id]) && b.target?.boss !== false
    && (!b.target?.alone || (target?.enemies ?? 1) <= 1)
    && (!b.when || (!!target && hasAdvantage(hero.element, target.element)));
  const boosts = kit.boosts.filter(met);
  /** Over one cast: the share of the stat dealt, by stat and by DEF read or not. */
  const cast = (skill: LaunchSkill): Map<string, number> => {
    const out = new Map<string, number>();
    for (const d of kit.bySkill[skill] ?? []) {
      if (!met(d) || target?.immune?.includes(d.type)) continue;
      const boost = 1 + boosts.reduce((n, b) => n + (b.types.includes(d.type) ? b.value : 0), 0) / 1000;
      const key = `${d.stat}|${d.ignoresDef ? 1 : 0}`;
      out.set(key, (out.get(key) ?? 0) + (d.rate / 1000) * (d.stacks ?? 1) * d.turns * (d.chance / 1000) * boost);
    }
    return out;
  };
  const terms = new Map<string, DotTerm>();
  const add = (on: "hit" | "turn", by: Map<string, number>, share: number) => {
    for (const [key, v] of by) {
      const [stat, free] = key.split("|") as [DotStat, string];
      const t = terms.get(key) ?? { stat, ignoresDef: free === "1", hit: 0, turn: 0 };
      t[on] += v * share;
      terms.set(key, t);
    }
  };
  const { bestSkill: best, rotation } = hero;
  const hit = best && best.factor > 0 ? { by: cast(best.burst ? `B${best.burst}` : best.slot), share: 1000 / best.factor } : null;
  if (hit) add("hit", hit.by, hit.share);
  if (rotation && rotation.factorPerTurn > 0) {
    for (const s of ["S1", "S2", "S3"] as const) {
      if (rotation.uses[s] > 0) add("turn", cast(s), (rotation.uses[s] / rotation.cycle) * (1000 / rotation.factorPerTurn));
    }
  } else if (hit) add("turn", hit.by, hit.share);
  const out = [...terms.values()].filter((t) => t.hit || t.turn);
  return out.length ? out : undefined;
}
