// Teams › World Boss, the plan (sevih, 23/12): two teams and four supporters,
// each hero and each piece once, K's damage as the game shows it (1,033,154).
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameData, GearPiece, Inventory, WorldBossLeague, WorldBossSeason } from "@gear-solver/core";
import { WorldBossPlan, type WorldBossPlanProps } from "../src/screens/teams/WorldBossPlan.js";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import { wornGear } from "../src/lib/teams/gameTeams.js";
import { memberExclusion, buildStaleness, retainBuild, type Team, type TeamBuild } from "../src/lib/teams/teams.js";
import {
  addToPlan, bonusMet, clearPlan, countedCp, importDeck, kDamage, leagueOf, moveToPosition, partsOf, planOf, planOutside, positionsOf, seasonAt, starsOwned, updatePart,
} from "../src/lib/teams/worldBossPlan.js";

const healer = { class: "CCT_PRIEST", rate: 800 };
const EXTREME: WorldBossLeague = { id: "99", level: 99, dungeon: "1", name: "Extreme League", teams: 2, starRate: 15, minDamage: 1000, supporters: [{}, healer, healer, healer] };
const NORMAL: WorldBossLeague = { id: "1", level: 1, dungeon: "2", name: "Normal League", teams: 1, starRate: 0, minDamage: 25000 };
const season = (n: number, boss: string, start: string, end: string): WorldBossSeason => ({ season: n, boss, start, end, leagues: [NORMAL, EXTREME] });
const TABLE = { worldBossSeasons: [season(27, "V", "2026-12-15T00:00:00Z", "2026-12-29T00:00:00Z"), season(26, "D", "2026-12-01T00:00:00Z", "2026-12-14T00:00:00Z"), season(28, "D", "2027-01-05T00:00:00Z", "2027-01-19T00:00:00Z")] };
const NOW = Date.parse("2026-12-23T12:00:00Z");
let n = 0;
const io = { newId: () => `t${n++}`, now: 1 };
const filters = () => filterDefaults(...([0, false] as unknown as Parameters<typeof filterDefaults>));
const DECK = { season: 27, league: "99", heroes: ["a", "b", null, "c", "d", null, null, null, "s1", "s2", null, "s4"] };
const imported = () => importDeck([], "V", DECK, { roster: new Set(["a", "b", "c", "d", "s1", "s2", "s4"]), worn: new Map(), filters, ...io });
const build = (...pieceUids: string[]) => ({ pieceUids, gemsByPiece: {}, mode: "cp", cp: 1 }) as unknown as TeamBuild;
const retain = (teams: Team[], part: "team1" | "team2" | "supporters", uid: string, b: TeamBuild) => updatePart(teams, "V", part, io, (t) => retainBuild(t, uid, b));
const pieces = new Map(["p1", "p2", "p3", "p4"].map((uid) => [uid, { uid, ...(uid === "p4" ? { equippedBy: "c" } : {}) }])) as unknown as Parameters<typeof planOutside>[3];

describe("K's damage", () => {
  const cps = [155913, 84941, 110627, 145250];
  it("the game's own figure on 23/12", () => {
    const counted = cps.map((cp, i) => countedCp(cp, EXTREME.supporters![i], i === 1));
    expect(counted).toEqual([155913, 152893, 110627, 145250]);
    expect(kDamage(EXTREME, counted, 552)).toBe(1033154);
  });
  it("the product is rounded in single precision before it is cut down (R-372)", () => {
    // 100,000 × 1.8: 179,999 in double precision.
    expect(countedCp(100000, healer, true)).toBe(180000);
  });
  it("never under the league's minimum, fixed without supporters", () => {
    expect(kDamage(EXTREME, [], 0)).toBe(1000);
    expect(kDamage(NORMAL, cps, 552)).toBe(25000);
  });
  it("a position's bonus by class or element", () => {
    const hero = { cls: "CCT_PRIEST", element: "CET_FIRE" };
    expect([bonusMet(undefined, hero), bonusMet({}, hero), bonusMet(healer, hero), bonusMet({ element: "CET_WATER", rate: 800 }, hero), bonusMet(healer, null)]).toEqual([null, null, true, false, false]);
  });
  it("stars of the base 3★ heroes owned, the others left out", () => {
    const characters = { 1: { star: 3, ingredients: { transcendByStar: { 9: { showUIStar: 6 } } } }, 2: { star: 2 } } as unknown as Parameters<typeof starsOwned>[1];
    expect(starsOwned([{ uid: "x", charId: 1, stars: 9 }, { uid: "y", charId: 2, stars: 9 }] as unknown as Parameters<typeof starsOwned>[0], characters)).toEqual({ stars: 6, max: 6 });
  });
});

