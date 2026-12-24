// A gem serves once over a team, like a piece (R-373): the ones a build takes
// from a hero outside the team are out for the others too.
import { describe, expect, it } from "vitest";
import type { Inventory } from "@gear-solver/core";
import type { SolveBuild } from "../src/lib/solver/types.js";
import { buildGemPool } from "../src/lib/solver/gems.js";
import { buildStaleness, gemsFromElsewhere, gemsUsed, reservedGemIds, looseGemsIn, reservedGemPieces, retainBuild, teamWorklistPlan, updateTeam, type Team, type TeamBuild, type TeamPieces } from "../src/lib/teams/teams.js";
import { runTeamBuild } from "../src/lib/teams/buildTeam.js";
import { planOf, planOrder, planOutside } from "../src/lib/teams/worldBossPlan.js";

// Gem 7 has two copies: on tA and on tX, worn by a hero outside the team.
const GEAR = [["tA", [7, 1]], ["tB", [2, 0]], ["tX", [7, 3]]].map(([uid, gemSlots]) => ({ uid, slot: "ooparts", main: [], gemSlots, ...(uid === "tX" ? { equippedBy: "out" } : {}) }));
const pieces = new Map(GEAR.map((g) => [g.uid, g])) as unknown as TeamPieces;
const build = (uid: string, ...talisman: number[]) => ({ pieceUids: [uid], gemAllocation: { talisman, ee: [] }, mode: "cp" }) as unknown as TeamBuild;
const team = (o: Partial<Team>, ...members: Array<[string, TeamBuild | null]>) => ({ id: "t", name: "T", createdAt: 0, members: members.map(([heroUid, b]) => ({ heroUid, build: b, filters: {} })), ...o }) as unknown as Team;
const poolOf = (t: Team, uid: string) => buildGemPool({ gear: GEAR } as unknown as Inventory, {
  heroUid: uid, equippedScope: "all", heroPriority: {}, excludedHeroes: new Set(), reservedPieceUids: reservedGemPieces(t, uid), reservedIds: reservedGemIds(t, uid, pieces),
});

describe("a gem serves once", () => {
  it("only what isn't on the build's own pieces comes from elsewhere, copy by copy", () => {
    expect(gemsFromElsewhere(build("tA", 7, 7, 0), pieces)).toEqual([7]);
    expect(gemsFromElsewhere(build("tA", 1, 7), pieces)).toEqual([]);
    expect(gemsFromElsewhere({ ...build("tA"), gemAllocation: undefined } as TeamBuild, pieces)).toEqual([]);
  });
  it("a gem another member takes from an outside hero leaves the pool, the rest of that piece stays", () => {
    const t = team({}, ["a", build("tA", 7, 7)], ["b", null]);
    expect([...poolOf(t, "b")].sort()).toEqual([[2, 1], [3, 1]]);
    expect(poolOf(t, "a").get(7)).toBe(2);
  });
  it("a build whose gem an earlier member now uses is stale, naming them; not the other way round", () => {
    const t = team({}, ["a", build("tA", 7, 7)], ["b", build("tB", 7)]);
    expect(buildStaleness(t, "b", pieces)).toMatchObject({ stale: true, taken: [], gemsTaken: [{ gem: 7, byHeroUid: "a" }] });
    expect(buildStaleness(t, "a", pieces)?.stale).toBe(false);
    expect(buildStaleness(team({}, ["a", build("tA", 7, 1)], ["b", build("tB", 7)]), "b", pieces)?.stale).toBe(false);
  });
});

describe("a gem free in the inventory", () => {
  const t = team({}, ["a", build("tA", 7, 7)], ["b", build("tB", 7)], ["c", build("tB", 7)]);
  const stale = (uid: string, loose?: Record<string, number> | null) => buildStaleness(t, uid, pieces, undefined, loose)?.gemsTaken ?? [];
  it("serves the build short of it, once: the next one needs another copy", () => {
    expect(stale("b", { 7: 1 })).toEqual([]);
    expect(stale("c", { 7: 1 })).toEqual([{ gem: 7, byHeroUid: "b" }]);
    expect(stale("c", { 7: 2 })).toEqual([]);
  });
  it("another gem is no help; stock not read: as before", () => {
    for (const loose of [{ 3: 5 }, {}, null, undefined] as Array<Record<string, number> | null | undefined>) expect(stale("b", loose)).toEqual([{ gem: 7, byHeroUid: "a" }]);
  });
  it("a stock read again counts, on the same pieces", () => {
    expect([stale("b", { 7: 1 }).length, stale("b", { 7: 0 }).length, stale("b", { 7: 1 }).length]).toEqual([0, 1, 0]);
  });
  it("« + Worklist » follows", () => {
    expect(teamWorklistPlan(t, pieces).ready.map((m) => m.heroUid)).toEqual(["a"]);
    expect(teamWorklistPlan(t, pieces, undefined, { 7: 2 }).stale).not.toContain("b");
  });
});

