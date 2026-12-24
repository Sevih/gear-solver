// « Suggest supporters » (World Boss plan): who to solve, who goes where.
import { describe, expect, it } from "vitest";
import { bestFour, buildOrder, foursToTry, MAX_TRIES, placeBest, shortlist, suggestFour, supporterBuild, type Candidate, type Placed, type SupporterBuild } from "../src/lib/teams/suggestSupporters.js";
import { placeSupporters, planOf } from "../src/lib/teams/worldBossPlan.js";
import type { MemberSolveRequest } from "../src/lib/teams/buildTeam.js";
import type { Team, TeamMember } from "../src/lib/teams/teams.js";

const healer = { class: "CCT_PRIEST", rate: 800 };
const BONUSES = [{}, healer, healer, healer];
const c = (uid: string, cp: number, cls = "CCT_MAGE", star = 1): Candidate => ({ uid, cp, cls, element: null, star });

describe("suggest supporters", () => {
  it("shortlists the best of each kind of position", () => {
    const all = [c("m1", 100), c("m2", 90), c("h1", 60, "CCT_PRIEST"), c("h2", 50, "CCT_PRIEST"), c("h3", 10, "CCT_PRIEST")];
    expect(shortlist(all, BONUSES, 2).map((x) => x.uid).sort()).toEqual(["h1", "m1", "m2"]);
  });
  it("every 3★ hero is solved, however weak, and the 1★ and 2★ of the shortlist stay", () => {
    const all = [c("m1", 100), c("m2", 90, "CCT_MAGE", 2), c("m3", 80), c("h1", 60, "CCT_PRIEST"), c("s1", 5, "CCT_MAGE", 3), c("s2", 1, "CCT_PRIEST", 3)];
    expect(shortlist(all, BONUSES, 2).map((x) => x.uid)).toEqual(["m1", "m2", "h1", "s1", "s2"]);
  });
  it("a raised hero wins their position only when it makes the total larger", () => {
    const picks = placeBest([c("m1", 100), c("m2", 95), c("h1", 60, "CCT_PRIEST"), c("h2", 40, "CCT_PRIEST"), c("m3", 80)], BONUSES);
    expect(picks.map((p) => p.uid).sort()).toEqual(["h1", "m1", "m2", "m3"]);
    expect(picks.find((p) => p.uid === "h1")).toMatchObject({ met: true, counted: 108 });
    expect(picks.reduce((n, p) => n + p.counted, 0)).toBe(383);
  });
  it("fewer heroes than positions", () => {
    expect(placeBest([c("m1", 5)], BONUSES).map((p) => p.uid)).toEqual(["m1"]);
    expect(placeBest([], BONUSES)).toEqual([]);
  });
  it("builds the raised ones first, then by Combat Power", () => {
    const p = (uid: string, met: boolean, counted: number) => ({ uid, slot: 0, met, counted });
    expect(buildOrder([p("a", false, 9), p("b", true, 3), p("d", true, 5)]).map((x) => x.uid)).toEqual(["d", "b", "a"]);
  });
  describe("bestFour", () => {
    const four = (extra: Candidate[] = []) => [c("a", 100), c("b", 90), c("x", 80), c("y", 70), ...extra];
    const plain = [{}, {}, {}, {}];
    /** What a hero makes after `before`. */
    const io = (cpOf: (uid: string, before: string[]) => number | null, log: string[] = [], stop = () => false) => ({
      build: async (before: readonly string[], p: Placed) => { log.push([...before, p.uid].join("")); const cp = cpOf(p.uid, [...before]); return cp == null ? null : { member: p.uid, cp }; },
      shouldStop: stop,
    });
    const solo: Record<string, number> = { a: 100, b: 90, x: 80, y: 70, z: 65 };

    it("two heroes after the same pieces: a four that shares better wins", async () => {
      const cp = (u: string, before: string[]) => (u === "b" && before.includes("a") ? 20 : u === "a" && before.includes("b") ? 30 : solo[u]!);
      const best = await bestFour(four([c("z", 65)]), plain, io(cp));
      expect([[...best!.members].sort().join(""), best!.sum]).toEqual(["axyz", 315]);
    });
    it("the winners are tried in every order, and the same start is built once", async () => {
      const log: string[] = [];
      const best = await bestFour(four(), plain, io((u, before) => (u === "a" && before[0] !== "y" ? 95 : solo[u]!), log));
      expect([best!.members[0], best!.sum]).toEqual(["y", 340]);
      expect(new Set(log).size).toBe(log.length);
    });
    it("nothing shared: the first four, and nothing else built", async () => {
      const log: string[] = [];
      expect((await bestFour(four([c("z", 65)]), plain, io((u) => solo[u]!, log)))!.sum).toBe(340);
      expect(log).toEqual(["a", "ab", "abx", "abxy"]);
    });
    it("stopped: no answer, even with a four already found", async () => {
      const log: string[] = [];
      expect(await bestFour(four([c("z", 65)]), plain, io((u, b) => solo[u]! - b.length, log, () => log.length > 5))).toBeNull();
    });
    it("a hero without a build leaves their place empty; nobody built, no answer", async () => {
      expect((await bestFour(four(), plain, io((u) => (u === "a" ? null : solo[u]!))))!.members).toHaveLength(3);
      expect(await bestFour(four(), plain, io(() => null))).toBeNull();
      expect(await bestFour([], plain, io(() => 1))).toBeNull();
    });
    it("a long list is cut at the most promising fours", async () => {
      const many = Array.from({ length: 20 }, (_, i) => c(`${i} `, 100 - i));
      expect(foursToTry(many, plain)[0]!.sum).toBe(394);
      let fours = 0;
      await bestFour(many, plain, { ...io((u, b) => (100 - Number(u)) / (b.length + 1)), onTry: (step) => { if (step === "fours") fours++; } });
      expect(fours).toBe(MAX_TRIES);
    });
  });
  describe("suggestFour", () => {
    const plain = [{}, {}, {}, {}];
    const solo: Record<string, number> = { a: 100, b: 90, x: 80, y: 70, z: 69.5 };
    const list = Object.entries(solo).map(([u, cp]) => c(u, cp));
    /** a and y are after the same pieces; a second search brings 1 % more. */
    const build = (log: string[]): SupporterBuild => async (before, p, oneSearch) => {
      const uids = before.map((m) => m.heroUid);
      log.push(`${[...uids, p.uid].join("")}${oneSearch ? " one" : ""}`);
      const cp = (solo[p.uid]! - (p.uid === "y" && uids.includes("a") ? 3.5 : 0)) * (oneSearch ? 1 : 1.01);
      return { member: { heroUid: p.uid, slot: p.slot } as TeamMember, cp };
    };

    it("finds the winner whose sum only the second search tells, and ranks in one search only (R-439)", async () => {
      const log: string[] = [], steps = new Set<string>();
      const found = await suggestFour(list, plain, { build: build(log), shouldStop: () => false, onTry: (step) => steps.add(step) });
      expect(found!.best!.members.map((m) => m.heroUid).sort().join("")).toBe("abxz");
      expect(log.filter((l) => l.endsWith(" one"))).toEqual(["a one", "b one", "x one", "y one", "z one"]);
      expect(log.slice(5, 10)).toEqual(["a", "b", "x", "y", "z"]);
      expect([...steps]).toEqual(["heroes", "again", "fours", "orders"]);
    });
    it("counts the heroes without a build, and says nothing when stopped", async () => {
      const some: SupporterBuild = async (b, p, one) => (p.uid === "z" ? null : build([])(b, p, one));
      expect((await suggestFour(list, plain, { build: some, shouldStop: () => false }))!.without).toBe(1);
      for (const at of [2, 7, 12]) {
        const log: string[] = [];
        expect(await suggestFour(list, plain, { build: build(log), shouldStop: () => log.length >= at })).toBeNull();
        expect(log).toHaveLength(at);
      }
    });
  });

  it("asks the solver for one search or two as told", async () => {
    const asked: MemberSolveRequest[] = [];
    const build = supporterBuild({
      team: { id: "", name: "S", createdAt: 0, plan: "supporters", place: { mode: "world-boss", boss: "V" }, members: [] } as unknown as Team,
      memberOf: (heroUid, slot) => ({ heroUid, slot, build: null, filters: {} }) as unknown as TeamMember,
      solve: async (r) => { asked.push(r); return { build: null, reason: "none" }; },
      excludedPieces: new Set(), pieces: new Map(), shouldStop: () => false,
    });
    expect(await build([], { uid: "a", slot: 2 }, true)).toBeNull();
    await build([], { uid: "a", slot: 2 }, false);
    expect(asked.map((r) => [r.heroUid, r.mode, r.oneSearch])).toEqual([["a", "cp", true], ["a", "cp", false]]);
  });

  it("a hero who joined a team since isn't placed", () => {
    const m = (heroUid: string, slot?: number) => ({ heroUid, slot, build: null, filters: {} }) as unknown as TeamMember;
    const teams = [{ id: "1", name: "x", createdAt: 0, plan: "team1", place: { mode: "world-boss", boss: "V" }, members: [m("a")] }] as Team[];
    const out = placeSupporters(teams, "V", [m("a", 0), m("b", 1)], { newId: () => "n", now: 0 });
    expect(planOf(out, "V").supporters!.members.map((x) => x.heroUid)).toEqual(["b"]);
  });
});
