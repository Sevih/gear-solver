/**
 * The game's own teams in the Teams tab, read only: the preparation screen's
 * (`Inventory.gameTeams`) and the saved lineups (`Lineup`, core). Names a
 * lineup's boss (`team-bosses.json › lineups`), says where its pieces are now,
 * and makes a Gear Solver team out of either.
 *
 * Pure: no React, no storage, no fetch.
 */
import { isChaosSlot, type GameData, type GameTeam, type GearPiece, type Lineup, type LineupContent, type LineupHero } from "@gear-solver/core";
import { ENGINE_SLOTS, engineSlotUids } from "../solver/buildSlots.js";
import type { SolverFilters } from "../solver/builderFilters.js";
import { addMember, createTeam, defaultTeamName, freeTeamName, retainBuild, TEAM_NAME_MAX, type Team, type TeamBuild } from "./teams.js";
import type { TeamPlace } from "./teamModes.js";

/** The contents that save lineups, in the tab's order, with the file the
 *  plugin keeps each in, its mode in `team-bosses.json` (a table made before the
 *  Pursuit Operation lacks that one) and where the game loads them from.
 *  `during`: when that screen exists, for a mode that runs by seasons with weeks
 *  between two (sevih, 30/12); null when it is always there. */
export const LINEUP_CONTENTS: ReadonlyArray<{ id: LineupContent; file: LineupFile; name: string; mode: string | null; open: string; during: string | null }> = [
  { id: "singularity", file: "lineups_singularity", name: "Dimensional Singularity", mode: "dimensional-singularity", open: "the Dimensional Singularity screen", during: null },
  { id: "pursuit", file: "lineups_pursuit", name: "Pursuit Operation", mode: "pursuit-operation", open: "a Pursuit Operation's team screen", during: null },
  { id: "worldBoss", file: "lineups_world_boss", name: "World Boss", mode: "world-boss", open: "the World Boss screen", during: "a World Boss season, and not in its last two weeks if you didn't fight in the first" },
  { id: "guildRaid", file: "lineups_guild_raid", name: "Guild Raid", mode: "guild-raid", open: "the Guild Raid's team screen", during: "a Guild Raid" },
];
/** The modes whose lineups the plugin never wrote: their screen wasn't opened in
 *  the game since it is there. [] while the status (`mtimes`) is unknown. */
export const lineupsNeverRead = (mtimes: Partial<Record<LineupFile, number | null>> | undefined): string[] =>
  (mtimes ? LINEUP_CONTENTS.filter((c) => mtimes[c.file] == null).map((c) => c.name) : []);
export type LineupFile = "lineups_singularity" | "lineups_pursuit" | "lineups_world_boss" | "lineups_guild_raid" | "lineups_world_boss_ranking" | "lineups_world_boss_ranked";

/** A lineup's boss as the tab shows it. */
export interface LineupBossView {
  /** « Mutated Wyvre · Very Hard », « Boss 9 » while the table lacks it. */
  name: string;
  element: string | null;
  /** Image path under the image root, without extension. */
  image: string | null;
  /** The boss's place among the modes, null when it has none. */
  place: TeamPlace | null;
}

export function lineupBossOf(lineup: Pick<Lineup, "content" | "bossKey">, game: Pick<GameData, "teamBosses"> | null): LineupBossView {
  const table = game?.teamBosses;
  const entry = table?.lineups?.[lineup.content]?.[String(lineup.bossKey)];
  const mode = LINEUP_CONTENTS.find((c) => c.id === lineup.content)?.mode ?? null;
  const bosses = table?.modes.find((m) => m.id === mode)?.bosses ?? [];
  const boss = entry?.boss ? bosses.find((b) => b.id === entry.boss) : undefined;
  // The boss, then what the entry adds to it (a league, a raid's own boss).
  let name = boss?.name ?? entry?.name ?? `Boss ${lineup.bossKey}`;
  // (a Pursuit entry's own name only repeats its boss and difficulty).
  if (boss && entry?.name && !entry.difficulty && entry.name !== boss.name) name += ` · ${entry.name}`;
  else if (boss?.element && bosses.some((b) => b !== boss && b.name === boss.name)) name += ` (${boss.element})`;
  if (entry?.difficulty) name += ` · ${entry.difficulty}`;
  if (entry?.league) name += ` · ${entry.league}`;
  if (entry?.grade) name += ` · grade ${entry.grade}`;
  return {
    name,
    element: boss?.element ?? entry?.element ?? null,
    image: boss?.image || entry?.image || null,
    place: boss && mode ? { mode, boss: boss.id } : null,
  };
}

/** Where a piece of a saved lineup is now: on its hero, on another one, in
 *  the inventory on nobody, or gone (sold, dissolved). */
export type LineupPieceState = { at: "hero" } | { at: "other"; heroUid: string } | { at: "free" } | { at: "gone" };

export function lineupPieceState(uid: string, heroUid: string, pieceByUid: ReadonlyMap<string, Pick<GearPiece, "equippedBy">>): LineupPieceState {
  const piece = pieceByUid.get(uid);
  if (!piece) return { at: "gone" };
  if (!piece.equippedBy) return { at: "free" };
  return piece.equippedBy === heroUid ? { at: "hero" } : { at: "other", heroUid: piece.equippedBy };
}

