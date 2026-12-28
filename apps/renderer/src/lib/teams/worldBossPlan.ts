/**
 * The World Boss plan (sevih, 23/12): twelve heroes for one boss — two teams
 * that take turns, and four supporters who don't fight. A hero and a piece
 * serve once over the twelve. The three groups are ordinary teams (`gs.teams`)
 * marked with their part (`Team.plan`). The two teams share one build order
 * (`planOrder`), the supporters come after; a hero with no build counts for what
 * they wear, so a later one never strips them.
 *
 * On the boss's Break, K strikes for the supporters' Combat Power. The hero in
 * a position whose class or element fits has theirs raised first. Checked
 * against the game's screen on 23/12 (1,033,154).
 *
 * Pure: no React, no storage.
 */
import { effectiveCharacter, type Character, type CharactersTable, type GearPiece, type TeamBossesTable, type WorldBossDeck, type WorldBossLeague, type WorldBossSeason } from "@gear-solver/core";
import type { SolverFilters } from "../solver/builderFilters.js";
import { wornBuildOf } from "./gameTeams.js";
import {
  addMember, buildPieces, createTeam, gemsFromElsewhere, gemsUsed, PLAN_PARTS, TEAM_MAX_MEMBERS,
  type PlanPart, type Team, type TeamMember, type TeamOutside, type TeamPieces,
} from "./teams.js";

/** The mode of `team-bosses.json` the plan sits in. */
export const WORLD_BOSS_MODE = "world-boss";

export type WorldBossPlan = Partial<Record<PlanPart, Team>>;
export const PART_NAME: Record<PlanPart, string> = { team1: "World Boss Team 1", team2: "World Boss Team 2", supporters: "World Boss Supporters" };

/** The season to plan: the one being fought, else the next, else the last. Of
 *  `boss` alone when given. */
export function seasonAt(table: Pick<TeamBossesTable, "worldBossSeasons"> | null | undefined, boss: string | null, now: number): WorldBossSeason | null {
  const seasons = (table?.worldBossSeasons ?? []).filter((s) => boss == null || s.boss === boss).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return seasons.find((s) => now < Date.parse(s.end)) ?? seasons.at(-1) ?? null;
}

/** The player's league in `season`, else its hardest. */
export function leagueOf(season: WorldBossSeason, deck: WorldBossDeck | null): WorldBossLeague | null {
  return season.leagues.find((l) => deck?.season === season.season && l.id === deck.league) ?? season.leagues.at(-1) ?? null;
}

/** The parts a league plays. */
export function partsOf(league: Pick<WorldBossLeague, "teams" | "supporters">): PlanPart[] {
  return PLAN_PARTS.filter((p) => p === "team1" || (p === "team2" ? league.teams > 1 : !!league.supporters));
}

export function planOf(teams: readonly Team[], boss: string | undefined): WorldBossPlan {
  const out: WorldBossPlan = {};
  for (const t of teams) if (t.plan && t.place?.mode === WORLD_BOSS_MODE && t.place.boss === boss && !out[t.plan]) out[t.plan] = t;
  return out;
}

/** Every hero of the plan, whatever their part. */
export const planHeroes = (plan: WorldBossPlan): Set<string> => new Set(PLAN_PARTS.flatMap((p) => plan[p]?.members.map((m) => m.heroUid) ?? []));

/** A hero of the plan, at their turn in the build order. */
export interface PlanStep { part: PlanPart; member: TeamMember }

/** The heroes in the order they are built: the two teams' as the user set it
 *  (`TeamMember.order`), else Team 1 then Team 2, each in its own order; then
 *  the supporters. */
export function planOrder(plan: WorldBossPlan): PlanStep[] {
  const of = (part: PlanPart) => (plan[part]?.members ?? []).map((member) => ({ part, member }));
  const one = of("team1"), two = of("team2"), out: PlanStep[] = [];
  const turn = (s: PlanStep) => s.member.order ?? Infinity;
  while (one.length > 0 && two.length > 0) out.push((turn(two[0]!) < turn(one[0]!) ? two : one).shift()!);
  return [...out, ...one, ...two, ...of("supporters")];
}

/** `heroUid` built at turn `to` among the fighters of the parts `played`; a
 *  team's own members follow the same order. Their positions don't change: a
 *  plan made before they were kept takes the ones it shows. */
export function moveInOrder(teams: Team[], boss: string, heroUid: string, to: number, played: readonly PlanPart[] = PLAN_PARTS): Team[] {
  const plan = planOf(teams, boss);
  const list = planOrder(plan).filter((s) => s.part !== "supporters" && played.includes(s.part));
  const from = list.findIndex((s) => s.member.heroUid === heroUid);
  const target = Math.max(0, Math.min(list.length - 1, Math.trunc(to)));
  if (from < 0 || from === target) return teams;
  list.splice(target, 0, ...list.splice(from, 1));
  const at = { team1: positionsOf(plan.team1), team2: positionsOf(plan.team2) };
  const slotOf = (s: PlanStep) => at[s.part as "team1" | "team2"].findIndex((m) => m?.heroUid === s.member.heroUid);
  return teams.map((t) => (t.plan && t === plan[t.plan] && list.some((s) => s.part === t.plan)
    ? { ...t, members: list.flatMap((s, order) => (s.part === t.plan ? [{ ...s.member, order, slot: slotOf(s) }] : [])) } : t));
}

