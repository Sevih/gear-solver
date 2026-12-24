/**
 * Teams — a team built for one fight (a World Boss, a Dimensional Singularity,
 * a guild raid boss…): a name, 1 to 4 heroes of the roster (the size of a team
 * in-game) in an order the user sets, each with their own Optimizer filters for
 * that fight and the build retained for them.
 *
 * The pieces a member may take ignore the rest of the roster: the whole
 * inventory — pieces worn by a hero outside the team, held by an in-game
 * preset or reserved by the Worklist included — minus only the pieces excluded
 * by hand (`excludedPieces`) and the pieces of the builds retained by the
 * members placed BEFORE them (`memberExclusion`): member 1 takes anything,
 * member 2 anything but member 1's build, and so on. The hero ranks play no
 * part. The gems a member may take follow the same rule, widened to every
 * other member: the gems socketed in a piece of the build retained by any
 * other member of the team, before or after, are out of their gem pool
 * (`reservedGemPieces`), and so are the gems that build takes from other
 * pieces (`reservedGemIds`); the rest on any other hero's Talisman / EE stays in.
 * A Talisman's main stat applies to the whole team and doesn't stack, so a
 * member's Talisman pool also leaves out the Talismans whose main stat is the
 * one of a Talisman retained by a member placed BEFORE them
 * (`reservedTalismanMains`, on the Optimizer's main-stat key `mainStatKeysOf`),
 * and a member's stats count the main stats of the Talismans the OTHER members
 * retain, once per stat, the strongest (`teamTalismanBuffs`).
 *
 * A retained build is STALE when one of its pieces left the inventory, when a
 * member placed before (after a reorder or a new build) retained one of them,
 * or when its Talisman has the main stat of an earlier member's Talisman
 * (`buildStaleness`). It stays shown, flagged, and never goes to the Worklist.
 *
 * Pure: no React, no storage (`lib/storage/teams.ts` keeps the list). Every
 * edit returns a new team, the same one when nothing changes; a refused edit
 * (a fifth member, a hero twice, an invalid name) returns null.
 */
import type { GearPiece } from "@gear-solver/core";
import type { TeamBuff } from "../composeBuild.js";
import { mainStatKeysOf, type SolverFilters } from "../solver/builderFilters.js";
import type { SolveBuild, SolveMode } from "../solver/types.js";
import type { TeamPlace } from "./teamModes.js";
import type { PickRule } from "../solver/pickRule.js";

/** Heroes in a team — the in-game team size. */
export const TEAM_MAX_MEMBERS = 4;
/** Longest team name (trimmed). */
export const TEAM_NAME_MAX = 40;

/** The build retained for a member ("Use for team" on an Optimizer result). */
export interface TeamBuild {
  /** The result's piece uids, engine order (`SolveBuild.pieceUids`): 8 when
   *  the result carries an EE, 7 without one (the talisman then 7th). Read by
   *  slot through `engineSlotUids` / `buildSlotUid` (`lib/solver/buildSlots.ts`). */
  pieceUids: string[];
  /** The Chaos reactor / module of the result (`SolveBuild.chaosUids`) —
   *  pieces of the build like the others for the team (claims, exclusions,
   *  staleness), left out of "+ Worklist" (`teamWorklist.ts` reads
   *  `pieceUids`). */
  chaosUids?: string[];
  /** Slots the result leaves empty (`SolveBuild.emptySlots`): "+ Worklist"
   *  takes off what the member wears there. */
  emptySlots?: string[];
  /** Solved without gems (`SolveBuild.noGems`): it holds none back. */
  noGems?: true;
  /** Gems the result was scored with — the gem lines of "+ Worklist", as the
   *  Optimizer's own "+ Worklist" queues them. */
  gemAllocation?: SolveBuild["gemAllocation"];
  mode: SolveMode;
  /** The result's CP (null when the solve didn't compute it). */
  cp: number | null;
  /** Wall-clock ms the build was retained. */
  at: number;
  /** The pieces of a lineup saved in the game, imported (`gameTeams.ts`), not
   *  a solve's result. */
  fromLineup?: true;
  /** What the hero wore when their team was imported from the game
   *  (`wornBuildOf`), not a solve's result: the whole outfit, no gem moved. */
  worn?: true;
  /** Built after a ranked player's hero (`rankedTeam.ts`): what the build
   *  reaches, and what the user's gear made it give up. */
  ranked?: { spd: number; critRate: number; eff: number; loosened: Loosened[] };
}

