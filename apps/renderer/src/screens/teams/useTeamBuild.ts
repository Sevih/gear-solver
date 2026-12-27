/**
 * The "Build team" pass as App runs it (`lib/teams/buildTeam.ts`): one pass at
 * a time, held above the Teams tab so it keeps going when another tab is
 * opened; each member's outcome lands in the teams as it comes (its retained
 * build, or "no build" and the reason, shown on its line until it has a build
 * again), and a toast says how the pass ended. Cancel stops at once: the
 * member being solved keeps what they had. A World Boss plan is one pass over
 * its heroes in their build order (`planOrder`), whatever their team.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { GameData, Inventory, UserGeasLevels, WorldBossLeague } from "@gear-solver/core";
import { effectiveCharacter } from "@gear-solver/core";
import { displayNameOf } from "../../lib/heroes/heroName.js";
import { fetchReco } from "../../lib/reco/fetchReco.js";
import { recoPriorityOf } from "../../lib/reco/recoPriority.js";
import { chosenSince, landMember, runTeamBuild, teamBuildNotice, type TeamBuildSummary } from "../../lib/teams/buildTeam.js";
import { teamPassivesReader } from "../../lib/teams/teamPassives.js";
import { retainBuild, updateTeam, type LooseGems, type PlanPart, type Team, type TeamBuild, type TeamMember } from "../../lib/teams/teams.js";
import { defaultRuleOfHero } from "../../lib/solver/pickRule.js";
import { heroCannotCrit } from "../../lib/solver/noCrit.js";
import { planHeroes, planOf, planOrder, planOutside, PART_NAME, WORLD_BOSS_MODE } from "../../lib/teams/worldBossPlan.js";
import { shortlist, suggestFour, supporterBuild, type Candidate, type SuggestStep } from "../../lib/teams/suggestSupporters.js";
import type { SolverFilters } from "../../lib/solver/builderFilters.js";
import { composeSelected } from "../builder/composition.js";
import { createSolveCountsStore, ZERO_SOLVE_COUNTS } from "../builder/solveCounts.js";

/** The pass in progress: its team, the member being solved, and whether
 *  Cancel was clicked (it stops after that member). */
export interface TeamBuildState {
  teamId: string;
  teamName: string;
  heroUid: string | null;
  stopping: boolean;
  /** Members done, over the whole pass, and how many it has. */
  done: number;
  total: number;
  /** When the member being solved started (ms). */
  since: number;
  /** « Suggest supporters »: the boss whose plan it is for. */
  suggestFor?: string;
  /** Its step, `done` and `total` counting its tries (fours: `total` at most). */
  step?: SuggestStep;
}

/** The supporters « Suggest supporters » found for the plan of a boss, with
 *  their positions and builds. Nothing is placed before « Use these ». */
export interface SupporterProposal { boss: string; members: TeamMember[] }

interface TeamBuildInput {
  teams: Team[];
  setTeams: Dispatch<SetStateAction<Team[]>>;
  inventory: Inventory | null;
  game: GameData | null;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  excludedPieces: ReadonlySet<string>;
  /** The gems loose in the inventory. */
  loose: LooseGems;
  topN: number;
  topK: number;
  notify: (text: string) => void;
}