/** Hero uid → the pieces they wear. */
function wornBy(pieces: TeamPieces): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [uid, p] of pieces) if (p.equippedBy) out.set(p.equippedBy, [...(out.get(p.equippedBy) ?? []), uid]);
  return out;
}

const NONE: ReadonlySet<PlanPart> = new Set();

/** What the rest of the plan keeps from a member: the pieces of everyone
 *  placed before them, of the other parts or worn by a teammate without a
 *  build (the team's own rule covers its builds). Gems: of every other hero,
 *  but those placed after in a part this pass builds again (`rebuilding`).
 *  A part the league doesn't play (`played`) holds no piece.
 *  Undefined for a team outside any plan. */
export function planOutside(teams: readonly Team[], team: Team, heroUid: string, pieces: TeamPieces, rebuilding: ReadonlySet<PlanPart> = NONE, played: readonly PlanPart[] = PLAN_PARTS): TeamOutside | undefined {
  if (!team.plan) return undefined;
  const plan = { ...planOf(teams, team.place?.boss), [team.plan]: team };
  const worn = wornBy(pieces);
  const held = (m: TeamMember) => (m.build ? buildPieces(m.build) : worn.get(m.heroUid) ?? []);
  const claims = new Map<string, string>();
  const gems = new Set<string>();
  const gemIds: number[] = [];
  const gemsBefore: Array<{ heroUid: string; ids: number[] }> = [];
  let before = true;
  for (const { part, member: m } of planOrder(plan)) {
    if (m.heroUid === heroUid) { before = false; continue; }
    const own = part === team.plan;
    if (before && played.includes(part) && !(own && m.build)) {
      for (const uid of held(m)) if (!claims.has(uid)) claims.set(uid, m.heroUid);
      gemsBefore.push({ heroUid: m.heroUid, ids: m.build ? gemsUsed(m.build, pieces) : held(m).flatMap((uid) => pieces.get(uid)?.gemSlots?.filter(Boolean) ?? []) });
    }
    if (!before && rebuilding.has(part)) continue;
    // A build solved without gems holds none back.
    if (!m.build?.noGems) for (const uid of held(m)) gems.add(uid);
    if (!own && m.build) gemIds.push(...gemsFromElsewhere(m.build, pieces));
  }
  return { claims, gems, gemIds, gemsBefore };
}

/** `teams` with `update` applied to one part of the plan of `boss`, the part
 *  made on its first hero. Unchanged when `update` refuses. */
export function updatePart(teams: Team[], boss: string, part: PlanPart, io: { newId: () => string; now: number }, update: (t: Team) => Team | null): Team[] {
  const current = planOf(teams, boss)[part];
  const base: Team | null = current ?? createTeam(PART_NAME[part], io.newId(), io.now, { mode: WORLD_BOSS_MODE, boss });
  const next = base && update({ ...base, plan: part });
  if (!next) return teams;
  return current ? teams.map((t) => (t === current ? next : t)) : [...teams, next];
}

/** `heroUid` added to a part, at `slot` (else the first free position); the teams unchanged
 *  when the hero is already in one of the parts `played` or the place is taken.
 *  A hero waiting in a part the league doesn't play leaves it. */
export function addToPlan(teams: Team[], boss: string, part: PlanPart, heroUid: string, filters: SolverFilters, io: { newId: () => string; now: number }, slot?: number, played: readonly PlanPart[] = PLAN_PARTS): Team[] {
  const plan = planOf(teams, boss);
  if (played.some((p) => plan[p]?.members.some((m) => m.heroUid === heroUid))) return teams;
  const freed = teams.map((t) => (t.plan && t === plan[t.plan] && t.members.some((m) => m.heroUid === heroUid) ? { ...t, members: t.members.filter((m) => m.heroUid !== heroUid) } : t));
  const added = updatePart(freed, boss, part, io, (t) => {
    const at = positionsOf(t);
    const to = slot ?? at.indexOf(null);
    if (to < 0 || at[to]) return null;
    const next = addMember(t, heroUid, filters);
    return next && atSlots(next, (m) => (m.heroUid === heroUid ? to : at.indexOf(m)));
  });
  return added === freed ? teams : added;
}

/** The members with their positions set by `slotOf`. The supporters are built in
 *  position order; a team keeps its own build order. */
function atSlots(team: Team, slotOf: (m: TeamMember) => number): Team {
  const members = team.members.map((m) => ({ ...m, slot: slotOf(m) }));
  return { ...team, members: team.plan === "supporters" ? members.sort((a, b) => a.slot - b.slot) : members };
}

/** Who stands at each of the four positions. A member without one (a plan made
 *  before they were kept) takes the first free. */
