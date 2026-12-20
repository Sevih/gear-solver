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
 * Left out: what needs a condition (`when`), Dual Attacks only (`dualOnly`),
 * and damage to bosses (the Optimizer doesn't know its target).
 *
 * Pure.
 */
import { effectiveCharacter, resolveOption, type Character, type CharactersTable, type GearPiece, type TeamPassive } from "@gear-solver/core";
import { buildPieces, type Team, type TeamMember, type TeamTalismanBuff } from "./teams.js";

export interface TeamPassives {
  /** What the member's sheet counts, with the member bringing each. */
  buffs: readonly TeamTalismanBuff[];
  /** The members whose passives for this one are left out, at least in part:
   *  a condition, or damage to bosses. */
  uncounted: readonly string[];
}

/** The passives member `heroUid` of `team` receives. */
export type TeamPassivesOf = (team: Team, heroUid: string) => TeamPassives;

const STAT: Partial<Record<string, string>> = {
  atk: "ST_ATK", def: "ST_DEF", hp: "ST_HP", spd: "ST_SPEED", chc: "ST_CRITICAL_RATE", chd: "ST_CRITICAL_DMG_RATE",
  eff: "ST_BUFF_CHANCE", res: "ST_BUFF_RESIST", pen: "ST_PIERCE_POWER_RATE",
  dmg_up: "ST_DMG_BOOST", dmg: "ST_DMG_BOOST", dmg_red: "ST_DMG_REDUCE_RATE", dmg_taken: "ST_DMG_REDUCE_RATE",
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

/** The EE a member brings: the one of their retained build, else the one they
 *  wear. `solved` (the member being solved): the one they wear, the only one a
 *  solve takes, unless their filters leave its slot empty. */
function eeOf(m: TeamMember, solved: boolean, pieces: ReadonlyMap<string, GearPiece>, worn: ReadonlyMap<string, GearPiece>): GearPiece | null {
  if (solved) return m.filters.options.emptySlots?.includes("exclusive") ? null : worn.get(m.heroUid) ?? null;
  if (!m.build) return worn.get(m.heroUid) ?? null;
  for (const uid of buildPieces(m.build)) {
    const p = pieces.get(uid);
    if (p?.slot === "exclusive") return p;
  }
  return null;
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
    const buffs: TeamTalismanBuff[] = [];
    const uncounted = new Set<string>();
    if (!me) return { buffs, uncounted: [] };
    for (const m of team.members) {
      const bearer = heroes.get(m.heroUid);
      const passives = bearer && effectiveCharacter(bearer, characters).def?.teamPassives;
      if (!bearer || !passives) continue;
      const self = m.heroUid === heroUid;
      for (const p of activeTeamPassives(passives, bearer, eeOf(m, self, pieces, worn))) {
        if (self && (p.to === "others" || p.inSheet)) continue;
        if ((p.class && p.class !== me.cls) || (p.element && p.element !== me.element)) continue;
        if (p.dualOnly) continue;
        const st = STAT[p.effect];
        const s = p.when || !st ? null : resolveOption({ st, ap: p.ap === "rate" ? "OAT_RATE" : "OAT_ADD", v: p.value }, 1);
        if (!s) { uncounted.add(m.heroUid); continue; }
        buffs.push({ stat: s.stat, value: s.value, percent: s.percent, fromBuff: true, stacks: true, heroUid: m.heroUid });
      }
    }
    return { buffs, uncounted: [...uncounted] };
  };
}

/** The Optimizer banner's line on the team passives — « Team passives: CHC +12%
 *  (Maxwell, Ame), SPD +10 (Valentine) », one part per stat, summed, in order of
 *  appearance; null when nothing is counted. */
export function teamPassivesNotice(
  { buffs }: TeamPassives, nameOf: (heroUid: string) => string, labelOf: (stat: string) => string,
): string | null {
  const byStat = new Map<string, { stat: string; percent: boolean; value: number; from: Set<string> }>();
  for (const b of buffs) {
    const key = `${b.stat}|${b.percent}`;
    const cur = byStat.get(key) ?? { stat: b.stat, percent: b.percent, value: 0, from: new Set<string>() };
    cur.value += b.value;
    cur.from.add(nameOf(b.heroUid));
    byStat.set(key, cur);
  }
  if (byStat.size === 0) return null;
  return `Team passives: ${[...byStat.values()].map((s) => `${labelOf(s.stat)} +${Math.round(s.value * 10) / 10}${s.percent ? "%" : ""} (${[...s.from].join(", ")})`).join(", ")}`;
}
