/**
 * The Compare panel's two sides (`ComparePanel.tsx`), from the pinned result
 * and what it is compared with.
 */
import { launchOf } from "../../lib/launchBonus.js";
import { inFight, resolveTarget, withTargetCounted, type TargetChoice } from "../../lib/solver/target.js";
import type { TeamContext } from "../../lib/teams/teamContext.js";
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { computeFinalStatsInTeam, type TeamBuff } from "../../lib/composeBuild.js";
import type { SolveBuild } from "../../lib/solver/types.js";
import { computeCheapRatings, computeScore } from "../../lib/solver/ratings.js";
import { loadoutUidsOf, type CompareSide } from "../../lib/solver/compareBuilds.js";
import { diffBuildVsLoadout } from "../../lib/buildDiff.js";
import type { ComparePanelSide } from "./ComparePanel.js";
import type { SelectedComposition } from "./composition.js";

/** The Compare panel's two sides: the pinned build, and the selected one or
 *  the current loadout — as captured (no reforge projection), its ratings
 *  and score computed the engine's way (`computeCheapRatings` with the
 *  hero's damage profile, `computeScore` in the solve's priority). */
export function compareSidesOf({
  pinnedBuild, selectedBuild, heroUid, pieceByUid, results, compareVsLoadout, composition, priority, targetChoice, inventory, game, team, teamBuffs,
}: {
  pinnedBuild: SolveBuild | null;
  selectedBuild: SolveBuild | null;
  heroUid: string | null;
  pieceByUid: ReadonlyMap<string, GearPiece>;
  /** The solve's builds, in rank order. */
  results: readonly SolveBuild[];
  compareVsLoadout: boolean;
  composition: SelectedComposition | null;
  /** The priority and the target the results were solved with. */
  priority: Record<string, number>;
  targetChoice: TargetChoice | null | undefined;
  inventory: Inventory | null;
  game: GameData | null;
  team: TeamContext | null;
  teamBuffs: readonly TeamBuff[];
}): { pinned: ComparePanelSide; other: ComparePanelSide; vsLoadout: boolean; canPickSelected: boolean } | null {
  if (!pinnedBuild || !heroUid) return null;
  const swapsOf = (b: SolveBuild) => diffBuildVsLoadout(b.pieceUids, heroUid, pieceByUid).filter((d) => d.changed).length;
  const rankOf = (b: SolveBuild) => results.indexOf(b) + 1;
  const gems = (b: SolveBuild) => (b.noGems ? " (no gems)" : "");
  const canPickSelected = selectedBuild != null && selectedBuild !== pinnedBuild;
  const vsLoadout = compareVsLoadout || selectedBuild == null;
  let other: ComparePanelSide;
  if (vsLoadout) {
    if (!composition) return null;
    const c = composition;
    // Against the boss of the solve, not of a later edit of the filters.
    const kit = c.kitAgainst(targetChoice);
    const profile = { ...kit.def, ...c.fight };
    const target = game ? resolveTarget(game, targetChoice, profile, team?.passives?.roster ?? null) : null;
    const worn = (inventory?.gear ?? []).filter((g) => g.equippedBy === heroUid).map((g) => withTargetCounted(g, target));
    const current = computeFinalStatsInTeam(c.sheet.baseline, inFight(c.sheet.scaling, target), worn, game, teamBuffs);
    const side: CompareSide = {
      pieceUids: loadoutUidsOf(heroUid, pieceByUid),
      finalStats: current,
      ratings: computeCheapRatings(current, c.dmgStat, kit.dmgSec, c.noCrit, kit.dmgSkill.factor, kit.dmgSkill.turn.factor, target, launchOf(kit.launchBuffs, profile, target)),
      score: computeScore(current, priority),
      cp: c.currentCp,
    };
    other = { title: "Current loadout", side, swaps: 0 };
  } else {
    other = { title: `Selected #${rankOf(selectedBuild!)}${gems(selectedBuild!)}`, side: selectedBuild!, swaps: swapsOf(selectedBuild!) };
  }
  return { pinned: { title: `Pinned #${rankOf(pinnedBuild)}${gems(pinnedBuild)}`, side: pinnedBuild, swaps: swapsOf(pinnedBuild) }, other, vsLoadout, canPickSelected };
}