export function useTeamBuild({ teams, setTeams, inventory, game, userGeasLevels, userCodexLevel, excludedPieces, loose, topN, topK, notify }: TeamBuildInput) {
  const [pass, setPass] = useState<TeamBuildState | null>(null);
  /** teamId → heroUid → why the last pass found no build for that member. */
  const [reasons, setReasons] = useState<Record<string, Record<string, string>>>({});
  const [proposal, setProposal] = useState<SupporterProposal | null>(null);
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  const disposeRef = useRef<(() => void) | null>(null);
  const abortRef = useRef<(() => void) | null>(null);
  // Out of React's state: a tick re-renders the line that shows it, not App.
  const [progress] = useState(createSolveCountsStore);
  // The pass reads the inputs as they are when it starts.
  const inputs = useRef({ teams, inventory, game, userGeasLevels, userCodexLevel, excludedPieces, loose, topN, topK, notify });
  useLayoutEffect(() => { inputs.current = { teams, inventory, game, userGeasLevels, userCodexLevel, excludedPieces, loose, topN, topK, notify }; });

  useEffect(() => () => { stopRef.current = true; disposeRef.current?.(); }, []);

  /** Build one team, or teams of a plan in its build order, as `label`;
   *  `played`: the parts its league plays. */
  const start = useCallback((ids: string | readonly string[], label?: string, played?: readonly PlanPart[]) => {
    const { teams, inventory, game, userGeasLevels, userCodexLevel, excludedPieces, loose, topN, topK, notify } = inputs.current;
    const queue = (typeof ids === "string" ? [ids] : ids).filter((id) => (teams.find((t) => t.id === id)?.members.length ?? 0) > 0);
    const first = teams.find((t) => t.id === queue[0]);
    if (runningRef.current || !first || !inventory || !game) return;
    runningRef.current = true;
    stopRef.current = false;
    const name = label ?? first.name;
    const queued = queue.map((id) => teams.find((t) => t.id === id)!);
    const steps = first.plan
      ? planOrder(Object.fromEntries(queued.map((t) => [t.plan!, t]))).map((s) => ({ teamId: queued.find((t) => t.plan === s.part)!.id, heroUid: s.member.heroUid }))
      : queued.flatMap((t) => t.members.map((m) => ({ teamId: t.id, heroUid: m.heroUid })));
    const total = steps.length;
    setPass({ teamId: first.id, teamName: name, heroUid: null, stopping: false, done: 0, total, since: Date.now() });
    setReasons((r) => ({ ...r, ...Object.fromEntries(queue.map((id) => [id, {}])) }));
    const charIdOf = (uid: string) => inventory.characters.find((c) => c.uid === uid)?.charId ?? null;
    const nameOf = (uid: string) => {
      const c = inventory.characters.find((x) => x.uid === uid);
      return c ? displayNameOf(c, effectiveCharacter(c, game.characters).def) : "Unknown hero";
    };
    const run = async () => {
      // The solver (orchestrator, engine, workers) loads with the first pass,
      // as it loads with the Optimizer's screen — not in App's chunk.
      const { createTeamSolver } = await import("../../lib/teams/teamSolver.js");
      const solver = createTeamSolver({ inventory, game, userGeasLevels, userCodexLevel, topN, topK, onProgress: progress.set });
      disposeRef.current = solver.dispose;
      abortRef.current = solver.abort;
      if (stopRef.current) solver.abort();
      // The teams as this pass leaves them, whatever happens to the list.
      let work = teams;
      const all: TeamBuildSummary = { teamName: name, size: total, built: [], noBuild: [], cpFallback: [], notReached: [] };
      const pieces = new Map(inventory.gear.map((g) => [g.uid, g]));
      // The builds each member started with or was given by the pass: any other
      // in the list is the player's, chosen meanwhile, and stays.
      const seen = new Map(queued.flatMap((t) => t.members.map((m): [string, Array<TeamBuild | null>] => [`${t.id}/${m.heroUid}`, [m.build]])));
      const seenOf = (teamId: string, heroUid: string) => seen.get(`${teamId}/${heroUid}`) ?? [];
      const chosen = new Set<string>();
      const takeChosen = () => {
        for (const { teamId, heroUid } of steps) {
          const build = chosenSince(inputs.current.teams.find((t) => t.id === teamId), heroUid, seenOf(teamId, heroUid));
          if (!build) continue;
          chosen.add(heroUid);
          work = updateTeam(work, teamId, (t) => retainBuild(t, heroUid, build));
        }
      };
      const passivesOf = teamPassivesReader(inventory, game.characters);
      const rebuilding = new Set(queued.flatMap((t) => t.plan ?? []));
      const buildOne = ({ teamId, heroUid: only }: { teamId: string; heroUid: string }) => {
        const team = work.find((t) => t.id === teamId)!;
        return runTeamBuild({
          team,
          keep: new Set(team.members.flatMap((m) => (m.heroUid === only ? [] : m.heroUid))),
          excludedPieces,
          pieces,
          loose,
          outsideOf: (t, uid) => planOutside(work, t, uid, pieces, rebuilding, played),
          solve: solver.solve,
          passivesOf,
          recoPriority: async (uid) => {
            const charId = charIdOf(uid);
            if (charId == null) return null;
            const r = await fetchReco(charId);
            return r.status === "ok" ? recoPriorityOf(r.reco) : null;
          },
          defaultRule: (uid) => defaultRuleOfHero(game, inventory.characters, uid),
          cannotCrit: (uid) => heroCannotCrit(game, inventory.characters, uid),
          shouldStop: () => stopRef.current,
          now: Date.now,
          onMemberStart: (heroUid) => {
            progress.set(ZERO_SOLVE_COUNTS);
            setPass((p) => (p ? { ...p, teamId, heroUid, since: Date.now() } : p));
          },
          onMemberDone: (member) => {
            const { heroUid, reason, again } = member;
            const landedOn = [...seenOf(teamId, heroUid)];
            const land = (ts: Team[]) => updateTeam(ts, teamId, (t) => landMember(t, member, landedOn));
            seen.set(`${teamId}/${heroUid}`, [...landedOn, member.build]);
            work = updateTeam(work, teamId, (t) => landMember(t, member));
            setTeams(land);
            if (!again) setPass((p) => (p ? { ...p, done: p.done + 1 } : p));
            if (reason) setReasons((r) => ({ ...r, [teamId]: { ...r[teamId], [heroUid]: reason } }));
          },
        });
      };
      try {
        for (const [i, step] of steps.entries()) {
          takeChosen();
          if (chosen.has(step.heroUid)) { setPass((p) => (p ? { ...p, done: p.done + 1 } : p)); continue; }
          const s = await buildOne(step);
          for (const k of ["built", "cpFallback"] as const) all[k].push(...s[k]);
          all.noBuild.push(...s.noBuild);
          if (s.notReached.length > 0) { all.notReached = steps.slice(i).map((x) => x.heroUid); break; }
        }
        takeChosen();
        return { ...all, built: all.built.filter((u) => !chosen.has(u)), noBuild: all.noBuild.filter((n) => !chosen.has(n.heroUid)), chosen: [...chosen] };
      } finally {
        solver.dispose();
        disposeRef.current = null;
        abortRef.current = null;
      }
    };
    void run().then(
      (summary) => notify(teamBuildNotice(summary, nameOf)),
      (err: unknown) => notify(`${name}: the build failed — ${err instanceof Error ? err.message : String(err)}`),
    ).finally(() => {
      runningRef.current = false;
      setPass(null);
    });
  }, [setTeams, progress]);

  /** Look for the best four supporters of a plan (`suggestSupporters.ts`). */
  const suggest = useCallback((boss: string, league: WorldBossLeague, blank: () => SolverFilters) => {
    const { teams, inventory, game, userGeasLevels, userCodexLevel, excludedPieces, loose, topN, topK, notify } = inputs.current;
    const bonuses = league.supporters;
    if (runningRef.current || !bonuses || !inventory || !game) return;
    runningRef.current = true;
    stopRef.current = false;
    setProposal(null);
    setPass({ teamId: "", teamName: "Suggest supporters", heroUid: null, stopping: false, done: 0, total: 0, since: Date.now(), suggestFor: boss });
    const run = async () => {
      const plan = planOf(teams, boss);
      const known = new Map(plan.supporters?.members.map((m) => [m.heroUid, m]));
      const fighters = planHeroes({ ...plan, supporters: undefined });
      const roster: Candidate[] = inventory.characters.filter((c) => !fighters.has(c.uid)).map((c) => {
        const def = effectiveCharacter(c, game.characters).def;
        const cp = composeSelected({ inventory: { ...inventory, gear: [] }, game, selected: c, userGeasLevels, userCodexLevel, teamBuffs: [], targetChoice: null, team: null })?.currentCp ?? 0;
        return { uid: c.uid, cls: def?.cls ?? null, element: def?.element ?? null, cp, star: game.characters?.[String(c.charId)]?.star ?? 0 };
      });
      const list = shortlist(roster, bonuses);
      setPass((p) => (p ? { ...p, total: list.length } : p));
      const { createTeamSolver } = await import("../../lib/teams/teamSolver.js");
      const solver = createTeamSolver({ inventory, game, userGeasLevels, userCodexLevel, topN, topK, onProgress: progress.set });
      disposeRef.current = solver.dispose;
      abortRef.current = solver.abort;
      if (stopRef.current) solver.abort();
      const pieces = new Map(inventory.gear.map((g) => [g.uid, g]));
      const memberOf = (heroUid: string, slot: number): TeamMember => ({ heroUid, slot, filters: known.get(heroUid)?.filters ?? blank(), build: null });
      try {
        const found = await suggestFour(list, bonuses, {
          build: supporterBuild({
            team: { ...(plan.supporters ?? { id: "", name: PART_NAME.supporters, createdAt: 0, place: { mode: WORLD_BOSS_MODE, boss }, members: [] }), plan: "supporters" },
            memberOf, solve: solver.solve, excludedPieces, pieces, loose, shouldStop: () => stopRef.current,
            outsideOf: (t, uid) => planOutside(teams, t, uid, pieces),
            onMemberStart: (heroUid) => { progress.set(ZERO_SOLVE_COUNTS); setPass((p) => (p ? { ...p, heroUid, since: Date.now() } : p)); },
          }),
          shouldStop: () => stopRef.current,
          onTry: (step, n, max) => setPass((p) => (p ? { ...p, step, done: n - 1, total: max } : p)),
        });
        if (!found) return null;
        const { best, without } = found;
        if (!best) throw new Error("no hero has a build on what the two teams leave");
        setProposal({ boss, members: [...best.members].sort((a, b) => a.slot! - b.slot!) });
        return `Suggest supporters: ${best.members.length === bonuses.length ? "the best four found" : `only ${best.members.length} found`} among ${list.length} heroes below${without > 0 ? `, ${without} had no build` : ""}. Nothing is placed yet`;
      } finally {
        solver.dispose();
        disposeRef.current = null;
        abortRef.current = null;
      }
    };
    void run().then(
      (found) => notify(found ?? "Suggest supporters: cancelled"),
      (err: unknown) => notify(`Suggest supporters failed: ${err instanceof Error ? err.message : String(err)}`),
    ).finally(() => {
      runningRef.current = false;
      setPass(null);
    });
  }, [progress]);

  const cancel = useCallback(() => {
    if (!runningRef.current) return;
    stopRef.current = true;
    abortRef.current?.();
    setPass((p) => (p ? { ...p, stopping: true } : p));
  }, []);

  const dismiss = useCallback(() => setProposal(null), []);

  return { pass, reasons, start, cancel, progress, suggest, proposal, dismiss };
}
