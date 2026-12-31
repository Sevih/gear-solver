/**
 * The boss a solve builds for — the Optimizer's Target: Dimensional Singularity,
 * World Boss, Guild Raid. The only place that knows what such a fight does to a
 * hero's damage: the
 * engine and the ratings read the numbers resolved here (`DamageTarget`), the
 * screens the choices. A correction of the model stays in this file and in
 * `boss-targets.json`.
 *
 * Same formula as the site's damage calculator:
 *   rate of a hit = 1 (CHD for a critical one) + the hero's DMG+ + the EX Buff
 *                   − the boss's own reduction − its rank's, 30 % at least
 *   final damage  × 1.2 with the element advantage, 1 or 0.8 without, then
 *                   ×0.3 when there is none
 * DMG+ also holds the account's Geas and the hero's Personal Gift that add
 * damage (`damage-nodes.json`), and the day's Quirk Infusion; the stats are the fight's (`FinalStats.fight`):
 * the sheet's, the affinity and the Astral Prisms of the mode.
 * Without an EX Buff the fight is at rank SSS, with one at EX: the first rank
 * that gives it. Higher EX ranks change nothing a hero's damage reads.
 *
 * World Boss and Guild Raid: one boss of the Teams tab is several fights
 * (`fightOf`: a league's phase, the raid's main boss or a sub-boss), each with
 * its ranks or stages (`tierOf`: the last one unless picked). No EX Buff, no
 * element penalty but the 0.8, and the +15 passives and prisms of Dimensional
 * Singularity do nothing there. Some of these bosses give the team stats, the
 * element advantage, or damage to some attacks (`DamageTarget.bonus`,
 * `attacks`); the Geas picked against a raid's main boss are more passives.
 *
 * Pure.
 */
import {
  gameDayOf, trustExpToLevel,
  FORM_FIELDS, type BossTarget, type BossTargetMode, type Character, type CharacterDef, type DamageNode, type GameData, type GearPiece, type StatType,
  type LaunchBonus, type LaunchSkill, type BossTargetTier, type TargetPassive, type TeamPassive, type UserGeasLevels,
} from "@gear-solver/core";
import type { FightFlats, ScalingMap } from "../composeBuild.js";
import { dmgShareOf, moduleShareOf } from "../dmgRate.js";
import { gearEffectLines, gearKeys } from "./gearEffects.js";
import { givenBuffsOf, type DeclaredBuffs, type GivenBuffs } from "./givenBuffs.js";
import { ownTeamBonus, talismanTwice, type FightBonus } from "./infusedTeamBonus.js";
import { passiveOf, passiveRowKey, type CountedPassive } from "../singularityPassives.js";

export const SINGULARITY_MODE = "dimensional-singularity";
export const WORLD_BOSS_MODE = "world-boss";
export const GUILD_RAID_MODE = "guild-raid";
/** The modes the Target offers, keys of `BossTargetsTable.modes`. */
export const TARGET_MODES = [SINGULARITY_MODE, WORLD_BOSS_MODE, GUILD_RAID_MODE] as const;
export type TargetModeId = (typeof TARGET_MODES)[number];
const isMode = (v: unknown): v is TargetModeId => (TARGET_MODES as readonly unknown[]).includes(v);

/** The most buffs counted on a hero (`TargetPassive.per`): the game sets no
 *  maximum, a field needs one. */
export const MAX_PER = 10;

/** The target as the filters keep it. */
export interface TargetChoice {
  mode: TargetModeId;
  /** A boss of the mode in `team-bosses.json`. */
  boss: string;
  /** Which of its fights, a key of `BossTargetMode.bosses`; absent = `fightOf`'s. */
  fight?: string;
  /** A key of the fight's `tiers`, outside Dimensional Singularity; absent = the last. */
  tier?: string;
  /** The Geas taken, by id. */
  geas?: string[];
  /** A key of `exBuffs`; null = no EX Buff (rank SSS); absent = the boss's own. */
  ex?: string | null;
  /** The conditions the player says are met, by passive id: 1, or the stacks. The
   *  states the hero's own buffs ask for are in too, by buff id. */
  on?: Record<string, number>;
  /** The hero has the day's Quirk Infusion; absent = as the capture of today says. */
  gift?: boolean;
  /** The hero is rated transformed (`CharacterDef.form`); absent = as they start. */
  form?: boolean;
}

