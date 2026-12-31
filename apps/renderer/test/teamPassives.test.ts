// The team passives a member receives (`teamPassives.ts`): tiers, bearer,
// receivers, EE of the retained build, and their way into the solve.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Character, CharactersTable, GearPiece, TeamPassive } from "@gear-solver/core";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import { BOUND_LABEL, RATINGS, passivesByStat, passivesOverMax, teamPassivesNotice, teamPassivesReader } from "../src/lib/teams/teamPassives.js";
import { teamContextOf, teamSolveScope } from "../src/lib/teams/teamContext.js";
import { StatFiltersPanel } from "../src/screens/builder/StatFiltersPanel.js";
import { SOLVER_RATINGS, SOLVER_STATS } from "../src/screens/builder/statColumns.js";
import { emptySolveReason } from "../src/lib/solver/emptyReason.js";
import { addMember, createTeam, retainBuild, type Team } from "../src/lib/teams/teams.js";

const hero = (uid: string, charId: number, over: Partial<Character> = {}) => ({
  uid, charId, stars: 9, fusionCharId: 0, fusionLevel: 0, skills: { first: 5, second: 5, ultimate: 5, chainPassive: 5 }, ...over,
}) as unknown as Character;
const ee = (uid: string, owner: string | null, enhanceLevel: number) => ({ uid, slot: "exclusive", equippedBy: owner, enhanceLevel, main: [], subs: [] }) as unknown as GearPiece;
const table = (rows: Record<number, { cls?: string; element?: string; teamPassives?: TeamPassive[] }>) =>
  Object.fromEntries(Object.entries(rows).map(([id, r]) => [id, { cls: "CCT_MAGE", element: "CET_FIRE", ...r }])) as unknown as CharactersTable;
const team = (...uids: string[]): Team =>
  uids.reduce((t, u) => addMember(t, u, filterDefaults("classic", false))!, createTeam("T", "t1", 0)!);
const read = (characters: Character[], gear: GearPiece[], rows: Parameters<typeof table>[0], t: Team, uid: string) => {
  const r = teamPassivesReader({ characters, gear }, table(rows))(t, uid);
  return { ...r, rows: r.buffs.map((b) => [b.stat, b.value, b.percent, b.heroUid]) };
};

const CHC: TeamPassive[] = [
  { from: "transcend", minStars: 4, effect: "chc", ap: "add", value: 30, to: "team", inSheet: true },
  { from: "transcend", minStars: 9, effect: "chc", ap: "add", value: 60, to: "team", inSheet: true },
];

