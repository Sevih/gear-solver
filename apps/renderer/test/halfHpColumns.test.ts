// The « @50% » columns of the Optimizer (sevih 18/12, choice A): the Score,
// the sort, the filters and the CP read the normal stats; ATK / DEF / SPD at
// 50 % HP show beside theirs, only when a result carries Revenge, Patience or
// Swiftness.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SolveBuild } from "../src/lib/solver/types.js";
import { ResultRow, computeColumnRanges, halfHpKeysOf } from "../src/screens/builder/ResultsTable.js";
import { SOLVER_STATS, TABLE_RATINGS } from "../src/screens/builder/statColumns.js";

const build = (spd: number, halfHp?: SolveBuild["halfHp"]): SolveBuild => ({
  pieceUids: ["a"], gemAllocation: { talisman: [], ee: [] }, score: 0, cp: null, upg: 0,
  finalStats: { atk: 4000, def: 1000, spd }, ratings: {},
  ...(halfHp ? { halfHp } : {}),
}) as unknown as SolveBuild;

const cols = SOLVER_STATS.filter((s) => ["atk", "def", "spd"].includes(s.key));
const row = (b: SolveBuild, keys: ReadonlySet<string>) => renderToStaticMarkup(createElement("table", null, createElement("tbody", null,
  createElement(ResultRow, {
    build: b, upg: 0, ranges: computeColumnRanges([b], cols), statCols: cols, halfHpKeys: keys, ratingCols: TABLE_RATINGS.slice(0, 0),
    showScore: false, showUpg: false, showWpn: false, showAcc: false, effects: undefined, setTags: undefined,
    index: 0, onSelect: () => {},
  }))));

describe("@50% columns", () => {
  it("only the stats a result's set moves get one", () => {
    expect([...halfHpKeysOf([build(200), build(210)])]).toEqual([]);
    expect([...halfHpKeysOf([build(200), build(210, { spd: 232 })])]).toEqual(["spd"]);
    expect([...halfHpKeysOf([build(200, { atk: 4800 }), build(210, { spd: 232 })])].sort()).toEqual(["atk", "spd"]);
  });

  it("the cell sits after its stat: the value with the set, « — » without; none without a column", () => {
    const keys = halfHpKeysOf([build(210, { spd: 232 })]);
    const swift = row(build(210, { spd: 232 }), keys);
    expect(swift).toMatch(/>210<\/td><td data-half-hp="spd"[^>]*>232<\/td>/);
    const plain = row(build(205), keys);
    expect(plain).toMatch(/>205<\/td><td data-half-hp="spd"[^>]*>—<\/td>/);
    expect(row(build(205), halfHpKeysOf([build(205)]))).not.toContain("data-half-hp");
  });
});
