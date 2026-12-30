/**
 * "Build team" — every member of a team rebuilt in one pass, in team order:
 * member 1's solve, then 2, 3, 4, each with the member's own filters and mode
 * and under the team's piece rule (`memberExclusion`: the whole inventory but
 * the never-use pieces and the builds of the members placed before — the ones
 * this very pass just retained — and, for the gems, without those socketed in
 * any other member's retained build: `reservedGemPieces`; for the Talisman,
 * without the main stats of the Talismans the members before retain:
 * `reservedTalismanMains`; and its stats count the main stats of the
 * Talismans the other members hold at that point: `teamTalismanBuffs`, the
 * ones just retained for the members before, the previous ones of the members
 * after — no second pass). The best result (the first, in the mode's
 * order) becomes the member's retained build. Rebuilding them all, in order,
 * is what keeps the builds consistent with each other; there is no joint
 * optimum (the team order and each member's filters decide).
 *
 * The mode is the one of the member's retained build (Score without one), and
 * SOLVE's rule applies as in the Optimizer (`solveDecision`): in Score mode
 * without a priority, the weights of the hero's reco become their priority
 * (written to the member's filters), and without reco weights the member is
 * solved by Combat Power this once.
 *
 * A member without a result keeps "no build" (their previous build, if any,
 * is dropped), with the reason the solver gives; they take nothing, so the
 * members after them see the same exclusion. Stopping (`shouldStop`, or a solve
 * cancelled while it runs): what was retained stays, that member and those not
 * reached keep their previous build (marked stale by the usual rule if it now
 * is).
 *
 * Set up after a ranked player (`rankedTeam.ts`), a member who can't be faster
 * than a slower one built before them has that one built again, behind them, on
 * what everyone built so far leaves.
 *
 * Pure: the solve and the reco are injected (`lib/teams/teamSolver.ts` runs
 * them on the solver's worker pool), the caller applies each member's outcome
 * to the live list as it lands.
 */
import type { TargetChoice } from "../solver/target.js";
import { optionalTarget } from "./teamContext.js";
import type { Priority } from "../heroPriority/weights.js";
import { solveDecision } from "../reco/recoPriority.js";
import { solverFiltersReducer, type SolverFilters } from "../solver/builderFilters.js";
import type { SolveBuild, SolveMode } from "../solver/types.js";
import type { TeamPassives, TeamPassivesOf } from "./teamPassives.js";
import { clearBuild, memberExclusion, reservedGemIds, reservedGemPieces, reservedTalismanMains, moveMember, retainBuild, setMemberFilters, teamBuildOf, teamTalismanBuffs, type Team, type TeamBuild, type TeamMember, type TeamOutside, type TeamPieces, type TeamTalismanBuff } from "./teams.js";
import type { PickRule } from "../solver/pickRule.js";
import { solveRanked, speedRange, type SpeedRange } from "./rankedTeam.js";
import { hasScorePriority, scoreRecoPriority } from "../solver/noCrit.js";

/** What one member's solve came back with: its best build, or none and why. */
export interface MemberSolveOutcome {
  build: SolveBuild | null;
  /** Why there is no build (the solver's reason, or the failure). */
  reason: string | null;
  /** Cancelled while it ran: the member is as if not reached. */
  cancelled?: true;
  /** The slots the filters leave without a piece, when there is no build. */
  emptySlots?: string[];
}

export interface MemberSolveRequest {
  heroUid: string;
  filters: SolverFilters;
  mode: SolveMode;
  /** The pieces this solve leaves out (`memberExclusion` on the pass's team). */
  exclusion: ReadonlySet<string>;
  /** The pieces whose gems this solve's gem pool leaves out (`reservedGemPieces`
   *  on the pass's team: every other member's retained build). */
  gemReserved: ReadonlySet<string>;
  /** The gems those builds take from other pieces (`reservedGemIds`). */
  gemReservedIds?: readonly number[];
  /** The gems the hero's EE keeps, a preset above holding it (`SolveRequest.heldEeGems`). */
  heldEeGems?: readonly number[];
  /** The Talisman main stats this solve's Talisman pool leaves out, with the
   *  member holding each (`reservedTalismanMains` on the pass's team: the
   *  Talismans of the members before, the ones this pass just retained). */
  talismanMains: ReadonlyMap<string, string>;
  /** The other members' Talisman mains this solve's stats count
   *  (`teamTalismanBuffs` on the pass's team: the Talismans just retained for
   *  the members before, the current ones of the members after). */
  talismanBuffs: readonly TeamTalismanBuff[];
  /** The team passives this solve's stats count (`TeamBuildPass.passivesOf`). */
  passives?: TeamPassives;
  /** The boss the team is placed at (`optionalTarget`). */
  target?: TargetChoice;
  /** How the build is picked among the results (`pickByRule`). */
  rule: PickRule;
  /** Pieces the search never cuts from its candidates (`SolveRequest.pinPieceUids`). */
  pinned?: readonly string[];
  /** SOLVE CP in one search (`SolveArgs.oneSearch`). */
  oneSearch?: boolean;
  /** Set: picks the build in place of `pickByRule` (Re-optimize presets: the
   *  rule read in real rolls, as its preview). */
  pick?: (builds: readonly SolveBuild[]) => SolveBuild | null;
}

