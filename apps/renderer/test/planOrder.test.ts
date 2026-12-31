// The World Boss plan's build order (sevih, 23/12): one list for the two teams.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameData, Inventory, WorldBossLeague } from "@gear-solver/core";
import { WorldBossPlan, type WorldBossPlanProps } from "../src/screens/teams/WorldBossPlan.js";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import type { SolveBuild } from "../src/lib/solver/types.js";
import { parseTeams, serializeTeams } from "../src/lib/storage/teams.js";
import { runTeamBuild } from "../src/lib/teams/buildTeam.js";
import { buildStaleness, memberExclusion, moveMember, retainBuild, type Team, type TeamBuild } from "../src/lib/teams/teams.js";
import { addToPlan, importDeck, moveInOrder, moveToPosition, planOf, planOrder, planOutside, positionsOf, updatePart, type WorldBossPlan as Plan } from "../src/lib/teams/worldBossPlan.js";

let n = 0;
const io = { newId: () => `t${n++}`, now: 1 };
const filters = () => filterDefaults("classic", false);
const DECK = { season: 27, league: "99", heroes: ["a", "b", null, "c", "d", "e", null, null, "s1", null, null, null] };
const imported = () => importDeck([], "V", DECK, { roster: new Set(["a", "b", "c", "d", "e", "s1"]), filters, worn: new Map(), ...io });
const uids = (plan: Plan) => planOrder(plan).map((s) => s.member.heroUid).join(" ");
const orderOf = (teams: Team[]) => uids(planOf(teams, "V"));
const build = (...pieceUids: string[]) => ({ pieceUids, mode: "score", cp: 1, at: 0 }) as TeamBuild;
const retain = (teams: Team[], part: "team1" | "team2", uid: string, b: TeamBuild) => updatePart(teams, "V", part, io, (t) => retainBuild(t, uid, b));
const pieces = new Map(["p1", "p2"].map((uid) => [uid, { uid, slot: "weapon", main: [] }])) as unknown as Parameters<typeof planOutside>[3];

describe("one build order for the two teams", () => {
  it("a plan without one: Team 1, Team 2, the supporters, as before", () => {
    expect(orderOf(imported())).toBe("a b c d e s1");
  });
  it("a hero of Team 2 goes before one of Team 1; places and teams stay", () => {
    const teams = moveInOrder(imported(), "V", "e", 1);
    expect(orderOf(teams)).toBe("a e b c d s1");
    const plan = planOf(teams, "V");
    expect([plan.team1, plan.team2].map((t) => t!.members.map((m) => m.heroUid).join(""))).toEqual(["abc", "ed"]);
    expect([plan.team1, plan.team2].map((t) => positionsOf(t).map((m) => m?.heroUid ?? "-").join(""))).toEqual(["ab-c", "de--"]);
    // Trading places keeps the order.
    expect(uids({ ...plan, team1: moveToPosition(plan.team1!, "c", 0) })).toBe("a e b c d s1");
  });
  it("a plan made before positions were kept: they stay as shown", () => {
    const old = imported().map((t) => ({ ...t, members: t.members.map(({ slot: _slot, ...m }) => m) })) as Team[];
    const shown = (teams: Team[]) => { const p = planOf(teams, "V"); return [p.team1, p.team2].map((t) => positionsOf(t).map((m) => m?.heroUid ?? "-").join("")); };
    const before = shown(old);
    expect(before).toEqual(["abc-", "de--"]);
    const teams = moveInOrder(moveInOrder(old, "V", "e", 0), "V", "c", 0);
    expect(orderOf(teams)).toBe("c e a b d s1");
    expect(shown(teams)).toEqual(before);
  });
  it("past the ends or unknown, a supporter included: nothing changes", () => {
    const teams = imported();
    for (const [uid, to] of [["a", -1], ["e", 9], ["s1", 0], ["zz", 0]] as const) expect(moveInOrder(teams, "V", uid, to)).toBe(teams);
  });
  it("kept in the browser and in a backup; an import starts over; a hero added comes last", () => {
    const teams = moveInOrder(imported(), "V", "d", 0);
    const back = parseTeams(serializeTeams(teams));
    expect(orderOf(back)).toBe("d a b c e s1");
    expect(orderOf(addToPlan(back, "V", "team1", "z", filters(), io))).toBe("d a b c e z s1");
    expect(orderOf(importDeck(back, "V", DECK, { roster: new Set(["a", "b", "c", "d", "e", "s1"]), filters, worn: new Map(), ...io }))).toBe("a b c d e s1");
    const bad = JSON.parse(serializeTeams(teams)) as Array<{ members: Array<{ order: unknown }> }>;
    for (const t of bad) for (const m of t.members) m.order = "x";
    expect(planOrder(planOf(parseTeams(JSON.stringify(bad)), "V"))).toHaveLength(6);
  });
  it("a league with one team: its heroes alone move, the other team waits and holds nothing", () => {
    let teams = moveInOrder(imported(), "V", "d", 0);
    teams = moveInOrder(teams, "V", "c", 0, ["team1"]);
    expect(planOf(teams, "V").team1!.members.map((m) => m.heroUid)).toEqual(["c", "a", "b"]);
    teams = retain(teams, "team2", "d", build("p1"));
    const one = planOf(teams, "V").team1!;
    expect([...planOutside(teams, one, "a", pieces)!.claims]).toEqual([["p1", "d"]]);
    expect(planOutside(teams, one, "a", pieces, undefined, ["team1"])!.claims.size).toBe(0);
  });
  it("the first in the list has the piece: the others leave it, or are stale by name", () => {
    let teams = retain(retain(imported(), "team1", "a", build("p1")), "team2", "d", build("p1"));
    const at = (part: "team1" | "team2", uid: string) => { const t = planOf(teams, "V")[part]!; return buildStaleness(t, uid, pieces, planOutside(teams, t, uid, pieces))!.taken.map((x) => x.byHeroUid).join(); };
    expect([at("team1", "a"), at("team2", "d")]).toEqual(["", "a"]);
    teams = moveInOrder(teams, "V", "d", 0);
    expect([at("team1", "a"), at("team2", "d")]).toEqual(["d", ""]);
    const t = planOf(teams, "V").team1!;
    expect([...memberExclusion(t, "b", new Set(), planOutside(teams, t, "b", pieces))]).toEqual(["p1"]);
  });
});

