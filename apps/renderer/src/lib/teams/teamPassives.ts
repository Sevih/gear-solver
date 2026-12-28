/**
 * The passives the members of a team give each other (`characters.json`
 * `teamPassives`): transcendence, skills, class, Core Fusion and EE, all on for
 * the whole fight, most of them still there once their bearer is dead. Unlike a
 * Talisman's main stat they stack, two bearers of the same one included.
 *
 * Counted on a member's sheet in team context (`teamSolveScope`), never in
 * their CP: the game's own sheet shows a hero their own passives only.
 *  - a stat, in the bucket the game puts it in (`resolveOption`, `fromBuff`);
 *  - permanent damage dealt and damage taken, as DMG+ and DMG-: the game adds
 *    them to the same damage rate, so the ratings come out the same.
 *  - damage to bosses, apart (`vsDmg`): the ratings read it against a target.
 *  - damage per debuff on the boss, by the Target, which asks for their number.
 * Left out: what needs a condition (`when`) or another count (`per`), and Dual Attacks only (`dualOnly`).
 *
 * Pure.
 */
import { debuffDmgOf, isDebuffDmg, type TargetHero } from "../solver/target.js";
import { effectiveCharacter, resolveOption, type Character, type CharactersTable, type GearPiece, type StatType, type TeamPassive } from "@gear-solver/core";
import type { MinMax } from "../solver/builderFilters.js";
import { buildPieces, type Team, type TeamMember, type TeamTalismanBuff } from "./teams.js";

/** A passive a member receives. */
export interface TeamPassiveBuff extends TeamTalismanBuff {
  /** Lost when the OTHER member bringing it dies. */
  endsOnDeath?: true;
  /** Against bosses only: counted with a target, not without. */
  boss?: true;
}

export interface TeamPassives {
  /** What the member's sheet counts, with the member bringing each. */
  buffs: readonly TeamPassiveBuff[];
  /** The members whose passives for this one are left out, at least in part:
   *  a condition. */
  uncounted: readonly string[];
  /** Every member as a target sees them, the receiver included. */
  roster?: readonly TargetHero[];
}

/** The passives member `heroUid` of `team` receives. */
export type TeamPassivesOf = (team: Team, heroUid: string) => TeamPassives;

const STAT: Partial<Record<string, string>> = {
  atk: "ST_ATK", def: "ST_DEF", hp: "ST_HP", spd: "ST_SPEED", chc: "ST_CRITICAL_RATE", chd: "ST_CRITICAL_DMG_RATE",
  eff: "ST_BUFF_CHANCE", res: "ST_BUFF_RESIST", pen: "ST_PIERCE_POWER_RATE",
  dmg_up: "ST_DMG_BOOST", dmg: "ST_DMG_BOOST", dmg_red: "ST_DMG_REDUCE_RATE", dmg_taken: "ST_DMG_REDUCE_RATE", dmg_boss: "ST_DMG_BOOST",
};

/** The tier of `p` the bearer has reached (higher replaces lower), null below it. */
function tierReached(p: TeamPassive, bearer: Character, ee: Pick<GearPiece, "enhanceLevel"> | null): number | null {
  if (p.from === "ee") {
    const need = p.eeLevel ?? 0;
    return ee && ee.enhanceLevel >= need ? need : null;
  }
  if (p.from === "transcend") {
    const need = p.minStars ?? 0;
    return bearer.stars >= need ? need : null;
  }
  if (p.from !== "skill") return null;
  const need = p.level ?? 0;
  const { skills } = bearer;
  const level = p.skill === "S1" ? skills.first : p.skill === "S2" ? skills.second : p.skill === "S3" ? skills.ultimate
    : p.skill === "fusion" ? bearer.fusionLevel : 0;
  return level >= need ? need : null;
}

/** The lines of `bearer` in force: of those that differ by their tier only,
 *  the highest reached. */
export function activeTeamPassives(
  passives: readonly TeamPassive[], bearer: Character, ee: Pick<GearPiece, "enhanceLevel"> | null,
): TeamPassive[] {
  const best = new Map<string, { tier: number; p: TeamPassive }>();
  for (const p of passives) {
    const tier = tierReached(p, bearer, ee);
    if (tier == null) continue;
    const key = [p.from, p.skill, p.effect, p.ap, p.to, p.class, p.element, p.when, p.dualOnly].join("|");
    const cur = best.get(key);
    if (!cur || tier > cur.tier) best.set(key, { tier, p });
  }
  return [...best.values()].map((b) => b.p);
}

