/**
 * « Suggest supporters » (World Boss plan, sevih 23/12): the four heroes whose
 * Combat Power makes K hit hardest, on what the two teams leave.
 *
 * 1. Who is solved: every hero of base 3★ and, of the others, the best of each
 *    kind of position by Combat Power without gear, its bonus counted.
 * 2. Each one solved alone, in one search: enough to rank them. Then those the
 *    fours are drawn from again, with SOLVE CP's two searches: what they reach
 *    with the whole gear for them, measured as the fours are (R-439).
 * 3. Fours tried from the best sum down, each built one after the other, no
 *    piece shared, the raised ones first: a point of theirs counts for more.
 *    It ends when the next sum can't beat the best four found, or after
 *    `MAX_TRIES`. The winners are then built in every other order.
 *
 * Pure: the solves are injected.
 */
import { bonusMet, countedCp } from "./worldBossPlan.js";
import type { WorldBossLeague } from "@gear-solver/core";
import { runTeamBuild, type MemberSolver } from "./buildTeam.js";
import { retainBuild, type Team, type TeamMember } from "./teams.js";

type Bonuses = NonNullable<WorldBossLeague["supporters"]>;
export interface Candidate { uid: string; cls: string | null; element: string | null; cp: number; /** The hero's own rarity, not their transcendence. */ star: number }

/** Heroes under 3★ solved per kind of position. */
export const PER_KIND = 12;

const counted = (c: Candidate, bonus: Bonuses[number]) => countedCp(c.cp, bonus, bonusMet(bonus, c));

/** The heroes to solve, the most promising first: the `per` best of each kind
 *  of position, whatever their rarity, then every other 3★. */