/** How many of a lineup's pieces are in each state. */
export function lineupPieceCounts(lineup: Pick<Lineup, "teams">, pieceByUid: ReadonlyMap<string, Pick<GearPiece, "equippedBy">>): Record<LineupPieceState["at"], number> {
  const out = { hero: 0, other: 0, free: 0, gone: 0 };
  for (const t of lineup.teams) for (const h of t.heroes) for (const g of h?.gear ?? []) out[lineupPieceState(g.uid, h!.uid, pieceByUid).at]++;
  return out;
}

/** Gear slots (Chaos apart) the game's save holds no piece for: some saves
 *  lack a part of what the heroes wore. */
export function lineupSlotsMissing(lineup: Pick<Lineup, "teams">): number {
  return lineup.teams.reduce((n, t) => n + t.heroes.reduce((k, h) => k + (h ? ENGINE_SLOTS.filter((s) => !lineupPieceIn(h, s)).length : 0), 0), 0);
}

/** How many of the 8 gear slots an imported lineup's build has no piece for,
 *  the game's save lacking it; 0 for a solve's build. */
export function lineupBuildMissing(build: Pick<TeamBuild, "pieceUids" | "fromLineup">): number {
  return build.fromLineup ? engineSlotUids(build.pieceUids).filter((u) => !u).length : 0;
}

/** A saved hero's pieces as a retained build; null when the save has none. */
export function lineupBuildOf(hero: Pick<LineupHero, "gear">, at: number): TeamBuild | null {
  if (hero.gear.length === 0) return null;
  const chaosUids = hero.gear.filter((g) => isChaosSlot(g.slot)).map((g) => g.uid);
  return {
    pieceUids: ENGINE_SLOTS.map((slot) => hero.gear.find((g) => g.slot === slot)?.uid ?? ""),
    ...(chaosUids.length > 0 ? { chaosUids } : {}),
    mode: "score", cp: null, at, fromLineup: true,
  };
}

/** Hero uid → the pieces they wear. */
export function wornGear(gear: readonly GearPiece[]): Map<string, GearPiece[]> {
  const out = new Map<string, GearPiece[]>();
  for (const g of gear) if (g.equippedBy) out.set(g.equippedBy, [...(out.get(g.equippedBy) ?? []), g]);
  return out;
}

/** What a hero wears as a retained build, null for a bare hero. A bare
 *  slot is left alone, not emptied (R-435): what the hero gets there later stays. No gem allocation: the gems stay on their pieces. */
export function wornBuildOf(gear: readonly GearPiece[] | undefined, at: number): TeamBuild | null {
  const base = lineupBuildOf({ gear: [...(gear ?? [])] }, at);
  if (!base) return null;
  const { fromLineup: _saved, ...build } = base;
  return { ...build, worn: true };
}

/** What an import needs from the app. */
export interface TeamImport {
  /** The roster's hero uids: a hero who left it is skipped. */
  roster: ReadonlySet<string>;
  /** The teams already there, for the name. */
  teams: readonly Team[];
  filters: () => SolverFilters;
  newId: () => string;
  now: number;
}

/** `heroes` as a new team named `name` (numbered when taken), in position
 *  order; null when none of them is in the roster. */
export function importTeam(name: string, heroes: ReadonlyArray<{ uid: string; build: TeamBuild | null }>, place: TeamPlace | null, io: TeamImport): Team | null {
  let team = createTeam(freeTeamName(name, io.teams) ?? defaultTeamName(io.teams), io.newId(), io.now, place ?? undefined);
  for (const h of heroes) {
    if (!team || !io.roster.has(h.uid)) continue;
    team = addMember(team, h.uid, io.filters()) ?? team;
    if (h.build) team = retainBuild(team, h.uid, h.build);
  }
  return team && team.members.length > 0 ? team : null;
}

/** A preparation screen team as a Gear Solver one, its heroes' builds what they
 *  wear (`wornGear`). */
export function teamOfGameTeam(t: GameTeam, worn: ReadonlyMap<string, readonly GearPiece[]>, io: TeamImport): Team | null {
  return importTeam(gameTeamName(t), t.heroes.flatMap((uid) => (uid ? [{ uid, build: wornBuildOf(worn.get(uid), io.now) }] : [])), null, io);
}

/** « Flex », or « In-game team 3 » without a name. */
export function gameTeamName(t: Pick<GameTeam, "name" | "num">): string {
  return t.name.trim() || `In-game team ${t.num + 1}`;
}

/** A saved lineup as Gear Solver teams (two for a World Boss), under its boss:
 *  each hero with the pieces saved as their build — stale at once when one is
 *  gone (`buildStaleness`). */
export function teamsOfLineup(lineup: Lineup, boss: LineupBossView, io: TeamImport): Team[] {
  const out: Team[] = [];
  // Room kept for a number (« … lineup 2 »); a long boss name goes alone, cut.
  const name = boss.name.length + 10 <= TEAM_NAME_MAX ? `${boss.name} lineup` : boss.name.slice(0, TEAM_NAME_MAX - 3).trim();
  for (const t of lineup.teams) {
    const team = importTeam(
      name,
      t.heroes.flatMap((h) => (h ? [{ uid: h.uid, build: lineupBuildOf(h, io.now) }] : [])),
      boss.place, { ...io, teams: [...io.teams, ...out] },
    );
    if (team) out.push(team);
  }
  return out;
}

/** The saved piece of `hero` in `slot` (engine slot name), null when the save
 *  holds none. */
export function lineupPieceIn(hero: LineupHero, slot: string): GearPiece | null {
  return hero.gear.find((g) => g.slot === slot) ?? null;
}