/** What the ratings read of a target. Rates as fractions, 1 = +100 %. */
export interface DamageTarget {
  mode: TargetModeId;
  def: number;
  /** Its DEF before what the boss itself adds or takes, when it does: the game
   *  adds every rate up, so a build's Decreased Defense is off this one. */
  baseDef?: number;
  /** Share of `baseDef` (0–1) its own passives take that Decreased Defense
   *  doesn't add to (`BossTarget.defDownOnce`): the stronger one counts. */
  defDownOnce?: number;
  /** The damage it takes off, in `rate` for a hit: a tick of a DoT reads it alone. */
  dmgRed?: number;
  /** Its own ATK, Effectiveness and Max HP; absent = unknown. */
  atk?: number;
  eff?: number;
  hp?: number;
  /** Enemies of its wave, itself included; absent = unknown. */
  enemies?: number;
  /** The buffs it always has that the game counts (`BossTarget.buffs`). */
  buffs?: number;
  /** What it is immune to (`BossTarget.immune`). */
  immune?: readonly string[];
  /** The stats no debuff lowers on it (`BossTarget.statImmune`). */
  statImmune?: readonly string[];
  /** The buffs the player says are there whatever the build (`givenBuffs.ts`). */
  given?: GivenBuffs;
  /** The buffs the hero's Geas put on when an attack starts: always, and those
   *  with the element advantage the hero lacks against this boss (they count
   *  on an attack that always has it). */
  launch?: { always: number; forced: number };
  /** Added to the rate of every hit. */
  rate: number;
  /** Added to it when the build's Effectiveness is no higher than `eff`. */
  effShort?: number;
  /** Added to a critical hit's only. */
  critDmg: number;
  /** Added to the hero's CHC, in points. */
  critRate: number;
  /** Share of that CHC, `critRate` in, it adds or takes: −1, the hero never crits. */
  critFactor?: number;
  /** Multiplies the final damage. */
  final: number;
  /** Share of the best hit (0 or 1) and of a turn's damage the Ultimate makes. */
  ultHit: number;
  ultTurn: number;
  /** The hero's attacks, for what their Chaos Module works on. */
  kit: HeroAttacks;
  /** `CET_*`: the « vs ‹element› » lines that count. */
  element: string;
  broken: boolean;
  /** `TargetChoice.on`: the kit's own states are read there too. */
  on: Readonly<Record<string, number>>;
  /** What an attack that always has the element advantage gains, for a hero
   *  without it: damage rate, and the multiplier of the hit. */
  forced?: { rate: number; mult: number };
  /** Added to the hero's stats in the fight (`ScalingMap.fight`). */
  affinity: FightFlats;
  /** What the boss gives (or takes from) the hero's stats. */
  bonus?: FightBonus;
  /** What it does to some of the hero's attacks, or per debuff on it. */
  attacks?: readonly LaunchBonus[];
  /** The infusion is counted, with what it counts twice. */
  twice?: FightBonus;
  /** The unique effects of the weapons and accessories (`gearEffects.ts`). */
  gear?: { table: NonNullable<GameData["gearEffects"]> };
}

/** The fights of `mode` the Target offers; undefined without the data. */
export function targetMode(game: Pick<GameData, "bossTargets"> | null | undefined, mode: string = SINGULARITY_MODE): BossTargetMode | undefined {
  return game?.bossTargets?.modes[mode];
}

/** A fight of a boss, by its key. */
export interface TargetFight { key: string; boss: BossTarget }

/** The fights of boss `id`, in the data's order: itself in Dimensional
 *  Singularity, else those placed at it. */
export function fightsOf(table: BossTargetMode | undefined, id: string): TargetFight[] {
  const own = table?.bosses[id];
  if (own && !own.place) return [{ key: id, boss: own }];
  return Object.entries(table?.bosses ?? {}).flatMap(([key, boss]) => (boss.place === id ? [{ key, boss }] : []));
}

/** The fight `choice` is about: the one picked, else a raid's main boss, else
 *  the last (the hardest league's last phase). */
export function fightOf(table: BossTargetMode | undefined, choice: Pick<TargetChoice, "boss" | "fight">): TargetFight | undefined {
  const fights = fightsOf(table, choice.boss);
  return fights.find((f) => f.key === choice.fight) ?? fights.find((f) => f.boss.role === "main") ?? fights[fights.length - 1];
}

/** The rank or stage it is fought at. */
export function tierOf(boss: BossTarget, choice: Pick<TargetChoice, "tier">): string | undefined {
  const keys = Object.keys(boss.tiers);
  return choice.tier && keys.includes(choice.tier) ? choice.tier : keys[keys.length - 1];
}

/** Every field and value of a passive this version reads: newer data may carry
 *  another, the passive is then left out, never taken as always on. */
const FIELDS = new Set(["id", "effect", "value", "class", "element", "team", "state", "stacks", "per", "unless", "each", "skills", "range", "when", "needs", "turns"]);
const EFFECTS = new Set(["dmg", "crit_dmg", "chc", "chc_rate", "def", "pen", "atk", "hp", "hero_def", "eff", "eff_flat", "advantage"]);
const PER = new Set([undefined, "hero_buffs", "hero_debuffs", "target_debuffs"]);
const WHEN = new Set([undefined, "advantage", "equal", "disadvantage"]);
const readable = (p: TargetPassive): boolean => Object.keys(p).every((k) => FIELDS.has(k)) && EFFECTS.has(p.effect) && PER.has(p.per) && WHEN.has(p.when)
  // Limited to some attacks, or per debuff on the boss: damage only (`attacksOf`).
  && ((!p.skills && !p.range && p.per !== "target_debuffs") || p.effect === "dmg");

/** The boss's passives and those of the Geas taken: two Geas of one buff put it
 *  on once. */
export function passivesOf(boss: BossTarget, choice: Pick<TargetChoice, "geas">): TargetPassive[] {
  const geas = new Map((boss.geas ?? []).filter((g) => choice.geas?.includes(g.id)).flatMap((g) => g.passives.map((p) => [p.id, p] as const)));
  return [...(boss.passives ?? []), ...geas.values()].filter(readable);
}

/** Those of `list` that concern `hero` and that this version can't read: left out
 *  of the numbers, which the player is told. */
export const unreadOf = (list: readonly TargetPassive[] | undefined, hero: TargetHero): TargetPassive[] =>
  (list ?? []).filter((p) => !readable(p) && isOf(hero, p));

/** A hero as a target sees them. */
export interface TargetHero {
  element?: string | null; cls?: string | null;
  /** Damage they give their whole team, themselves included, per debuff on the
   *  boss, ‰ (`debuffDmgOf`); absent = none. */
  debuffDmg?: number;
}