export type MemberSolver = (req: MemberSolveRequest) => Promise<MemberSolveOutcome>;

/** One member done: the build to retain (null = back to "no build"), why there
 *  is none, and the reco's weights when they stood in for their priority. */
export interface MemberBuilt {
  heroUid: string;
  build: TeamBuild | null;
  reason: string | null;
  /** Set when the pass solved with the reco's weights as the member's priority. */
  reco?: { weights: Priority; noCrit: boolean };
  /** Score without a priority nor reco weights: solved by CP this once. */
  cpFallback: boolean;
  /** Already done in this pass, built again to keep the turn order. */
  again?: true;
}

export interface TeamBuildSummary {
  teamName: string;
  size: number;
  /** Members retained a build in this pass, in team order. */
  built: string[];
  /** Members without a result, with the reason. */
  noBuild: Array<{ heroUid: string; reason: string }>;
  /** Members solved by CP for want of a priority and reco weights. */
  cpFallback: string[];
  /** Members the pass didn't reach (stopped before them). */
  notReached: string[];
  /** Members given a build by the player during the pass, left with it. */
  chosen?: string[];
}

export interface TeamBuildPass {
  /** The team as the pass starts (its order, filters and builds). */
  team: Team;
  /** The never-use pieces (`excludedPieces`). */
  excludedPieces: ReadonlySet<string>;
  /** The inventory's pieces by uid (the Talisman main stats are read there). */
  pieces: TeamPieces;
  solve: MemberSolver;
  /** The roster's team passives (`teamPassivesReader`). Absent: none counted. */
  passivesOf?: TeamPassivesOf;
  /** The weights of the hero's reco, null without (or on a failed fetch).
   *  Absent: no reco is looked up (Score runs on the filters as they are). */
  recoPriority?: (heroUid: string) => Promise<Priority | null>;
  /** The rule of a member without one of their own (their class's default).
   *  Absent: Score. */
  defaultRule?: (heroUid: string) => PickRule;
  /** Whether a member can't crit (`heroCannotCrit`): their crit weights don't
   *  count as a priority (R-142). Absent: every member can. */
  cannotCrit?: (heroUid: string) => boolean;
  /** True once Cancel was clicked — read before each member. */
  shouldStop: () => boolean;
  /** Members left as they are, builds included. */
  keep?: ReadonlySet<string>;
  /** What the rest of a World Boss plan keeps from a member (`planOutside`),
   *  on the pass's own team. Absent: nothing. */
  outsideOf?: (team: Team, heroUid: string) => TeamOutside | undefined;
  now: () => number;
  onMemberStart?: (heroUid: string) => void;
  onMemberDone?: (done: MemberBuilt) => void;
}

/** `filters` with `weights` as the priority, stat by stat as the Optimizer
 *  dispatches them. */
function withPriority(filters: SolverFilters, weights: Priority): SolverFilters {
  let out = filters;
  for (const [stat, value] of Object.entries(weights)) out = solverFiltersReducer(out, { type: "setPriority", stat, value });
  return out;
}

const sameBuild = (a: TeamBuild, b: TeamBuild): boolean =>
  a === b || (a.at === b.at && a.mode === b.mode && a.pieceUids.join() === b.pieceUids.join());

/** The build the player gave `heroUid` while the pass ran (« Use for team », a
 *  preset): none of `seen`, the builds the pass started from or landed. */
export function chosenSince(team: Team | undefined, heroUid: string, seen: ReadonlyArray<TeamBuild | null>): TeamBuild | null {
  const build = team?.members.find((m) => m.heroUid === heroUid)?.build ?? null;
  return build && !seen.some((s) => s && sameBuild(s, build)) ? build : null;
}

