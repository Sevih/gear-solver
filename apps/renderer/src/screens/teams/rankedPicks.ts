/**
 * « Ranked team »: the Optimizer filters of each hero of the player's two
 * teams (`lib/teams/rankedTeam.ts`), from the final stats their account gives
 * them there (the passives of their team counted, as in a solve) and
 * outerpedia's reco. No reco for a hero, or no network: their substats alone.
 */
import { resolveCodexLevel, type Character, type GameData, type RankedTeam } from "@gear-solver/core";
import { fetchReco } from "../../lib/reco/fetchReco.js";
import { talismanFamilyKeys } from "../../lib/reco/translateReco.js";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import { rankedFilters, rankedHeroes, type RankedPick, type RankedStats } from "../../lib/teams/rankedTeam.js";
import { teamPassivesReader } from "../../lib/teams/teamPassives.js";
import type { PlanPart, Team } from "../../lib/teams/teams.js";
import { composeSelected } from "../builder/composition.js";

export async function rankedPicks(ranked: RankedTeam, game: GameData, roster: readonly Character[], parts: readonly PlanPart[], blank: () => SolverFilters): Promise<RankedPick[]> {
  const family = talismanFamilyKeys(game.equipment);
  const passivesOf = teamPassivesReader(ranked.inventory, game.characters);
  const heroes = rankedHeroes(ranked, roster, parts);
  return Promise.all(heroes.map(async (hero): Promise<RankedPick> => {
    const { part, slot, theirs, heroUid } = hero;
    const members = heroes.filter((h) => h.part === part).map((h) => ({ heroUid: h.theirs.uid, filters: blank(), build: null }));
    const team: Team = { id: "", name: "", createdAt: 0, plan: part, members };
    const sheet = composeSelected({
      inventory: ranked.inventory, game, selected: theirs, userGeasLevels: ranked.geasLevels,
      userCodexLevel: game.archiveBonus ? resolveCodexLevel(game.archiveBonus, ranked.archive) : null,
      teamBuffs: passivesOf(team, theirs.uid).buffs, targetChoice: null, team: null,
    })?.current;
    const stats: RankedStats = { spd: sheet?.spd ?? 0, critRate: sheet?.critRate ?? 0, eff: sheet?.eff ?? 0 };
    const reco = await fetchReco(theirs.charId);
    return {
      part, slot, charId: theirs.charId, heroUid,
      filters: rankedFilters(blank(), hero, stats, reco.status === "ok" ? reco.reco : null, game, family),
      model: { ...stats, stars: theirs.stars },
    };
  }));
}