/** What a build set up after a ranked player can give up (`rankedTeam.ts`). */
export const LOOSENED = ["weapon", "accessory", "talisman", "sets", "critRate", "eff", "spd", "order", "mains"] as const;
export type Loosened = (typeof LOOSENED)[number];

/** The ranked player's hero a member is set up after: their final stats and
 *  their stars. */
export interface RankedModel { spd: number; critRate: number; eff: number; stars: number }

export interface TeamMember {
  heroUid: string;
  /** The member's Optimizer filters for this fight — never read from nor
   *  written to the hero's own (`gs.solver.heroFilters`). */
  filters: SolverFilters;
  build: TeamBuild | null;
  /** Crit chance the rest of the fight brings this member (another member's
   *  buff…), typed by hand, 1–100 (`teamCritRateOf`); absent = none. Added on
   *  top of the team Talismans (`teamTalismanBuffs`). */
  teamCritRate?: number;
  /** How « Build team » picks this member's build among the results
   *  (`pickRule.ts`); absent = the default of the hero's class. */
  rule?: PickRule;
  /** The position in a World Boss plan, 0 to 3 (`worldBossPlan.ts`). */
  slot?: number;
  /** The turn in the build order of a plan's two teams (`planOrder`); absent =
   *  after those who have one, Team 1 first. */
  order?: number;
  /** Set up after a ranked player's hero (`rankedTeam.ts`). */
  ranked?: RankedModel;
}

/** Member `heroUid` with rule `rule` (null = back to the class default). */
export function setMemberRule(team: Team, heroUid: string, rule: PickRule | null): Team {
  return {
    ...team,
    members: team.members.map((m) => {
      if (m.heroUid !== heroUid) return m;
      const { rule: _old, ...rest } = m;
      return rule ? { ...rest, rule } : rest;
    }),
  };
}

/** A team crit chance as kept: a whole number 1–100, else none. */
export function teamCritRateOf(v: unknown): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  const n = Math.round(v);
  return n >= 1 ? Math.min(100, n) : undefined;
}

/** Member `heroUid` with team crit chance `value` (none below 1). */
export function setMemberTeamCritRate(team: Team, heroUid: string, value: number): Team {
  const v = teamCritRateOf(value);
  return {
    ...team,
    members: team.members.map((m) => {
      if (m.heroUid !== heroUid) return m;
      const { teamCritRate: _old, ...rest } = m;
      return v ? { ...rest, teamCritRate: v } : rest;
    }),
  };
}

export interface Team {
  id: string;
  /** 1–40 characters, trimmed (`validTeamName`). */
  name: string;
  /** In team order: member 1 first. */
  members: TeamMember[];
  createdAt: number;
  /** The mode and boss the team is for (`teamModes.ts`); absent for a team
   *  made before modes (shown under Unsorted). */
  place?: TeamPlace;
  /** Its part in the World Boss plan of its boss (`worldBossPlan.ts`); absent
   *  for a team of its own. */
  plan?: PlanPart;
  /** The heroes of the ranked player's team the user doesn't own
   *  (`rankedTeam.ts`): shown on their place while it is empty. */
  missing?: Array<{ slot: number; charId: number }>;
  /** Kept from a Chaos Rift wave (`riftPlayed.ts`): when it was last played,
   *  its boss and heroes then, and whether it won. Read through `playedOf`. */
  played?: { at: number; boss: string; heroes: string[]; won?: true };
}