describe("a free gem covers what the others take, before a socketed one (R-433)", () => {
  const t = team({}, ["a", build("tA", 7, 7)], ["b", null]);
  const pool = (loose?: Record<string, number> | null) => buildGemPool({ gear: GEAR } as unknown as Inventory, {
    heroUid: "b", equippedScope: "all", heroPriority: {}, excludedHeroes: new Set(), reservedPieceUids: reservedGemPieces(t, "b"), reservedIds: reservedGemIds(t, "b", pieces, undefined, loose),
  });
  it("the socketed copy stays in the others' pool; the free one never joins it", () => {
    expect([pool({ 7: 1 }).get(7), pool({ 7: 9 }).get(7)]).toEqual([1, 1]);
  });
  it("another gem, none, or stock not read: as before", () => {
    for (const loose of [{ 3: 5 }, {}, null, undefined] as Array<Record<string, number> | null | undefined>) expect([...pool(loose)].sort()).toEqual([[2, 1], [3, 1]]);
  });
  it("copy by copy, over the plan and the team together", () => {
    const outside = { claims: new Map(), gems: new Set<string>(), gemIds: [7, 3], gemsBefore: [] };
    expect([0, 1, 2].map((n) => reservedGemIds(t, "b", pieces, outside, { 7: n }))).toEqual([[7, 3, 7], [3, 7], [3]]);
  });
  it("only the gems of the stock count", () => {
    expect(looseGemsIn({ 7: 2, 900: 5 }, { 7: {} })).toEqual({ 7: 2 });
    expect([looseGemsIn(undefined, {}), looseGemsIn({ 7: 1 }, undefined)]).toEqual([null, null]);
  });

  /** A repeatable draw. */
  const dice = (seed: number) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const count = (ids: number[], id: number) => ids.filter((x) => x === id).length;
  it("200 accounts: a plan just built has no stale build, no gem is promised twice", async () => {
    let helped = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const roll = dice(seed), pick = (n: number) => Math.floor(roll() * n);
      const heroes = ["a", "b", "c", "d", "s1", "s2"];
      const gear = Array.from({ length: 10 }, (_, i) => ({ uid: `p${i}`, slot: "ooparts", main: [], gemSlots: [pick(4), pick(4), pick(4)], ...(i < 6 && roll() < 0.5 ? { equippedBy: heroes[i] } : {}) }));
      const have = new Map(gear.map((g) => [g.uid, g])) as unknown as TeamPieces;
      const loose = { 1: pick(3), 2: pick(3), 3: pick(3) } as Record<string, number>;
      const place = { mode: "world-boss", boss: "V" };
      let teams = [team({ id: "1", plan: "team1", place }, ["a", null], ["b", null]), team({ id: "2", plan: "team2", place }, ["c", null], ["d", null]), team({ id: "s", plan: "supporters", place }, ["s1", null], ["s2", null])];
      // All, then one part alone (« Suggest supporters » builds that way too), then all again.
      for (const parts of [["team1", "team2", "supporters"], ["supporters"], ["team1"], ["team1", "team2", "supporters"]] as const) {
        for (const { part, member } of planOrder(planOf(teams, "V")).filter((s) => (parts as readonly string[]).includes(s.part))) {
          const now = planOf(teams, "V")[part]!;
          await runTeamBuild({
            team: now, keep: new Set(now.members.map((m) => m.heroUid).filter((u) => u !== member.heroUid)), excludedPieces: new Set(), pieces: have, loose, shouldStop: () => false, now: () => 1,
            outsideOf: (x, uid) => planOutside(teams, x, uid, have, new Set(parts)),
            solve: async (r) => {
              const poolFor = (reservedIds: readonly number[]) => [...buildGemPool({ gear } as unknown as Inventory, { heroUid: r.heroUid, equippedScope: "all", heroPriority: {}, excludedHeroes: new Set(), reservedPieceUids: r.gemReserved, reservedIds })].flatMap(([id, n]) => Array<number>(n).fill(id));
              const pool = poolFor(r.gemReservedIds ?? []);
              if (pool.length > poolFor(reservedGemIds(now, r.heroUid, have, planOutside(teams, now, r.heroUid, have, new Set(parts)))).length) helped++;
              const free = gear.filter((g) => !r.exclusion.has(g.uid));
              // Wants the gems as they come: the worst case for a promise.
              return { build: { pieceUids: [free[pick(free.length)]!.uid], gemAllocation: { talisman: pool.sort(() => roll() - 0.5).slice(0, 3), ee: [] } } as unknown as SolveBuild, reason: null };
            },
            onMemberDone: (d) => { teams = updateTeam(teams, now.id, (x) => retainBuild(x, d.heroUid, d.build!)); },
          });
        }
        const states = teams.flatMap((x) => x.members.map((m) => buildStaleness(x, m.heroUid, have, planOutside(teams, x, m.heroUid, have), loose)));
        const used = teams.flatMap((x) => x.members.flatMap((m) => (m.build ? gemsUsed(m.build, have) : [])));
        const over = [1, 2, 3].some((id) => count(used, id) > count(gear.flatMap((g) => g.gemSlots), id) + loose[id]!);
        // A part built alone may take a piece of a build placed after, stale from then on.
        const lost = parts.length === 1 && states.some((s) => s?.taken.length);
        expect([seed, parts.join(), lost ? over && !states.some((s) => s?.gemsTaken) : over || states.some((s) => s?.stale)]).toEqual([seed, parts.join(), false]);
      }
    }
    expect(helped).toBeGreaterThan(100);
  });
});

