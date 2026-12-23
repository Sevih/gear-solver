/**
 * « Ranked team » (sevih, 23/12): the World Boss team of a player of the
 * ranking, opened in the game, sets up the plan's two teams. Each hero gets
 * Optimizer filters read off that player's build, then « Build all » looks for
 * them in the user's own gear.
 *
 * As they are on the player's hero: sets, weapon and accessory main stats,
 * weapon / accessory / Talisman effects. Out of their final stats, as minimums:
 * speed, crit chance (when the build wants it), effectiveness (when it does).
 * The substat weights come from outerpedia's reco, which tells apart the stats
 * a full build rolls everywhere; from the player's substats without one.
 *
 * The order the player's heroes act in is kept (sevih, 23/12): the fastest is
 * built first, and each one stays slower than the faster ones. The user may build
 * them in another order (`planOrder`): a slower one built first leaves room above
 * them, and is built again when a faster one can't follow (`buildTeam.ts`). Gear that
 * can't follow: one thing given up at a time, speed last and by as little as
 * can be.
 *
 * Pure: no React, no storage.
 */
import type { Character, GameData, GearPiece, RankedTeam } from "@gear-solver/core";
import { mainStatKeysOf, solverFiltersReducer, type SolverFilters } from "../solver/builderFilters.js";
import type { FinalStats } from "../composeBuild.js";
import { outfitSetPlan } from "../presets/optimize.js";
import { effectivePriority } from "../heroPriority/weights.js";
import { translateRecoBuild, type ResolveEffectKeys, type StructuredCharacterReco } from "../reco/translateReco.js";
import { STAT_TO_PRIORITY } from "../statRegistry.js";
import { addToPlan, planOf, WORLD_BOSS_MODE } from "./worldBossPlan.js";
import { PLAN_PARTS, TEAM_MAX_MEMBERS, type Loosened, type PlanPart, type RankedModel, type Team, type TeamBuild } from "./teams.js";
import type { MemberSolveOutcome } from "./buildTeam.js";

/** The stats the player's build sets a goal for. */
export type RankedStats = Pick<FinalStats, "spd" | "critRate" | "eff">;

/** A hero of the player's two teams, and the user's own one. */
export interface RankedHero {
  part: PlanPart;
  slot: number;
  /** The player's hero (`RankedTeam.inventory`). */
  theirs: Character;
  gear: GearPiece[];
  /** The user's hero; null when they don't own them. */
  heroUid: string | null;
}

/** The heroes of the player's team in the parts `parts`, with the user's own. */
export function rankedHeroes(ranked: RankedTeam, roster: readonly Character[], parts: readonly PlanPart[]): RankedHero[] {
  const theirs = new Map(ranked.inventory.characters.map((c) => [c.uid, c]));
  return ranked.heroes.flatMap((uid, i) => {
    const part = PLAN_PARTS[Math.floor(i / TEAM_MAX_MEMBERS)]!;
    const hero = uid ? theirs.get(uid) : undefined;
    if (!hero || part === "supporters" || !parts.includes(part)) return [];
    return [{
      part, slot: i % TEAM_MAX_MEMBERS, theirs: hero,
      gear: ranked.inventory.gear.filter((g) => g.equippedBy === uid),
      heroUid: roster.find((c) => c.charId === hero.charId)?.uid ?? null,
    }];
  });
}

/** The six pieces that roll substats. */
const ROLLING = new Set(["weapon", "helmet", "armor", "gloves", "boots", "accessory"]);