export function shortlist(candidates: readonly Candidate[], bonuses: Bonuses, per = PER_KIND): Candidate[] {
  const out = new Set<Candidate>();
  const kinds = new Map(bonuses.map((b) => [JSON.stringify(b), b]));
  for (const b of kinds.values()) for (const c of [...candidates].sort((x, y) => counted(y, b) - counted(x, b)).slice(0, per)) out.add(c);
  for (const c of [...candidates].sort((x, y) => y.cp - x.cp)) if (c.star >= 3) out.add(c);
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

/** Fours built at most. */
export const MAX_TRIES = 60;
/** Heroes the fours are drawn from: the best of each kind of position. */
const PER_KIND_TRIED = 8;

/** The heroes the fours are drawn from. */
export const drawnFrom = (solved: readonly Candidate[], bonuses: Bonuses): Candidate[] =>
  [...new Set(bonuses.flatMap((b) => [...solved].sort((x, y) => counted(y, b) - counted(x, b)).slice(0, PER_KIND_TRIED)))];

/** The fours to try, by the sum they would make if they shared nothing. */
export function foursToTry(solved: readonly Candidate[], bonuses: Bonuses): Array<{ picks: Placed[]; sum: number }> {
  const pool = drawnFrom(solved, bonuses);
  const out: Array<{ picks: Placed[]; sum: number }> = [];
  const walk = (from: number, four: Candidate[]) => {
    if (four.length === Math.min(bonuses.length, pool.length)) {
      const picks = placeBest(four, bonuses);
      if (picks.length > 0) out.push({ picks: buildOrder(picks), sum: picks.reduce((n, p) => n + p.counted, 0) });
      return;
    }
    for (let i = from; i < pool.length; i++) walk(i + 1, [...four, pool[i]!]);
  };
  walk(0, []);
  return out.sort((a, b) => b.sum - a.sum);
}

export interface FourIo<M> {
  /** `pick` built on what the ones `before` leave; null without a build. */
  build: (before: readonly M[], pick: Placed) => Promise<{ member: M; cp: number } | null>;
  shouldStop: () => boolean;
  onTry?: (step: "fours" | "orders", n: number, max: number) => void;
}

export interface Four<M> { members: M[]; sum: number; picks: Placed[] }

/** The best four once they share the pieces; null when stopped, or when nobody
 *  has a build. The Combat Power of `solved` caps what a four can make: it has
 *  to come from the same search as `build`'s, or a winner is dropped untried. */
export async function bestFour<M>(solved: readonly Candidate[], bonuses: Bonuses, io: FourIo<M>, max = MAX_TRIES): Promise<Four<M> | null> {
  const by = new Map(solved.map((c) => [c.uid, c]));
  // The same heroes in the same order leave the same pieces.
  const known = new Map<string, { member: M; cp: number } | null>();
  let best: Four<M> | null = null;
  /** One four in one order, given up as soon as it can't win. False: stopped. */
  const attempt = async (picks: Placed[]): Promise<boolean> => {
    const members: M[] = [];
    let sum = 0, left = picks.reduce((n, p) => n + p.counted, 0), key = "";
    for (const p of picks) {
      if (best && sum + left <= best.sum) return true;
      key += `${p.uid}@${p.slot} `;
      if (!known.has(key)) known.set(key, await io.build(members, p));
      if (io.shouldStop()) return false;
      const made = known.get(key);
      left -= p.counted;
      if (!made) continue;
      members.push(made.member);
      sum += counted({ ...by.get(p.uid)!, cp: made.cp }, bonuses[p.slot]!);
    }
    if (members.length > 0 && (!best || sum > best.sum)) best = { members, sum, picks };
    return true;
  };
  const fours = foursToTry(solved, bonuses).slice(0, max);
  for (const [i, four] of fours.entries()) {
    if (best && four.sum <= (best as Four<M>).sum) break;
    io.onTry?.("fours", i + 1, fours.length);
    if (!(await attempt(four.picks))) return null;
  }
  // The one built first has the first choice: the winners in every other order.
  const orders = best ? ordersOf((best as Four<M>).picks).slice(1) : [];
  for (const [i, picks] of orders.entries()) {
    io.onTry?.("orders", i + 1, orders.length);
    if (!(await attempt(picks))) return null;
  }
  return best;
}

/** `heroUid` at `slot`, on what the two teams and those `before` leave. */
export type SupporterBuild = (before: readonly TeamMember[], pick: { uid: string; slot: number }, oneSearch: boolean) => Promise<{ member: TeamMember; cp: number } | null>;

/** `team`: the plan's supporters, whose members are replaced. */
export function supporterBuild({ team, memberOf, solve, ...pass }: {
  team: Team;
  memberOf: (heroUid: string, slot: number) => TeamMember;
  solve: MemberSolver;
} & Pick<Parameters<typeof runTeamBuild>[0], "excludedPieces" | "pieces" | "loose" | "outsideOf" | "shouldStop" | "onMemberStart">): SupporterBuild {
  return async (before, pick, oneSearch) => {
    let built: Team = { ...team, members: [...before, memberOf(pick.uid, pick.slot)] };
    await runTeamBuild({
      ...pass, team: built, keep: new Set(before.map((m) => m.heroUid)), now: Date.now,
      solve: (r) => solve({ ...r, oneSearch }),
      onMemberDone: (d) => { if (d.build) built = retainBuild(built, d.heroUid, d.build); },
    });
    const member = built.members.at(-1)!;
    return member.build?.cp ? { member, cp: member.build.cp } : null;
  };
}

export type SuggestStep = "heroes" | "again" | "fours" | "orders";

/** The whole search, over `list` (`shortlist`): the four found (null for none),
 *  and how many of `list` had no build. Null when stopped. */
export async function suggestFour(list: readonly Candidate[], bonuses: Bonuses, io: {
  build: SupporterBuild;
  shouldStop: () => boolean;
  /** Before the `n`th of `max` tries of a step. */
  onTry?: (step: SuggestStep, n: number, max: number) => void;
}): Promise<{ best: Four<TeamMember> | null; without: number } | null> {
  /** Each one alone; null when stopped. */
  const alone = async (heroes: readonly Candidate[], step: SuggestStep, oneSearch: boolean): Promise<Candidate[] | null> => {
    const out: Candidate[] = [];
    for (const [i, c] of heroes.entries()) {
      io.onTry?.(step, i + 1, heroes.length);
      const made = await io.build([], { uid: c.uid, slot: 0 }, oneSearch);
      if (io.shouldStop()) return null;
      if (made) out.push({ ...c, cp: made.cp });
    }
    return out;
  };
  const ranked = await alone(list, "heroes", true);
  const solved = ranked && await alone(drawnFrom(ranked, bonuses), "again", false);
  if (!solved) return null;
  const best = await bestFour<TeamMember>(solved, bonuses, { ...io, build: (before, p) => io.build(before, p, false) });
  return io.shouldStop() ? null : { best, without: list.length - ranked.length };
}

/** Every order of `picks`, theirs first. */
const ordersOf = (picks: Placed[]): Placed[][] =>
  picks.length < 2 ? [picks] : picks.flatMap((p, i) => ordersOf([...picks.slice(0, i), ...picks.slice(i + 1)]).map((rest) => [p, ...rest]));
