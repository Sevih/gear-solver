// A gem serves once over a team, like a piece (R-373): the ones a build takes
// from a hero outside the team are out for the others too.
import { describe, expect, it } from "vitest";
import type { Inventory } from "@gear-solver/core";
import { buildGemPool } from "../src/lib/solver/gems.js";
import { buildStaleness, gemsFromElsewhere, gemsUsed, reservedGemIds, reservedGemPieces, teamWorklistPlan, type Team, type TeamBuild, type TeamPieces } from "../src/lib/teams/teams.js";
import { planOutside } from "../src/lib/teams/worldBossPlan.js";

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
