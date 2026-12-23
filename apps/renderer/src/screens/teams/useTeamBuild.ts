/**
 * The "Build team" pass as App runs it (`lib/teams/buildTeam.ts`): one pass at
 * a time, held above the Teams tab so it keeps going when another tab is
 * opened; each member's outcome lands in the teams as it comes (its retained
 * build, or "no build" and the reason, shown on its line until it has a build
 * again), and a toast says how the pass ended. Cancel stops at once: the
 * member being solved keeps what they had. A World Boss plan is one pass over
 * its teams, each one on the pieces the ones before it leave.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { GameData, Inventory, UserGeasLevels } from "@gear-solver/core";
import { effectiveCharacter } from "@gear-solver/core";
import { displayNameOf } from "../../lib/heroes/heroName.js";
import { fetchReco } from "../../lib/reco/fetchReco.js";
import { recoPriorityOf } from "../../lib/reco/recoPriority.js";
import { runTeamBuild, teamBuildNotice, type TeamBuildSummary } from "../../lib/teams/buildTeam.js";
import { teamPassivesReader } from "../../lib/teams/teamPassives.js";
import { clearBuild, retainBuild, setMemberFilters, updateTeam, type Team } from "../../lib/teams/teams.js";
import { defaultRuleOfHero } from "../../lib/solver/pickRule.js";
import { heroCannotCrit } from "../../lib/solver/noCrit.js";
import { planOutside } from "../../lib/teams/worldBossPlan.js";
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
}

interface TeamBuildInput {
  teams: Team[];
  setTeams: Dispatch<SetStateAction<Team[]>>;
  inventory: Inventory | null;
  game: GameData | null;
  userGeasLevels: UserGeasLevels | null;
  userCodexLevel: number | null;
  excludedPieces: ReadonlySet<string>;
  topN: number;
  topK: number;
  notify: (text: string) => void;
}

export function useTeamBuild({ teams, setTeams, inventory, game, userGeasLevels, userCodexLevel, excludedPieces, topN, topK, notify }: TeamBuildInput) {
  const [pass, setPass] = useState<TeamBuildState | null>(null);
  /** teamId → heroUid → why the last pass found no build for that member. */
  const [reasons, setReasons] = useState<Record<string, Record<string, string>>>({});
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  const disposeRef = useRef<(() => void) | null>(null);
  const abortRef = useRef<(() => void) | null>(null);
  // Out of React's state: a tick re-renders the line that shows it, not App.
  const [progress] = useState(createSolveCountsStore);
  // The pass reads the inputs as they are when it starts.
  const inputs = useRef({ teams, inventory, game, userGeasLevels, userCodexLevel, excludedPieces, topN, topK, notify });
  useLayoutEffect(() => { inputs.current = { teams, inventory, game, userGeasLevels, userCodexLevel, excludedPieces, topN, topK, notify }; });

  useEffect(() => () => { stopRef.current = true; disposeRef.current?.(); }, []);

  /** Build one team, or the teams of a plan in order, as `label`. */
  const start = useCallback((ids: string | readonly string[], label?: string) => {
    const { teams, inventory, game, userGeasLevels, userCodexLevel, excludedPieces, topN, topK, notify } = inputs.current;
    const queue = (typeof ids === "string" ? [ids] : ids).filter((id) => (teams.find((t) => t.id === id)?.members.length ?? 0) > 0);
    const first = teams.find((t) => t.id === queue[0]);
    if (runningRef.current || !first || !inventory || !game) return;
    runningRef.current = true;
    stopRef.current = false;
    const name = label ?? first.name;
    const total = queue.reduce((n, id) => n + teams.find((t) => t.id === id)!.members.length, 0);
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
      const passivesOf = teamPassivesReader(inventory, game.characters);
      const rebuilding = new Set(queue.flatMap((id) => teams.find((t) => t.id === id)?.plan ?? []));
      const buildOne = (teamId: string) => {
        const team = work.find((t) => t.id === teamId)!;
        return runTeamBuild({
          team,
          excludedPieces,
          pieces,
          outsideOf: (t, uid) => planOutside(work, t, uid, pieces, rebuilding),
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
          onMemberDone: ({ heroUid, build, reason, filters }) => {
            const land = (ts: Team[]) => updateTeam(ts, teamId, (t) => {
              const next = filters ? setMemberFilters(t, heroUid, filters) : t;
              return build ? retainBuild(next, heroUid, build) : clearBuild(next, heroUid);
            });
            work = land(work);
            setTeams(land);
            setPass((p) => (p ? { ...p, done: p.done + 1 } : p));
            if (reason) setReasons((r) => ({ ...r, [teamId]: { ...r[teamId], [heroUid]: reason } }));
          },
        });
      };
      try {
        for (const id of queue) {
          const s = await buildOne(id);
          for (const k of ["built", "cpFallback", "notReached"] as const) all[k].push(...s[k]);
          all.noBuild.push(...s.noBuild);
        }
        return all;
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

  const cancel = useCallback(() => {
    if (!runningRef.current) return;
    stopRef.current = true;
    abortRef.current?.();
    setPass((p) => (p ? { ...p, stopping: true } : p));
  }, []);

  return { pass, reasons, start, cancel, progress };
}