describe("the ranked player's turn order, whatever the build order", () => {
  const GOAL: Record<string, number> = { f: 240, g: 220, h: 200, i: 180 };
  const team = (order: string[]): Team => ({ id: "t", name: "T", createdAt: 0, members: order.map((heroUid) => ({ heroUid, build: null, filters: { ...filters(), priority: { atk: 3 }, statFilters: { spd: { min: GOAL[heroUid]! } } }, ranked: { spd: GOAL[heroUid]!, critRate: 0, eff: 0, stars: 6 } })) });
  const orders = (a: string[]): string[][] => (a.length < 2 ? [a] : a.flatMap((x, i) => orders([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])));
  /** Gear that gives each hero `most` speed at best, and always goes for it. */
  const run = async (t: Team, most: (uid: string) => number) => {
    let live = t;
    const landed: string[] = [];
    const s = await runTeamBuild({
      team: t, excludedPieces: new Set(), pieces: new Map(), shouldStop: () => false, now: () => 1,
      solve: async (r) => {
        const { min = 0, max = Infinity } = (r.filters.statFilters.spd ?? {}) as { min?: number; max?: number };
        const spd = Math.min(most(r.heroUid), max);
        return spd < min ? { build: null, reason: "none" } : { build: { pieceUids: [`${r.heroUid}-${spd}`], finalStats: { spd, critRate: 0, eff: 0 } } as unknown as SolveBuild, reason: null };
      },
      onMemberDone: (d) => { landed.push(d.heroUid); live = d.build ? retainBuild(live, d.heroUid, d.build) : live; },
    });
    return { s, landed, live, spd: Object.fromEntries(live.members.map((m) => [m.heroUid, m.build!.ranked!.spd])) as Record<string, number>, lost: live.members.filter((m) => m.build!.ranked!.loosened.includes("order")).length };
  };
  it("each of the 24 orders, with gear that follows", async () => {
    for (const o of orders(["f", "g", "h", "i"])) {
      const { spd, s } = await run(team(o), () => 300);
      expect([o.join(""), spd.f! > spd.g! && spd.g! > spd.h! && spd.h! > spd.i!, spd.f! >= 240 && spd.g! >= 220 && spd.h! >= 200 && spd.i! >= 180, s.built.length]).toEqual([o.join(""), true, true, 4]);
    }
  });
  it("each of the 24 orders, the fastest hero short of speed: the slower ones built before step back", async () => {
    for (const o of orders(["f", "g", "h", "i"])) {
      const { spd, lost } = await run(team(o), (u) => (u === "f" ? 190 : 300));
      expect([o.join(""), spd.f! > spd.g! && spd.g! > spd.h! && spd.h! > spd.i!, lost]).toEqual([o.join(""), true, 0]);
    }
  });
  it("a second pass on the builds of the first, in another order", async () => {
    const first = await run(team(["f", "g", "h", "i"]), () => 300);
    const { spd } = await run(moveMember(first.live, "i", 0), (u) => (u === "g" ? 205 : 300));
    expect(spd.f! > spd.g! && spd.g! > spd.h! && spd.h! > spd.i!).toBe(true);
  });
  it("the one built again counts once in the pass", async () => {
    const { s, landed } = await run(team(["h", "f"]), (u) => (u === "f" ? 190 : 300));
    expect([s.built, landed]).toEqual([["h", "f"], ["h", "f", "h"]]);
  });
});