describe("teamPassivesReader", () => {
  it("a line that asks for a count (`per`) isn't counted, and is said", () => {
    const rows = { 1: { teamPassives: [{ from: "skill", effect: "dmg", ap: "rate", value: 50, to: "team", per: "own_stack" }] as unknown as TeamPassive[] }, 2: {} };
    const r = read([hero("a", 1), hero("b", 2)], [], rows, team("a", "b"), "b");
    expect([r.rows, r.uncounted]).toEqual([[], ["a"]]);
  });

  it("damage per debuff on the target goes to the Target, through the roster", () => {
    const line: TeamPassive = { from: "skill", skill: "S2", effect: "dmg", ap: "rate", value: 50, to: "team", per: "target_debuffs" };
    const at = (p: TeamPassive) => { const r = read([hero("a", 1), hero("b", 2)], [], { 1: { teamPassives: [p] }, 2: {} }, team("a", "b"), "b"); return [r.rows, r.uncounted, r.roster?.map((m) => m.debuffDmg)]; };
    expect(at(line)).toEqual([[], [], [50, undefined]]);
    // One that asks for more than we read stays out, and is said.
    expect(at({ ...line, when: "target_burned" })).toEqual([[], ["a"], [undefined, undefined]]);
  });

  it("the highest tier reached replaces the lower ones; below the first, nothing", () => {
    const rows = { 1: { teamPassives: CHC }, 2: {} };
    const at = (stars: number) => read([hero("a", 1, { stars }), hero("b", 2)], [], rows, team("a", "b"), "b").rows;
    expect(at(3)).toEqual([]);
    expect(at(8)).toEqual([["critRate", 3, true, "a"]]);
    expect(at(9)).toEqual([["critRate", 6, true, "a"]]);
  });

  it("lines that differ otherwise add up (RES +15% raw rate and +150 points)", () => {
    const rows = { 1: { teamPassives: [
      { from: "transcend", minStars: 6, effect: "res", ap: "add", value: 150, to: "team", inSheet: true },
      { from: "transcend", minStars: 9, effect: "res", ap: "rate", value: 60, to: "team", inSheet: true },
    ] as TeamPassive[] }, 2: {} };
    expect(read([hero("a", 1), hero("b", 2)], [], rows, team("a", "b"), "b").rows).toEqual([["effRes", 150, false, "a"], ["effRes", 6, true, "a"]]);
  });

  it("the same passive from two bearers stacks; the bearer's own sheet already has theirs", () => {
    const rows = { 1: { teamPassives: CHC }, 2: { teamPassives: CHC }, 3: {} };
    const cs = [hero("a", 1), hero("b", 2), hero("c", 3)];
    expect(read(cs, [], rows, team("a", "b", "c"), "c").rows).toEqual([["critRate", 6, true, "a"], ["critRate", 6, true, "b"]]);
    expect(read(cs, [], rows, team("a", "b", "c"), "a").rows).toEqual([["critRate", 6, true, "b"]]);
  });

  it("a team line out of the sheet counts for its bearer too; `others` never does; class and element filter", () => {
    const rows = {
      1: { element: "CET_DARK", teamPassives: [
        { from: "transcend", effect: "spd", ap: "add", value: 15, to: "team", element: "CET_DARK" },
        { from: "transcend", effect: "def", ap: "rate", value: 200, to: "others", class: "CCT_MAGE" },
      ] as TeamPassive[] },
      2: { element: "CET_DARK", cls: "CCT_HEALER" }, 3: {},
    };
    const cs = [hero("a", 1), hero("b", 2), hero("c", 3)];
    const t = team("a", "b", "c");
    expect(read(cs, [], rows, t, "a").rows).toEqual([["spd", 15, false, "a"]]);
    expect(read(cs, [], rows, t, "b").rows).toEqual([["spd", 15, false, "a"]]);
    expect(read(cs, [], rows, t, "c").rows).toEqual([["defPct", 20, true, "a"]]);
  });

  it("skill, class and Core Fusion lines: the level owned, the fused variant's own lines", () => {
    const lines: TeamPassive[] = [
      { from: "skill", skill: "S2", effect: "dmg_up", ap: "add", value: 300, to: "team" },
      { from: "skill", skill: "S2", level: 5, effect: "dmg_up", ap: "add", value: 500, to: "team" },
      { from: "skill", skill: "class", effect: "dmg_red", ap: "add", value: 300, to: "team", endsOnDeath: true },
      { from: "skill", skill: "fusion", level: 5, effect: "atk", ap: "rate", value: 100, to: "team" },
    ];
    const rows = { 1: { teamPassives: CHC }, 11: { teamPassives: lines }, 2: {} };
    const at = (second: number, fusionLevel: number) =>
      read([hero("a", 1, { fusionCharId: 11, fusionLevel, skills: { first: 1, second, ultimate: 1, chainPassive: 1 } }), hero("b", 2)], [], rows, team("a", "b"), "b").rows;
    expect(at(4, 4)).toEqual([["dmgUp", 30, true, "a"], ["dmgReduce", 30, true, "a"]]);
    expect(at(5, 5)).toEqual([["dmgUp", 50, true, "a"], ["dmgReduce", 30, true, "a"], ["atkPct", 10, true, "a"]]);
  });

  it("EE lines: the retained build's EE, else the worn one, at its enhancement; an empty slot brings nothing", () => {
    const rows = { 1: { teamPassives: [
      { from: "ee", eeLevel: 0, effect: "chd", ap: "add", value: 500, to: "team" },
      { from: "ee", eeLevel: 10, effect: "spd", ap: "add", value: 10, to: "team" },
    ] as TeamPassive[] }, 2: {} };
    const cs = [hero("a", 1), hero("b", 2)];
    const chd = ["critDmg", 50, true, "a"], spd = ["spd", 10, false, "a"];
    const t = team("a", "b");
    expect(read(cs, [], rows, t, "b").rows).toEqual([]);
    expect(read(cs, [ee("e", "a", 9)], rows, t, "b").rows).toEqual([chd]);
    expect(read(cs, [ee("e", "a", 10)], rows, t, "b").rows).toEqual([chd, spd]);
    const built = (...pieceUids: string[]) => retainBuild(t, "a", { pieceUids, mode: "score", cp: 1, at: 1 });
    expect(read(cs, [ee("e", null, 10)], rows, built("", "", "", "", "", "", "e", ""), "b").rows).toEqual([chd, spd]);
    // A build that doesn't say (saved in part by the game, EE gone since): the worn one; left empty on purpose: none.
    expect(read(cs, [ee("e", "a", 9)], rows, built("", "", "", "", "", "", ""), "b").rows).toEqual([chd]);
    expect(read(cs, [ee("e", "a", 9)], rows, built("", "", "", "", "", "", "gone", ""), "b").rows).toEqual([chd]);
    const emptied = retainBuild(t, "a", { pieceUids: ["", "", "", "", "", "", ""], emptySlots: ["exclusive"], mode: "score", cp: 1, at: 1 });
    expect(read(cs, [ee("e", "a", 9)], rows, emptied, "b").rows).toEqual([]);
    // The bearer themselves: the one they wear, unless their filters empty the slot.
    expect(read(cs, [ee("e", "a", 9)], rows, t, "a").rows).toEqual([chd]);
    t.members[0]!.filters.options.emptySlots = ["exclusive"];
    expect(read(cs, [ee("e", "a", 9)], rows, t, "a").rows).toEqual([]);
  });

  it("damage dealt and taken as DMG+ and DMG-; conditions and boss damage named apart; Dual Attacks and unknown effects out", () => {
    const rows = {
      1: { teamPassives: [
        { from: "transcend", effect: "dmg", ap: "rate", value: 300, to: "team" },
        { from: "transcend", effect: "dmg_taken", ap: "rate", value: 100, to: "team" },
      ] as TeamPassive[] },
      2: { teamPassives: [{ from: "transcend", effect: "dmg", ap: "rate", value: 500, to: "team", dualOnly: true }] as TeamPassive[] },
      3: { teamPassives: [{ from: "transcend", effect: "dmg_boss", ap: "rate", value: 500, to: "team" }] as TeamPassive[] },
      4: { teamPassives: [{ from: "transcend", effect: "atk", ap: "rate", value: 500, to: "team", when: "a_new_one" }] as TeamPassive[] },
    };
    const r = read([hero("a", 1), hero("b", 2), hero("c", 3), hero("d", 4)], [], rows, team("a", "b", "c", "d"), "b");
    expect(r.rows).toEqual([["dmgUp", 30, true, "a"], ["dmgReduce", 10, true, "a"], ["vsDmg", 50, true, "c"]]);
    expect(r.uncounted).toEqual(["d"]);
  });

  it("a hero gone from the roster, or a table without the field: nothing", () => {
    expect(read([hero("b", 2)], [], { 1: { teamPassives: CHC }, 2: {} }, team("a", "b"), "b").rows).toEqual([]);
    expect(read([hero("a", 1), hero("b", 2)], [], { 1: {}, 2: {} }, team("a", "b"), "b").rows).toEqual([]);
  });
});

