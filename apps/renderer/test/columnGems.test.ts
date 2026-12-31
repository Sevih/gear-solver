// The gems of a solve's best builds for the column the hero is judged on
// (sevih, 20/12): the priority gives its gems to every build, so a Min on HP,
// which puts HP gems in, showed more EHP than the solve without it. Real
// engine, real contract; three pieces per slot (`abfInventory`), a pool of
// level 6 gems on spare Talismans.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { resolveStat, type GearPiece, type Inventory } from "@gear-solver/core";
import { finalizeBuilds, mergeResults, precomputeContext, reevaluateBuilds, solveChunk, withGemsForColumn } from "../src/lib/solver/engine.js";
import type { SolveBuild, SolveFilters, SolveRequest } from "../src/lib/solver/types.js";
import { ResultRow, computeColumnRanges } from "../src/screens/builder/ResultsTable.js";
import { FILTERS, GAME, INV, SKILLS } from "./abfInventory.js";

const gemId = (stat: string) => Number(Object.keys(GAME.gems!).reverse().find((id) => resolveStat(Number(id), 1, GAME.options)?.stat === stat)!);
const [ATK, HP, RED] = [gemId("atkPct"), gemId("hpPct"), gemId("dmgReduce")];
const talisman = INV.gear.find((g) => g.slot === "ooparts")!;
const spare = (id: number) => ({ ...talisman, uid: `spare-${id}`, enhanceLevel: 10, main: [], gemSlots: Array<number>(5).fill(id) }) as GearPiece;
const POOL = { ...INV, gear: [...INV.gear, spare(ATK), spare(HP), spare(RED)] } as Inventory;

const request = (over: Partial<SolveRequest>, filters: Partial<SolveFilters>): SolveRequest => ({
  type: "solve", solveId: 1, mode: "score", heroUid: "H", game: GAME, inventory: POOL, userGeasLevels: null, userCodexLevel: null, heroPriority: {},
  userSkills: SKILLS, topK: 1000, chunkIndex: 0, chunkCount: 1, column: "ehp", filters: { ...FILTERS, priority: { atk: 3 }, ...filters }, ...over,
});
async function solve(over: Partial<SolveRequest> = {}, filters: Partial<SolveFilters> = {}): Promise<SolveBuild[]> {
  const req = request(over, filters);
  const ctx = { req, ...precomputeContext(req) };
  const r = await solveChunk(ctx, 0, 1, 1000);
  return mergeResults(finalizeBuilds(ctx, r.builds, req.mode), finalizeBuilds(ctx, withGemsForColumn(ctx, r), req.mode), req.mode, 1000);
}
const top = (rows: readonly SolveBuild[], by: "ehp" | "dmg" = "ehp") => rows.reduce((m, b) => (b.ratings[by] > m.ratings[by] ? b : m));
const gemsOf = (b: SolveBuild) => [...b.gemAllocation.talisman, ...b.gemAllocation.ee].filter((id) => id);