/** Whether `p` is damage per debuff on the target, for the whole team and
 *  always on: the one passive with a count this version reads. */
export const isDebuffDmg = (p: TeamPassive): boolean =>
  p.per === "target_debuffs" && p.effect === "dmg" && p.ap === "rate" && p.from === "skill" && p.level === undefined && p.to === "team"
  && !p.class && !p.element && !p.when && !p.dualOnly;

/** `TargetHero.debuffDmg` of `def`, as a field to spread. */
export function debuffDmgOf(def: Pick<CharacterDef, "teamPassives">): Pick<TargetHero, "debuffDmg"> {
  const debuffDmg = (def.teamPassives ?? []).reduce((n, p) => n + (isDebuffDmg(p) ? p.value : 0), 0);
  return debuffDmg ? { debuffDmg } : {};
}

/** What the team's passives add to `hero`'s damage per debuff on the boss: the
 *  hero's own alone when the team isn't known. */
const teamCounts = (hero: TargetHero, team: readonly TargetHero[] | null): LaunchBonus[] =>
  (team ?? [hero]).flatMap((m, i) => (m.debuffDmg ? [{ id: `team:debuffs:${i}`, value: m.debuffDmg, per: "target_debuffs" as const }] : []));

type HeroAttacks = Pick<CharacterDef, "bestSkill" | "rotation" | "attackRange">;
export type TargetHeroDef = TargetHero & HeroAttacks & Pick<CharacterDef, "form"> & Partial<HeroFight>;

/** `def` as `choice` rates it: with the kit of its combat form when asked. */
export function ratedDef(def: CharacterDef, choice: TargetChoice | null | undefined): CharacterDef {
  if (!def.form || !choice?.form) return def;
  const base = { ...def };
  for (const k of FORM_FIELDS) delete base[k];
  const { id: _id, ...kit } = def.form;
  return { ...base, ...kit };
}

/** What a hero brings to a fight besides the sheet. */
export interface HeroFight extends Pick<TargetHero, "debuffDmg"> {
  affinity: FightFlats;
  /** Damage of the Geas and Personal Gift nodes, ‰. */
  nodes: ReadonlyArray<{ value: number; when?: DamageNode["when"] }>;
  /** The Quirk Infusion that would add damage, ‰, and whether the capture shows
   *  it given today. */
  infusion?: { value: number; today: boolean };
  /** What the infusion counts twice (`infusedTeamBonus.ts`), the Talisman apart. */
  twice?: FightBonus;
  /** The hero has a combat form (`CharacterDef.form`). */
  transforms?: true;
  /** The buffs its Geas put on when an attack starts (`DamageNodesTable.launch`), one per node. */
  launch?: ReadonlyArray<{ buff: string; when?: "advantage" }>;
}

/** `launchCounts`: one buff per node taken, by whether the element advantage
 *  puts it on. Two nodes of one buff put on two: the game adds one per node,
 *  and the only buff two nodes share builds up (R-273). */
function launchCounts(list: NonNullable<HeroFight["launch"]>, edge: boolean): { always: number; forced: number } {
  const always = list.filter((q) => !q.when || edge).length;
  return { always, forced: list.length - always };
}

/** `HeroFight` of `c`. `geas`: the account's levels; null = unknown, at their
 *  maximum like on the sheet. */
export function heroFightOf(
  game: Pick<GameData, "damageNodes" | "trustCharacter">, c: Pick<Character, "trustExp" | "personalGift" | "giftDay" | "stars">,
  def: Pick<CharacterDef, "cls" | "element" | "trust" | "giftInfusion" | "teamPassives" | "form">, geas: UserGeasLevels | null,
): HeroFight {
  const nodes: Array<HeroFight["nodes"][number]> = [];
  const read = (table: Record<string, DamageNode> | undefined, levels: Record<string, number> | null) => {
    for (const [id, n] of Object.entries(table ?? {})) {
      if (n.hero && !isOf({ element: def.element, cls: def.cls }, n.hero)) continue;
      const level = levels ? levels[id] ?? 0 : n.values.length;
      const value = n.values[Math.min(level, n.values.length) - 1];
      if (value) nodes.push({ value, ...(n.when ? { when: n.when } : {}) });
    }
  };
  read(game.damageNodes?.geas, geas);
  read(game.damageNodes?.personalGift, c.personalGift ?? {});
  // A node taken (or unknown: at its maximum, like the sheet) whose fields we read.
  const launch = Object.entries(game.damageNodes?.launch ?? {}).flatMap(([id, n]) =>
    Object.keys(n).every((k) => k === "buff" || k === "hero" || k === "when") && (n.when === undefined || n.when === "advantage")
    && (!n.hero || isOf({ element: def.element, cls: def.cls }, n.hero)) && (!geas || (geas[id] ?? 0) > 0)
      ? [{ buff: n.buff, ...(n.when ? { when: n.when } : {}) }] : []);
  const { trust } = def;
  const level = trust ? trustExpToLevel(game.trustCharacter, c.trustExp) : 0;
  const flat = trust ? trust.steps.reduce((n, [at, v]) => n + (at <= level ? v : 0), 0) : 0;
  return {
    affinity: trust && flat ? { [trust.stat]: flat } : {}, nodes,
    ...(def.giftInfusion ? { infusion: { value: def.giftInfusion, today: c.giftDay === gameDayOf(Date.now()) }, twice: ownTeamBonus(def, c) } : {}),
    ...(def.form ? { transforms: true as const } : {}),
    ...(launch.length ? { launch } : {}),
    ...debuffDmgOf(def),
  };
}