/** Priority key → how many of the player's pieces roll it. */
function rollsOf(gear: readonly GearPiece[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of gear) {
    if (!p.slot || !ROLLING.has(p.slot)) continue;
    for (const k of new Set(p.subs.flatMap((s) => STAT_TO_PRIORITY[s.stat] ?? []))) out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

/** The substats' weights: the reco's, plus at 1 what the player rolls on half
 *  their pieces and the reco leaves out; without a reco, the player's alone. */
export function rankedPriority(gear: readonly GearPiece[], reco: Record<string, number> | null): Record<string, number> {
  const rolls = [...rollsOf(gear)].filter(([, n]) => n >= 3);
  if (!reco) return Object.fromEntries(rolls.map(([k, n]) => [k, n >= 5 ? 3 : n === 4 ? 2 : 1]));
  return { ...Object.fromEntries(rolls.map(([k]) => [k, 1])), ...reco };
}

/** `base` set up after the player's build of one hero. */
export function rankedFilters(base: SolverFilters, hero: Pick<RankedHero, "gear">, stats: RankedStats, reco: StructuredCharacterReco | null, game: Pick<GameData, "equipment" | "sets">, talismanFamily: ResolveEffectKeys): SolverFilters {
  const { gear } = hero;
  const at = (slot: string) => gear.find((p) => p.slot === slot);
  const effectOf = (id: number | null) => (id != null ? game.equipment[String(id)]?.setId ?? null : null);
  const first = reco ? Object.values(reco.builds)[0] : undefined;
  const fromReco = first ? translateRecoBuild(first, effectOf, talismanFamily).patch : null;
  const need = (keys: readonly (string | null)[]) => Object.fromEntries(keys.flatMap((k) => (k ? [[k, "required" as const]] : [])));
  // Every weapon carries a flat ATK next to the main stat it was rolled with,
  // every ascended one a damage line: neither is a choice.
  const main = (slot: "weapon" | "accessory") => {
    const p = at(slot);
    const key = p && mainStatKeysOf(p).find((k) => k !== "atk" && k !== "dmgUp");
    return key ? { [slot]: { [key]: true } } : {};
  };
  const sets = outfitSetPlan(gear, game.sets);
  const talisman = at("ooparts");
  const merged = solverFiltersReducer(base, { type: "mergePreset", patch: {
    mainPicks: { ...main("weapon"), ...main("accessory") },
    weaponEffectPicks: need([effectOf(at("weapon")?.itemId ?? null)]),
    accessoryEffectPicks: need([effectOf(at("accessory")?.itemId ?? null)]),
    talismanEffectPicks: need(talisman ? talismanFamily(talisman.itemId) : []),
    setPlans: sets ? [sets] : [],
    priority: rankedPriority(gear, effectivePriority(fromReco?.priority ?? {})),
    ...(fromReco?.chaos ? { chaos: fromReco.chaos } : {}),
  } });
  const wants = (k: string) => (merged.priority[k] ?? 0) > 0;
  return { ...merged, statFilters: {
    ...merged.statFilters,
    spd: { min: Math.floor(stats.spd) },
    ...(wants("critRate") ? { critRate: { min: Math.floor(Math.min(100, stats.critRate)) } } : {}),
    ...(wants("eff") ? { eff: { min: Math.floor(stats.eff) } } : {}),
  } };
}

/** What the plan takes of the player's team: each hero owned with their
 *  filters, the others as missing. */
export interface RankedPick {
  part: PlanPart;
  slot: number;
  charId: number;
  heroUid: string | null;
  filters: SolverFilters;
  model: RankedModel;
}

/** The two teams of the plan of `boss` replaced by the player's, their
 *  fastest hero built first. The supporters stay, but one who joins a team. */
export function placeRanked(teams: readonly Team[], boss: string, picks: readonly RankedPick[], io: { newId: () => string; now: number }): Team[] {
  const old = planOf(teams, boss);
  let out = teams.filter((t) => t !== old.team1 && t !== old.team2);
  for (const p of [...picks].sort((a, b) => b.model.spd - a.model.spd)) {
    if (p.heroUid) out = addToPlan(out, boss, p.part, p.heroUid, p.filters, io, p.slot, ["team1", "team2"]);
  }
  return out.map((t) => {
    if (!t.plan || t.plan === "supporters" || t.place?.mode !== WORLD_BOSS_MODE || t.place.boss !== boss) return t;
    const mine = picks.filter((p) => p.part === t.plan);
    const missing = mine.filter((p) => !p.heroUid).map(({ slot, charId }) => ({ slot, charId }));
    return {
      ...t, ...(missing.length > 0 ? { missing } : {}),
      members: t.members.map((m) => ({ ...m, ranked: mine.find((p) => p.heroUid === m.heroUid)!.model })),
    };
  });
}

/** Where the speed of member `heroUid` may go in the player's order: `above`
 *  the heroes built whom the player has slower, `under` those faster. One built
 *  before them leaves room for those in between still to come; a faster one to
 *  come counts at most for their goal, never under this member's own. */
export interface SpeedRange { above: number; under: number }

export function speedRange(team: Pick<Team, "members">, heroUid: string): SpeedRange {
  const me = team.members.findIndex((m) => m.heroUid === heroUid);
  const mine = team.members[me]?.ranked?.spd;
  let above = -Infinity, under = Infinity;
  for (const [i, m] of team.members.entries()) {
    if (mine == null || i === me || !m.ranked) continue;
    const got = m.build?.ranked?.spd, goal = m.ranked.spd;
    const between = i > me ? 0 : team.members.filter((x, j) => j > me && x.ranked && x.ranked.spd > Math.min(goal, mine) && x.ranked.spd < Math.max(goal, mine)).length;
    if (goal < mine && got != null) above = Math.max(above, Math.floor(got) + 1 + between);
    if (goal > mine) {
      if (got != null) under = Math.min(under, Math.ceil(got) - 1 - between);
      if (got == null || i > me) under = Math.min(under, Math.max(Math.floor(goal) - 1, Math.floor(mine)));
    }
  }
  return { above, under };
}

/** What is given up, in this order. Those who need effectiveness give it up
 *  after crit chance; the others have no minimum there. */
const STEPS: readonly (readonly Loosened[])[] = [["weapon", "accessory", "talisman"], ["sets"], ["critRate"], ["eff"], ["mains"], ["spd"], ["order"]];

/** Whether `f` asks for `what`: nothing is given up that wasn't asked. */
function asks(f: SolverFilters, what: Loosened, range: SpeedRange): boolean {
  switch (what) {
    case "weapon": return Object.keys(f.weaponEffectPicks).length > 0;
    case "accessory": return Object.keys(f.accessoryEffectPicks).length > 0;
    case "talisman": return Object.keys(f.talismanEffectPicks).length > 0;
    case "sets": return f.setPlans.some((p) => p.length > 0);
    case "critRate": case "eff": case "spd": return f.statFilters[what]?.min != null;
    case "order": return f.statFilters.spd?.min != null && (Number.isFinite(range.above) || Number.isFinite(range.under));
    case "mains": return ["weapon", "accessory"].some((s) => Object.keys(f.mainPicks[s] ?? {}).length > 0);
  }
}

/** `f` without what `gone` gives up, its speed held in the player's order;
 *  `spd`: the minimum tried once the goal is given up. */
export function loosenedFilters(f: SolverFilters, gone: ReadonlySet<Loosened>, range: SpeedRange, spd?: number): SolverFilters {
  const { spd: asked, ...bands } = f.statFilters;
  const statFilters: SolverFilters["statFilters"] = { ...bands };
  for (const k of ["critRate", "eff"] as const) if (gone.has(k)) delete statFilters[k];
  if (asked) {
    const held = asked.min != null && !gone.has("order");
    const min = Math.max((gone.has("spd") ? spd : asked.min) ?? -Infinity, held ? range.above : -Infinity);
    const max = Math.min(asked.max ?? Infinity, held ? range.under : Infinity);
    if (Number.isFinite(min) || Number.isFinite(max)) statFilters.spd = { ...(Number.isFinite(min) ? { min } : {}), ...(Number.isFinite(max) ? { max } : {}) };
  }
  const { weapon: _w, accessory: _a, ...otherMains } = f.mainPicks;
  return {
    ...f, statFilters,
    ...(gone.has("weapon") ? { weaponEffectPicks: {} } : {}),
    ...(gone.has("accessory") ? { accessoryEffectPicks: {} } : {}),
    ...(gone.has("talisman") ? { talismanEffectPicks: {} } : {}),
    ...(gone.has("sets") ? { setPlans: [[]] } : {}),
    ...(gone.has("mains") ? { mainPicks: otherMains } : {}),
  };
}

const SLOT_EFFECT: Record<string, Loosened> = { weapon: "weapon", accessory: "accessory", ooparts: "talisman" };
/** Solves spent looking for the highest speed under the goal. */
const SPEED_TRIES = 6;

/** Solve a member set up after a ranked player, giving up one thing at a time
 *  until a build comes. A slot left without a piece names its own effect, the
 *  others stay. Then what was given up is asked again, one by one, the speed
 *  and the main stats first: the earlier ones may not have been in the way.
 *  A speed still given up is raised as far as the gear goes. */
export async function solveRanked(filters: SolverFilters, range: SpeedRange, solve: (f: SolverFilters) => Promise<MemberSolveOutcome>): Promise<{ outcome: MemberSolveOutcome; loosened: Loosened[] }> {
  const goal = filters.statFilters.spd?.min;
  const list = (s: ReadonlySet<Loosened>) => STEPS.flat().filter((x) => s.has(x));
  const gone = new Set<Loosened>();
  /** Given up for sure: no piece at all, or a goal over the hero before. */
  const sure = new Set<Loosened>();
  if (goal != null && goal > range.under) { gone.add("spd"); sure.add("spd"); }
  let outcome = await solve(loosenedFilters(filters, gone, range));
  while (!outcome.build && !outcome.cancelled) {
    const left = (x: Loosened) => !gone.has(x) && asks(filters, x, range);
    const dead = (outcome.emptySlots ?? []).flatMap((s) => SLOT_EFFECT[s] ?? []).filter(left);
    const last = dead.length > 0 ? dead : STEPS.map((s) => s.filter(left)).find((s) => s.length > 0) ?? [];
    if (last.length === 0) break;
    for (const x of last) gone.add(x);
    for (const x of dead) sure.add(x);
    outcome = await solve(loosenedFilters(filters, gone, range));
  }
  // The last one given up is needed: the build came with it.
  const kept = list(gone).reverse().slice(1).filter((x) => !sure.has(x));
  for (const x of kept) {
    if (!outcome.build) break;
    const again = await solve(loosenedFilters(filters, new Set([...gone].filter((g) => g !== x)), range));
    if (again.build || again.cancelled) { outcome = again; gone.delete(x); }
  }
  if (goal != null && gone.has("spd")) {
    let lo = Math.floor(outcome.build?.finalStats.spd ?? goal), over = Math.min(goal, gone.has("order") ? goal : range.under + 1);
    for (let i = 0; i < SPEED_TRIES && outcome.build && over - lo > 1; i++) {
      // Capped by the hero before: just behind them first, not tried yet.
      const mid = i === 0 && sure.has("spd") ? over - 1 : Math.ceil((lo + over) / 2);
      const faster = await solve(loosenedFilters(filters, gone, range, mid));
      if (faster.build || faster.cancelled) outcome = faster;
      if (faster.build) lo = Math.max(mid, Math.floor(faster.build.finalStats.spd));
      else over = mid;
    }
    // Reached after all, with the other things given up.
    if (outcome.build && lo >= goal) gone.delete("spd");
  }
  return { outcome, loosened: list(gone) };
}

const LOOSENED: Record<Loosened, string> = {
  weapon: "weapon effect", accessory: "accessory effect", talisman: "Talisman effect", sets: "sets",
  critRate: "crit chance", eff: "effectiveness", spd: "speed", order: "turn order", mains: "main stats",
};

/** « Your gear can't match: sets, speed », null when it all holds. */
export function loosenedNote(build: Pick<TeamBuild, "ranked"> | null): string | null {
  const l = build?.ranked?.loosened ?? [];
  return l.length > 0 ? `Your gear can't match: ${l.map((x) => LOOSENED[x]).join(", ")}` : null;
}