describe("team passives in the Optimizer", () => {
  const cs = [hero("a", 1), hero("b", 2), hero("c", 3)];
  const of = teamPassivesReader({ characters: cs, gear: [] }, table({ 1: { teamPassives: CHC }, 2: { teamPassives: CHC }, 3: {} }));

  it("reach the solve in full, after the Talismans; without a reader, none", () => {
    const ctx = (p?: typeof of) => teamContextOf([team("a", "b", "c")], { teamId: "t1", heroUid: "c" }, new Set(), new Map(), p)!;
    const scope = (p?: typeof of) => teamSolveScope({ filters: filterDefaults("classic", false), heroPriority: {}, excludedPieceUids: undefined, worklistClaims: undefined, presetHolds: undefined, targetPresetNum: null }, ctx(p));
    const b = { stat: "critRate", value: 6, percent: true, fromBuff: true, stacks: true };
    expect(scope(of).teamTalismanBuffs).toEqual([b, b]);
    expect(scope().teamTalismanBuffs).toEqual([]);
  });

  it("the banner sums a stat and names its bearers; null when empty", () => {
    const name = (u: string) => u.toUpperCase();
    expect(teamPassivesNotice(of(team("a", "b", "c"), "c"), name, () => "CHC")).toBe("Team passives: CHC +12% (A, B)");
    expect(teamPassivesNotice(of(team("c"), "c"), name, () => "CHC")).toBeNull();
  });

  it("a passive lost with its bearer says so, but not to the bearer", () => {
    const eliza: TeamPassive[] = [{ from: "skill", skill: "class", effect: "dmg_red", ap: "add", value: 300, to: "team", endsOnDeath: true }];
    const skadi: TeamPassive[] = [{ from: "transcend", effect: "dmg_red", ap: "add", value: 40, to: "team" }];
    const r = teamPassivesReader({ characters: cs, gear: [] }, table({ 1: { teamPassives: eliza }, 2: { teamPassives: skadi }, 3: {} }));
    const name = (u: string) => ({ a: "Eliza", b: "Skadi" })[u] ?? u;
    expect(teamPassivesNotice(r(team("a", "b", "c"), "c"), name, () => "DMG RED%")).toBe("Team passives: DMG RED% +34% (Eliza, Skadi; +30% lost if Eliza dies)");
    expect(teamPassivesNotice(r(team("a", "b", "c"), "a"), name, () => "DMG RED%")).toBe("Team passives: DMG RED% +34% (Eliza, Skadi)");
  });

  it("near the bounds and in the empty-solve reason: what the passives add, for the maximums they count in (R-247)", () => {
    const p = { uncounted: [], buffs: [
      { stat: "effRes", value: 6, percent: true, heroUid: "a" }, { stat: "effRes", value: 150, percent: false, heroUid: "a" },
      { stat: "spd", value: 15, percent: false, heroUid: "a" }, { stat: "spd", value: 10, percent: false, heroUid: "b" },
      { stat: "defPct", value: 20, percent: true, heroUid: "b" },
    ] } as unknown as Parameters<typeof passivesByStat>[0];
    expect(passivesByStat(p)).toEqual({ effRes: "+150 +6%", spd: "+25", def: "+20%" });
    const over = (statFilters = {}, ratingFilters = {}) => passivesOverMax(p, { statFilters, ratingFilters });
    expect(over({ spd: { max: 162 }, atk: { max: 9000 }, def: { min: 2000 } }, { ehp: { max: 40000 }, dmg: { max: 1 }, cp: { max: 1 } }))
      .toBe("SPD +25 from team (max 162) · EHP (max 40000)");
    expect(over({ spd: { min: 162 } })).toBeNull();
    expect(passivesOverMax(undefined, { statFilters: { spd: { max: 1 } }, ratingFilters: {} })).toBeNull();
    expect(emptySolveReason(null, null, null, over({ spd: { max: 162 } })))
      .toBe("No build passes the filters — the team passives count in these maximums: SPD +25 from team (max 162)");
    const panel = (fromTeam?: Record<string, string>) => renderToStaticMarkup(createElement(StatFiltersPanel, { filters: {}, dispatch: () => {}, fromTeam }));
    expect(panel(passivesByStat(p)).match(/from team/g)).toHaveLength(3);
    expect(panel(passivesByStat(p))).toContain("+25 from team");
    expect(panel()).not.toContain("from team");
  });

  it("labels: the filter panels' own", () => {
    const labels = (xs: ReadonlyArray<{ key: string; label: string }>) => Object.fromEntries(xs.map((x) => [x.key, x.label]));
    expect(labels(SOLVER_STATS)).toMatchObject(BOUND_LABEL);
    expect(labels(SOLVER_RATINGS)).toMatchObject(Object.fromEntries(Object.entries(RATINGS).map(([k, r]) => [k, r.label])));
  });
});