describe("« Cancel » while a slower hero is built again", () => {
  it("the pass stops there: the fast one isn't retained, everyone keeps their build", async () => {
    const ranked = (spd: number) => ({ spd, critRate: 0, eff: 0, stars: 6 as const });
    const member = (heroUid: string, spd: number) => ({ heroUid, build: null, filters: { ...filters(), priority: { atk: 3 }, statFilters: { spd: { min: spd } } }, ranked: ranked(spd) });
    const t: Team = { id: "t", name: "T", createdAt: 0, members: [member("slow", 200), member("fast", 240), member("last", 180)] };
    let live = t, stop = false;
    const landed: string[] = [], started: string[] = [];
    const s = await runTeamBuild({
      team: t, excludedPieces: new Set(), pieces: new Map(), shouldStop: () => stop, now: () => 1,
      solve: async (r) => {
        // Cancel aborts the solve in progress.
        if (r.heroUid === "slow" && landed.length > 0) { stop = true; return { build: null, reason: null, cancelled: true }; }
        const { min = 0, max = Infinity } = (r.filters.statFilters.spd ?? {}) as { min?: number; max?: number };
        const spd = Math.min(r.heroUid === "fast" ? 190 : 300, max);
        return spd < min ? { build: null, reason: "none" } : { build: { pieceUids: [`${r.heroUid}-${spd}`], finalStats: { spd, critRate: 0, eff: 0 } } as unknown as SolveBuild, reason: null };
      },
      onMemberStart: (uid) => started.push(uid),
      onMemberDone: (d) => { landed.push(d.heroUid); live = d.build ? retainBuild(live, d.heroUid, d.build) : live; },
    });
    expect(started).toEqual(["slow", "fast", "slow"]);
    expect(landed).toEqual(["slow"]);
    expect([s.built, s.noBuild, s.notReached]).toEqual([["slow"], [], ["fast", "last"]]);
    expect(live.members.map((m) => m.build?.pieceUids ?? null)).toEqual([["slow-239"], null, null]);
  });
});

describe("on screen", () => {
  const league = (teams: number): WorldBossLeague => ({ id: "99", level: 99, dungeon: "1", name: "L", teams, starRate: 0, minDamage: 1, ...(teams > 1 ? { supporters: [{}, {}, {}, {}] } : {}) });
  const html = (teams: Team[], count = 2) => renderToStaticMarkup(createElement(WorldBossPlan, {
    season: { season: 27, boss: "V", start: "2026-12-15T00:00:00Z", end: "2026-12-29T00:00:00Z", leagues: [league(count)] }, mode: { bosses: [] }, deck: null, teams, onTeamsChange: () => {},
    inventory: { characters: [], gear: [] } as unknown as Inventory, game: { characters: {}, equipment: {}, sets: {} } as unknown as GameData, userGeasLevels: null, userCodexLevel: null,
    heroes: new Map(["a", "b", "c", "d", "e", "s1"].map((u) => [u, { name: `Hero ${u}`, displayCharId: 1, cls: null, element: null }])), roster: [], pieceByUid: new Map(), blankFilters: filters,
    now: Date.parse("2026-12-23T12:00:00Z"), teamBuild: null, reasons: {}, blockedOf: () => null, onOptimize: () => {},
  } as unknown as WorldBossPlanProps));
  const rows = (h: string) => { const list = h.slice(h.indexOf('aria-label="Build order"')); return [...list.matchAll(/truncate text-\[12.5px\][^>]*>([^<]*)/g)].map((m) => m[1]); };
  it("one list, each hero with their team; no supporter in it", () => {
    const h = html(moveInOrder(imported(), "V", "e", 0));
    expect(rows(h)).toEqual(["Hero e", "Hero a", "Hero b", "Hero c", "Hero d"]);
    expect(h.slice(h.indexOf('aria-label="Build order"')).match(/>Team [12]</g)).toEqual([">Team 2<", ">Team 1<", ">Team 1<", ">Team 1<", ">Team 2<"]);
  });
  it("one team: its heroes, without a team mark; an empty plan has no list", () => {
    const h = html(imported(), 1);
    expect([rows(h), h.slice(h.indexOf('aria-label="Build order"')).includes(">Team 1<")]).toEqual([["Hero a", "Hero b", "Hero c"], false]);
    expect(html([])).not.toContain('aria-label="Build order"');
  });
});
