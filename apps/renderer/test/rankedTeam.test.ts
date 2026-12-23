// « Ranked team » (sevih, 23/12): the plan set up after a ranked player's team,
// their speeds at least and their turn order, given up one thing at a time.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameData, GearPiece, Inventory, RankedTeam, WorldBossSeason } from "@gear-solver/core";
import { filterDefaults, type SolverFilters } from "../src/lib/solver/builderFilters.js";
import type { SolveBuild } from "../src/lib/solver/types.js";
import type { MemberSolveOutcome } from "../src/lib/teams/buildTeam.js";
import { loosenedNote, placeRanked, rankedFilters, rankedHeroes, rankedPriority, solveRanked, speedRange, type RankedPick } from "../src/lib/teams/rankedTeam.js";
import { addToPlan, planOf, positionsOf } from "../src/lib/teams/worldBossPlan.js";
import { parseTeams, serializeTeams } from "../src/lib/storage/teams.js";
import { WorldBossPlan, type WorldBossPlanProps } from "../src/screens/teams/WorldBossPlan.js";
import type { Loosened, Team, TeamBuild } from "../src/lib/teams/teams.js";

const blank = () => filterDefaults("classic", false);
const piece = (slot: string, subs: string[], extra: object = {}) => ({ uid: slot, slot, itemId: 1, equippedBy: "R1", subs: subs.map((stat) => ({ stat })), main: [], ...extra }) as unknown as GearPiece;
const GEAR = [
  piece("weapon", ["spd", "critRate"], { itemId: 700, main: [{ stat: "atk" }, { stat: "atkPct" }, { stat: "dmgUp" }] }),
  piece("accessory", ["spd", "critRate"], { itemId: 1700, main: [{ stat: "pen" }, { stat: "dmgUp" }] }),
  ...["helmet", "armor", "gloves"].map((s) => piece(s, ["spd", "critRate", "critDmg"], { armorSetId: "11" })),
  piece("boots", ["spd", "hpPct"], { armorSetId: "11" }),
  piece("ooparts", ["eff"], { itemId: 3000 }),
];
const GAME = { equipment: { 700: { setId: "W" }, 1700: { setId: "A" } }, sets: undefined } as unknown as Pick<GameData, "equipment" | "sets">;
const setUp = (stats = { spd: 238.6, critRate: 119, eff: 200 }) => rankedFilters(blank(), { gear: GEAR }, stats, null, GAME, () => ["T1", "T2"]);

describe("the filters read off the player's build", () => {
  it("sets, main stats and effects as they are; speed and crit chance as minimums", () => {
    const f = setUp();
    expect([f.mainPicks.weapon, f.mainPicks.accessory]).toEqual([{ atkPct: true }, { pen: true }]);
    expect([f.weaponEffectPicks, f.accessoryEffectPicks, f.talismanEffectPicks]).toEqual([{ W: "required" }, { A: "required" }, { T1: "required", T2: "required" }]);
    expect(f.setPlans).toEqual([[{ setId: "11", count: 4 }]]);
    // The build doesn't roll effectiveness: no minimum there.
    expect(f.statFilters).toEqual({ spd: { min: 238 }, critRate: { min: 100 } });
  });
  it("weights: the reco's tell the stats apart, the player's fill in", () => {
    expect(rankedPriority(GEAR, null)).toEqual({ spd: 3, critRate: 3, critDmg: 1 });
    expect(rankedPriority(GEAR, { atk: 3, spd: 1 })).toEqual({ atk: 3, spd: 1, critRate: 1, critDmg: 1 });
  });
});

const pick = (heroUid: string | null, part: "team1" | "team2", slot: number, spd: number, charId = 1): RankedPick => ({ part, slot, charId, heroUid, filters: blank(), model: { spd, critRate: 50, eff: 0, stars: 9 } });
let n = 0;
const io = { newId: () => `t${n++}`, now: 1 };
const place = () => {
  let teams: Team[] = addToPlan([], "V", "team1", "old", blank(), io);
  for (const [i, u] of ["s1", "b", "s3"].entries()) teams = addToPlan(teams, "V", "supporters", u, blank(), io, i);
  return placeRanked(teams, "V", [pick("a", "team1", 0, 234), pick("b", "team1", 3, 285), pick(null, "team1", 1, 240, 77), pick("c", "team2", 2, 200)], io);
};