/** Whether `choice` counts the hero's Quirk Infusion. */
export const giftCounted = (choice: TargetChoice, hero: Partial<HeroFight>): boolean => !!hero.infusion && (choice.gift ?? hero.infusion.today);

/** Whether it also counts the hero's own team bonuses twice: no longer once
 *  transformed, the change of form takes the extra ones away. */
export const twiceCounted = (choice: TargetChoice, hero: Partial<HeroFight>): boolean => giftCounted(choice, hero) && !(choice.form && hero.transforms);

/** The element each beats; Light and Dark beat each other. */
const BEATS: Record<string, string> = {
  CET_EARTH: "CET_WATER", CET_WATER: "CET_FIRE", CET_FIRE: "CET_EARTH", CET_LIGHT: "CET_DARK", CET_DARK: "CET_LIGHT",
};

/** Whether `hero`'s element has the advantage on `boss`'s. */
export const hasAdvantage = (hero: string | null | undefined, boss: string): boolean => !!hero && BEATS[hero] === boss;

const ADVANTAGE = 1.2;

/** The element rate: 1.2 with the advantage, 0.8 against it, 1 else. */
function elementRate(hero: string | null | undefined, boss: string): number {
  if (hasAdvantage(hero, boss)) return ADVANTAGE;
  return hero && BEATS[boss] === hero ? 0.8 : 1;
}

const isOf = (h: TargetHero, p: { element?: string; class?: string }) =>
  (!p.element || p.element === h.element) && (!p.class || p.class === h.cls);

/** How many of `team` a passive's team condition asks for. */
const membersOf = (team: readonly TargetHero[], need: NonNullable<TargetPassive["team"]>) => team.filter((m) => isOf(m, need)).length;

/** Whether the player has to say if `p` is in force: a state of the fight, a
 *  number, or a team we don't know. */
export function isDeclared(p: TargetPassive, teamKnown: boolean): boolean {
  if (p.each) return !teamKnown || !!p.state;
  if (p.state?.en === ONE_ELEMENT && teamKnown) return false;
  return !!p.state || maxTimes(p) > 1 || (!!p.team && !teamKnown);
}

/** The members `p.each` counts in `team`, or the hero alone. */
const eachOf = (p: TargetPassive, hero: TargetHero, team: readonly TargetHero[] | null): number =>
  Math.min(p.each!.max, membersOf(team ?? [hero], { ...p.each!, count: 0 }));

/** How the hero's element stands, as `TargetPassive.when` says it. */
const standing = (hero: string | null | undefined, boss: string): NonNullable<TargetPassive["when"]> => {
  const rate = elementRate(hero, boss);
  return rate > 1 ? "advantage" : rate < 1 ? "disadvantage" : "equal";
};

/** The most times `p` can apply: its stacks, else 1. */
export function maxTimes(p: TargetPassive): number {
  return p.each ? p.each.max : p.per ? MAX_PER : p.stacks ?? 1;
}

/** How many times `p` applies to `hero`: 0 or 1, or its stacks. `team`: every
 *  member, the hero included; null when unknown. */
function timesOf(
  p: TargetPassive, list: readonly TargetPassive[], hero: TargetHero, team: readonly TargetHero[] | null, on: Readonly<Record<string, number>>,
): number {
  if (!isOf(hero, p)) return 0;
  const { team: need, unless, needs } = p;
  if (needs && team && !team.some((m) => isOf(m, needs))) return 0;
  if (need && team && membersOf(team, need) !== need.count) return 0;
  if (unless) {
    const other = list.find((q) => q.id === unless);
    if (other && timesOf(other, list, hero, team, on) > 0) return 0;
  }
  if (p.state?.en === ONE_ELEMENT && team) return team.every((m) => m.element === team[0]!.element) ? 1 : 0;
  // One box for all those of a state, a Geas taken after it was ticked included.
  if (p.state && !p.stacks && !p.per) {
    const met = list.some((q) => q.state?.en === p.state!.en && (on[q.id] ?? 0) > 0);
    return met ? (p.each ? eachOf(p, hero, team) : 1) : 0;
  }
  if (p.each) return team ? eachOf(p, hero, team) : Math.min(p.each.max, Math.max(eachOf(p, hero, null), Math.floor(on[p.id] ?? 0)));
  if (!isDeclared(p, !!team)) return 1;
  return Math.max(0, Math.min(Math.floor(on[p.id] ?? 0), maxTimes(p)));
}

/** Where `hero` stands against `boss`, an advantage it gives (`list`) included. */
const standsIn = (list: readonly TargetPassive[], boss: BossTarget, choice: Pick<TargetChoice, "on">, hero: TargetHero, team: readonly TargetHero[] | null) =>
  list.some((p) => p.effect === "advantage" && timesOf(p, list, hero, team, choice.on ?? {}) > 0) ? "advantage" as const : standing(hero.element, boss.element);

/** The passives of `choice`'s boss that can concern `hero`: whether the player
 *  has to say if each is in force, and how many times it is. Those of one state
 *  of the fight (« Boss enraged ») go together, as one entry. `members`: how many
 *  of the members it asks for the known team has, when that rules it out.
 *  `ofBuild`: each build says if it is in force. */