/** The parts of a World Boss plan. */
export const PLAN_PARTS = ["team1", "team2", "supporters"] as const;
export type PlanPart = (typeof PLAN_PARTS)[number];

/** What the rest of its plan keeps from a member (`planOutside`). */
export interface TeamOutside {
  /** pieceUid → the hero of the plan holding it. */
  claims: ReadonlyMap<string, string>;
  /** The Talismans / EE whose gems stay out of the member's gem pool. */
  gems: ReadonlySet<string>;
  /** The gems the plan's other builds take from pieces that aren't theirs. */
  gemIds: readonly number[];
  /** The gems each hero placed before uses, by hero. */
  gemsBefore: ReadonlyArray<{ heroUid: string; ids: readonly number[] }>;
}

/** Trimmed name when it is 1–40 characters, else null. */
export function validTeamName(name: string): string | null {
  const n = name.trim();
  return n.length > 0 && n.length <= TEAM_NAME_MAX ? n : null;
}

/** A new empty team; null when the name is refused. */
export function createTeam(name: string, id: string, createdAt: number, place?: TeamPlace): Team | null {
  const n = validTeamName(name);
  return n ? { id, name: n, members: [], createdAt, ...(place ? { place: { ...place } } : {}) } : null;
}

/** The team moved to `place` (another mode or boss): the targets its members
 *  picked for the former one go, the new place gives theirs. */
export function moveTeam(team: Team, place: TeamPlace): Team {
  const moved = team.place?.mode !== place.mode || team.place.boss !== place.boss;
  const members = moved && team.members.some((m) => m.filters.target !== undefined)
    ? team.members.map((m) => { const { target: _drop, ...filters } = m.filters; return { ...m, filters }; }) : team.members;
  return { ...team, members, place: { ...place } };
}

/** The team renamed; null when the name is refused. */
export function renameTeam(team: Team, name: string): Team | null {
  const n = validTeamName(name);
  if (!n) return null;
  return n === team.name ? team : { ...team, name: n };
}

/** `base` when no team holds it, else `base 2`, `base 3`… (R-139: two teams
 *  made without a name under one boss); null when that runs past the 40
 *  characters. */
export function freeTeamName(base: string, teams: readonly Team[]): string | null {
  const taken = new Set(teams.map((t) => t.name));
  for (let n = 1; ; n++) {
    const name = validTeamName(n === 1 ? base : `${base} ${n}`);
    if (!name) return null;
    if (!taken.has(name)) return name;
  }
}

/** The first `Team N` name no team holds yet (N from the team count + 1). */
export function defaultTeamName(teams: readonly Team[]): string {
  const taken = new Set(teams.map((t) => t.name));
  let n = teams.length + 1;
  while (taken.has(`Team ${n}`)) n++;
  return `Team ${n}`;
}

/** `heroUid` added last with `filters` (the blank defaults, not the hero's
 *  own); null when the team is full or already holds the hero. */
export function addMember(team: Team, heroUid: string, filters: SolverFilters): Team | null {
  if (team.members.length >= TEAM_MAX_MEMBERS || team.members.some((m) => m.heroUid === heroUid)) return null;
  return { ...team, members: [...team.members, { heroUid, filters, build: null }] };
}

export function removeMember(team: Team, heroUid: string): Team {
  const members = team.members.filter((m) => m.heroUid !== heroUid);
  return members.length === team.members.length ? team : { ...team, members };
}

/** `heroUid` moved to position `to` (0-based, clamped), the others keeping
 *  their relative order. */
export function moveMember(team: Team, heroUid: string, to: number): Team {
  const from = team.members.findIndex((m) => m.heroUid === heroUid);
  if (from < 0) return team;
  const target = Math.max(0, Math.min(team.members.length - 1, Math.trunc(to)));
  if (target === from) return team;
  const members = [...team.members];
  const [moved] = members.splice(from, 1);
  members.splice(target, 0, moved!);
  return { ...team, members };
}

