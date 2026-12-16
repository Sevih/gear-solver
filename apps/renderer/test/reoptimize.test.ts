/**
 * « Re-optimize presets » (`lib/presets/reoptimize.ts`, demand 6): the queue
 * (in-game presets with a reference hero, unlocked; by hero rank then preset
 * rank), the pieces each solve leaves out (locked presets, Worklist claims of
 * heroes outside the pass, what an earlier preset keeps), the preview line,
 * its default checkbox, the Worklist entries (one per hero) and the panel.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { filterDefaults, type SolverFilters } from "../src/lib/solver/builderFilters.js";
import type { SolveBuild } from "../src/lib/solver/types.js";
import type { PresetRow } from "../src/lib/presets/presetRows.js";
import type { PresetEvalContext } from "../src/lib/presets/evaluate.js";
import type { MemberSolveRequest } from "../src/lib/teams/buildTeam.js";
import {
  chcFallsShort, chcFloorFilters, checkedByDefault, classMismatchReason, pickInRealRolls, realRollsFilters, reoptimizeHeroOf, previewPlan, claimedByOthers, lockedPresetPieces, reoptimizeEmptyReason, reoptimizeLine, reoptimizeQueue, reoptimizeWorklist, runPresetsReoptimize,
  storedPresetRule, withPresetRule, type ReoptimizeOutcome, type ReoptimizeTarget,
} from "../src/lib/presets/reoptimize.js";
import { ReoptimizePanel } from "../src/screens/presets/ReoptimizePanel.js";

const piece = (uid: string, slot: string, owner?: string) => ({ uid, slot, itemId: 1, name: null, main: [], subs: [], equippedBy: owner }) as unknown as GearPiece;
const row = (num: number, name: string, pieces: GearPiece[], localId?: string): PresetRow =>
  ({ preset: { num, name }, presentPieces: pieces, pieces: [], chaosPieces: [], wearerUids: [], missingCount: 0, sharedCount: 0, empty: pieces.length === 0, ...(localId ? { localId } : {}) }) as unknown as PresetRow;
const build = (uids: string[], cp = 1000): SolveBuild => ({
  pieceUids: [...uids, ...Array(8 - uids.length).fill("")], gemAllocation: { talisman: [], ee: [] },
  finalStats: {} as SolveBuild["finalStats"], ratings: {} as SolveBuild["ratings"], score: cp, cp, upg: 0,
});

describe("reoptimizeQueue", () => {
  const rows = [row(1, "PvP", []), row(2, "Raid", []), row(3, "Arena", []), row(4, "Locked", []), row(5, "Nobody", []), row(6, "Gone", []), row(7, "Mine", [], "l1")];
  const presetHeroes = {
    1: { referenceUid: "b", associatedUids: [] }, 2: { referenceUid: "a", associatedUids: [] }, 3: { referenceUid: "a", associatedUids: [] },
    4: { referenceUid: "a", associatedUids: [] }, 6: { referenceUid: "zz", associatedUids: [] }, 7: { referenceUid: "a", associatedUids: [] },
  };
  it("in-game, a reference hero in the roster, unlocked; by hero rank, then preset rank, then in-game order", () => {
    const q = reoptimizeQueue({
      rows, presetHeroes, locked: [4], heroPriority: { a: 1, b: 2 }, presetRank: { 3: 1, 2: 2 }, roster: new Set(["a", "b"]),
      rules: { 1: "ehps" }, defaultRule: (uid) => (uid === "a" ? "dmg" : "score"),
    });
    expect(q.map((t) => [t.presetNum, t.heroUid, t.rule])).toEqual([[3, "a", "dmg"], [2, "a", "dmg"], [1, "b", "ehps"]]);
    // Unranked heroes: the in-game order.
    const flat = reoptimizeQueue({ rows, presetHeroes, locked: [], heroPriority: {}, presetRank: {}, roster: new Set(["a", "b"]), rules: {}, defaultRule: () => "score" });
    expect(flat.map((t) => t.presetNum)).toEqual([1, 2, 3, 4]);
  });

  it("F1: no stored reference, a unique current wearer — the hero the card shows — is taken; two wearers, none", () => {
    const worn = (num: number, wearers: string[]) => ({ ...row(num, `P${num}`, []), wearerUids: wearers }) as PresetRow;
    const q = reoptimizeQueue({
      rows: [worn(1, ["a"]), worn(2, ["a", "b"]), worn(3, ["b"]), worn(4, ["zz"])], presetHeroes: { 3: { referenceUid: "a", associatedUids: [] } },
      locked: [], heroPriority: {}, presetRank: {}, roster: new Set(["a", "b"]), rules: {}, defaultRule: () => "score",
    });
    expect(q.map((t) => [t.presetNum, t.heroUid])).toEqual([[1, "a"], [3, "a"]]);
  });

  it("R-155: the card's Pick shows as soon as the card has a reference, picked or its unique wearer", () => {
    const src = readFileSync(new URL("../src/screens/presets/PresetsScreen.tsx", import.meta.url), "utf8");
    expect(src).toContain("const referenceUid = stored.referenceUid ?? suggested;");
    expect(src).toMatch(/\{onSetRule && referenceUid && \(\s*<RulePicker\s+rule=\{rule\}\s+fallback=\{defaultRuleOfClass\(heroes\.get\(referenceUid\)\?\.cls\)\}/);
  });

  it("F1: nothing to solve says why, before any click", () => {
    const roster = new Set(["a"]);
    expect(reoptimizeEmptyReason([row(1, "P", [])], {}, [], roster)).toMatch(/^No preset to re-optimize: pick a reference hero/);
    expect(reoptimizeEmptyReason([row(1, "P", [])], { 1: { referenceUid: "a", associatedUids: [] } }, [1], roster)).not.toBeNull();
    expect(reoptimizeEmptyReason([row(1, "P", [])], { 1: { referenceUid: "a", associatedUids: [] } }, [], roster)).toBeNull();
  });

  it("a stored rule, cleared back to the class default; a bad one reads as none", () => {
    const r = withPresetRule({}, 2, "ehp");
    expect(storedPresetRule(r, 2)).toBe("ehp");
    expect(withPresetRule(r, 2, null)).toEqual({});
    expect(storedPresetRule({ 2: "best" } as never, 2)).toBeNull();
  });
});

describe("runPresetsReoptimize", () => {
  const targets: ReoptimizeTarget[] = [
    { presetNum: 2, presetName: "Raid", heroUid: "a", rule: "dmg" },
    { presetNum: 1, presetName: "PvP", heroUid: "b", rule: "ehp" },
    { presetNum: 3, presetName: "Arena", heroUid: "c", rule: "score" },
  ];
  it("each solve leaves out the pass's exclusions and what the presets before keep: their new outfit, else their current one", async () => {
    const calls: MemberSolveRequest[] = [];
    const out = await runPresetsReoptimize({
      targets,
      excluded: new Set(["locked1"]),
      claims: { q1: "a", q2: "c" },
      presetPieces: new Map([[2, [piece("w2", "weapon")]], [1, [piece("w1", "weapon"), piece("e1", "exclusive")]], [3, []]]),
      filtersOf: async (t): Promise<{ filters: SolverFilters } | { reason: string }> =>
        (t.heroUid === "b" ? { reason: "No reco" } : { filters: { ...filterDefaults("classic", false), priority: t.heroUid === "a" ? { atk: 1 } : {} } }),
      solve: async (req) => { calls.push(req); return req.heroUid === "a" ? { build: build(["w9", "h9"]), reason: null } : { build: null, reason: "Weapon: 0 pieces after filters" }; },
      shouldStop: () => false,
    });
    expect(calls.map((c) => [c.heroUid, [...c.exclusion].sort(), c.mode, c.rule])).toEqual([
      // A Worklist claim of another hero is left out, never the hero's own.
      ["a", ["locked1", "q2"], "score", "dmg"],
      // b had no filters (no solve) and keeps its current weapon; the EE stays the hero's.
      ["c", ["h9", "locked1", "q1", "w1", "w9"], "cp", "score"],
    ]);
    expect(out.map((o) => [o.presetNum, o.build ? "build" : o.reason])).toEqual([[2, "build"], [1, "No reco"], [3, "Weapon: 0 pieces after filters"]]);
    expect(out[0]!.priority).toEqual({ atk: 1 });
    expect(out.map((o) => o.adopted)).toEqual([true, false, false]);
  });

  it("R-141: a new outfit the pass doesn't adopt leaves the preset as it is, its current pieces held for the presets after", async () => {
    const calls: MemberSolveRequest[] = [];
    const out = await runPresetsReoptimize({
      targets: targets.slice(0, 2),
      excluded: new Set(),
      presetPieces: new Map([[2, [piece("w1", "weapon")]], [1, []]]),
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      // Preset 2 (hero a, rank 1) wears w1 and gets w2, worse on its rule.
      solve: async (req) => { calls.push(req); return { build: build([req.heroUid === "a" ? "w2" : "w3"]), reason: null }; },
      judge: (o) => o.heroUid !== "a",
      shouldStop: () => false,
    });
    expect(out.map((o) => o.adopted)).toEqual([false, true]);
    expect([...calls[1]!.exclusion]).toEqual(["w1"]);
  });

  it("CHC kept (sevih 16/12): a preset at 100 % solved with no build says why; with one, the outcome carries the floor", async () => {
    const out = await runPresetsReoptimize({
      targets: targets.slice(0, 2),
      excluded: new Set(),
      presetPieces: new Map(),
      filtersOf: async (t) => (t.heroUid === "a"
        ? { filters: filterDefaults("classic", false), floored: chcFloorFilters(filterDefaults("classic", false), 100, false)! }
        : { filters: filterDefaults("classic", false) }),
      solve: async (req) => (req.heroUid === "a" ? { build: null, reason: "No result" } : { build: build(["w3"]), reason: null }),
      shouldStop: () => false,
    });
    expect(out[0]!.reason).toBe("No outfit keeps CHC at 100%, as the current one does (No result)");
    expect(out[0]!.chcKept).toBe(true);
    expect(out[1]!.chcKept).toBeUndefined();
  });

  it("R-157: a 100 % CHC preset that lost a piece and finds nothing at 100 % is solved again without the floor and adopted", async () => {
    const calls: MemberSolveRequest[] = [];
    const base = filterDefaults("classic", false);
    const out = await runPresetsReoptimize({
      targets: [{ presetNum: 1, presetName: "P1", heroUid: "b", rule: "dmg" }, { presetNum: 2, presetName: "P2", heroUid: "a", rule: "dmg" }],
      excluded: new Set(),
      presetPieces: new Map([[1, []], [2, [piece("w1", "weapon")]]]),
      filtersOf: async (t) => (t.heroUid === "a" ? { filters: base, floored: chcFloorFilters(base, 100, false)! } : { filters: base }),
      // P1 takes P2's weapon; without it, nothing reaches 100 % for P2.
      solve: async (req) => {
        calls.push(req);
        if (req.heroUid === "b") return { build: build(["w1"]), reason: null };
        return req.filters.statFilters.critRate?.min === 100 ? { build: null, reason: "No result" } : { build: build(["w2"]), reason: null };
      },
      // P1 adopted; P2's new outfit is worse on its rule, adopted for the lost weapon.
      judge: (o) => o.heroUid === "b",
      shouldStop: () => false,
    });
    expect(calls.map((c) => [c.heroUid, c.filters.statFilters.critRate?.min ?? null])).toEqual([["b", null], ["a", 100], ["a", null]]);
    expect(out[1]).toMatchObject({ adopted: true, chcDropped: true, lost: [{ uid: "w1", by: "P1" }], reason: null });
    expect(out[1]!.chcKept).toBeUndefined();
  });

  it("R-157: a preset that lost nothing stays as it is when nothing reaches 100 %: no second solve", async () => {
    const calls: MemberSolveRequest[] = [];
    const base = filterDefaults("classic", false);
    const out = await runPresetsReoptimize({
      targets: [{ presetNum: 2, presetName: "P2", heroUid: "a", rule: "dmg" }],
      excluded: new Set(),
      presetPieces: new Map([[2, [piece("w1", "weapon")]]]),
      filtersOf: async () => ({ filters: base, floored: chcFloorFilters(base, 100, false)! }),
      solve: async (req) => { calls.push(req); return { build: null, reason: "No result" }; },
      shouldStop: () => false,
    });
    expect(calls).toHaveLength(1);
    expect(out[0]).toMatchObject({ adopted: false, chcKept: true });
  });

  it("R-142: a hero that can't crit, the outfit and reco weighing crit alone, is solved by CP", async () => {
    const calls: MemberSolveRequest[] = [];
    await runPresetsReoptimize({
      targets: targets.slice(0, 2), excluded: new Set(), presetPieces: new Map(),
      filtersOf: async () => ({ filters: { ...filterDefaults("classic", false), priority: { critRate: 3, critDmg: 2 } } }),
      solve: async (req) => { calls.push(req); return { build: null, reason: "none" }; },
      cannotCrit: (uid) => uid === "a",
      shouldStop: () => false,
    });
    expect(calls.map((c) => [c.heroUid, c.mode])).toEqual([["a", "cp"], ["b", "score"]]);
  });

  it("R-144: a preset that lost a piece to one adopted before it takes its new outfit, even worse; Apply keeps the order", async () => {
    const rankTargets: ReoptimizeTarget[] = [
      { presetNum: 1, presetName: "Rank1", heroUid: "a", rule: "dmg" },
      { presetNum: 2, presetName: "Rank2", heroUid: "b", rule: "dmg" },
    ];
    const ctx = { inventory: { gear: [piece("w1", "weapon"), piece("w2", "weapon"), piece("w3", "weapon")], characters: [], presets: [] } as unknown as Inventory, game: null, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
    const presetPieces = new Map([[1, [piece("w1", "weapon")]], [2, [piece("w2", "weapon")]]]);
    const run = (judge: (o: { heroUid: string }) => boolean) => runPresetsReoptimize({
      targets: rankTargets, excluded: new Set(), presetPieces,
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      // Rank1 (w1, 50) takes w2 (100), Rank2's; Rank2, without w2, finds only w3 (80).
      solve: async (req) => ({ build: build([req.exclusion.has("w2") ? "w3" : "w2"]), reason: null }),
      judge, shouldStop: () => false,
    });
    const out = await run((o) => o.heroUid === "a");
    expect(out.map((o) => [o.presetName, o.adopted, o.lost])).toEqual([["Rank1", true, []], ["Rank2", true, [{ uid: "w2", by: "Rank1" }]]]);
    const rows = [row(1, "Rank1", [piece("w1", "weapon")]), row(2, "Rank2", [piece("w2", "weapon")])];
    const lines = out.map((o, i) => reoptimizeLine(o, rows[i], ctx));
    const plan = previewPlan(lines, {});
    expect([...plan.applied]).toEqual([1, 2]);
    expect(plan.byNum.get(2)).toMatchObject({ checked: true, lostNote: "Lost its Weapon to Rank1" });
    // Rank2 unchecked by hand: it holds w2 from the lines after it only, Rank1 still takes it.
    const unticked = previewPlan(lines, { 2: false });
    expect([...unticked.applied]).toEqual([1]);
    expect(unticked.byNum.get(2)!.lostNote).toBe("Lost its Weapon to Rank1");
    // R-145: the taker unchecked by hand: Rank2 loses nothing, judged worse, stays as it is.
    const noTaker = previewPlan(lines, { 1: false });
    expect([...noTaker.applied]).toEqual([]);
    expect(noTaker.byNum.get(2)).toMatchObject({ checked: false, lostNote: null });
    // R-141 still: Rank1 not adopted keeps w1, which Rank2 then never gets.
    const kept = await run(() => false);
    expect(kept.map((o) => [o.adopted, o.lost])).toEqual([[false, []], [false, []]]);
  });

  it("R-145: a second preset of a hero already adopted takes nothing in the pass, nor at Apply", async () => {
    const xy: ReoptimizeTarget[] = [
      { presetNum: 1, presetName: "X1", heroUid: "x", rule: "dmg" },
      { presetNum: 2, presetName: "X2", heroUid: "x", rule: "dmg" },
      { presetNum: 3, presetName: "Y", heroUid: "y", rule: "dmg" },
    ];
    const pieces = new Map([[1, [piece("w1", "weapon")]], [2, [piece("w2", "weapon")]], [3, [piece("w5", "weapon")]]]);
    const out = await runPresetsReoptimize({
      targets: xy, excluded: new Set(), presetPieces: pieces,
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      // X1 → w1b, X2 → w5 (Y's weapon, 100); Y without w5 would find w6 (60).
      solve: async (req) => ({ build: build([req.heroUid === "y" ? (req.exclusion.has("w5") ? "w6" : "w5") : req.exclusion.has("w1b") ? "w5" : "w1b"]), reason: null }),
      judge: (o) => o.heroUid === "x",
      shouldStop: () => false,
    });
    expect(out.map((o) => [o.presetName, o.judged, o.adopted, o.lost.length])).toEqual([["X1", true, true, 0], ["X2", true, false, 0], ["Y", false, false, 0]]);
    expect(out[2]!.build!.pieceUids[0]).toBe("w5");
    const ctx = { inventory: { gear: ["w1", "w1b", "w2", "w5", "w6"].map((u) => piece(u, "weapon")), characters: [], presets: [] } as unknown as Inventory, game: null, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
    const lines = out.map((o, i) => reoptimizeLine(o, row(o.presetNum, o.presetName, pieces.get(i + 1)!), ctx));
    const plan = previewPlan(lines, {});
    expect([...plan.applied]).toEqual([1]);
    expect(plan.byNum.get(2)).toMatchObject({ checked: false, sameHero: false });
    expect(plan.byNum.get(3)).toMatchObject({ checked: false, lostNote: null });
    // X2 checked by hand: left out as the same hero, and Y keeps w5.
    const forced = previewPlan(lines, { 2: true });
    expect(forced.byNum.get(2)).toMatchObject({ checked: true, applied: false, sameHero: true });
    expect(forced.byNum.get(3)!.lostNote).toBeNull();
  });

  it("R-146: a piece another preset of the same hero takes isn't lost", async () => {
    const twin: ReoptimizeTarget[] = [
      { presetNum: 1, presetName: "X1", heroUid: "x", rule: "dmg" },
      { presetNum: 2, presetName: "X2", heroUid: "x", rule: "dmg" },
    ];
    // X1 and X2 share w1; X1 keeps it in its new outfit.
    const pieces = new Map([[1, [piece("w1", "weapon")]], [2, [piece("w1", "weapon"), piece("h2", "helmet")]]]);
    const out = await runPresetsReoptimize({
      targets: twin, excluded: new Set(), presetPieces: pieces,
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      solve: async (req) => ({ build: build([req.heroUid === "x" && !req.exclusion.has("w1") ? "w1" : "w9", "h2"]), reason: null }),
      judge: () => true, shouldStop: () => false,
    });
    expect(out[1]!.lost).toEqual([]);
    const ctx = { inventory: { gear: [piece("w1", "weapon"), piece("w9", "weapon"), piece("h2", "helmet")], characters: [], presets: [] } as unknown as Inventory, game: null, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
    const lines = out.map((o) => reoptimizeLine(o, row(o.presetNum, o.presetName, [...pieces.get(o.presetNum)!]), ctx));
    expect(previewPlan(lines, {}).byNum.get(2)!.lostNote).toBeNull();
  });

  it("Cancel stops before the next preset", async () => {
    let n = 0;
    const out = await runPresetsReoptimize({
      targets, excluded: new Set(), presetPieces: new Map(),
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      solve: async () => ({ build: build(["w1"]), reason: null }),
      shouldStop: () => n++ >= 1,
    });
    expect(out.map((o) => o.presetNum)).toEqual([2]);
  });

  it("locked presets' pieces and the Worklist claims of heroes outside the pass", () => {
    const rows = [row(1, "A", [piece("w1", "weapon"), piece("e1", "exclusive")]), row(2, "B", [piece("w2", "weapon")]), row(1, "Local", [piece("w3", "weapon")], "l1")];
    expect([...lockedPresetPieces(rows, [1])]).toEqual(["w1"]);
    expect(claimedByOthers({ p1: "a", p2: "x" }, "a")).toEqual(["p2"]);
  });
});

describe("preview and Apply", () => {
  const inventory = {
    gear: [piece("w1", "weapon", "a"), piece("w2", "weapon"), piece("h2", "helmet", "b"), piece("w3", "weapon")],
    characters: [{ uid: "a", charId: 1, fusionCharId: 0 }, { uid: "b", charId: 2, fusionCharId: 0 }],
    presets: [],
  } as unknown as Inventory;
  const game = { characters: {}, equipment: {}, gems: {} } as unknown as GameData;
  const ctx = { inventory, game, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
  const outcome = (presetNum: number, heroUid: string, uids: string[] | null, judged = uids != null): ReoptimizeOutcome => ({
    presetNum, presetName: `P${presetNum}`, heroUid, rule: "dmg", priority: {},
    build: uids ? build(uids) : null, reason: uids ? null : "No result", judged, adopted: judged, lost: [],
  });

  it("pieces changed: the new outfit's pieces the preset doesn't hold; checked when it changes something and does no worse", () => {
    const line = reoptimizeLine(outcome(1, "a", ["w2", "h2"]), row(1, "P1", [piece("w1", "weapon"), piece("h2", "helmet", "b")]), ctx);
    expect(line.changed).toBe(1);
    expect(checkedByDefault(line)).toBe(true);
    expect(checkedByDefault({ ...line, before: 10, after: 9 })).toBe(false);
    expect(checkedByDefault({ ...line, changed: 0 })).toBe(false);
    expect(checkedByDefault(reoptimizeLine(outcome(2, "a", null), undefined, ctx))).toBe(false);
  });

  it("CHC kept: a new outfit below 100 % in real rolls stays unchecked; at 100 % it goes", () => {
    const line = reoptimizeLine(outcome(1, "a", ["w2", "h2"]), row(1, "P1", [piece("w1", "weapon"), piece("h2", "helmet", "b")]), ctx);
    expect(line.chcKept).toBe(false);
    expect(chcFallsShort({ chcKept: true, chcAfter: 97.5 })).toBe(true);
    expect(checkedByDefault({ ...line, chcKept: true, chcAfter: 97.5 })).toBe(false);
    expect(checkedByDefault({ ...line, chcKept: true, chcAfter: 100 })).toBe(true);
  });

  it("R-141: Apply leaves out a checked line taking a piece of a preset that stays as it is, until nothing changes", () => {
    const rowOf = (num: number, uids: string[]) => row(num, `P${num}`, uids.map((u) => piece(u, u.startsWith("w") ? "weapon" : "helmet")));
    const lines = [
      reoptimizeLine(outcome(1, "a", ["w2"], false), rowOf(1, ["w1"]), ctx),
      reoptimizeLine(outcome(2, "b", ["w1"]), rowOf(2, ["w3"]), ctx),
      reoptimizeLine(outcome(3, "c", ["w3"]), rowOf(3, []), ctx),
      reoptimizeLine(outcome(4, "d", ["h2"]), rowOf(4, ["h1"]), ctx),
    ];
    expect(lines[0]!.currentUids).toEqual(["w1"]);
    expect(lines[1]!.newUids).toEqual(["w1"]);
    // P1 unchecked keeps w1: P2 after it is left out, so P2 keeps w3, which P3 then can't take.
    const plan = previewPlan(lines, {});
    expect([...plan.applied]).toEqual([4]);
    expect([1, 2, 3].map((n) => plan.byNum.get(n)!.conflict)).toEqual([null, "P1", "P2"]);
    // P1 checked by hand: nothing collides.
    expect([...previewPlan(lines, { 1: true }).applied]).toEqual([1, 2, 3, 4]);
  });

  it("one Worklist entry per hero, in pass order; a second preset of the same hero and an outfit already worn left out", () => {
    const lines = [
      reoptimizeLine(outcome(1, "a", ["w2"]), row(1, "P1", []), ctx),
      reoptimizeLine(outcome(2, "a", ["w3"]), row(2, "P2", []), ctx),
      reoptimizeLine(outcome(3, "b", ["h2"]), row(3, "P3", []), ctx),
    ];
    let n = 0;
    const r = reoptimizeWorklist(lines, new Set([1, 2, 3]), inventory, game, () => `e${++n}`, 7);
    expect(r.entries.map((e) => [e.id, e.heroUid, e.mode, e.createdAt])).toEqual([["e1", "a", "preset", 7]]);
    expect(r.sameHero).toEqual([2]);
    expect(r.unchanged).toEqual([3]);
    expect(reoptimizeWorklist(lines, new Set([2]), inventory, game, () => "x", 0).entries.map((e) => e.heroUid)).toEqual(["a"]);
  });

  it("R-157: the preview says the CHC dropped on an outfit adopted for a lost piece, never « stays as it is »", () => {
    const hook = {
      pass: null, runId: 1, blocked: null, onStart: () => {}, onCancel: () => {}, onClose: () => {}, onApply: () => {},
      outcomes: [outcome(1, "b", ["w1"]), { ...outcome(2, "a", ["w2"], false), chcDropped: true }] as ReoptimizeOutcome[],
    };
    const html = renderToStaticMarkup(createElement(ReoptimizePanel, {
      hook, rows: [row(1, "P1", []), row(2, "P2", [piece("w1", "weapon", "a")])], ctx, inventory, game, heroName: (uid: string) => uid,
    }));
    expect(html).toContain("CHC no longer at 100%: no outfit keeps it without the lost piece · Lost its Weapon to P1: its new outfit is kept");
    expect(html).not.toContain("stays as it is");
  });

  it("the panel: progress and Cancel during the pass, then the preview with Apply", () => {
    const hook = { pass: null, outcomes: [outcome(1, "a", ["w2"]), outcome(2, "b", null)] as ReoptimizeOutcome[] | null, runId: 1, blocked: null, onStart: () => {}, onCancel: () => {}, onClose: () => {}, onApply: () => {} };
    const render = (h: typeof hook | (Omit<typeof hook, "pass"> & { pass: { index: number; total: number; presetName: string; stopping: boolean } })) =>
      renderToStaticMarkup(createElement(ReoptimizePanel, { hook: h, rows: [row(1, "P1", []), row(2, "P2", [])], ctx, inventory, game, heroName: (uid: string) => uid.toUpperCase() }));
    const html = render(hook);
    expect(html).toContain("Apply (1)");
    // R-143: the preset itself is saved again in-game.
    expect(html).toContain("save the preset again in-game");
    expect(html).toContain("Damage");
    expect(html).toContain("No result");
    expect(html.match(/type="checkbox"/g)).toHaveLength(1);
    const running = render({ ...hook, pass: { index: 1, total: 3, presetName: "P2", stopping: false } });
    expect(running).toContain("Solving 2 of 3 — P2");
    expect(running).toContain(">Cancel<");
    expect(running).not.toContain("Apply (");
    expect(render({ ...hook, outcomes: null })).toBe("");
  });
});

describe("chcFloorFilters", () => {
  const base = { ...filterDefaults("classic", false), statFilters: { spd: { min: 150 }, critRate: { min: 80, max: 100 } } };

  it("100 % today: CHC ≥ 100 on top of the hero's filters, the SPD minimum and the CHC max untouched", () => {
    expect(chcFloorFilters(base, 100, false)!.statFilters).toEqual({ spd: { min: 150 }, critRate: { min: 100, max: 100 } });
    expect(chcFloorFilters(filterDefaults("classic", false), 100, false)!.statFilters).toEqual({ critRate: { min: 100 } });
  });
  it("below 100 %, unknown, or a hero who can't crit: no floor", () => {
    expect(chcFloorFilters(base, 99.9, false)).toBeNull();
    expect(chcFloorFilters(base, null, false)).toBeNull();
    expect(chcFloorFilters(base, 100, true)).toBeNull();
  });
});

describe("the preset's class (sevih 16/12: Striker 1 and Demiurge Luna)", () => {
  const classed = (uid: string, slot: string, cls: string | null) => ({ ...piece(uid, slot), classLimit: cls }) as unknown as GearPiece;
  const striker = row(1, "Striker 1", [classed("w", "weapon", "CCT_ATTACKER"), classed("a", "accessory", "CCT_ATTACKER"), classed("h", "helmet", null)]);
  const cls: Record<string, string> = { luna: "CCT_MAGE", lambda: "CCT_ATTACKER" };
  const classOf = (uid: string) => cls[uid] ?? null;

  it("a hero of another class can't wear the preset's weapon and accessory: said in words", () => {
    expect(classMismatchReason(striker, "Demiurge Luna", "CCT_MAGE")).toBe("Demiurge Luna (Mage) can't wear this preset's Striker weapon and accessory");
    expect(classMismatchReason(striker, "Lambda", "CCT_ATTACKER")).toBeNull();
    expect(classMismatchReason(striker, "Someone", null)).toBeNull();
  });
  it("the current wearer of another class is never taken; one of its class is", () => {
    const worn = (uid: string) => ({ ...striker, wearerUids: [uid] }) as PresetRow;
    expect(reoptimizeHeroOf(worn("luna"), {}, new Set(), new Set(["luna"]), classOf)).toBeNull();
    expect(reoptimizeHeroOf(worn("lambda"), {}, new Set(), new Set(["lambda"]), classOf)).toBe("lambda");
  });
  it("a reference picked of another class gets its line, with the reason, and no solve", async () => {
    const targets = reoptimizeQueue({
      rows: [striker], presetHeroes: { 1: { referenceUid: "luna", associatedUids: [] } }, locked: [], heroPriority: {}, presetRank: {},
      roster: new Set(["luna"]), rules: {}, defaultRule: () => "dmg", classOf, nameOf: () => "Demiurge Luna",
    });
    expect(targets).toEqual([{ presetNum: 1, presetName: "Striker 1", heroUid: "luna", rule: "dmg", blocked: "Demiurge Luna (Mage) can't wear this preset's Striker weapon and accessory" }]);
    let solved = 0;
    const out = await runPresetsReoptimize({
      targets, excluded: new Set(), presetPieces: new Map([[1, striker.presentPieces]]),
      filtersOf: async () => { solved++; return { filters: filterDefaults("classic", false) }; },
      solve: async () => { solved++; return { build: null, reason: null }; },
      shouldStop: () => false,
    });
    expect(solved).toBe(0);
    expect(out[0]).toMatchObject({ build: null, adopted: false, reason: "Demiurge Luna (Mage) can't wear this preset's Striker weapon and accessory" });
  });
});

describe("R-159: an outfit solved without the CHC floor goes only for its lost piece", () => {
  const ctx = { inventory: { gear: [piece("w1", "weapon"), piece("w2", "weapon"), piece("w3", "weapon")], characters: [], presets: [] } as unknown as Inventory, game: null, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
  const outcome = (presetNum: number, heroUid: string, uids: string[], extra: Partial<ReoptimizeOutcome> = {}): ReoptimizeOutcome => ({
    presetNum, presetName: `P${presetNum}`, heroUid, rule: "dmg", priority: {}, build: build(uids), reason: null, judged: true, adopted: true, lost: [], ...extra,
  });
  const rows = [row(1, "P1", []), row(2, "P2", [piece("w1", "weapon")])];

  it("never checked by default; checked while its piece is lost, unchecked once the preset that took it is", () => {
    const lines = [reoptimizeLine(outcome(1, "b", ["w1"]), rows[0], ctx), reoptimizeLine(outcome(2, "a", ["w2"], { chcDropped: true }), rows[1], ctx)];
    expect(checkedByDefault(lines[1]!)).toBe(false);
    // As the pass judges it: not judged, adopted for the lost piece only.
    const judged = lines.map((l) => ({ ...l, judged: checkedByDefault(l) }));
    expect(previewPlan(judged, {}).byNum.get(2)).toMatchObject({ checked: true, applied: true });
    expect(previewPlan(judged, { 1: false }).byNum.get(2)).toMatchObject({ checked: false, applied: false, lostNote: null });
  });

  it("a Cancel during the floored solve stops before the second one", async () => {
    let stop = false;
    const calls: MemberSolveRequest[] = [];
    const base = filterDefaults("classic", false);
    await runPresetsReoptimize({
      targets: [{ presetNum: 1, presetName: "P1", heroUid: "b", rule: "dmg" }, { presetNum: 2, presetName: "P2", heroUid: "a", rule: "dmg" }],
      excluded: new Set(), presetPieces: new Map([[1, []], [2, [piece("w1", "weapon")]]]),
      filtersOf: async (t) => (t.heroUid === "a" ? { filters: base, floored: chcFloorFilters(base, 100, false)! } : { filters: base }),
      solve: async (req) => {
        calls.push(req);
        if (req.heroUid === "b") return { build: build(["w1"]), reason: null };
        stop = true;
        return { build: null, reason: "No result" };
      },
      shouldStop: () => stop,
    });
    expect(calls.map((c) => c.heroUid)).toEqual(["b", "a"]);
  });
});

describe("today's stats (sevih 16/12: Skadi 701 k → 575 k)", () => {
  it("the pass solves in real rolls: no reforge projection, no Transistone potential, the rest as is", () => {
    const base = { ...filterDefaults("classic", true), statFilters: { spd: { min: 150 } } };
    const real = realRollsFilters(base);
    expect(real.options).toEqual({ ...base.options, reforgeMode: "disable", rerollPotential: false });
    expect(real.statFilters).toEqual({ spd: { min: 150 } });
  });

  it("each solve carries the pass's pick, made for its preset and its priority", async () => {
    const seen: Array<[number, unknown]> = [];
    const picks: Array<MemberSolveRequest["pick"]> = [];
    const chosen = build(["w9"]);
    const out = await runPresetsReoptimize({
      targets: [{ presetNum: 2, presetName: "P2", heroUid: "a", rule: "dmg" }],
      excluded: new Set(), presetPieces: new Map(),
      filtersOf: async () => ({ filters: { ...filterDefaults("classic", false), priority: { hp: 2 } } }),
      pick: (t, priority) => { seen.push([t.presetNum, priority]); return () => chosen; },
      solve: async (req) => { picks.push(req.pick); return { build: req.pick!([build(["w1"]), chosen]), reason: null }; },
      shouldStop: () => false,
    });
    expect(seen).toEqual([[2, { hp: 2 }]]);
    expect(picks[0]).toBeTypeOf("function");
    expect(out[0]!.build).toBe(chosen);
  });

  it("pickInRealRolls: none without builds; the first when no build can be read", () => {
    const ctx = { inventory: { gear: [], characters: [], presets: [] } as unknown as Inventory, game: null, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
    expect(pickInRealRolls([], "a", "dmg", {}, ctx)).toBeNull();
    const first = build(["w1"]);
    expect(pickInRealRolls([first, build(["w2"])], "a", "dmg", {}, ctx)).toBe(first);
  });

  it("the team solver honours a request's pick over pickByRule", () => {
    const src = readFileSync(new URL("../src/lib/teams/teamSolver.ts", import.meta.url), "utf8");
    expect(src).toContain("pending?.pick ? pending.pick(builds) : pickByRule(builds, pending?.rule ?? \"score\")");
  });
});

describe("Associated heroes of the preset's class (sevih 16/12)", () => {
  it("the Associated picker offers only the preset's class; a stored one of another class is flagged", () => {
    const src = readFileSync(new URL("../src/screens/presets/PresetsScreen.tsx", import.meta.url), "utf8");
    expect(src).toContain("const candidates = roster.filter((c) => c.uid !== referenceUid && !associatedUids.includes(c.uid) && (!gearClass || heroes.get(c.uid)?.cls === gearClass));");
    expect(src).toContain("data-associated-mismatch");
  });
});