export function passivesFor(
  table: BossTargetMode, choice: TargetChoice, hero: TargetHero, team: readonly TargetHero[] | null,
): Array<{ passives: [TargetPassive, ...TargetPassive[]]; declared: boolean; times: number; members?: number; ofBuild?: true }> {
  const boss = fightOf(table, choice)?.boss;
  const tier = boss && rankOf(table, boss, choice);
  const rows: ReturnType<typeof passivesFor> = [];
  const list = boss ? passivesOf(boss, choice) : [];
  const stands = boss && standsIn(list, boss, choice, hero, team);
  for (const p of list) {
    // Per debuff on the boss: one of the counts of the fight (`bossCounts`).
    if (!isOf(hero, p) || p.per === "target_debuffs" || (p.when && p.when !== stands)) continue;
    const same = p.state && rows.find((r) => r.passives[0].state?.en === p.state!.en);
    if (same) same.passives.push(p);
    else {
      const members = p.team && team ? membersOf(team, p.team) : null;
      rows.push({
        passives: [p], declared: isDeclared(p, !!team), times: timesOf(p, list, hero, team, choice.on ?? {}),
        ...(members != null && members !== p.team!.count ? { members } : {}),
        ...(isOfBuild(p, tier) ? { declared: false, ofBuild: true as const } : {}),
      });
    }
  }
  return rows;
}

/** Whether EX Buff `ex` boosts `hero`. */
export function exBuffHits(table: BossTargetMode, ex: string | null, hero: TargetHero): boolean {
  const buff = ex ? table.exBuffs?.[ex] : undefined;
  return !!buff && isOf(hero, buff);
}

/** The EX Buff `choice` is fought with; null = none. */
export function exOf(table: BossTargetMode, choice: TargetChoice): string | null {
  return choice.ex !== undefined ? choice.ex : fightOf(table, choice)?.boss.tiers.EX?.exBuff ?? null;
}

/** The boss's numbers at the rank `choice` fights it. */
function rankOf(table: BossTargetMode, boss: BossTarget, choice: TargetChoice): BossTargetTier | undefined {
  const ex = exOf(table, choice);
  return boss.tiers[choice.mode === SINGULARITY_MODE ? (ex != null && table.exBuffs?.[ex] ? "EX" : "SSS") : tierOf(boss, choice) ?? ""];
}

/** The damage per debuff on the boss that isn't the hero's kit, from the boss and
 *  from the team's passives, for the count the Target asks (`countsOf`). */
export function bossCounts(boss: BossTarget, choice: Pick<TargetChoice, "geas" | "on">, hero: TargetHero, team: readonly TargetHero[] | null = null): LaunchBonus[] {
  const list = passivesOf(boss, choice), stands = standsIn(list, boss, choice, hero, team);
  return [
    ...list.flatMap((p) => (p.per === "target_debuffs" && isOf(hero, p) && (!p.when || p.when === stands) ? [{ id: p.id, value: p.value ?? 0, per: p.per }] : [])),
    ...teamCounts(hero, team),
  ];
}

const ATTACKS: readonly LaunchSkill[] = ["S1", "S2", "S3", "B1", "B2", "B3"];

/** The attacks of the hero `p` is limited to, null for all; none when the data
 *  doesn't say how many enemies they hit. */
function attacksOf(p: TargetPassive, hero: HeroAttacks): LaunchSkill[] | null {
  if (!p.skills && !p.range) return null;
  return ATTACKS.filter((s) => (!p.skills || p.skills.includes(s)) && (!p.range || hero.attackRange?.[s] === (p.range === "all" ? "ALL" : "SINGLE")));
}

/** Where each stat a boss changes goes, and what a point of the sheet is. */
const BONUS: Partial<Record<TargetPassive["effect"], readonly [keyof FightBonus, number]>> = {
  pen: ["vsPen", 10], atk: ["vsAtkPct", 10], hp: ["vsHpPct", 10], hero_def: ["vsDefPct", 10], eff: ["vsEffPct", 10], eff_flat: ["vsEff", 1],
};

/** The states this file reads by their text, as the data groups them. Reworded
 *  there, the last two go back to a box the player ticks. */
const BROKEN = "Boss broken", ONE_ELEMENT = "All heroes share the same element", EFF_SHORT = "Effectiveness no higher than the target's";

/** Whether the build says if `p` is in force: its Effectiveness against the
 *  boss's (`DamageTarget.effShort`). */
const isOfBuild = (p: TargetPassive, tier: BossTargetTier | undefined): boolean =>
  p.state?.en === EFF_SHORT && p.effect === "dmg" && !p.skills && !p.range && !p.each && !p.when && tier?.eff != null;

/** The numbers of `choice` for a hero; null without a target, or with one the
 *  data doesn't know. `team`: see `timesOf`. `declared`: `SolverFilters.buffs`. */
