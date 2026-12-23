/** Team drafts of the Chaos Rift (`lib/teams/riftDraft.ts`): a team its boss refuses is never saved. */
import { describe, expect, it } from "vitest";
import type { ChaosRiftTable } from "@gear-solver/core";
import { createIn, draftBlock, draftOver, editIn, riftNeeds, saveDraft, storeWriter, type TeamStore } from "../src/lib/teams/riftDraft.js";
import { addMember, createTeam, moveTeam, removeMember, renameTeam, retainBuild, type Team } from "../src/lib/teams/teams.js";
import { parseTeams, serializeTeams } from "../src/lib/storage/teams.js";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";

const table = { bosses: { K: { needs: [{ element: "CET_DARK", count: 2 }] }, F: { needs: [{ element: "CET_FIRE", count: 1 }] } } } as unknown as ChaosRiftTable;
// d1, d2, d3 are Dark, f1 is Fire.
const missing = riftNeeds(table, (uid) => (uid.startsWith("d") ? "CET_DARK" : "CET_FIRE"));
const RIFT = { mode: "chaos-rift", boss: "K" };
const add = (uid: string) => (t: Team) => addMember(t, uid, filterDefaults("classic", false));
const team = (id: string, uids: string[], place: Team["place"] = RIFT) => uids.reduce<Team>((t, u) => add(u)(t)!, createTeam(id, id, 0, place)!);
const uids = (t: Team | undefined) => t?.members.map((m) => m.heroUid);
const store = (...teams: Team[]): TeamStore => ({ teams, drafts: [] });

describe("storeWriter", () => {
  it("two changes before a render: the second is worked out on the first, once", () => {
    let s = store(team("a", ["d1", "d2"]));
    let steps = 0;
    const w = storeWriter((up) => { s = { ...s, teams: up(s.teams) }; }, (drafts) => { s = { ...s, drafts }; });
    w.sync(s);
    const edit = (up: (t: Team) => Team | null) => w.apply((x) => { steps++; return editIn(x, "a", up, missing); });
    edit((t) => removeMember(t, "d2"));
    expect([uids(s.drafts[0]), uids(s.teams[0]), steps]).toEqual([["d1"], ["d1", "d2"], 1]);
    edit(add("d3"));
    w.apply((x) => saveDraft(x, "a", missing));
    expect([s.drafts, uids(s.teams[0])]).toEqual([[], ["d1", "d3"]]);
    w.apply((x) => editIn(x, "a", (t) => renameTeam(t, "new"), missing));
    expect(s.teams[0]!.name).toBe("new");
  });
  it("a saved team changed directly keeps what was written on the others", () => {
    let teams = [team("a", ["d1", "d2"]), team("b", ["d1", "d2"])];
    const w = storeWriter((up) => { teams = up(teams); }, () => { throw new Error("no draft moved"); });
    w.sync({ teams, drafts: [] });
    teams = teams.map((t) => (t.id === "b" ? renameTeam(t, "built")! : t));
    w.apply((x) => editIn(x, "a", (t) => renameTeam(t, "new"), missing));
    expect(teams.map((t) => t.name)).toEqual(["new", "built"]);
  });
});

describe("Chaos Rift drafts", () => {
  it("a new team is a draft until its heroes are there and it is saved", () => {
    let s = createIn(store(), team("a", []), missing);
    expect([s.teams.length, s.drafts.length]).toEqual([0, 1]);
    s = editIn(s, "a", add("d1"), missing);
    expect(saveDraft(s, "a", missing)).toBe(s);
    s = editIn(s, "a", add("d2"), missing);
    expect(s.teams).toEqual([]);
    s = saveDraft(s, "a", missing);
    expect([uids(s.teams[0]), s.drafts]).toEqual([["d1", "d2"], []]);
  });

  it("a saved team saves its changes, and waits as a draft once the boss would refuse it", () => {
    const s = editIn(store(team("a", ["d1", "d2"])), "a", add("f1"), missing);
    expect([uids(s.teams[0]), s.drafts]).toEqual([["d1", "d2", "f1"], []]);
    const cut = editIn(s, "a", (t) => removeMember(t, "d1"), missing);
    expect([uids(cut.teams[0]), uids(cut.drafts[0])]).toEqual([["d1", "d2", "f1"], ["d2", "f1"]]);
    const back = editIn(cut, "a", add("d3"), missing);
    expect(uids(back.teams[0])).toEqual(["d1", "d2", "f1"]);
    expect(uids(saveDraft(back, "a", missing).teams[0])).toEqual(["d2", "f1", "d3"]);
  });

  it("a team saved without the heroes asked for stays as it is until it is fixed", () => {
    const s = editIn(store(team("old", ["d1"])), "old", (t) => renameTeam(t, "New name"), missing);
    expect([s.teams[0]!.name, s.drafts[0]!.name]).toEqual(["old", "New name"]);
    expect(uids(editIn(store(team("old", ["d1"])), "old", add("d2"), missing).teams[0])).toEqual(["d1"]);
  });

  it("a build kept on the saved team meanwhile is not lost by the draft", () => {
    let s = editIn(store(team("a", ["d1", "d2"])), "a", (t) => removeMember(t, "d1"), missing);
    const build = { pieceUids: ["w"], mode: "score" as const, cp: null, at: 1 };
    s = { ...s, teams: [retainBuild(s.teams[0]!, "d2", build)] };
    expect(draftOver(s.drafts[0]!, s.teams[0]).members[0]!.build).toEqual(build);
    expect(saveDraft(editIn(s, "a", add("d3"), missing), "a", missing).teams[0]!.members[0]!.build).toEqual(build);
  });

  it("a move: refused by a boss that asks for more, saved anywhere else", () => {
    const s = store(team("a", ["d1", "d2"]));
    expect(editIn(s, "a", (t) => moveTeam(t, { mode: "chaos-rift", boss: "F" }), missing)).toBe(s);
    const draft = createIn(store(), team("n", ["f1"]), missing);
    const moved = editIn(draft, "n", (t) => moveTeam(t, { mode: "world-boss", boss: "1" }), missing);
    expect([moved.teams[0]!.place, moved.drafts]).toEqual([{ mode: "world-boss", boss: "1" }, []]);
  });

  it("the other modes save at each change, and nothing is refused without the table", () => {
    const wb = { mode: "world-boss", boss: "K" };
    const s = editIn(createIn(store(), team("a", [], wb), missing), "a", add("f1"), missing);
    expect([uids(s.teams[0]), s.drafts]).toEqual([["f1"], []]);
    expect(createIn(store(), team("a", []), riftNeeds(null, () => null)).drafts).toEqual([]);
  });

  it("says why the actions wait; a draft reads back from the session", () => {
    expect(draftBlock(true, missing(team("a", ["d1"])))).toBe("1 more Dark hero needed: complete the team and save it first");
    expect([draftBlock(true, []), draftBlock(false, [])]).toEqual(["Save the team first", null]);
    const t = team("a", ["d1"]);
    expect(parseTeams(serializeTeams([t]))).toEqual([t]);
  });
});