export function positionsOf(team: Pick<Team, "members"> | undefined): Array<TeamMember | null> {
  const out: Array<TeamMember | null> = Array(TEAM_MAX_MEMBERS).fill(null);
  const rest: TeamMember[] = [];
  for (const m of team?.members ?? []) {
    if (m.slot != null && m.slot < TEAM_MAX_MEMBERS && !out[m.slot]) out[m.slot] = m;
    else rest.push(m);
  }
  for (const m of rest) out[out.indexOf(null)] = m;
  return out;
}

/** `members` as the plan's supporters, but those who joined a team since. */
export function placeSupporters(teams: Team[], boss: string, members: TeamMember[], io: { newId: () => string; now: number }): Team[] {
  const fighters = planHeroes({ ...planOf(teams, boss), supporters: undefined });
  return updatePart(teams, boss, "supporters", io, (t) => ({ ...t, members: members.filter((m) => !fighters.has(m.heroUid)) }));
}

/** `heroUid` moved to position `slot`, trading places with who is there. */
export function moveToPosition(team: Team, heroUid: string, slot: number): Team {
  const at = positionsOf(team);
  const from = at.findIndex((m) => m?.heroUid === heroUid);
  if (from < 0 || from === slot || slot < 0 || slot >= TEAM_MAX_MEMBERS) return team;
  return atSlots(team, (m) => (m.heroUid === heroUid ? slot : m === at[slot] ? from : at.indexOf(m)));
}

/** The game's World Boss team as the plan of `boss`, in place of the current
 *  one, each build what the hero wears now (`worn`, `wornGear`). A hero who was
 *  already in the plan keeps their filters and rule. */
export function importDeck(teams: readonly Team[], boss: string, deck: WorldBossDeck, io: { roster: ReadonlySet<string>; worn: ReadonlyMap<string, readonly GearPiece[]>; filters: () => SolverFilters; newId: () => string; now: number }): Team[] {
  const old = planOf(teams, boss);
  const known = new Map(PLAN_PARTS.flatMap((p) => old[p]?.members.map((m) => [m.heroUid, m] as const) ?? []));
  let out = clearPlan(teams, boss);
  deck.heroes.forEach((uid, i) => {
    const part = PLAN_PARTS[Math.floor(i / TEAM_MAX_MEMBERS)];
    if (!uid || !part || !io.roster.has(uid)) return;
    out = addToPlan(out, boss, part, uid, known.get(uid)?.filters ?? io.filters(), io, i % TEAM_MAX_MEMBERS);
  });
  return out.map((t) => (t.plan && t.place?.boss === boss
    ? { ...t, members: t.members.map((m) => { const k = known.get(m.heroUid); return { ...m, build: wornBuildOf(io.worn.get(m.heroUid), io.now), ...(k?.rule ? { rule: k.rule } : {}) }; }) }
    : t));
}

/** The teams without the plan of `boss`. */
export const clearPlan = (teams: readonly Team[], boss: string): Team[] =>
  teams.filter((t) => !(t.plan && t.place?.mode === WORLD_BOSS_MODE && t.place.boss === boss));

type SlotBonus = NonNullable<WorldBossLeague["supporters"]>[number];

/** Whether a hero fits a position's bonus; null when it has none. */
export function bonusMet(bonus: SlotBonus | undefined, hero: { cls: string | null; element: string | null } | null): boolean | null {
  if (!bonus?.rate || !(bonus.class ?? bonus.element)) return null;
  return !!hero && (bonus.class ? hero.cls === bonus.class : hero.element === bonus.element);
}

const f = Math.fround;

/** A supporter's Combat Power as K counts it, rounded as the game does
 *  (single precision, then down). */
export function countedCp(cp: number, bonus: SlotBonus | undefined, met: boolean | null): number {
  return met ? Math.trunc(f(f(cp) * f(1 + f((bonus?.rate ?? 0) / 1000)))) : cp;
}

/** What the game adds to the supporters' Combat Power. */
const K_BASE = 500;

/** K's damage for the supporters' counted Combat Power. */
export function kDamage(league: Pick<WorldBossLeague, "starRate" | "minDamage" | "supporters">, counted: readonly number[], stars: number): number {
  if (!league.supporters) return league.minDamage;
  const cp = counted.reduce((a, b) => a + b, 0);
  return Math.max(league.minDamage, Math.trunc(f(f(cp + K_BASE) * f(1 + f(stars * f(league.starRate / 10000))))));
}

/** The transcendence stars that raise K's damage: every base 3★ hero owned,
 *  placed or not; `max`, six each. */
export function starsOwned(roster: readonly Character[], characters: CharactersTable | null | undefined): { stars: number; max: number } {
  let stars = 0, max = 0;
  for (const c of roster) {
    const def = characters?.[String(c.charId)];
    if (!def || (def.star ?? 0) < 3) continue;
    stars += effectiveCharacter(c, characters ?? undefined).def?.ingredients?.transcendByStar?.[String(c.stars)]?.showUIStar ?? 0;
    max += 6;
  }
  return { stars, max };
}