export function resolveTarget(
  game: Pick<GameData, "bossTargets" | "gearEffects">,
  choice: TargetChoice | null | undefined,
  hero: TargetHeroDef,
  team: readonly TargetHero[] | null = null,
  declared?: DeclaredBuffs,
): DamageTarget | null {
  const table = choice ? targetMode(game, choice.mode) : undefined;
  const boss = choice && fightOf(table, choice)?.boss;
  if (!table || !boss) return null;
  const exId = exOf(table, choice);
  const ex = exId != null ? table.exBuffs?.[exId] : undefined;
  const tier = rankOf(table, boss, choice);
  if (!tier) return null;
  const list = passivesOf(boss, choice);
  const times = (p: TargetPassive) => timesOf(p, list, hero, team, choice.on ?? {});
  const given = list.some((p) => p.effect === "advantage" && times(p) > 0);
  const stands = given ? "advantage" : standing(hero.element, boss.element);
  const sum = { dmg: 0, crit_dmg: 0, chc: 0, chc_rate: 0, def: 0 };
  const bonus: FightBonus = {}, attacks = bossCounts(boss, choice, hero, team);
  // What an attack that always has the advantage gains or loses of these.
  let forcedDmg = 0, effShort = 0, defDownOnce = 0;
  for (const p of list) {
    const value = p.value ?? 0;
    if (isOfBuild(p, tier)) { if (isOf(hero, p)) effShort += value; continue; }
    if (p.when && p.effect === "dmg" && !p.skills && !p.range && !p.per) forcedDmg += (p.when === "advantage" ? 1 : p.when === stands ? -1 : 0) * value * times(p);
    if (p.effect === "advantage" || (p.when && p.when !== stands)) continue;
    if (p.per === "target_debuffs") continue; // `bossCounts`
    const n = times(p);
    if (!n) continue;
    const skills = attacksOf(p, hero), to = BONUS[p.effect];
    if (skills) attacks.push({ id: p.id, value: value * n, skills });
    else if (to) bonus[to[0]] = (bonus[to[0]] ?? 0) + (value * n) / to[1];
    else sum[p.effect as keyof typeof sum] += value * n;
    if (p.effect === "def" && value < 0 && boss.defDownOnce?.includes(p.id)) defDownOnce = Math.max(defDownOnce, -value * n / 1000);
  }
  const element = given ? ADVANTAGE : elementRate(hero.element, boss.element);
  const ult = dmgShareOf(["S3"], hero);
  const broken = list.some((p) => p.state?.en === BROKEN && (choice.on?.[p.id] ?? 0) > 0);
  const counts = { boss: true, advantage: element > 1, break: broken };
  const nodes = (hero.nodes ?? []).reduce((n, x) => n + (!x.when || counts[x.when] ? x.value : 0), 0);
  const buffs = givenBuffsOf(declared, boss);
  const final = element * (element > 1 ? 1 : 1 - (tier.offElement ?? 0) / 1000);
  return {
    mode: choice.mode,
    def: Math.max(0, tier.def * (1 + sum.def / 1000)),
    ...(sum.def ? { baseDef: tier.def } : {}),
    ...(defDownOnce ? { defDownOnce } : {}),
    ...(tier.dmgRed ? { dmgRed: tier.dmgRed / 1000 } : {}),
    ...(tier.atk != null ? { atk: tier.atk } : {}),
    ...(tier.eff != null ? { eff: tier.eff } : {}),
    ...(tier.hp != null ? { hp: tier.hp } : {}),
    ...(boss.enemies != null ? { enemies: boss.enemies } : {}),
    ...(boss.buffs ? { buffs: boss.buffs } : {}),
    ...(boss.immune?.length ? { immune: boss.immune } : {}),
    ...(boss.statImmune?.length ? { statImmune: boss.statImmune } : {}),
    ...(buffs ? { given: buffs } : {}),
    rate: ((ex && isOf(hero, ex) ? ex.value : 0) - tier.dmgRed + sum.dmg + nodes + (giftCounted(choice, hero) ? hero.infusion!.value : 0)) / 1000,
    ...(effShort ? { effShort: effShort / 1000 } : {}),
    critDmg: sum.crit_dmg / 1000,
    critRate: sum.chc / 10,
    ...(sum.chc_rate ? { critFactor: sum.chc_rate / 1000 } : {}),
    final,
    ultHit: ult.hit,
    ultTurn: ult.turn,
    kit: { bestSkill: hero.bestSkill, rotation: hero.rotation, attackRange: hero.attackRange },
    element: boss.element,
    broken,
    on: choice.on ?? {},
    ...(element > 1 || final <= 0 ? {} : {
      forced: { rate: (forcedDmg + (hero.nodes ?? []).reduce((n, x) => n + (x.when === "advantage" ? x.value : 0), 0)) / 1000, mult: ADVANTAGE / final },
    }),
    affinity: hero.affinity ?? {},
    ...(Object.keys(bonus).length ? { bonus } : {}),
    ...(attacks.length ? { attacks } : {}),
    ...(twiceCounted(choice, hero) ? { twice: hero.twice ?? {} } : {}),
    ...(hero.launch?.length ? { launch: launchCounts(hero.launch, element > 1) } : {}),
    ...(game.gearEffects ? { gear: { table: game.gearEffects } } : {}),
  };
}

/** `scaling` for a build composed against `target`: its `FinalStats` then carry
 *  the fight's stats. Without a target, the buffs declared alone (`declared`)
 *  make a fight against the reference enemy. */
export const inFight = (scaling: ScalingMap, target: DamageTarget | null | undefined, declared?: DeclaredBuffs): ScalingMap =>
  target ? { ...scaling, fight: { ...target.affinity, ...(target.twice || target.bonus ? { bonus: addBonus(target.twice, target.bonus) } : {}), ...(target.given ? { given: target.given } : {}) } } : givenBuffsOf(declared) ? { ...scaling, fight: { given: givenBuffsOf(declared)! } } : scaling;

function addBonus(a: FightBonus = {}, b: FightBonus = {}): FightBonus {
  const out = { ...a };
  for (const k of Object.keys(b) as Array<keyof FightBonus>) out[k] = (out[k] ?? 0) + b[k]!;
  return out;
}

/** The stat a piece's line that only works in some fights becomes against
 *  `target`: `vsDmg`, `vsUltDmg`, or null when it stays out. Damage taken is
 *  left out: the EHP ratings don't know how hard the boss hits. */