describe("the gems of the column", () => {
  it("the best EHP has HP gems though the priority asks for ATK; the Score rows keep theirs, first", async () => {
    const plain = await solve({ column: undefined });
    const rows = await solve();
    expect(plain.every((b) => gemsOf(b).every((id) => id === ATK))).toBe(true);
    const best = top(rows);
    expect(best.gemsFor).toBe("ehp");
    expect(new Set(gemsOf(best))).toEqual(new Set([HP]));
    expect(best.ratings.ehp).toBeGreaterThan(top(plain).ratings.ehp);
    expect(rows[0]).toEqual(plain[0]);
    // The same pieces with the priority's gems stay listed.
    expect(rows.filter((b) => b.pieceUids.join() === best.pieceUids.join())).toHaveLength(2);
  });

  it("no Min on HP finds more EHP any more", async () => {
    const best = top(await solve());
    const plain = top(await solve({ column: undefined }));
    for (const min of [plain.finalStats.hp + 1, best.finalStats.hp]) {
      expect(top(await solve({}, { statFilters: { hp: { min } } })).ratings.ehp).toBe(best.ratings.ehp);
    }
    // It did.
    expect(top(await solve({ column: undefined }, { statFilters: { hp: { min: plain.finalStats.hp + 1 } } })).ratings.ehp).toBeGreaterThan(plain.ratings.ehp);
  });

  it("the outfit that is best with the column's gems is found behind hundreds of better ones with the priority's, by one chunk alone too (sevih, 30/12; R-611)", async () => {
    // Two Talismans: one has a fifth socket, the other a bit of HP%, ahead until HP gems go in.
    const roll = { stat: "hpPct", value: 2, percent: true, source: "option" } as GearPiece["main"][number];
    const helmet = INV.gear.find((g) => g.slot === "helmet")!;
    const helmets = Array.from({ length: 450 }, (_, n) => ({ ...helmet, uid: `helmet-${n}`, subs: [{ stat: "atk", value: 10 + n, percent: false }] }) as GearPiece);
    const worn = (g: GearPiece) => ({ ...g, equippedBy: "other" }) as GearPiece;
    const inventory = { ...POOL, gear: [
      ...POOL.gear.filter((g) => g.uid.endsWith("-A") && g.slot !== "helmet"), ...helmets, ...[ATK, HP].map((id) => worn(spare(id))),
      { ...talisman, uid: "sockets", enhanceLevel: 10, main: [], gemSlots: [] }, { ...talisman, uid: "main", enhanceLevel: 0, main: [roll], gemSlots: [] },
    ] } as Inventory;
    const talismanOf = (b: SolveBuild) => b.pieceUids.at(-1);
    const plain = (await solve({ inventory, column: undefined }, {})).sort((a, b) => b.ratings.ehp - a.ratings.ehp);
    expect(plain.findIndex((b) => talismanOf(b) !== "main")).toBeGreaterThanOrEqual(450);
    expect(talismanOf(top(await solve({ inventory }, {})))).not.toBe("main");
  });

  it("stays within the filters", async () => {
    const best = top(await solve());
    const atk = best.finalStats.atk + 1;
    const rows = await solve({}, { statFilters: { atk: { min: atk } } });
    expect(rows.some((b) => b.gemsFor)).toBe(true);
    expect(rows.every((b) => b.finalStats.atk >= atk)).toBe(true);
    const hp = best.finalStats.hp - 1;
    expect((await solve({}, { statFilters: { hp: { max: hp } } })).every((b) => b.finalStats.hp <= hp)).toBe(true);
  });

  it("a Min on the column itself is met by the column's gems, rows scored again included; above their reach, nothing", async () => {
    const reach = top(await solve()).ratings.ehp;
    expect(top(await solve({ column: undefined })).ratings.ehp).toBeLessThan(reach);
    const filters = { ratingFilters: { ehp: { min: reach } } };
    expect(await solve({ column: undefined }, filters)).toEqual([]);
    const rows = await solve({}, filters);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((b) => b.gemsFor === "ehp" && b.ratings.ehp >= reach)).toBe(true);
    expect((await reevaluateBuilds(request({}, filters), rows)).map((b) => b.ratings.ehp)).toEqual(rows.map((b) => b.ratings.ehp));
    expect(await solve({}, { ratingFilters: { ehp: { min: reach * 1.01 } } })).toEqual([]);
    // Another bound still rules them out.
    expect(await solve({}, { ...filters, statFilters: { atk: { min: top(rows).finalStats.atk + 1 } } })).toEqual([]);
  });

  it("a CP bound the new gems miss leaves the build with the priority's", async () => {
    // One build kept by Score: the best EHP comes from the column's list alone.
    const rowsFor = async (cp?: { max: number }) => {
      const req = request({ topK: 1 }, cp ? { ratingFilters: { cp } } : {});
      const ctx = { req, ...precomputeContext(req) };
      const r = await solveChunk(ctx, 0, 1, 1);
      const raw = top(r.columnBuilds);
      return { raw, cp: finalizeBuilds(ctx, [raw], req.mode)[0]?.cp, out: finalizeBuilds(ctx, withGemsForColumn(ctx, r), req.mode) };
    };
    const free = await rowsFor();
    const same = (b: SolveBuild) => b.pieceUids.join() === free.raw.pieceUids.join();
    const swapped = free.out.find((b) => same(b) && b.gemsFor)!;
    expect(free.out.filter(same)).toEqual([swapped]);
    expect(swapped.cp!).toBeGreaterThan(free.cp!);
    const bounded = await rowsFor({ max: swapped.cp! - 1 });
    expect(bounded.out.filter(same).map((b) => b.gemsFor)).toEqual([undefined]);
  });

  it("DMG RED gems only when the priority asks for them; a stat it rejects never", async () => {
    expect((await solve()).some((b) => gemsOf(b).includes(RED))).toBe(false);
    expect(gemsOf(top(await solve({}, { priority: { atk: 3, dmgReduce: 1 } })))).toContain(RED);
    expect((await solve({}, { priority: { atk: 3, hp: -1 } })).some((b) => gemsOf(b).includes(HP))).toBe(false);
  });

  it("scored again on the same inventory: the same stats and gems", async () => {
    const rows = await solve();
    const again = await reevaluateBuilds(request({}, {}), rows);
    const shape = (list: readonly SolveBuild[]) => list.map((b) => [b.pieceUids.join(), b.gemsFor ?? "", b.score, b.cp, b.ratings.ehp, gemsOf(b).join()]).sort();
    expect(shape(again)).toEqual(shape(rows));
  });

  it("scored again without the gems it gained by: the row of the priority's, once (R-240)", async () => {
    const rows = await solve();
    const pieces = top(rows).pieceUids.join();
    expect(rows.filter((b) => b.pieceUids.join() === pieces)).toHaveLength(2);
    const noHp = { ...POOL, gear: POOL.gear.filter((g) => g.uid !== `spare-${HP}`) } as Inventory;
    const again = await reevaluateBuilds(request({ inventory: noHp }, {}), rows);
    const same = again.filter((b) => b.pieceUids.join() === pieces);
    expect(same).toHaveLength(1);
    expect(same[0]!.gemsFor).toBeUndefined();
  });

  it("the table's row says which column its gems follow (R-241)", async () => {
    const best = top(await solve());
    const row = (b: SolveBuild) => renderToStaticMarkup(createElement("table", null, createElement("tbody", null, createElement(ResultRow, {
      build: b, upg: 0, ranges: computeColumnRanges([b], []), statCols: [], ratingCols: [], showScore: false, showUpg: false, showWpn: false, showAcc: false,
      effects: undefined, setTags: undefined, index: 0, onSelect: () => {},
    }))));
    expect(row(best)).toMatch(/data-gems-for="ehp"[^>]*title="Gems picked for the best EHP\./);
    expect(row({ ...best, gemsFor: undefined })).not.toContain("data-gems-for");
  });

  it("the sheet, the CP and the team's buffs are the solver's own", async () => {
    // The priority on HP puts the same gems in: the two ways meet.
    for (const teamTalismanBuffs of [undefined, [{ stat: "hp", value: 900, percent: false }]] as Array<SolveRequest["teamTalismanBuffs"]>) {
      const ours = top(await solve({ ...(teamTalismanBuffs ? { teamTalismanBuffs } : {}) }));
      const theirs = (await solve({ column: undefined, ...(teamTalismanBuffs ? { teamTalismanBuffs } : {}) }, { priority: { hp: 3 } }))
        .find((b) => b.pieceUids.join() === ours.pieceUids.join())!;
      expect(gemsOf(theirs)).toEqual(gemsOf(ours));
      expect([ours.finalStats, ours.cp, ours.ratings]).toEqual([theirs.finalStats, theirs.cp, theirs.ratings]);
    }
  });
});