function updateMember(team: Team, heroUid: string, update: (m: TeamMember) => TeamMember): Team {
  let changed = false;
  const members = team.members.map((m) => {
    if (m.heroUid !== heroUid) return m;
    const next = update(m);
    if (next !== m) changed = true;
    return next;
  });
  return changed ? { ...team, members } : team;
}

export function setMemberFilters(team: Team, heroUid: string, filters: SolverFilters): Team {
  return updateMember(team, heroUid, (m) => (m.filters === filters ? m : { ...m, filters }));
}

/** `build` becomes the member's retained build (replacing the previous one). */
export function retainBuild(team: Team, heroUid: string, build: TeamBuild): Team {
  return updateMember(team, heroUid, (m) => ({ ...m, build }));
}

/** The member back to "no build" (a "Build team" pass found no result for
 *  them: they take nothing, so the members after them aren't held back). */
export function clearBuild(team: Team, heroUid: string): Team {
  return updateMember(team, heroUid, (m) => (m.build ? { ...m, build: null } : m));
}

/** An Optimizer result as a member's retained build — "Use for team" and
 *  "Build team" both retain through it. */
export function teamBuildOf(b: SolveBuild, mode: SolveMode, at: number): TeamBuild {
  return { pieceUids: [...b.pieceUids], ...(b.chaosUids?.length ? { chaosUids: [...b.chaosUids] } : {}), ...(b.emptySlots?.length ? { emptySlots: [...b.emptySlots] } : {}), ...(b.noGems ? { noGems: true as const } : {}), gemAllocation: b.gemAllocation, mode, cp: b.cp ?? null, at };
}

/** A build's real pieces, its Chaos reactor / module included — an empty
 *  slot ("" or "0") holds none. */
export function buildPieces(build: TeamBuild): string[] {
  return [...build.pieceUids, ...(build.chaosUids ?? [])].filter((u) => u !== "" && u !== "0");
}

/** pieceUid → heroUid of the member placed before `heroUid` whose retained
 *  build holds it (the first of them when two builds do). */
function earlierClaims(team: Team, heroUid: string): Map<string, string> {
  const claims = new Map<string, string>();
  for (const m of team.members) {
    if (m.heroUid === heroUid) break;
    if (!m.build) continue;
    for (const uid of buildPieces(m.build)) if (!claims.has(uid)) claims.set(uid, m.heroUid);
  }
  return claims;
}

/** The pieces a member's solve leaves out: the pieces excluded by hand plus
 *  those of the builds retained by the members placed before them (never
 *  those of the members after), and what the rest of the plan holds. */
export function memberExclusion(team: Team, heroUid: string, excludedPieces: ReadonlySet<string>, outside?: TeamOutside): Set<string> {
  const out = new Set(excludedPieces);
  for (const uid of outside?.claims.keys() ?? []) out.add(uid);
  for (const uid of earlierClaims(team, heroUid).keys()) out.add(uid);
  return out;
}

/** The Talisman / EE uids whose gems a member's solve leaves out of its gem
 *  pool: the pieces of the builds retained by the team's OTHER members, placed
 *  before or after (a member's retained build is theirs), never the member's
 *  own; an empty slot, or a build solved without gems, holds none. Only the Talisman and the EE carry gems —
 *  the other uids are inert in the gem pool. */
export function reservedGemPieces(team: Team, heroUid: string, outside?: TeamOutside): Set<string> {
  const out = new Set<string>(outside?.gems);
  for (const m of team.members) {
    if (m.heroUid === heroUid || !m.build || m.build.noGems) continue;
    for (const uid of buildPieces(m.build)) out.add(uid);
  }
  return out;
}

const socketed = (uids: Iterable<string>, pieces: TeamPieces): number[] => [...uids].flatMap((u) => pieces.get(u)?.gemSlots?.filter(Boolean) ?? []);

/** The gems a build uses: its allocation, else those on its pieces; none when
 *  it was solved without gems. */