function targetStatOf(m: GearPiece["main"][number], target: Pick<DamageTarget, "element" | "mode">): "vsDmg" | "vsUltDmg" | null {
  if (!m.combatOnly || m.stat !== "dmgUp") return null;
  if (m.source !== "singularity") return m.targetElement === target.element ? "vsDmg" : null;
  const key = passiveRowKey(passiveOf(m)?.family ?? "");
  if ((key === "ds" || key === "dsult") && target.mode !== SINGULARITY_MODE) return null;
  if (key === "dsult") return "vsUltDmg";
  return key === "ds" || `CET_${key.toUpperCase()}` === target.element ? "vsDmg" : null;
}

/** The Astral Prisms of the mode: the bucket each stat goes to. Damage taken is
 *  left out, like the pieces' lines. */
const PRISM_CONTENT: Partial<Record<TargetModeId, string>> = { [SINGULARITY_MODE]: "BT_STAT_SINGULARITY", [WORLD_BOSS_MODE]: "BT_STAT_WORLD_BOSS" };
const PRISM_STAT: Readonly<Record<string, string>> = { atkPct: "vsAtkPct", defPct: "vsDefPct", hpPct: "vsHpPct", spd: "vsSpd", dmgUp: "vsDmg" };

/** The damage of a Chaos Module, as lines the composer adds up. Out: the Dual
 *  Attack's and the fixed damage, which no rating holds (`uncountedModules`). */
function moduleLines({ chaosEffect }: GearPiece, kit: HeroAttacks): Array<{ stat: string; value: number }> {
  return (chaosEffect?.dmg ?? []).flatMap((b) => {
    const value = b.value / 10;
    if (b.atLeast) return [{ stat: b.atLeast === "atk" ? "vsAtkDmg" : "vsEffDmg", value }];
    const { hit, turn } = moduleShareOf(b, kit);
    return [{ stat: "vsHitDmg", value: value * hit }, { stat: "vsTurnDmg", value: value * turn }].filter((l) => l.value);
  });
}

/** What the damage modules of class `cls` do that no rating counts. */
export function uncountedModules(options: GameData["chaosModuleOptions"], cls: string | null | undefined): string[] {
  const effects = Object.values(options ?? {}).filter((o) => o.classLimit === cls).flatMap((o) => o.combatEffects);
  return [
    ...(effects.some((e) => e.type === "BT_REVERSE_HEAL_BASED_TARGET") ? ["fixed damage from the target's Max Health"] : []),
    ...(effects.some((e) => e.type === "BT_DMG" && e.dualOnly) ? ["Dual Attack damage"] : []),
  ];
}

/** `piece` with what it has in force against `target` counted: a CLONE whose
 *  lines, Astral Prisms and Chaos Module feed `FinalStats`' `vs…` and `fight`. The
 *  same reference when there is none — the inventory is shared, never mutated. */
export function withTargetCounted(piece: GearPiece, target: DamageTarget | null): GearPiece {
  if (!target) return piece;
  const counted = { percent: true, fromBuff: true, combatOnly: false };
  const prisms = (piece.prisms ?? []).flatMap((p) => {
    const stat = p.content && p.content === PRISM_CONTENT[target.mode] ? PRISM_STAT[p.stat] : undefined;
    return stat ? [{ stat: stat as StatType, value: p.value, ...counted }] : [];
  });
  const gear = target.gear ? gearEffectLines(piece, { table: target.gear.table, on: target.on, kit: target.kit, broken: target.broken, hp: target.hp, atk: target.atk, eff: target.eff, immunity: target, ...(target.given?.enhanced ? { enhanced: true } : {}) }) : [];
  const more = [...moduleLines(piece, target.kit), ...(target.twice ? talismanTwice(piece) : []), ...gear, ...launchBuffLines(piece, target)]
    .map((l) => ({ ...l, stat: l.stat as StatType, ...counted }));
  if (prisms.length === 0 && more.length === 0 && !piece.main.some((m) => targetStatOf(m, target))) return piece;
  const { prisms: _counted, ...rest } = piece;
  return {
    ...(prisms.length > 0 ? rest : piece),
    main: [
      ...piece.main.map((m) => {
        const stat = targetStatOf(m, target);
        return stat ? { ...m, stat: stat as StatType, ...counted } : m;
      }),
      ...prisms,
      ...more,
    ],
  };
}

/** A weapon's or an accessory's +15 passive that works against `target` is a
 *  buff its wearer puts on when the attack starts (the Ultimate one, on the
 *  Ultimate only), that the game's « per buff on the team » counts: one line
 *  each, summed into `FinalStats.vsSelfBuffs`. The same one worn twice is put
 *  on twice: every such buff builds up (IsIDOverlap, R-274). */
function launchBuffLines(piece: GearPiece, target: Pick<DamageTarget, "element" | "mode">): Array<{ stat: string; value: number }> {
  if (piece.slot !== "weapon" && piece.slot !== "accessory") return [];
  const m = piece.main.find((l) => l.source === "singularity");
  if (!m || !targetStatOf(m, target)) return [];
  return [{ stat: passiveRowKey(passiveOf(m)?.family ?? "") === "dsult" ? "vsSelfUltBuffs" : "vsSelfBuffs", value: 1 }];
}

/** The +15 passives `pieces` count against a boss of `element`, of Dimensional
 *  Singularity or not, as the results table lists them. */