describe("over a World Boss plan", () => {
  const place = { mode: "world-boss", boss: "V" };
  const one = team({ id: "1", plan: "team1", place }, ["a", null]);
  const sup = team({ id: "s", plan: "supporters", place }, ["s1", build("tA", 7, 7)]);
  it("one team built alone leaves the later parts their gems; « Build all » frees what it builds again", () => {
    const alone = planOutside([one, sup], one, "a", pieces)!;
    expect([[...alone.gems], alone.gemIds, alone.claims.size]).toEqual([["tA"], [7], 0]);
    const all = planOutside([one, sup], one, "a", pieces, new Set(["team1", "supporters"]))!;
    expect([all.gems.size, all.gemIds]).toEqual([0, []]);
  });
  it("a supporter's build is stale once a fighter uses its gems", () => {
    const fighter = team({ id: "1", plan: "team1", place }, ["a", build("tB", 7)]);
    expect(buildStaleness(sup, "s1", pieces, planOutside([fighter, sup], sup, "s1", pieces))?.gemsTaken).toEqual([{ gem: 7, byHeroUid: "a" }]);
  });
  it("a free gem serves one build over the two teams and the supporters", () => {
    const parts = [team({ id: "1", plan: "team1", place }, ["a", build("tB", 7)]), team({ id: "2", plan: "team2", place }, ["b", build("tX", 7)]), sup];
    const short = (t: Team, uid: string, n: number) => buildStaleness(t, uid, pieces, planOutside(parts, t, uid, pieces), { 7: n })!.gemsTaken?.map((g) => g.byHeroUid) ?? [];
    // Two copies on pieces, four used.
    expect([0, 1, 2].map((n) => short(sup, "s1", n))).toEqual([["b"], ["b"], []]);
    expect(short(parts[1]!, "b", 0)).toEqual([]);
  });
  it("a build solved without gems keeps its pieces and holds none of their gems, its own team included", () => {
    const bare = { ...build("tA", 0, 0), noGems: true } as TeamBuild;
    const fighter = team({ id: "1", plan: "team1", place }, ["a", bare], ["b", null]);
    const outside = planOutside([fighter, sup], sup, "s1", pieces)!;
    expect([[...outside.claims.keys()], outside.gems.size, outside.gemIds, outside.gemsBefore]).toEqual([["tA"], 0, [], [{ heroUid: "a", ids: [] }, { heroUid: "b", ids: [] }]]);
    expect(poolOf(fighter, "b").get(7)).toBe(2);
    expect(gemsUsed({ ...bare, gemAllocation: undefined }, pieces)).toEqual([]);
  });
});