/** The EE a member brings: none when their retained build leaves the slot empty
 *  on purpose (`emptySlots`), the one of that build, else the one they wear (no
 *  build, or a build that doesn't say: a saved lineup the game kept in part, an
 *  EE gone since). `solved` (the member being solved): the one they wear, the only one a
 *  solve takes, unless their filters leave its slot empty. */
function eeOf(m: TeamMember, solved: boolean, pieces: ReadonlyMap<string, GearPiece>, worn: ReadonlyMap<string, GearPiece>): GearPiece | null {
  if (solved) return m.filters.options.emptySlots?.includes("exclusive") ? null : worn.get(m.heroUid) ?? null;
  if (m.build?.emptySlots?.includes("exclusive")) return null;
  for (const uid of m.build ? buildPieces(m.build) : []) {
    const p = pieces.get(uid);
    if (p?.slot === "exclusive") return p;
  }
  return worn.get(m.heroUid) ?? null;
}

/** The reader of a roster's team passives. In team order; a line `inSheet` is
 *  already on its bearer's own sheet, so it goes to the others only. */
export function teamPassivesReader(
  inventory: { characters: readonly Character[]; gear: readonly GearPiece[] },
  characters: CharactersTable | null | undefined,
): TeamPassivesOf {
  const heroes = new Map(inventory.characters.map((c) => [c.uid, c]));
  const pieces = new Map(inventory.gear.map((g) => [g.uid, g]));
  const worn = new Map(inventory.gear.flatMap((g) => (g.slot === "exclusive" && g.equippedBy ? [[g.equippedBy, g] as const] : [])));
  return (team, heroUid) => {
    const receiver = heroes.get(heroUid);
    const me = receiver ? effectiveCharacter(receiver, characters).def : null;
    const buffs: TeamPassiveBuff[] = [];
    const uncounted = new Set<string>();
    if (!me || team.plan === "supporters") return { buffs, uncounted: [] };
    for (const m of team.members) {
      const bearer = heroes.get(m.heroUid);
      const passives = bearer && effectiveCharacter(bearer, characters).def?.teamPassives;
      if (!bearer || !passives) continue;
      const self = m.heroUid === heroUid;
      for (const p of activeTeamPassives(passives, bearer, eeOf(m, self, pieces, worn))) {
        if (self && (p.to === "others" || p.inSheet)) continue;
        if ((p.class && p.class !== me.cls) || (p.element && p.element !== me.element)) continue;
        // Per debuff on the boss: the Target counts it (`roster`).
        if (p.dualOnly || isDebuffDmg(p)) continue;
        const st = STAT[p.effect];
        const s = p.when || p.per !== undefined || !st ? null : resolveOption({ st, ap: p.ap === "rate" ? "OAT_RATE" : "OAT_ADD", v: p.value }, 1);
        if (!s) { uncounted.add(m.heroUid); continue; }
        const boss = p.effect === "dmg_boss";
        buffs.push({ stat: boss ? ("vsDmg" as StatType) : s.stat, value: s.value, percent: s.percent, fromBuff: true, stacks: true, heroUid: m.heroUid, ...(p.endsOnDeath && !self ? { endsOnDeath: true } : {}), ...(boss ? { boss } : {}) });
      }
    }
    const roster = team.members.flatMap((m): TargetHero[] => {
      const h = heroes.get(m.heroUid);
      const def = h && effectiveCharacter(h, characters).def;
      return def ? [{ element: def.element, cls: def.cls, ...debuffDmgOf(def) }] : [];
    });
    return { buffs, uncounted: [...uncounted], roster };
  };
}

const amount = (b: { value: number; percent: boolean }) => `+${Math.round(b.value * 10) / 10}${b.percent ? "%" : ""}`;

/** What the passives add to each stat a filter bounds (`atkPct` on `atk`):
 *  « +15 », « +150 +6% » (points, then a rate). */