describe("the season and its league", () => {
  it("the one being fought, else the next, else the last", () => {
    const at = (boss: string | null, d: string) => seasonAt(TABLE, boss, Date.parse(d))?.season;
    expect([at(null, "2026-12-23"), at("D", "2026-12-23"), at(null, "2026-12-30"), at(null, "2027-06-01"), at("nope", "2026-12-23")]).toEqual([27, 28, 28, 28, undefined]);
    expect(seasonAt(null, null, NOW)).toBeNull();
  });
  it("the player's league, the hardest for another season; its parts", () => {
    const s = TABLE.worldBossSeasons[0]!;
    expect([leagueOf(s, { ...DECK, league: "1" })?.id, leagueOf(s, { ...DECK, season: 3, league: "1" })?.id, leagueOf(s, null)?.id]).toEqual(["1", "99", "99"]);
    expect([partsOf(NORMAL), partsOf(EXTREME)]).toEqual([["team1"], ["team1", "team2", "supporters"]]);
  });
});

describe("the twelve", () => {
  it("imports the game's team, positions kept, heroes no longer owned left out", () => {
    const plan = planOf(imported(), "V");
    expect([plan.team1, plan.team2].map((t) => t?.members.map((m) => m.heroUid))).toEqual([["a", "b", "c"], ["d"]]);
    expect(plan.supporters?.members.map((m) => [m.heroUid, m.slot])).toEqual([["s1", 0], ["s2", 1], ["s4", 3]]);
    const gone = planOf(importDeck([], "V", DECK, { roster: new Set(["a"]), worn: new Map(), filters, ...io }), "V");
    expect([gone.team1?.members.length, gone.team2, gone.supporters]).toEqual([1, undefined, undefined]);
  });
  it("a second import takes what is worn as the builds, keeps a hero's filters, rule and team crit, and leaves other teams alone", () => {
    const other = { id: "o", name: "Mine", members: [], createdAt: 0, place: { mode: "world-boss", boss: "V" } } as Team;
    const mine = { ...filters(), priority: { spd: 3 } };
    let teams = [other, ...retain(imported(), "team1", "a", build("p1"))];
    teams = updatePart(teams, "V", "team1", io, (t) => ({ ...t, members: t.members.map((m) => (m.heroUid === "a" ? { ...m, teamCritRate: 12, rule: "ehp" as const, filters: mine } : m)) }));
    const gear = [{ uid: "wA", slot: "weapon", main: [], equippedBy: "a" }, { uid: "cA", slot: "chaosReactor", main: [], equippedBy: "a" }] as unknown as GearPiece[];
    const again = importDeck(teams, "V", DECK, { roster: new Set(["a", "d"]), worn: wornGear(gear), filters, ...io });
    const now = new Map(gear.map((g) => [g.uid, g]));
    for (const t of again.filter((x) => x.plan)) for (const m of t.members) expect(buildStaleness(t, m.heroUid, now, planOutside(again, t, m.heroUid, now))?.stale ?? false).toBe(false);
    const a = planOf(again, "V").team1!.members[0]!;
    expect(a.build).toMatchObject({ pieceUids: ["wA", "", "", "", "", "", "", ""], chaosUids: ["cA"], worn: true });
    expect([a.teamCritRate, a.rule, a.filters, a.slot]).toEqual([12, "ehp", mine, 0]);
    expect(planOf(again, "V").team2!.members[0]!.build).toBeNull();
    expect(again[0]).toBe(other);
    expect(clearPlan(again, "V")).toEqual([other]);
  });
  it("a hero serves once; a taken position refuses", () => {
    const teams = imported();
    expect(addToPlan(teams, "V", "team2", "a", filters(), io)).toBe(teams);
    expect(addToPlan(teams, "V", "supporters", "z", filters(), io, 0)).toBe(teams);
    expect(planOf(addToPlan(teams, "V", "supporters", "z", filters(), io, 2), "V").supporters?.members.map((m) => m.heroUid)).toEqual(["s1", "s2", "z", "s4"]);
  });
  it("in a league with one team, a hero of the other parts can be picked: they move, the rest waits", () => {
    const teams = imported();
    const picked = planOf(addToPlan(teams, "V", "team1", "s1", filters(), io, undefined, partsOf(NORMAL)), "V");
    expect(picked.team1!.members.map((m) => m.heroUid)).toEqual(["a", "b", "c", "s1"]);
    expect(picked.supporters!.members.map((m) => [m.heroUid, m.slot])).toEqual([["s2", 1], ["s4", 3]]);
    // A full team refuses, and nobody moves.
    const full = addToPlan(teams, "V", "team1", "z", filters(), io);
    expect(addToPlan(full, "V", "team1", "s1", filters(), io, undefined, partsOf(NORMAL))).toBe(full);
  });
  it("everyone stands where the game has them; a team keeps its build order when places change", () => {
    const at = (t: Team | undefined) => positionsOf(t).map((m) => m?.heroUid ?? null);
    const plan = planOf(imported(), "V");
    expect([at(plan.team1), at(plan.team2), at(undefined)]).toEqual([["a", "b", null, "c"], ["d", null, null, null], [null, null, null, null]]);
    const moved = moveToPosition(plan.team1!, "c", 0);
    expect([at(moved), moved.members.map((m) => m.heroUid)]).toEqual([["c", "b", null, "a"], ["a", "b", "c"]]);
    // A hero added without a place takes the first free one.
    expect(at(planOf(addToPlan(imported(), "V", "team1", "z", filters(), io), "V").team1)).toEqual(["a", "b", "z", "c"]);
  });
  it("a plan made before the positions were kept: the free places, in order", () => {
    const old = { members: [{ heroUid: "a" }, { heroUid: "b", slot: 0 }, { heroUid: "c", slot: 0 }] } as unknown as Team;
    expect(positionsOf(old).map((m) => m?.heroUid ?? null)).toEqual(["b", "a", "c", null]);
  });
  it("two supporters trade places", () => {
    const moved = moveToPosition(planOf(imported(), "V").supporters!, "s4", 1);
    expect(moved.members.map((m) => [m.heroUid, m.slot])).toEqual([["s1", 0], ["s4", 1], ["s2", 3]]);
  });
});