export function passivesAgainst(pieces: ReadonlyArray<GearPiece | undefined>, element: string, singularity = true): CountedPassive[] {
  const target = { element, mode: singularity ? SINGULARITY_MODE : WORLD_BOSS_MODE } as const;
  return pieces.flatMap((piece) => (piece?.main ?? []).flatMap((m) => {
    const passive = m.source === "singularity" && targetStatOf(m, target) ? passiveOf(m) : null;
    return passive ? [{ stat: "dmg", value: m.value, ...passive }] : [];
  }));
}

/** A stored target, or undefined when it isn't one. */
export function sanitizeTarget(v: unknown): TargetChoice | undefined {
  const t = v as Partial<TargetChoice> | null | undefined;
  if (!t || typeof t !== "object" || !isMode(t.mode) || typeof t.boss !== "string" || !t.boss) return undefined;
  const on = Object.entries(t.on && typeof t.on === "object" ? t.on : {}).filter(([id, n]) => id && Number.isInteger(n) && n > 0);
  const geas = Array.isArray(t.geas) ? t.geas.filter((id) => typeof id === "string" && id) : [];
  return { mode: t.mode, boss: t.boss, ...(typeof t.fight === "string" && t.fight ? { fight: t.fight } : {}), ...(typeof t.tier === "string" && t.tier ? { tier: t.tier } : {}), ...(geas.length > 0 ? { geas } : {}), ...(typeof t.ex === "string" || t.ex === null ? { ex: t.ex } : {}), ...(on.length > 0 ? { on: Object.fromEntries(on) } : {}), ...(typeof t.gift === "boolean" ? { gift: t.gift } : {}), ...(t.form === true ? { form: true } : {}) };
}

/** The target a team placed at `place` gives its members. */
export function targetOfPlace(place: { mode: string; boss?: string } | undefined): TargetChoice | undefined {
  return place?.boss && isMode(place.mode) ? { mode: place.mode, boss: place.boss } : undefined;
}

/** `choice` when the data has its boss: a team can be placed at a boss the
 *  Target doesn't know yet (`team-bosses.json` came first). */
export function knownTarget(game: Pick<GameData, "bossTargets"> | null | undefined, choice: TargetChoice | undefined): TargetChoice | undefined {
  return choice && fightsOf(targetMode(game, choice.mode), choice.boss).length > 0 ? choice : undefined;
}

/** The target in force: the one picked (null: none, on purpose), else the one
 *  of the team's place. */
export function targetInForce(picked: TargetChoice | null | undefined, ofPlace: TargetChoice | undefined): TargetChoice | null {
  return picked !== undefined ? picked : ofPlace ?? null;
}

/** `choice` with passive `id` met `n` times (0: not), and with it those of the
 *  same state. Of the passives that each
 *  ask for a number of the same members, one at most can be in force. */
export function withCondition(table: BossTargetMode, choice: TargetChoice, id: string, n: number): TargetChoice {
  const boss = fightOf(table, choice)?.boss;
  const passives = boss ? passivesOf(boss, choice) : [];
  const groupOf = (p?: TargetPassive) => (p?.team && maxTimes(p) === 1 ? `${p.team.element ?? ""}|${p.team.class ?? ""}` : null);
  const target = passives.find((p) => p.id === id);
  const group = groupOf(target);
  const together = target?.state ? passives.filter((p) => p.state?.en === target.state!.en).map((p) => p.id) : [id];
  const { on: was = {}, ...rest } = choice;
  const on = Object.fromEntries(Object.entries(was).filter(([k]) => !together.includes(k) && (group === null || groupOf(passives.find((p) => p.id === k)) !== group)));
  if (n > 0) for (const k of together) on[k] = n;
  return Object.keys(on).length > 0 ? { ...rest, on } : rest;
}

/** `choice` with the hero's own states `ids` (`statesOf`) met, or not. */
export function withStates(choice: TargetChoice, ids: readonly string[], met: boolean): TargetChoice {
  const { on: was = {}, ...rest } = choice;
  const on = { ...Object.fromEntries(Object.entries(was).filter(([k]) => !ids.includes(k))), ...(met ? Object.fromEntries(ids.map((id) => [id, 1])) : {}) };
  return Object.keys(on).length > 0 ? { ...rest, on } : rest;
}

/** `choice` with the hero's own count `id` (`countsOf`) at `n`. */
export function withCount(choice: TargetChoice, id: string, n: number): TargetChoice {
  const { on: was = {}, ...rest } = choice;
  const on = { ...Object.fromEntries(Object.entries(was).filter(([k]) => k !== id)), ...(n > 0 ? { [id]: n } : {}) };
  return Object.keys(on).length > 0 ? { ...rest, on } : rest;
}

/** What the player said of the gear: kept from one boss to the next, the lines
 *  the filters hide included. */
const ofHero = (key: string): boolean => key.startsWith("gear:") || key === gearKeys.heroBuffs;

/** `choice` against another boss, or another fight of it (`to`): what concerns the hero stays (the states and
 *  counts `ids`, the gear's, the buffs in force, the Quirk Infusion, the form), what concerned the boss goes. */
export function againstBoss(choice: TargetChoice | null | undefined, boss: string, ids: readonly string[], to: Partial<Pick<TargetChoice, "mode" | "fight">> = {}): TargetChoice {
  const next: TargetChoice = { mode: to.mode ?? choice?.mode ?? SINGULARITY_MODE, boss, ...(to.fight ? { fight: to.fight } : {}), ...(choice?.gift !== undefined ? { gift: choice.gift } : {}), ...(choice?.form ? { form: true } : {}) };
  return [...new Set([...ids, ...Object.keys(choice?.on ?? {}).filter(ofHero)])].reduce((c, id) => withCount(c, id, choice?.on?.[id] ?? 0), next);
}
