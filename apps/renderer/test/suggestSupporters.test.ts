// « Suggest supporters » (World Boss plan): who to solve, who goes where.
import { describe, expect, it } from "vitest";
import { buildOrder, placeBest, shortlist, type Candidate } from "../src/lib/teams/suggestSupporters.js";
import { placeSupporters, planOf } from "../src/lib/teams/worldBossPlan.js";
import type { Team, TeamMember } from "../src/lib/teams/teams.js";

const healer = { class: "CCT_PRIEST", rate: 800 };
const BONUSES = [{}, healer, healer, healer];
const c = (uid: string, cp: number, cls = "CCT_MAGE"): Candidate => ({ uid, cp, cls, element: null });

describe("suggest supporters", () => {
  it("shortlists the best of each kind of position", () => {
    const all = [c("m1", 100), c("m2", 90), c("h1", 60, "CCT_PRIEST"), c("h2", 50, "CCT_PRIEST"), c("h3", 10, "CCT_PRIEST")];
    expect(shortlist(all, BONUSES, 2).map((x) => x.uid).sort()).toEqual(["h1", "m1", "m2"]);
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
  it("a hero who joined a team since isn't placed", () => {
    const m = (heroUid: string, slot?: number) => ({ heroUid, slot, build: null, filters: {} }) as unknown as TeamMember;
    const teams = [{ id: "1", name: "x", createdAt: 0, plan: "team1", place: { mode: "world-boss", boss: "V" }, members: [m("a")] }] as Team[];
    const out = placeSupporters(teams, "V", [m("a", 0), m("b", 1)], { newId: () => "n", now: 0 });
    expect(planOf(out, "V").supporters!.members.map((x) => x.heroUid)).toEqual(["b"]);
  });
});