describe("the plan", () => {
  it("both teams replaced, the fastest built first; a supporter who joins leaves, the others stay", () => {
    const plan = planOf(place(), "V");
    expect(plan.team1?.members.map((m) => [m.heroUid, m.slot, m.ranked?.spd])).toEqual([["b", 3, 285], ["a", 0, 234]]);
    expect(plan.team1?.missing).toEqual([{ slot: 1, charId: 77 }]);
    expect([positionsOf(plan.team2).map((m) => m?.heroUid ?? null), plan.supporters?.members.map((m) => m.heroUid)]).toEqual([[null, null, "c", null], ["s1", "s3"]]);
  });
  it("kept in the browser with its goals; a malformed mark reads as none", () => {
    const teams = place();
    const t = planOf(teams, "V").team1!;
    t.members[0]!.build = { pieceUids: [], mode: "score", cp: 1, at: 1, ranked: { spd: 280, critRate: 40, eff: 0, loosened: ["sets", "spd"] } };
    expect(planOf(parseTeams(serializeTeams(teams)), "V").team1).toEqual(t);
    const broken = JSON.parse(serializeTeams(teams)) as Array<{ missing?: unknown; members: Array<{ ranked?: unknown }> }>;
    for (const x of broken) { x.missing = "?"; for (const m of x.members) m.ranked = { spd: "fast" }; }
    expect(parseTeams(JSON.stringify(broken)).flatMap((x) => [x.missing, ...x.members.map((m) => m.ranked)]).every((x) => x === undefined)).toBe(true);
  });
  it("the player's heroes in the parts the league plays, matched to the user's own", () => {
    const char = (uid: string, charId: number) => ({ uid, charId });
    const ranked = { heroes: ["R1", null, null, null, "R2", ...Array(3).fill(null), "R3"], inventory: { characters: [char("R1", 10), char("R2", 20), char("R3", 30)], gear: GEAR } } as unknown as RankedTeam;
    const roster = [char("mine", 10)] as unknown as Parameters<typeof rankedHeroes>[1];
    expect(rankedHeroes(ranked, roster, ["team1", "team2", "supporters"]).map((h) => [h.part, h.slot, h.heroUid, h.gear.length])).toEqual([["team1", 0, "mine", 7], ["team2", 0, null, 0]]);
    expect(rankedHeroes(ranked, roster, ["team1"])).toHaveLength(1);
  });
});

describe("the turn order", () => {
  const member = (heroUid: string, spd: number, got?: number) => ({ heroUid, filters: blank(), build: got == null ? null : { ranked: { spd: got } } as unknown as TeamBuild, ranked: { spd, critRate: 0, eff: 0, stars: 9 } });
  it("under the faster heroes, their goal while they have no build; above the slower ones built", () => {
    const team = { members: [member("eva", 285, 280), member("luna", 248), member("dahlia", 238), member("lambda", 234, 241)] };
    expect(speedRange(team, "dahlia")).toEqual({ above: 242, under: 247 });
    expect(speedRange(team, "eva")).toEqual({ above: 242, under: Infinity });
    expect(speedRange({ members: [{ heroUid: "x", filters: blank(), build: null }] }, "x")).toEqual({ above: -Infinity, under: Infinity });
  });
});

const FREE = { above: -Infinity, under: Infinity };
/** A solver that finds a build when `ok` accepts the filters, at `spd`. */
const solver = (ok: (f: SolverFilters) => boolean, spd: (f: SolverFilters) => number = (f) => f.statFilters.spd?.min ?? 150) => {
  const asked: SolverFilters[] = [];
  return { asked, solve: async (f: SolverFilters): Promise<MemberSolveOutcome> => { asked.push(f); return ok(f) ? { build: { finalStats: { spd: spd(f) } } as unknown as SolveBuild, reason: null } : { build: null, reason: "No build passes the filters" }; } };
};

