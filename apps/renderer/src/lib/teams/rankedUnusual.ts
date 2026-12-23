/**
 * Teams › World Boss › « Ranked team »: the lines worth a second look (sevih,
 * 23/12). A score far over the next ones, or a team whose heroes and gear
 * can't explain a place in the ranking. A mark never removes anybody: the
 * line goes under the list, with its reason, and stays usable.
 *
 * One weak sign isn't enough: half of the heroes at least, and three. Only in
 * the season's hardest league: elsewhere a strong player ahead of growing
 * ones, or a team still growing, is no surprise.
 */
import { expToLevel, type GameData, type RankedEntry, type RankedTeam } from "@gear-solver/core";
import { rankedHeroes, type RankedHero } from "./rankedTeam.js";
import type { PlanPart } from "./teams.js";

/** Times the median of the ten next: 1.0 to 1.6 for the real players of the
 *  lists read on 22/12, 7 for the first of the global one. */
export const SCORE_RATIO = 3;
/** The level reached without a limit break: a ranked team may stop there. */
const FULL_LEVEL = 100;
/** Half of the six pieces under this enhancement: gear left aside. A missing
 *  piece says nothing, the game's saves lose some of them. */
const LOW_ENHANCE = 5;
const LOW_PIECES = 3;
const ROLLING: ReadonlySet<string> = new Set(["weapon", "helmet", "armor", "gloves", "boots", "accessory"]);
/** Other teams needed before « none of their heroes » says anything. */
const TEAMS_TO_COMPARE = 3;

/** `entries` by rank, `i` the one looked at. */
export function unusualScore(entries: readonly RankedEntry[], i: number): string | null {
  const next = entries.slice(i + 1, i + 11).map((e) => e.damage).sort((a, b) => a - b);
  const median = next[Math.floor(next.length / 2)] ?? 0;
  if (next.length < 10 || median <= 0) return null;
  const ratio = entries[i]!.damage / median;
  return ratio >= SCORE_RATIO ? `score ${Math.floor(ratio)} times the next ones` : null;
}

/** What the heroes of the fighting teams lack, when most of them lack something. */
export function unfinishedTeam(heroes: readonly RankedHero[], game: Pick<GameData, "characters" | "expCharacter">): string | null {
  const lowStars = (h: RankedHero) => (game.characters[String(h.theirs.charId)]?.ingredients?.transcendByStar?.[String(h.theirs.stars)]?.showUIStar ?? 6) < 6;
  const lowLevel = (h: RankedHero) => expToLevel(game.expCharacter, h.theirs.exp) < FULL_LEVEL;
  const lowGear = (h: RankedHero) => h.gear.filter((g) => ROLLING.has(g.slot ?? "") && g.enhanceLevel < LOW_ENHANCE).length >= LOW_PIECES;
  const count = (of: (h: RankedHero) => boolean) => heroes.filter(of).length;
  if (count((h) => lowStars(h) || lowLevel(h) || lowGear(h)) < Math.max(3, heroes.length / 2)) return null;
  const said = [[lowStars, "under 6★"], [lowLevel, `under level ${FULL_LEVEL}`], [lowGear, "with gear barely enhanced"]] as const;
  return said.flatMap(([of, what]) => (count(of) > 0 ? [`${count(of)} ${count(of) === 1 ? "hero" : "heroes"} ${what}`] : [])).join(", ");
}

/** The scores marked in one ranking, by player. */
export function unusualScores(entries: readonly RankedEntry[]): Map<string, string> {
  return new Map(entries.flatMap((e, i) => { const why = unusualScore(entries, i); return why ? [[e.player, why] as const] : []; }));
}

/** The teams marked, by player: the same whatever ranking is shown. */
export function unusualTeams(teams: readonly RankedTeam[], parts: readonly PlanPart[], game: Pick<GameData, "characters" | "expCharacter">): Map<string, string> {
  const out = new Map<string, string>();
  const heroesOf = teams.map((t) => [t.player, rankedHeroes(t, [], parts)] as const);
  for (const [player, heroes] of heroesOf) {
    const why = unfinishedTeam(heroes, game);
    if (why) out.set(player, why);
  }
  // Compared with the finished teams only.
  const usual = heroesOf.filter(([p]) => !out.has(p));
  for (const [player, heroes] of usual) {
    const others = usual.filter(([p]) => p !== player);
    const theirs = new Set(others.flatMap(([, hs]) => hs.map((h) => h.theirs.charId)));
    if (heroes.length > 0 && others.length >= TEAMS_TO_COMPARE && heroes.every((h) => !theirs.has(h.theirs.charId))) out.set(player, `no hero in common with the ${others.length} other teams opened`);
  }
  return out;
}