export function gemsUsed(b: TeamBuild, pieces: TeamPieces): number[] {
  if (b.noGems) return [];
  return b.gemAllocation ? [...b.gemAllocation.talisman, ...b.gemAllocation.ee].filter(Boolean) : socketed(buildPieces(b), pieces);
}

/** The gems a build takes from pieces that aren't its own. */
export function gemsFromElsewhere(b: TeamBuild, pieces: TeamPieces): number[] {
  if (!b.gemAllocation) return [];
  const own = countOf(socketed(buildPieces(b), pieces));
  return gemsUsed(b, pieces).filter((id) => { const n = own.get(id) ?? 0; own.set(id, n - 1); return n <= 0; });
}

function countOf(ids: Iterable<number>): Map<number, number> {
  const out = new Map<number, number>();
  for (const id of ids) out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

/** The gems loose in the inventory: OptionID → copies (`looseGemsIn`). Absent
 *  or null: not read, only the socketed gems count. */
export type LooseGems = Readonly<Record<string, number>> | null;

/** The gems among the account's stacks; a gem's item id is its OptionID. */
export function looseGemsIn(items: Readonly<Record<string, number>> | undefined, gems: Readonly<Record<string, unknown>> | undefined): LooseGems {
  return items && gems ? Object.fromEntries(Object.entries(items).filter(([id]) => gems[id])) : null;
}

/** The gems (OptionIDs, one per copy) a member's solve leaves out of its pool
 *  on top of `reservedGemPieces`: those the other members' builds take from a
 *  piece none of them wears. A gem serves once, like a piece. The
 *  loose copies serve them first, as in `buildStaleness`: the pool holds none. */
export function reservedGemIds(team: Team, heroUid: string, pieces: TeamPieces, outside?: TeamOutside, loose?: LooseGems): number[] {
  const taken = [...(outside?.gemIds ?? []), ...team.members.flatMap((m) => (m.heroUid === heroUid || !m.build ? [] : gemsFromElsewhere(m.build, pieces)))];
  const left = new Map<number, number>();
  return taken.filter((id) => { const n = left.get(id) ?? loose?.[id] ?? 0; left.set(id, n - 1); return n <= 0; });
}

const gemTotals = new WeakMap<TeamPieces, Map<number, number>>();

/** The gems of `heroUid`'s build that the heroes before leave too few of, the
 *  loose ones counted: one copy serves one build. */
function gemsTakenOf(team: Team, heroUid: string, build: TeamBuild, pieces: TeamPieces, outside?: TeamOutside, loose?: LooseGems): Array<{ gem: number; byHeroUid: string }> {
  if (!build.gemAllocation) return [];
  const before: Array<{ heroUid: string; ids: readonly number[] }> = [...(outside?.gemsBefore ?? [])];
  for (const m of team.members) {
    if (m.heroUid === heroUid) break;
    if (m.build) before.push({ heroUid: m.heroUid, ids: gemsUsed(m.build, pieces) });
  }
  if (before.length === 0) return [];
  let left = gemTotals.get(pieces);
  if (!left) gemTotals.set(pieces, left = countOf(socketed(pieces.keys(), pieces)));
  const used = countOf(before.flatMap((b) => b.ids));
  return [...countOf(gemsUsed(build, pieces))].flatMap(([gem, n]) => {
    const by = n > (left.get(gem) ?? 0) + (loose?.[gem] ?? 0) - (used.get(gem) ?? 0) ? before.filter((b) => b.ids.includes(gem)).at(-1) : undefined;
    return by ? [{ gem, byHeroUid: by.heroUid }] : [];
  });
}

/** The inventory's pieces by uid — what the Talisman rule reads a retained
 *  Talisman's main stat from (a uid it doesn't hold left the inventory), and a
 *  World Boss plan what a hero wears. */
export type TeamPieces = ReadonlyMap<string, Pick<GearPiece, "slot" | "main"> & Partial<Pick<GearPiece, "equippedBy" | "gemSlots">>>;

/** The Talisman of a retained build, when it is still in the inventory. */
function talismanOf(build: TeamBuild, pieces: TeamPieces): Pick<GearPiece, "slot" | "main"> | null {
  for (const uid of buildPieces(build)) {
    const p = pieces.get(uid);
    if (p?.slot === "ooparts") return p;
  }
  return null;
}

/** The Talisman main stats a member's solve leaves out of their Talisman pool:
 *  stat key (`mainStatKeysOf`, the key of the Optimizer's main-stat picks) →
 *  heroUid of the member placed BEFORE `heroUid` whose retained build's
 *  Talisman carries it (the first of them when two do). Never the members
 *  after, never the member's own; a member without a build, a build without a
 *  Talisman (empty slot) and a Talisman gone from the inventory reserve
 *  nothing; nor do World Boss supporters, who don't fight together. */
export function reservedTalismanMains(team: Team, heroUid: string, pieces: TeamPieces): Map<string, string> {
  const out = new Map<string, string>();
  if (team.plan === "supporters") return out;
  for (const m of team.members) {
    if (m.heroUid === heroUid) break;
    const talisman = m.build ? talismanOf(m.build, pieces) : null;
    if (!talisman) continue;
    for (const stat of mainStatKeysOf(talisman)) if (!out.has(stat)) out.set(stat, m.heroUid);
  }
  return out;
}

/** A Talisman main stat a member receives from another member's Talisman,
 *  with that member. */
export interface TeamTalismanBuff extends TeamBuff {
  /** The member bringing it; the member itself for its team crit chance. */
  heroUid: string;
}

/** The team buffs of `heroUid` in team context: the main stats of the
 *  Talismans retained by the team's OTHER members, placed before or after
 *  (what each of them wears for this fight), at the value the parser resolved
 *  at the Talisman's enhance level (its `main`, the mains `mainStatKeysOf`
 *  matches). A Talisman's main applies to the whole team and doesn't stack —
 *  the strongest of a stat applies (`teamBuffTopUp` in `composeBuild.ts`) — so
 *  one entry per stat key: the highest value, the first member in team order
 *  on a tie. Never the member's own Talisman (the engine weighs it build by
 *  build); a member without a build, an empty slot and a Talisman gone from
 *  the inventory bring nothing. In team order of first appearance. None for a
 *  World Boss supporter: only their own Combat Power counts. */
export function teamTalismanBuffs(team: Team, heroUid: string, pieces: TeamPieces): TeamTalismanBuff[] {
  const out: TeamTalismanBuff[] = [];
  if (team.plan === "supporters") return out;
  for (const m of team.members) {
    if (m.heroUid === heroUid) continue;
    const talisman = m.build ? talismanOf(m.build, pieces) : null;
    if (!talisman) continue;
    for (const s of talisman.main) {
      if (s.combatOnly || (s.source ?? "option") !== "option") continue;
      const buff: TeamTalismanBuff = { stat: s.stat, value: s.value, percent: s.percent, ...(s.fromBuff ? { fromBuff: true } : {}), heroUid: m.heroUid };
      const i = out.findIndex((b) => b.stat === s.stat);
      if (i < 0) out.push(buff);
      else if (s.value > out[i]!.value) out[i] = buff;
    }
  }
  // The crit chance typed for the member: counted in full, on top of a
  // Talisman's (`stacks`, never max'ed with it).
  const crit = teamCritRateOf(team.members.find((m) => m.heroUid === heroUid)?.teamCritRate);
  if (crit) out.push({ stat: "critRate", value: crit, percent: true, fromBuff: true, stacks: true, heroUid });
  return out;
}

/** Why a retained build is stale: its pieces gone from the inventory, those
 *  retained by an earlier member (with that member), and its Talisman's main
 *  stats an earlier member's Talisman already carries (with that member). */
export interface BuildStaleness {
  stale: boolean;
  missing: string[];
  taken: Array<{ pieceUid: string; byHeroUid: string }>;
  talismanMainTaken: Array<{ stat: string; byHeroUid: string }>;
  /** Gems it counts on that the members before already use. Absent = none. */
  gemsTaken?: Array<{ gem: number; byHeroUid: string }>;
}

/** The staleness of `heroUid`'s retained build against the inventory's pieces
 *  (`pieces`: a uid it doesn't hold is gone); null when the member has no
 *  build (or isn't in the team). A Talisman itself taken by an earlier member
 *  says so once, as a taken piece, not again by its main stat. */
export function buildStaleness(team: Team, heroUid: string, pieces: TeamPieces, outside?: TeamOutside, loose?: LooseGems): BuildStaleness | null {
  const member = team.members.find((m) => m.heroUid === heroUid);
  if (!member?.build) return null;
  const claims = earlierClaims(team, heroUid);
  const missing: string[] = [];
  const taken: BuildStaleness["taken"] = [];
  let talismanTaken = false;
  for (const uid of buildPieces(member.build)) {
    if (!pieces.has(uid)) missing.push(uid);
    else {
      const by = outside?.claims.get(uid) ?? claims.get(uid);
      if (by) {
        taken.push({ pieceUid: uid, byHeroUid: by });
        if (pieces.get(uid)?.slot === "ooparts") talismanTaken = true;
      }
    }
  }
  const talismanMainTaken: BuildStaleness["talismanMainTaken"] = [];
  const talisman = talismanTaken ? null : talismanOf(member.build, pieces);
  if (talisman) {
    // Two outfits as the game has them may share a main: theirs, not a mistake.
    const rivals = member.build.worn ? { ...team, members: team.members.filter((m) => m === member || !m.build?.worn) } : team;
    const reserved = reservedTalismanMains(rivals, heroUid, pieces);
    for (const stat of new Set(mainStatKeysOf(talisman))) {
      const by = reserved.get(stat);
      if (by) talismanMainTaken.push({ stat, byHeroUid: by });
    }
  }
  const gemsTaken = gemsTakenOf(team, heroUid, member.build, pieces, outside, loose);
  return {
    stale: missing.length > 0 || taken.length > 0 || talismanMainTaken.length > 0 || gemsTaken.length > 0,
    missing, taken, talismanMainTaken, ...(gemsTaken.length > 0 ? { gemsTaken } : {}),
  };
}

/** What "+ Worklist" can push for a team: the members with a retained build
 *  that isn't stale (in team order), and those it leaves out. */
export interface TeamWorklistPlan {
  ready: TeamMember[];
  noBuild: string[];
  stale: string[];
}

export function teamWorklistPlan(team: Team, pieces: TeamPieces, outsideOf?: (heroUid: string) => TeamOutside | undefined, loose?: LooseGems): TeamWorklistPlan {
  const plan: TeamWorklistPlan = { ready: [], noBuild: [], stale: [] };
  for (const m of team.members) {
    const s = buildStaleness(team, m.heroUid, pieces, outsideOf?.(m.heroUid), loose);
    if (!s) plan.noBuild.push(m.heroUid);
    else if (s.stale) plan.stale.push(m.heroUid);
    else plan.ready.push(m);
  }
  return plan;
}

// ── the list ────────────────────────────────────────────────────────────

/** The list with `team` first (a new team shows at the top). */
export function addTeam(teams: readonly Team[], team: Team): Team[] {
  return [team, ...teams.filter((t) => t.id !== team.id)];
}

export function removeTeam(teams: readonly Team[], id: string): Team[] {
  return teams.filter((t) => t.id !== id);
}

/** The list with team `id` passed through `update` — the same list when the
 *  team is unknown, or when `update` changes nothing or refuses (null). */
export function updateTeam(teams: Team[], id: string, update: (t: Team) => Team | null): Team[] {
  const i = teams.findIndex((t) => t.id === id);
  if (i < 0) return teams;
  const next = update(teams[i]!);
  if (!next || next === teams[i]) return teams;
  return teams.map((t, j) => (j === i ? next : t));
}