export function passivesByStat({ buffs }: TeamPassives): Record<string, string> {
  const sums = new Map<string, { stat: string; percent: boolean; value: number }>();
  for (const b of buffs) {
    const stat = b.stat.replace(/Pct$/, "");
    const key = `${stat}|${b.percent}`;
    const cur = sums.get(key) ?? { stat, percent: b.percent, value: 0 };
    cur.value += b.value;
    sums.set(key, cur);
  }
  const out: Record<string, string> = {};
  for (const s of [...sums.values()].sort((a, b) => Number(a.percent) - Number(b.percent))) {
    out[s.stat] = out[s.stat] ? `${out[s.stat]} ${amount(s)}` : amount(s);
  }
  return out;
}

/** Labels as the Optimizer's filter panels have them (`SOLVER_STATS`, a test
 *  keeps them equal: the lib doesn't import `screens/`). */
export const BOUND_LABEL: Record<string, string> = {
  atk: "ATK", def: "DEF", hp: "HP", spd: "SPD", critRate: "CHC", critDmg: "CHD", pen: "PEN%", dmgUp: "DMG UP%", dmgReduce: "DMG RED%", eff: "EFF", effRes: "RES",
};

/** The ratings a passive raises, by the stats they read. Labels as
 *  `SOLVER_RATINGS`. */
export const RATINGS: Record<string, { label: string; stats: readonly string[] }> = {
  hps: { label: "HpS", stats: ["hp", "spd"] },
  ehp: { label: "Ehp", stats: ["hp", "def", "dmgReduce"] },
  ehps: { label: "EhpS", stats: ["hp", "def", "dmgReduce", "spd"] },
  dmg: { label: "Dmg", stats: ["atk", "critRate", "critDmg", "dmgUp", "pen"] },
  dmgs: { label: "DmgS", stats: ["atk", "critRate", "critDmg", "dmgUp", "pen", "spd"] },
  mcd: { label: "Mcd", stats: ["atk", "critDmg", "dmgUp", "pen"] },
  mcds: { label: "McdS", stats: ["atk", "critDmg", "dmgUp", "pen", "spd"] },
  dmgh: { label: "DmgH", stats: ["hp", "critRate", "critDmg", "dmgUp", "pen"] },
};

/** The maximums the passives push the member's stats towards — « SPD +15 from
 *  team (max 162) · Ehp (max 40000) » —, why a solve may come back empty (a
 *  minimum, they only help); null when there is none. */
export function passivesOverMax(
  passives: TeamPassives | undefined,
  filters: { statFilters: Record<string, MinMax>; ratingFilters: Record<string, MinMax> },
): string | null {
  if (!passives) return null;
  const by = passivesByStat(passives);
  const parts = [
    ...Object.entries(filters.statFilters).flatMap(([k, b]) => (b?.max != null && by[k] ? [`${BOUND_LABEL[k] ?? k} ${by[k]} from team (max ${b.max})`] : [])),
    ...Object.entries(filters.ratingFilters).flatMap(([k, b]) => (b?.max != null && RATINGS[k]?.stats.some((s) => by[s]) ? [`${RATINGS[k]!.label} (max ${b.max})`] : [])),
  ];
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** The Optimizer banner's line on the team passives — « Team passives: CHC +12%
 *  (Maxwell, Ame), DMG- +34% (Eliza, Skadi; +30% lost if Eliza dies) », one part
 *  per stat, summed, in order of appearance; null when nothing is counted.
 *  The damage to bosses counts with a target only. */
export function teamPassivesNotice(
  { buffs }: TeamPassives, nameOf: (heroUid: string) => string, labelOf: (stat: string) => string, hasTarget = false,
): string | null {
  const byStat = new Map<string, { stat: string; percent: boolean; value: number; from: Set<string>; lost: string[] }>();
  for (const b of buffs) {
    if (b.boss && !hasTarget) continue;
    const key = `${b.stat}|${b.percent}`;
    const cur = byStat.get(key) ?? { stat: b.stat, percent: b.percent, value: 0, from: new Set<string>(), lost: [] };
    cur.value += b.value;
    cur.from.add(nameOf(b.heroUid));
    if (b.endsOnDeath) cur.lost.push(`; ${amount(b)} lost if ${nameOf(b.heroUid)} dies`);
    byStat.set(key, cur);
  }
  if (byStat.size === 0) return null;
  return `Team passives: ${[...byStat.values()].map((s) => `${s.stat === "vsDmg" ? "DMG+ to bosses" : labelOf(s.stat)} ${amount(s)} (${[...s.from].join(", ")}${s.lost.join("")})`).join(", ")}`;
}