/** A member's outcome in the list as it is by now. The reco's weights become
 *  their priority only if they still have none: one set during the pass, and
 *  any other filter, stays. So does a build chosen meanwhile (`chosenSince`). */
export function landMember(team: Team, { heroUid, build, reco }: MemberBuilt, seen?: ReadonlyArray<TeamBuild | null>): Team {
  if (seen && chosenSince(team, heroUid, seen)) return team;
  const filters = team.members.find((m) => m.heroUid === heroUid)?.filters;
  const next = reco && filters && !hasScorePriority(filters.priority, reco.noCrit) ? setMemberFilters(team, heroUid, withPriority(filters, reco.weights)) : team;
  return build ? retainBuild(next, heroUid, build) : clearBuild(next, heroUid);
}

/** Run the pass; resolves once every member is done or the pass stopped. */
export async function runTeamBuild(pass: TeamBuildPass): Promise<TeamBuildSummary> {
  const { team, excludedPieces } = pass;
  const summary: TeamBuildSummary = { teamName: team.name, size: team.members.length, built: [], noBuild: [], cpFallback: [], notReached: [] };
  // The pass's own copy of the team: each retained build joins the exclusion
  // of the members after it, whatever happens to the live list meanwhile.
  let working = team;
  /** One member's build on what `from` leaves them. */
  const solveFor = async (from: Team, member: TeamMember, filters: SolverFilters, mode: SolveMode, range: SpeedRange) => {
    const { heroUid } = member;
    const outside = pass.outsideOf?.(from, heroUid);
    const exclusion = memberExclusion(from, heroUid, excludedPieces, outside);
    const gemReserved = reservedGemPieces(from, heroUid, outside, excludedPieces);
    const gemReservedIds = reservedGemIds(from, heroUid, pass.pieces, outside);
    const talismanMains = reservedTalismanMains(from, heroUid, pass.pieces);
    const talismanBuffs = teamTalismanBuffs(from, heroUid, pass.pieces);
    const passives = pass.passivesOf?.(from, heroUid);
    const rule = member.rule ?? pass.defaultRule?.(heroUid) ?? "score";
    const solve = (f: SolverFilters) => pass.solve({ heroUid, filters: f, mode, exclusion, gemReserved, gemReservedIds, talismanMains, talismanBuffs, ...(passives ? { passives } : {}), ...optionalTarget(team), rule });
    // Set up after a ranked player: what the gear can't match is given up.
    const { outcome, loosened } = member.ranked ? await solveRanked(filters, range, solve) : { outcome: await solve(filters), loosened: [] };
    const made = outcome.build ? teamBuildOf(outcome.build, mode, pass.now()) : null;
    const s = outcome.build?.finalStats;
    return { outcome, build: made && s && member.ranked ? { ...made, ranked: { spd: s.spd, critRate: s.critRate, eff: s.eff, loosened } } : made };
  };
  for (let i = 0; i < team.members.length; i++) {
    const member = team.members[i]!;
    if (pass.keep?.has(member.heroUid)) continue;
    if (pass.shouldStop()) {
      summary.notReached = team.members.slice(i).map((m) => m.heroUid);
      break;
    }
    pass.onMemberStart?.(member.heroUid);
    // World Boss supporters only bring their Combat Power.
    const mode: SolveMode = team.plan === "supporters" ? "cp" : member.build?.mode ?? "score";
    let filters = member.filters;
    let runMode = mode;
    let cpFallback = false;
    let reco: MemberBuilt["reco"];
    const noCrit = pass.cannotCrit?.(member.heroUid) ?? false;
    if (mode === "score" && !hasScorePriority(filters.priority, noCrit) && pass.recoPriority) {
      const weights = scoreRecoPriority(await pass.recoPriority(member.heroUid), noCrit);
      const decision = solveDecision({ mode, hasPriority: false, recoPriority: weights });
      if (decision === "score-with-reco" && weights) { filters = withPriority(filters, weights); reco = { weights, noCrit }; }
      else if (decision === "cp-fallback") { runMode = "cp"; cpFallback = true; }
    }
    if (filters !== member.filters) working = setMemberFilters(working, member.heroUid, filters);
    const range = speedRange(working, member.heroUid);
    let made = await solveFor(working, member, filters, runMode, range);
    let next = working;
    const again: MemberBuilt[] = [];
    if (!made.outcome.cancelled && range.above > -Infinity && (!made.build || made.build.ranked?.loosened.includes("order"))) {
      // Slower ones stand in the way: this member as fast as their gear goes,
      // then each of those built before, the fastest first, back behind.
      const free = await solveFor(working, member, filters, runMode, { ...range, above: -Infinity });
      if (free.build || free.outcome.cancelled) made = free;
      if (free.build) next = retainBuild(working, member.heroUid, free.build);
      const before = working.members.slice(0, i).filter((m) => m.build && m.ranked && m.ranked.spd < (member.ranked?.spd ?? 0)).sort((x, y) => y.ranked!.spd - x.ranked!.spd);
      for (const m of free.build ? before : []) {
        const under = Math.min(...next.members.slice(0, i + 1).flatMap((x) => (x.ranked && x.ranked.spd > m.ranked!.spd && x.build?.ranked ? [Math.ceil(x.build.ranked.spd) - 1] : [])));
        if (m.build!.ranked!.spd <= under) continue;
        pass.onMemberStart?.(m.heroUid);
        const turn = next.members[i]!.order;
        const last = moveMember({ ...next, members: next.members.map((x) => (x.heroUid === m.heroUid ? { ...x, ...(turn != null ? { order: turn } : {}) } : x)) }, m.heroUid, i);
        const slower = await solveFor(last, m, m.filters, m.build!.mode, { above: -Infinity, under });
        if (slower.outcome.cancelled) { made = slower; break; }
        if (!slower.build || slower.build.ranked!.loosened.includes("order")) {
          made = { ...made, build: { ...made.build!, ranked: { ...made.build!.ranked!, loosened: [...made.build!.ranked!.loosened, "order"] } } };
          break;
        }
        next = retainBuild(next, m.heroUid, slower.build);
        again.push({ heroUid: m.heroUid, build: slower.build, reason: null, cpFallback: false, again: true });
      }
    }
    const { outcome, build } = made;
    if (outcome.cancelled) {
      summary.notReached = team.members.slice(i).map((m) => m.heroUid);
      break;
    }
    const reason = build ? null : (outcome.reason ?? "No build passes the filters");
    working = build ? retainBuild(next, member.heroUid, build) : clearBuild(working, member.heroUid);
    if (build) summary.built.push(member.heroUid);
    else summary.noBuild.push({ heroUid: member.heroUid, reason: reason! });
    if (cpFallback) summary.cpFallback.push(member.heroUid);
    pass.onMemberDone?.({ heroUid: member.heroUid, build, reason, ...(reco ? { reco } : {}), cpFallback });
    for (const a of again) pass.onMemberDone?.(a);
  }
  return summary;
}