describe("a piece serves once", () => {
  it("those of the heroes before are out: their build, else what they wear", () => {
    const teams = retain(imported(), "team1", "a", build("p1"));
    const plan = planOf(teams, "V");
    const outside = planOutside(teams, plan.supporters!, "s1", pieces)!;
    expect([...outside.claims]).toEqual([["p1", "a"], ["p4", "c"]]);
    expect([...memberExclusion(plan.supporters!, "s1", new Set(), outside)]).toEqual(["p1", "p4"]);
    // Someone placed later doesn't hold a piece back.
    expect(planOutside(teams, plan.team1!, "b", pieces)!.claims.has("p4")).toBe(false);
    expect(planOutside(teams, { ...plan.team1!, plan: undefined }, "b", pieces)).toBeUndefined();
  });
  it("a build that uses a piece of another part is stale, by name", () => {
    const teams = retain(retain(imported(), "team1", "a", build("p1")), "supporters", "s2", build("p1", "p2"));
    const s = planOf(teams, "V").supporters!;
    expect(JSON.stringify(buildStaleness(s, "s2", pieces as never, planOutside(teams, s, "s2", pieces)))).toContain('"a"');
    expect(JSON.stringify(buildStaleness(s, "s2", pieces as never))).not.toContain('"a"');
  });
});

