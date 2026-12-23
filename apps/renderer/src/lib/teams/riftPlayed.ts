/**
 * The teams sent into the Chaos Rift, kept in the Teams tab under their boss
 * (`RiftFight`, core; plugin 0.9.0+): once per boss and set of heroes, with the
 * gear worn, marked « Played », « Won » once the wave is won.
 *
 * Never over a team of the player's: one they made with the same heroes stays
 * as it is, one kept here and changed since is theirs. A fight is filed once
 * (`gs.teams.riftSeen`), so a team they delete doesn't come back with the file.
 *
 * Pure: no React, no storage.
 */
import type { GearPiece, RiftFight } from "@gear-solver/core";
import { gameTeamName, importTeam, lineupBuildOf, type TeamImport } from "./gameTeams.js";
import { CHAOS_RIFT_MODE } from "./riftPlan.js";
import { addTeam, type Team } from "./teams.js";

/** The last fight filed, and whether its win was. */
export interface RiftSeen { at: string; won: boolean }

/** The fights to file after `seen`: the later ones, and the last one again
 *  once won. */
export function freshFights(fights: readonly RiftFight[], seen: RiftSeen | null): RiftFight[] {
  return fights.filter((f) => !seen || f.at > seen.at || (f.at === seen.at && f.won && !seen.won));
}

const sameHeroes = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((u) => b.includes(u));

/** The mark of `team`; null once its boss or its heroes changed. */
export function playedOf(team: Pick<Team, "played" | "place" | "members">): Team["played"] | null {
  const p = team.played;
  return p && team.place?.mode === CHAOS_RIFT_MODE && team.place.boss === p.boss && sameHeroes(p.heroes, team.members.map((m) => m.heroUid)) ? p : null;
}

export interface FileIo extends Pick<TeamImport, "roster" | "filters"> {
  /** What each hero wears. */
  worn: ReadonlyMap<string, readonly GearPiece[]>;
  /** The fight filed last (`RiftSeen.at`): its win marks its team, never adds
   *  it again. */
  filed?: string;
}

/** `teams` with `fights` filed, in order; the same list when nothing changes. */
export function fileFights(teams: readonly Team[], fights: readonly RiftFight[], io: FileIo): readonly Team[] {
  return fights.reduce((ts, f) => fileFight(ts, f, io), teams);
}

function fileFight(teams: readonly Team[], f: RiftFight, io: FileIo): readonly Team[] {
  const at = Date.parse(f.at);
  const uids = f.heroes.filter((u) => io.roster.has(u));
  if (uids.length === 0 || !Number.isFinite(at)) return teams;
  const played = { at, boss: f.boss, heroes: uids, ...(f.won ? { won: true as const } : {}) };
  const buildOf = (uid: string) => lineupBuildOf({ gear: [...(io.worn.get(uid) ?? [])] }, at);
  const there = teams.filter((t) => !t.plan && t.place?.mode === CHAOS_RIFT_MODE && t.place.boss === f.boss && sameHeroes(uids, t.members.map((m) => m.heroUid)));
  const kept = there.find(playedOf);
  if (kept) {
    // Won once stays won, with the gear that won; a build solved here stays.
    const won = kept.played?.won;
    const regear = (f.won || !won) && kept.members.every((m) => m.build?.fromLineup);
    const next: Team = {
      ...kept,
      played: won ? { ...played, won } : played,
      members: regear ? kept.members.map((m) => ({ ...m, build: buildOf(m.heroUid) })) : kept.members,
    };
    return teams.map((t) => (t === kept ? next : t));
  }
  // This fight's team, changed since: theirs, even once `filed` is lost (a
  // backup imported on a fresh install).
  const id = `rift-${f.at}`;
  if (there.length > 0 || f.at === io.filed || teams.some((t) => t.id === id)) return teams;
  const made = importTeam(
    gameTeamName(f), uids.map((uid) => ({ uid, build: buildOf(uid) })), { mode: CHAOS_RIFT_MODE, boss: f.boss },
    { ...io, teams, newId: () => id, now: at },
  );
  return made ? addTeam(teams, { ...made, played }) : teams;
}