/** The toast at the end of a pass: « GR PCU Ep1 built — 3/4 members », then
 *  the members without a build, those solved by CP for want of a priority, and
 *  those a Cancel left as they were. */
export function teamBuildNotice(s: TeamBuildSummary, nameOf: (heroUid: string) => string): string {
  const names = (uids: readonly string[]) => uids.map(nameOf).join(", ");
  return [
    `${s.teamName} built — ${s.built.length}/${s.size} member${s.size === 1 ? "" : "s"}`,
    s.noBuild.length > 0 && `no build: ${names(s.noBuild.map((n) => n.heroUid))}`,
    !!s.chosen?.length && `kept the build you chose meanwhile: ${names(s.chosen)}`,
    s.cpFallback.length > 0 && `solved by Combat Power (no priority, no reco): ${names(s.cpFallback)}`,
    s.notReached.length > 0 && `cancelled before ${names(s.notReached)} (previous builds kept)`,
  ].filter((p): p is string => !!p).join(" · ");
}

/** Why "Build team" is greyed out for `team` — one pass at a time in the app,
 *  and none while the Optimizer solves; null when it can run. */
export function buildTeamBlockedReason(team: Team, ctx: {
  /** The team a pass is running on, null when none. */
  passTeam: { id: string; name: string } | null;
  optimizerSolving: boolean;
  /** « Re-optimize presets » is running (`useReoptimizePresets`). */
  presetsPass?: boolean;
  /** Game data and a capture are loaded. */
  ready: boolean;
}): string | null {
  if (ctx.passTeam && ctx.passTeam.id !== team.id) return `${ctx.passTeam.name} is being built — one team at a time`;
  if (ctx.optimizerSolving) return "A solve is running in the Optimizer — wait for it or cancel it";
  if (ctx.presetsPass) return "Re-optimize presets is running — wait for it or cancel it";
  if (!ctx.ready) return "Game data is still loading";
  if (team.members.length === 0) return "Add a hero first";
  return null;
}