describe("what the gear can't match", () => {
  const run = async (s: ReturnType<typeof solver>, range = FREE) => { const r = await solveRanked(setUp(), range, s.solve); return { spd: r.outcome.build?.finalStats.spd, loosened: r.loosened }; };
  it("nothing given up when it all holds: one solve", async () => {
    const s = solver(() => true);
    expect(await run(s)).toEqual({ spd: 238, loosened: [] });
    expect(s.asked).toHaveLength(1);
  });
  it("only what is in the way: crit chance alone, the effects and sets asked again", async () => {
    expect((await run(solver((f) => !f.statFilters.critRate))).loosened).toEqual(["critRate"]);
    expect((await run(solver((f) => f.setPlans[0]!.length === 0 && !f.talismanEffectPicks.T1))).loosened).toEqual(["talisman", "sets"]);
  });
  it("a slot without a piece names its own effect", async () => {
    const solve = async (f: SolverFilters): Promise<MemberSolveOutcome> => (f.accessoryEffectPicks.A ? { build: null, reason: "", emptySlots: ["accessory"] } : { build: { finalStats: { spd: 240 } } as unknown as SolveBuild, reason: null });
    expect((await solveRanked(setUp(), FREE, solve)).loosened).toEqual(["accessory"]);
  });
  it("speed last, and as high as the gear goes", async () => {
    const s = solver((f) => (f.statFilters.spd?.min ?? 0) <= 229);
    const r = await run(s);
    expect(r.loosened).toEqual(["spd"]);
    expect(r.spd).toBeGreaterThanOrEqual(225);
  });
  it("a hero before them ended slower than their goal: kept behind, as fast as can be", async () => {
    const s = solver(() => true);
    expect(await run(s, { above: -Infinity, under: 230 })).toEqual({ spd: 230, loosened: ["spd"] });
    expect(s.asked.every((f) => f.statFilters.spd?.max === 230)).toBe(true);
  });
  it("cancelled in the middle: stops at once", async () => {
    let calls = 0;
    const r = await solveRanked(setUp(), FREE, async () => (++calls === 3 ? { build: null, reason: null, cancelled: true } : { build: null, reason: "" }));
    expect([r.outcome.cancelled, calls]).toEqual([true, 3]);
  });
  it("nothing works: ends, without a build", async () => {
    const s = solver(() => false);
    expect((await run(s, { above: 200, under: 300 })).spd).toBeUndefined();
    expect(s.asked.length).toBeLessThan(10);
  });
  it("said in one line", () => {
    const of = (loosened: Loosened[]) => loosenedNote({ ranked: { spd: 1, critRate: 1, eff: 1, loosened } });
    expect([of(["sets", "spd"]), of([]), loosenedNote(null)]).toEqual(["Your gear can't match: sets, speed", null, null]);
  });
});

describe("on screen", () => {
  const render = (at: string, teams: Team[] = []) => {
    const season: WorldBossSeason = { season: 27, boss: "V", start: "2026-12-22T00:00:00Z", end: "2026-12-29T00:00:00Z", leagues: [{ id: "9", level: 9, dungeon: "1", name: "Extreme League", teams: 2, starRate: 15, minDamage: 0, supporters: [{}, {}, {}, {}] }] };
    const uids = ["a", "b", "c", "s1", "s3"];
    const props = {
      season, mode: { bosses: [{ id: "V", name: "Venion", image: null }] }, deck: null, ranked: { team: { heroes: [], inventory: { characters: [], gear: [] } } as unknown as RankedTeam, at: Date.parse(at) }, teams, onTeamsChange: () => {},
      inventory: { characters: [], gear: [] } as unknown as Inventory, game: { characters: {} } as unknown as GameData, userGeasLevels: null, userCodexLevel: null,
      heroes: new Map(uids.map((u) => [u, { name: `Hero ${u}`, displayCharId: 1, cls: null, element: null }])), roster: [], pieceByUid: new Map(), blankFilters: blank, now: Date.parse("2026-12-23T12:00:00Z"),
      teamBuild: null, reasons: {}, blockedOf: () => null, onOptimize: () => {},
    } as unknown as WorldBossPlanProps;
    return renderToStaticMarkup(createElement(WorldBossPlan, props));
  };
  it("the button only with a player opened during this season", () => {
    expect(render("2026-12-22T18:33:00Z")).toContain("Ranked team");
    expect(render("2026-12-20T18:33:00Z")).not.toContain("Ranked team");
  });
  it("a hero not owned shows on their place; what was given up marks the portrait", () => {
    const teams = place();
    planOf(teams, "V").team1!.members[0]!.build = { pieceUids: [], mode: "score", cp: 1, at: 1, ranked: { spd: 280, critRate: 40, eff: 0, loosened: ["sets"] } };
    const html = render("2026-12-22T18:33:00Z", teams);
    expect(html).toContain("not owned");
    expect(html).toContain("Your gear can&#x27;t match: sets");
  });
});
