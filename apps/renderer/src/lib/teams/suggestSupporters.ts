/**
 * « Suggest supporters » (World Boss plan, sevih 23/12): the four heroes whose
 * Combat Power makes K hit hardest, on what the two teams leave.
 *
 * 1. Shortlist: for each kind of position, the heroes with the most Combat
 *    Power without gear, its bonus counted. Every other one is left unsolved.
 * 2. Each one solved alone, then the best four over the positions.
 * 3. Those four built one after the other, no piece shared, the raised ones
 *    first: a point of theirs counts for more.
 *
 * A good answer, not a proven best: the four are picked before they share.
 * Pure: the solves are injected.
 */
import { bonusMet, countedCp } from "./worldBossPlan.js";
import type { WorldBossLeague } from "@gear-solver/core";

type Bonuses = NonNullable<WorldBossLeague["supporters"]>;
export interface Candidate { uid: string; cls: string | null; element: string | null; cp: number }

/** Heroes solved per kind of position. */
export const PER_KIND = 12;

const counted = (c: Candidate, bonus: Bonuses[number]) => countedCp(c.cp, bonus, bonusMet(bonus, c));

/** The heroes worth solving: the `per` best of each kind of position. */
export function shortlist(candidates: readonly Candidate[], bonuses: Bonuses, per = PER_KIND): Candidate[] {
  const out = new Set<Candidate>();
  const kinds = new Map(bonuses.map((b) => [JSON.stringify(b), b]));
  for (const b of kinds.values()) for (const c of [...candidates].sort((x, y) => counted(y, b) - counted(x, b)).slice(0, per)) out.add(c);
  return [...out];
}

export interface Placed { uid: string; slot: number; met: boolean; counted: number }

/** The hero of each position that makes the largest total, each one once. */
export function placeBest(candidates: readonly Candidate[], bonuses: Bonuses): Placed[] {
  let best: { sum: number; picks: Placed[] } = { sum: -1, picks: [] };
  // Four positions: a position never needs more than its four best heroes.
  const ranked = bonuses.map((b) => candidates
    .map((c) => ({ uid: c.uid, met: bonusMet(b, c) === true, counted: counted(c, b) }))
    .sort((x, y) => y.counted - x.counted).slice(0, bonuses.length));
  const walk = (slot: number, sum: number, picks: Placed[]) => {
    if (slot === bonuses.length) { if (sum > best.sum) best = { sum, picks }; return; }
    let any = false;
    for (const r of ranked[slot]!) {
      if (picks.some((p) => p.uid === r.uid)) continue;
      any = true;
      walk(slot + 1, sum + r.counted, [...picks, { ...r, slot }]);
    }
    if (!any) walk(slot + 1, sum, picks);
  };
  walk(0, 0, []);
  return best.picks;
}

/** The order to build them in: the raised ones first, then by Combat Power. */
export const buildOrder = (picks: readonly Placed[]): Placed[] =>
  [...picks].sort((a, b) => Number(b.met) - Number(a.met) || b.counted - a.counted);