describe("the screen", () => {
  const heroes = new Map(["a", "b", "c", "d", "s1", "s2", "s4"].map((uid) => [uid, { name: `Hero ${uid}`, cls: uid === "s2" ? "CCT_PRIEST" : "CCT_MAGE", element: null, char: {} }])) as unknown as WorldBossPlanProps["heroes"];
  const render = (o: Partial<WorldBossPlanProps> = {}) => renderToStaticMarkup(createElement(WorldBossPlan, {
    season: TABLE.worldBossSeasons[0]!, mode: { id: "world-boss", bosses: [{ id: "V", name: "Venion", image: null }] } as unknown as WorldBossPlanProps["mode"],
    deck: DECK, teams: imported(), onTeamsChange: () => {}, inventory: { characters: [], gear: [], gems: [] } as unknown as Inventory, game: {} as GameData,
    userGeasLevels: null, userCodexLevel: null, heroes, roster: [], pieceByUid: new Map(), blankFilters: filters, now: NOW,
    teamBuild: null, reasons: {}, blockedOf: () => null, onBuild: () => {}, onOptimize: () => {}, ...o,
  })).replace(/&#x27;/g, "'");
  it("both teams, the four positions and their bonus, K", () => {
    const html = render();
    for (const s of ["Venion · until", "Team 1", "Team 2", "Supporters", "Hero s4", "K's damage per Break", "FI_2000001", "Build all"]) expect(html).toContain(s);
    // Three positions carry a bonus, the empty one too; one is met.
    expect(html.match(/IG_Turn_Class_Healer\.webp" alt="Healer" class="h-3/g)).toHaveLength(3);
    expect(html.match(/✓ \+80%/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Empty (place 3)"');
  });
  it("the game's team is offered on its own season only", () => {
    const off = /<button disabled=""[^>]*>Import</;
    expect(render()).not.toMatch(off);
    const other = render({ deck: { ...DECK, season: 26 } });
    expect(other).toMatch(off);
    expect(other).toContain("another season's boss");
  });
  it("« Suggest supporters » waits for a free solver, even on an empty plan (R-379)", () => {
    const off = /<button disabled=""[^>]*>Suggest supporters/;
    const blockedOf: WorldBossPlanProps["blockedOf"] = (t) => (t.members.length === 0 ? "Add a hero first" : "A solve is running in the Optimizer");
    expect(render({ teams: [], onSuggest: () => {}, blockedOf })).toMatch(off);
    expect(render({ teams: [], onSuggest: () => {}, blockedOf: (t) => (t.members.length === 0 ? "Add a hero first" : null) })).not.toMatch(off);
  });
  it("a league with one team: no Team 2, no supporters, K's damage fixed", () => {
    const html = render({ deck: { ...DECK, league: "1" } });
    expect(html).toContain("25,000");
    expect(html).not.toContain("Team 2");
  });
  it("a build in progress: who, how many, Cancel; a hero without a build says why", () => {
    const teams = imported();
    const s = planOf(teams, "V").supporters!;
    const html = render({ teams, teamBuild: { teamId: s.id, teamName: "World Boss plan", heroUid: "s1", stopping: false, done: 4, total: 7, since: 0 }, reasons: { [s.id]: { s2: "nothing left for a slot" } } });
    expect(html).toContain("Hero 5 of 7: Hero s1");
    expect(html).toContain("Cancel");
    expect(html).toContain("nothing left for a slot");
    expect(html).not.toContain(">Build all<");
  });
});
