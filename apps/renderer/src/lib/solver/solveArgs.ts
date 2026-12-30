/**
 * The orchestrator's request for one hero — what the Optimizer's SOLVE and its
 * pre-solve estimate send (`screens/builder/useSolverSession.ts`), and what a
 * team's "Build team" sends for each member (`lib/teams/teamSolver.ts`): one
 * builder, so both paths ask the engine the same thing.
 *
 * Pure: no React, no worker.
 */
import { sheetBuffsOf } from "./givenBuffs.js";
import type { TargetHero } from "./target.js";
import type { Character, GameData, Inventory, UserGeasLevels } from "@gear-solver/core";
import type { EstimateArgs, SolveArgs } from "./orchestrator.js";
import type { SolveFilters, SolveMode } from "./types.js";
import type { PickRule } from "./pickRule.js";
import type { TeamBuff } from "../composeBuild.js";
import type { HeroPriority } from "../storage/heroPriority.js";
import { presetOwnUids, type PresetHolds } from "../presets/presetHolds.js";

export interface SolveInputs {
  mode: SolveMode;
  hero: Character;
  inventory: Inventory;
  game: GameData;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  heroPriority: HeroPriority;
  excludedPieceUids: ReadonlySet<string> | undefined;
  worklistClaims: Record<string, string> | undefined;
  presetHolds: PresetHolds | undefined;
  targetPresetNum: number | null;
  /** Talisman / EE uids whose gems stay out of the gem pool — a team member's
   *  solve (`teamSolveScope`). Absent = none. */
  gemReservedPieceUids?: ReadonlySet<string>;
  /** Gems out of the pool wherever they sit, one id per copy (same). */
  gemReservedIds?: readonly number[];
  /** The gems the hero's EE keeps, a preset above holding it (`SolveRequest.heldEeGems`). */
  heldEeGems?: readonly number[];
  /** Talisman main stats out of the Talisman pool — a team member's solve
   *  (`teamSolveScope`: the earlier members' Talisman mains). Absent = none. */
  reservedTalismanMains?: ReadonlySet<string>;
  /** The other members' Talisman mains the stats count — a team member's
   *  solve (`teamSolveScope`). Absent = none. Not in the estimate: they change
   *  no pool. */
  teamTalismanBuffs?: readonly TeamBuff[];
  /** The team's members — a team member's solve (`teamSolveScope`). */
  teamMembers?: readonly TargetHero[];
  /** The rule that matters for the hero (their preset's, their team's, else
   *  their class's): the column of the solve's second search
   *  (`SolveArgs.column`). Absent or Score = one search. Not in the estimate. */
  rule?: PickRule;
  /** `SolveArgs.oneSearch`. Not in the estimate. */
  oneSearch?: boolean;
  /** Already serialized (`buildSolveFilters`). */
  filters: SolveFilters;
}

/** The estimate request: a solve without the result-set knobs. */
export function estimateArgsOf(i: SolveInputs): EstimateArgs {
  return {
    mode: i.mode,
    heroUid: i.hero.uid,
    inventory: i.inventory,
    game: i.game,
    userGeasLevels: i.userGeasLevels,
    userCodexLevel: i.userCodexLevel,
    heroPriority: i.heroPriority,
    excludedPieceUids: i.excludedPieceUids ? Array.from(i.excludedPieceUids) : undefined,
    worklistClaims: i.worklistClaims,
    presetHolds: i.presetHolds,
    targetPresetNum: i.targetPresetNum,
    ...(i.gemReservedPieceUids?.size ? { gemReservedPieceUids: Array.from(i.gemReservedPieceUids) } : {}),
    ...(i.gemReservedIds?.length ? { gemReservedIds: [...i.gemReservedIds] } : {}),
    ...(i.heldEeGems ? { heldEeGems: [...i.heldEeGems] } : {}),
    ...(i.reservedTalismanMains?.size ? { reservedTalismanMains: Array.from(i.reservedTalismanMains) } : {}),
    userSkills: {
      first: i.hero.skills.first,
      second: i.hero.skills.second,
      ultimate: i.hero.skills.ultimate,
      chainPassive: i.hero.skills.chainPassive,
    },
    ...(i.teamMembers ? { teamMembers: [...i.teamMembers] } : {}),
    filters: i.filters,
  };
}

/** The solve request: the estimate's plus the result-set size and per-worker
 *  heap depth (Settings › Solver) and the pieces kept through the prunes (a result cell's "Min ≥ / Max ≤", and the own ones of the preset aimed at). */
export function solveArgsOf(i: SolveInputs, extra: { topN: number; topK: number; pinPieceUids?: readonly string[] }): SolveArgs {
  // The CHC buff declared counts as a buff of the team: in the sheet, not in the CP.
  const pins = new Set([...(extra.pinPieceUids ?? []), ...presetOwnUids(i.presetHolds, i.targetPresetNum)]);
  const teamBuffs = [...(i.teamTalismanBuffs ?? []), ...sheetBuffsOf(i.filters.buffs)];
  return {
    ...estimateArgsOf(i),
    topN: extra.topN,
    topK: extra.topK,
    ...(i.rule && i.rule !== "score" ? { column: i.rule } : {}),
    ...(i.oneSearch ? { oneSearch: true } : {}),
    ...(teamBuffs.length ? { teamTalismanBuffs: teamBuffs.map((b) => ({ ...b })) } : {}),
    ...(pins.size ? { pinPieceUids: [...pins] } : {}),
  };
}
