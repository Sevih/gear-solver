/**
 * « Re-optimize presets » (`lib/presets/reoptimize.ts`, demand 6): the queue
 * (in-game presets with a reference hero; by hero rank then preset
 * rank), the pieces each solve leaves out (Worklist claims of
 * heroes outside the pass, what an earlier preset keeps), the pass step by
 * step (Apply / Skip / Stop on each preset), the line, the recommended
 * button, the Worklist entry and the window.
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
  canApply, chcFallsShort, chcFloorFilters, checkedByDefault, classMismatchReason, lostNote, pickInRealRolls, presetBaseFilters, realRollsFilters, reoptimizeHeroOf, claimedByOthers, reoptimizeEmptyReason, reoptimizeEntry, reoptimizeLine, reoptimizeQueue, runPresetsReoptimize,
  storedPresetRule, withPresetRule, type ReoptimizeDecision, type ReoptimizeOutcome, type ReoptimizeRecord, type ReoptimizeTarget,
} from "../src/lib/presets/reoptimize.js";
import { ReoptimizeWindow, type ReoptimizeHook } from "../src/screens/presets/ReoptimizeWindow.js";
import type { ReoptimizeState } from "../src/screens/presets/useReoptimizePresets.js";

const piece = (uid: string, slot: string, owner?: string) => ({ uid, slot, itemId: 1, name: null, main: [], subs: [], equippedBy: owner }) as unknown as GearPiece;
const row = (num: number, name: string, pieces: GearPiece[], localId?: string): PresetRow =>
  ({ preset: { num, name }, presentPieces: pieces, pieces: [], chaosPieces: [], wearerUids: [], missingCount: 0, sharedCount: 0, empty: pieces.length === 0, ...(localId ? { localId } : {}) }) as unknown as PresetRow;
const build = (uids: string[], cp = 1000): SolveBuild => ({
  pieceUids: [...uids, ...Array(8 - uids.length).fill("")], gemAllocation: { talisman: [], ee: [] },
  finalStats: {} as SolveBuild["finalStats"], ratings: {} as SolveBuild["ratings"], score: cp, cp, upg: 0,
});
/** The player's answer: Apply where `f` says so, Skip else. */
const applyIf = (f: (o: ReoptimizeOutcome) => boolean) => (o: ReoptimizeOutcome): ReoptimizeDecision => (f(o) ? "apply" : "skip");
const applyAll = () => "apply" as const;

describe("reoptimizeQueue", () => {
  const rows = [row(1, "PvP", []), row(2, "Raid", []), row(3, "Arena", []), row(4, "Fourth", []), row(5, "Nobody", []), row(6, "Gone", []), row(7, "Mine", [], "l1")];
  const presetHeroes = {
    1: { referenceUid: "b", associatedUids: [] }, 2: { referenceUid: "a", associatedUids: [] }, 3: { referenceUid: "a", associatedUids: [] },
    4: { referenceUid: "a", associatedUids: [] }, 6: { referenceUid: "zz", associatedUids: [] }, 7: { referenceUid: "a", associatedUids: [] },
  };
  it("in-game, a reference hero in the roster; by hero rank, then preset rank, then in-game order", () => {
    const q = reoptimizeQueue({
      rows, presetHeroes, heroPriority: { a: 1, b: 2 }, presetRank: { 3: 1, 2: 2 }, roster: new Set(["a", "b"]),
      rules: { 1: "ehps" }, defaultRule: (uid) => (uid === "a" ? "dmg" : "score"),
    });
    expect(q.map((t) => [t.presetNum, t.heroUid, t.rule])).toEqual([[3, "a", "dmg"], [2, "a", "dmg"], [4, "a", "dmg"], [1, "b", "ehps"]]);
    // Unranked heroes: the in-game order.
    const flat = reoptimizeQueue({ rows, presetHeroes, heroPriority: {}, presetRank: {}, roster: new Set(["a", "b"]), rules: {}, defaultRule: () => "score" });
    expect(flat.map((t) => t.presetNum)).toEqual([1, 2, 3, 4]);
  });

  it("F1: no stored reference, a unique current wearer — the hero the card shows — is taken; two wearers, none", () => {
    const worn = (num: number, wearers: string[]) => ({ ...row(num, `P${num}`, []), wearerUids: wearers }) as PresetRow;
    const q = reoptimizeQueue({
      rows: [worn(1, ["a"]), worn(2, ["a", "b"]), worn(3, ["b"]), worn(4, ["zz"])], presetHeroes: { 3: { referenceUid: "a", associatedUids: [] } },
      heroPriority: {}, presetRank: {}, roster: new Set(["a", "b"]), rules: {}, defaultRule: () => "score",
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
    expect(reoptimizeEmptyReason([row(1, "P", [])], {}, roster)).toMatch(/^No preset to re-optimize: pick a reference hero/);
    expect(reoptimizeEmptyReason([row(1, "P", [])], { 1: { referenceUid: "a", associatedUids: [] } }, roster)).toBeNull();
  });

  it("a stored rule, cleared back to the class default; a bad one reads as none", () => {
    const r = withPresetRule({}, 2, "ehp");
    expect(storedPresetRule(r, 2)).toBe("ehp");
    expect(withPresetRule(r, 2, null)).toEqual({});
    expect(storedPresetRule({ 2: "best" } as never, 2)).toBeNull();
  });
});

describe("runPresetsReoptimize, step by step", () => {
  const targets: ReoptimizeTarget[] = [
    { presetNum: 2, presetName: "Raid", heroUid: "a", rule: "dmg" },
    { presetNum: 1, presetName: "PvP", heroUid: "b", rule: "ehp" },
    { presetNum: 3, presetName: "Arena", heroUid: "c", rule: "score" },
  ];
  it("each solve leaves out the pass's exclusions and what the presets before keep: their new outfit when applied, else their current one", async () => {
    const calls: MemberSolveRequest[] = [];
    const out = await runPresetsReoptimize({
      targets,
      excluded: new Set(["locked1"]),
      claims: { q1: "a", q2: "c" },
      presetPieces: new Map([[2, [piece("w2", "weapon")]], [1, [piece("w1", "weapon"), piece("e1", "exclusive")]], [3, []]]),
      filtersOf: async (t): Promise<{ filters: SolverFilters } | { reason: string }> =>
        (t.heroUid === "b" ? { reason: "No reco" } : { filters: { ...filterDefaults("classic", false), priority: t.heroUid === "a" ? { atk: 1 } : {} } }),
      solve: async (req) => { calls.push(req); return req.heroUid === "a" ? { build: build(["w9", "h9"]), reason: null } : { build: null, reason: "Weapon: 0 pieces after filters" }; },
      decide: applyAll,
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
    // « apply » on a preset without a new outfit counts as « skip ».
    expect(out.map((o) => o.decision)).toEqual(["apply", "skip", "skip"]);
  });

  it("each preset waits for its answer before the next is solved", async () => {
    const order: string[] = [];
    await runPresetsReoptimize({
      targets: targets.slice(0, 2), excluded: new Set(), presetPieces: new Map(),
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      solve: async (req) => { order.push(`solve ${req.heroUid}`); return { build: build(["w1"]), reason: null }; },
      decide: async (o, index): Promise<ReoptimizeDecision> => { order.push(`decide ${o.heroUid} #${index}`); await Promise.resolve(); return "skip"; },
      shouldStop: () => false,
    });
    expect(order).toEqual(["solve a", "decide a #0", "solve b", "decide b #1"]);
  });

  it("R-141: Skip leaves the preset as it is, its current pieces held for the presets after", async () => {
    const calls: MemberSolveRequest[] = [];
    const out = await runPresetsReoptimize({
      targets: targets.slice(0, 2),
      excluded: new Set(),
      presetPieces: new Map([[2, [piece("w1", "weapon")]], [1, []]]),
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      solve: async (req) => { calls.push(req); return { build: build([req.heroUid === "a" ? "w2" : "w3"]), reason: null }; },
      decide: applyIf((o) => o.heroUid !== "a"),
      shouldStop: () => false,
    });
    expect(out.map((o) => o.decision)).toEqual(["skip", "apply"]);
    expect([...calls[1]!.exclusion]).toEqual(["w1"]);
  });

  it("a preset's own pieces are never cut from the candidates (sevih, 30/12)", async () => {
    const pinned: unknown[] = [];
    await runPresetsReoptimize({
      targets, excluded: new Set(), presetPieces: new Map([[2, [piece("w2", "weapon"), piece("e2", "exclusive")]]]),
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      solve: async (req) => { pinned.push(req.pinned); return { build: null, reason: null }; }, decide: applyAll, shouldStop: () => false,
    });
    expect(pinned).toEqual([["w2"], undefined, undefined]);
  });

  it("a taken piece is named after the preset that has it, not after one skipped since that held it too", async () => {
    let heldBy: ReadonlyMap<string, string | null> = new Map();
    await runPresetsReoptimize({
      targets, excluded: new Set(),
      presetPieces: new Map([[2, [piece("w2", "weapon")]], [1, [piece("w1", "weapon")]], [3, []]]),
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      solve: async (req) => ({ build: req.heroUid === "a" ? build(["w1"]) : null, reason: null }),
      heldReason: (_t, _f, by) => { heldBy = by; return null; },
      decide: applyAll, shouldStop: () => false,
    });
    expect(heldBy.get("w1")).toBe(targets[0]!.presetName);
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
      decide: applyAll,
      shouldStop: () => false,
    });
    expect(out[0]!.reason).toBe("No outfit keeps CHC at 100%, as the current one does (No result)");
    expect(out[0]!.chcKept).toBe(true);
    expect(out[1]!.chcKept).toBeUndefined();
    // An emptied slot isn't about CHC (Tank Hp, sevih 30/12); a hero without an EE isn't one.
    const reasonWith = async (emptySlots: string[]) => (await runPresetsReoptimize({
      targets: targets.slice(0, 1), excluded: new Set(), presetPieces: new Map(),
      filtersOf: async () => ({ filters: filterDefaults("classic", false), floored: chcFloorFilters(filterDefaults("classic", false), 100, false)! }),
      solve: async () => ({ build: null, reason: "Accessory: 0 pieces", emptySlots }), decide: applyAll, shouldStop: () => false,
    }))[0]!.reason;
    expect(await reasonWith(["accessory"])).toBe("Accessory: 0 pieces");
    expect(await reasonWith(["exclusive"])).toContain("No outfit keeps CHC at 100%");
  });

  it("R-157: a 100 % CHC preset that lost a piece and finds nothing at 100 % is solved again without the floor; the player decides", async () => {
    const calls: MemberSolveRequest[] = [];
    const seen: ReoptimizeOutcome[] = [];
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
      decide: (o) => { seen.push(o); return "apply"; },
      shouldStop: () => false,
    });
    expect(calls.map((c) => [c.heroUid, c.filters.statFilters.critRate?.min ?? null])).toEqual([["b", null], ["a", 100], ["a", null]]);
    expect(seen[1]).toMatchObject({ chcDropped: true, lost: [{ uid: "w1", by: "P1" }], reason: null, sameHero: false });
    expect(out[1]!.decision).toBe("apply");
    expect(out[1]!.chcKept).toBeUndefined();
  });

  it("R-157: a preset that lost nothing keeps its floor when nothing reaches 100 %: no second solve", async () => {
    const calls: MemberSolveRequest[] = [];
    const base = filterDefaults("classic", false);
    const out = await runPresetsReoptimize({
      targets: [{ presetNum: 2, presetName: "P2", heroUid: "a", rule: "dmg" }],
      excluded: new Set(),
      presetPieces: new Map([[2, [piece("w1", "weapon")]]]),
      filtersOf: async () => ({ filters: base, floored: chcFloorFilters(base, 100, false)! }),
      solve: async (req) => { calls.push(req); return { build: null, reason: "No result" }; },
      decide: applyAll,
      shouldStop: () => false,
    });
    expect(calls).toHaveLength(1);
    expect(out[0]).toMatchObject({ decision: "skip", chcKept: true });
  });

  it("R-142: a hero that can't crit, the outfit and reco weighing crit alone, is solved by CP", async () => {
    const calls: MemberSolveRequest[] = [];
    await runPresetsReoptimize({
      targets: targets.slice(0, 2), excluded: new Set(), presetPieces: new Map(),
      filtersOf: async () => ({ filters: { ...filterDefaults("classic", false), priority: { critRate: 3, critDmg: 2 } } }),
      solve: async (req) => { calls.push(req); return { build: null, reason: "none" }; },
      cannotCrit: (uid) => uid === "a",
      decide: applyAll,
      shouldStop: () => false,
    });
    expect(calls.map((c) => [c.heroUid, c.mode])).toEqual([["a", "cp"], ["b", "score"]]);
  });

  it("R-144: a preset that lost a piece to one applied before it says so, and is never adopted for the player", async () => {
    const rankTargets: ReoptimizeTarget[] = [
      { presetNum: 1, presetName: "Rank1", heroUid: "a", rule: "dmg" },
      { presetNum: 2, presetName: "Rank2", heroUid: "b", rule: "dmg" },
    ];
    const presetPieces = new Map([[1, [piece("w1", "weapon")]], [2, [piece("w2", "weapon")]]]);
    const run = (decide: (o: ReoptimizeOutcome) => ReoptimizeDecision) => runPresetsReoptimize({
      targets: rankTargets, excluded: new Set(), presetPieces,
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      // Rank1 (w1) takes w2, Rank2's; Rank2, without w2, finds only w3.
      solve: async (req) => ({ build: build([req.exclusion.has("w2") ? "w3" : "w2"]), reason: null }),
      decide, shouldStop: () => false,
    });
    const skipLost = await run(applyIf((o) => o.lost.length === 0));
    expect(skipLost.map((o) => [o.presetName, o.decision, o.lost])).toEqual([["Rank1", "apply", []], ["Rank2", "skip", [{ uid: "w2", by: "Rank1" }]]]);
    expect(lostNote(skipLost[1]!.lost, { w2: "Weapon" })).toBe("Lost its Weapon to Rank1");
    // Rank1 skipped keeps w1 and leaves w2 alone: Rank2 loses nothing.
    const kept = await run(applyIf((o) => o.heroUid === "b"));
    expect(kept.map((o) => [o.decision, o.lost])).toEqual([["skip", []], ["apply", []]]);
    expect(kept[1]!.build!.pieceUids[0]).toBe("w2");
  });

  it("R-145: a second preset of a hero already applied isn't solved, can only be skipped, and takes nothing", async () => {
    const xy: ReoptimizeTarget[] = [
      { presetNum: 1, presetName: "X1", heroUid: "x", rule: "dmg" },
      { presetNum: 2, presetName: "X2", heroUid: "x", rule: "dmg" },
      { presetNum: 3, presetName: "Y", heroUid: "y", rule: "dmg" },
    ];
    const pieces = new Map([[1, [piece("w1", "weapon")]], [2, [piece("w2", "weapon")]], [3, [piece("w5", "weapon")]]]);
    const solved: string[] = [];
    const out = await runPresetsReoptimize({
      targets: xy, excluded: new Set(), presetPieces: pieces,
      filtersOf: async (t) => { solved.push(t.presetName); return { filters: filterDefaults("classic", false) }; },
      // X1 → w1b, X2 → w5 (Y's weapon); Y without w5 would find w6.
      solve: async (req) => ({ build: build([req.heroUid === "y" ? (req.exclusion.has("w5") ? "w6" : "w5") : req.exclusion.has("w1b") ? "w5" : "w1b"]), reason: null }),
      decide: applyAll,
      shouldStop: () => false,
    });
    expect(solved).toEqual(["X1", "Y"]);
    expect(out.map((o) => [o.presetName, o.sameHero, o.decision, o.lost.length])).toEqual([["X1", false, "apply", 0], ["X2", true, "skip", 0], ["Y", false, "apply", 0]]);
    expect(out[1]).toMatchObject({ build: null, reason: "Its hero was applied for X1" });
    expect(canApply(out[1]!)).toBe(false);
    expect(out[2]!.build!.pieceUids[0]).toBe("w5");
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
      decide: applyAll, shouldStop: () => false,
    });
    expect(out[1]!.lost).toEqual([]);
  });

  it("Stop: while a preset waits, it ends the pass at once; during a solve, before the next answer", async () => {
    const atAnswer = await runPresetsReoptimize({
      targets, excluded: new Set(), presetPieces: new Map(),
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      solve: async () => ({ build: build(["w1"]), reason: null }),
      decide: (_o, index) => (index === 1 ? "stop" : "apply"),
      shouldStop: () => false,
    });
    expect(atAnswer.map((o) => [o.presetNum, o.decision])).toEqual([[2, "apply"]]);
    let n = 0;
    const asked: number[] = [];
    const inSolve = await runPresetsReoptimize({
      targets, excluded: new Set(), presetPieces: new Map(),
      filtersOf: async () => ({ filters: filterDefaults("classic", false) }),
      solve: async () => ({ build: build(["w1"]), reason: null }),
      decide: (o) => { asked.push(o.presetNum); return "skip"; },
      // Asked before each preset, then after its solve: stopped during the second solve.
      shouldStop: () => n++ >= 3,
    });
    expect(inSolve.map((o) => o.presetNum)).toEqual([2]);
    expect(asked).toEqual([2]);
  });

  it("the Worklist claims of heroes outside the pass", () => {
    expect(claimedByOthers({ p1: "a", p2: "x" }, "a")).toEqual(["p2"]);
  });
});

describe("the line, the recommendation and the Worklist entry", () => {
  const inventory = {
    gear: [piece("w1", "weapon", "a"), piece("w2", "weapon"), piece("h2", "helmet", "b"), piece("w3", "weapon")],
    characters: [{ uid: "a", charId: 1, fusionCharId: 0 }, { uid: "b", charId: 2, fusionCharId: 0 }],
    presets: [],
  } as unknown as Inventory;
  const game = { characters: {}, equipment: {}, gems: {} } as unknown as GameData;
  const ctx = { inventory, game, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
  const outcome = (presetNum: number, heroUid: string, uids: string[] | null): ReoptimizeOutcome => ({
    presetNum, presetName: `P${presetNum}`, heroUid, rule: "dmg", priority: {},
    build: uids ? build(uids) : null, reason: uids ? null : "No result", lost: [], sameHero: false,
  });

  it("pieces changed: the new outfit's pieces the preset doesn't hold; Apply recommended when it changes something and does no worse", () => {
    const line = reoptimizeLine(outcome(1, "a", ["w2", "h2"]), row(1, "P1", [piece("w1", "weapon"), piece("h2", "helmet", "b")]), ctx);
    expect(line.changed).toBe(1);
    expect(line.currentUids).toEqual(["w1", "h2"]);
    expect(line.newUids).toEqual(["w2", "h2"]);
    expect(checkedByDefault(line)).toBe(true);
    expect(checkedByDefault({ ...line, before: 10, after: 9 })).toBe(false);
    expect(checkedByDefault({ ...line, changed: 0 })).toBe(false);
    expect(checkedByDefault(reoptimizeLine(outcome(2, "a", null), undefined, ctx))).toBe(false);
  });

  it("CHC kept: a new outfit below 100 % in real rolls isn't recommended; at 100 % it is; R-159: one solved without the floor never", () => {
    const line = reoptimizeLine(outcome(1, "a", ["w2", "h2"]), row(1, "P1", [piece("w1", "weapon"), piece("h2", "helmet", "b")]), ctx);
    expect(line.chcKept).toBe(false);
    expect(chcFallsShort({ chcKept: true, chcAfter: 97.5 })).toBe(true);
    expect(checkedByDefault({ ...line, chcKept: true, chcAfter: 97.5 })).toBe(false);
    expect(checkedByDefault({ ...line, chcKept: true, chcAfter: 100 })).toBe(true);
    expect(checkedByDefault({ ...line, chcDropped: true })).toBe(false);
  });

  it("R-161: Apply's entry is made against what the hero wears when it is clicked", () => {
    // At the start a wears w1 and h1; a capture comes in while the preset waits: h1 taken off in-game.
    const now = { ...inventory, gear: [piece("w1", "weapon", "a"), piece("w2", "weapon"), piece("h1", "helmet"), piece("w3", "weapon")] } as unknown as Inventory;
    const start = { ...inventory, gear: [piece("w1", "weapon", "a"), piece("w2", "weapon"), piece("h1", "helmet", "a"), piece("w3", "weapon")] } as unknown as Inventory;
    const o = outcome(1, "a", ["w2", "h1"]);
    const slots = (inv: Inventory) => reoptimizeEntry(o, inv, game, () => "e", 0)!.changes.map((c) => (c as { slot?: string }).slot ?? c.kind);
    expect(slots(start)).toHaveLength(1);
    expect(slots(now)).toHaveLength(2);
    const src = readFileSync(new URL("../src/screens/presets/useReoptimizePresets.ts", import.meta.url), "utf8");
    expect(src).toContain("reoptimizeEntry(o, inputs.current.inventory ?? inventory, inputs.current.game ?? game,");
  });

  it("the Worklist entry of an applied preset; none for an outfit already worn", () => {
    const entry = reoptimizeEntry(outcome(1, "a", ["w2"]), inventory, game, () => "e1", 7);
    expect(entry && [entry.id, entry.heroUid, entry.mode, entry.createdAt]).toEqual(["e1", "a", "preset", 7]);
    expect(reoptimizeEntry(outcome(3, "b", ["h2"]), inventory, game, () => "x", 0)).toBeNull();
    expect(reoptimizeEntry(outcome(4, "b", null), inventory, game, () => "x", 0)).toBeNull();
  });
});

describe("the window (sevih 16/12: gear in the game's 5 × 2 grid, stats below, portrait at the top right)", () => {
  const inventory = {
    gear: [piece("w1", "weapon", "a"), piece("w2", "weapon"), piece("h1", "helmet", "a")],
    characters: [{ uid: "a", charId: 1, fusionCharId: 0 }, { uid: "b", charId: 2, fusionCharId: 0 }],
    presets: [],
  } as unknown as Inventory;
  const ctx = { inventory, game: null, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
  const rows = [row(1, "Mage 1", [piece("w1", "weapon", "a"), piece("h1", "helmet", "a")]), row(2, "Mage 2", [piece("w1", "weapon", "a")])];
  const targets: ReoptimizeTarget[] = [{ presetNum: 1, presetName: "Mage 1", heroUid: "a", rule: "dmg" }, { presetNum: 2, presetName: "Mage 2", heroUid: "a", rule: "dmg" }];
  const outcome = (presetNum: number, uids: string[] | null, extra: Partial<ReoptimizeOutcome> = {}): ReoptimizeOutcome => ({
    ...targets[presetNum - 1]!, priority: {}, build: uids ? build(uids) : null, reason: uids ? null : "No result", lost: [], sameHero: false, ...extra,
  });
  const hero = (uid: string) => ({ name: uid === "a" ? "Demiurge Luna" : "Regina", displayCharId: 1, cls: "CCT_MAGE", element: null });
  const render = (pass: ReoptimizeState | null) => {
    const hook: ReoptimizeHook = { pass, runId: 1, blocked: null, onStart: () => {}, onApply: () => {}, onSkip: () => {}, onStop: () => {}, onClose: () => {} };
    return renderToStaticMarkup(createElement(ReoptimizeWindow, { hook, game: null, hero }));
  };
  // R-161: the window reads the pass's own presets and evaluation.
  const state = (extra: Partial<ReoptimizeState>): ReoptimizeState => ({ targets, index: 0, phase: "deciding", current: null, records: [], queued: [], stopping: false, keepFilters: true, rows, ctx, ...extra });

  it("says which presets were solved with their kept filters, at the step and in the summary (R-200)", () => {
    const tags = (html: string) => (html.match(/data-reoptimize-kept/g) ?? []).length;
    expect(tags(render(state({ current: outcome(1, ["w2", "h1"], { kept: true }) })))).toBe(1);
    expect(tags(render(state({ current: outcome(1, ["w2", "h1"]) })))).toBe(0);
    // Not solved: nothing was solved with them.
    expect(tags(render(state({ current: outcome(2, null, { kept: true, sameHero: true }) })))).toBe(0);
    const keptTargets = targets.map((t) => ({ ...t, kept: true as const }));
    const done = state({ phase: "done", targets: keptTargets, records: [{ ...outcome(1, ["w2", "h1"], { kept: true }), decision: "skip" }] });
    expect(tags(render(done))).toBe(1);
  });

  it("a preset: before and after in the 5 × 2 grid, the changed slot marked, the stats below, Skip and Apply", () => {
    const html = render(state({ current: outcome(1, ["w2", "h1"]) }));
    expect(html).toContain("Preset 1 of 2");
    expect(html).toContain("Mage 1");
    expect(html).toContain("Demiurge Luna");
    expect(html).toContain("data-reoptimize-portrait");
    // sevih 16/12 16:35: « le modèle 2 lignes plutôt que 4 ».
    expect(html.match(/data-gear-grid=""/g)).toHaveLength(2);
    expect(html).not.toContain('data-gear-grid="narrow"');
    expect(html.match(/data-slot="weapon" data-differs="true"/g)).toHaveLength(2);
    expect(html).not.toContain('data-slot="helmet" data-differs');
    expect(html.indexOf("data-gear-grid")).toBeLessThan(html.indexOf("data-reoptimize-stats"));
    expect(html).toContain("Damage (rule)");
    // sevih 16/12 16:35: PEN, CDMG RED and the CP, at 0 too.
    const statRows = [...html.matchAll(/data-stat="([^"]+)"/g)].map((m) => m[1]);
    expect(statRows.slice(0, 2)).toEqual(["rule", "cp"]);
    expect(statRows).toEqual(expect.arrayContaining(["pen", "critDmgReduce", "atk", "critRate"]));
    expect(statRows).toHaveLength(14);
    // Each stat row carries its icon; the rule and the CP don't.
    expect(html.match(/src="\/img\/ui\/stat\/[^"]+\.webp"/g)?.length).toBeGreaterThanOrEqual(10);
    expect(html).toMatch(/data-stat="atk"[^]*?<img[^>]*src="\/img\/ui\/stat\//);
    expect(html).toContain("Skip — keep it as it is");
    expect(html).toContain("Apply — to the Worklist");
    expect(html).toContain(">Stop<");
  });

  it("a preset that lost a piece: said, the piece marked, Skip keeps it without it, Apply recommended", () => {
    const html = render(state({ current: outcome(1, ["w2", "h1"], { lost: [{ uid: "w1", by: "Striker NoCr" }] }) }));
    expect(html).toContain("Lost its Weapon to Striker NoCr.");
    expect(html).toContain('data-lost="true"');
    expect(html).toContain("Skip — keep it without its Weapon");
    // Apply carries the accent (recommended): it comes with bg-cyan-400.
    expect(html).toMatch(/bg-cyan-400[^"]*"[^>]*>Apply — to the Worklist/);
  });

  it("a second preset of a hero already applied: not solved, only Skip", () => {
    const applied: ReoptimizeRecord = { ...outcome(1, ["w2", "h1"]), decision: "apply" };
    const html = render(state({ index: 1, current: outcome(2, null, { sameHero: true, reason: "Its hero was applied for Mage 1" }), records: [applied], queued: [1] }));
    expect(html).toContain("Demiurge Luna is already in the Worklist");
    expect(html).toContain(" for Mage 1, applied above");
    expect(html).not.toContain("No new outfit");
    expect(html.match(/data-gear-grid=""/g)).toHaveLength(1);
    expect(html).toMatch(/disabled=""[^>]*>Apply — Demiurge Luna already queued/);
    expect(html).toContain(">Skip<");
  });

  it("R-163: applied with nothing queued (already worn): the second preset says the hero wears it, never « in the Worklist »", () => {
    const applied: ReoptimizeRecord = { ...outcome(1, ["w2", "h1"]), decision: "apply" };
    const second = outcome(2, null, { sameHero: true, reason: "Its hero was applied for Mage 1" });
    const html = render(state({ index: 1, current: second, records: [applied], queued: [] }));
    expect(html).toContain("Demiurge Luna already wears the outfit applied for Mage 1");
    expect(html).not.toContain("already in the Worklist");
    expect(html).toMatch(/disabled=""[^>]*>Apply — Demiurge Luna already applied/);
    const done = render(state({ phase: "done", records: [applied, { ...second, decision: "skip" }], queued: [] }));
    expect(done).toContain(">Already worn<");
    expect(done).toContain("Demiurge Luna already wears the outfit applied for Mage 1");
    expect(done).not.toContain("already queued");
  });

  it("solving, then the summary: one line per preset, those not reached too", () => {
    expect(render(state({ phase: "solving" }))).toContain("Solving <strong class=\"text-white\">Mage 1</strong> for Demiurge Luna");
    const applied: ReoptimizeRecord = { ...outcome(1, ["w2", "h1"]), decision: "apply" };
    const done = render(state({ phase: "done", records: [applied], queued: [1] }));
    expect(done).toContain("1 preset applied · stopped after 1 of 2");
    expect(done).toContain(">Applied<");
    expect(done).toContain(">Not reached<");
    // R-143: the preset itself is saved again in-game.
    expect(done).toContain("save the preset again in-game");
    expect(render(null)).toBe("");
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
    expect(reoptimizeHeroOf(worn("luna"), {}, new Set(["luna"]), classOf)).toBeNull();
    expect(reoptimizeHeroOf(worn("lambda"), {}, new Set(["lambda"]), classOf)).toBe("lambda");
  });
  it("a reference picked of another class gets its line, with the reason, and no solve", async () => {
    const targets = reoptimizeQueue({
      rows: [striker], presetHeroes: { 1: { referenceUid: "luna", associatedUids: [] } }, heroPriority: {}, presetRank: {},
      roster: new Set(["luna"]), rules: {}, defaultRule: () => "dmg", classOf, nameOf: () => "Demiurge Luna",
    });
    expect(targets).toEqual([{ presetNum: 1, presetName: "Striker 1", heroUid: "luna", rule: "dmg", blocked: "Demiurge Luna (Mage) can't wear this preset's Striker weapon and accessory" }]);
    let solved = 0;
    const out = await runPresetsReoptimize({
      targets, excluded: new Set(), presetPieces: new Map([[1, striker.presentPieces]]),
      filtersOf: async () => { solved++; return { filters: filterDefaults("classic", false) }; },
      solve: async () => { solved++; return { build: null, reason: null }; },
      decide: applyAll,
      shouldStop: () => false,
    });
    expect(solved).toBe(0);
    expect(out[0]).toMatchObject({ build: null, decision: "skip", reason: "Demiurge Luna (Mage) can't wear this preset's Striker weapon and accessory" });
  });
});

describe("R-157: Stop during the floored solve", () => {
  it("a Cancel during the floored solve stops before the second one", async () => {
    let stop = false;
    const calls: MemberSolveRequest[] = [];
    const base = filterDefaults("classic", false);
    await runPresetsReoptimize({
      targets: [{ presetNum: 1, presetName: "P1", heroUid: "b", rule: "dmg" }, { presetNum: 2, presetName: "P2", heroUid: "a", rule: "dmg" }],
      excluded: new Set(), presetPieces: new Map([[1, []], [2, [piece("w1", "weapon")]]]),
      filtersOf: async (t) => (t.heroUid === "a" ? { filters: base, floored: chcFloorFilters(base, 100, false)! } : { filters: base }),
      decide: applyAll,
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
      decide: applyAll,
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
    expect(src).toContain("const candidates = roster.filter((c) => c.uid !== referenceUid && !associatedUids.includes(c.uid) && !elsewhere?.has(c.uid) && (!gearClass || heroes.get(c.uid)?.cls === gearClass));");
    expect(src).toContain("data-associated-mismatch");
  });
});

describe("the filters a preset is solved with (sevih, 17/12)", () => {
  const base = filterDefaults("disable", false);
  const own = () => ({ ...base, topPct: 40, priority: { atk: 1 } });
  const recoPatch = { mainPicks: {}, weaponEffectPicks: { W: "required" as const }, accessoryEffectPicks: {}, talismanEffectPicks: {}, setPlans: [], priority: { spd: 3 } };
  const run = async (kept: SolverFilters | undefined) => {
    let asked = 0;
    const f = await presetBaseFilters({ kept, noCrit: false, own, patch: async () => { asked++; return recoPatch; } });
    return { asked, topPct: f.topPct, spd: f.priority.spd, atk: f.priority.atk, weapon: f.weaponEffectPicks };
  };

  it("those set on the preset, as they are, without asking for the reco", async () => {
    expect(await run({ ...base, topPct: 11, priority: { atk: 2 } })).toEqual({ asked: 0, topPct: 11, spd: undefined, atk: 2, weapon: {} });
  });

  it("without a module effect, the outfit's own is asked for; one the player picked stays alone, their filters untouched", async () => {
    const pieces = [{ uid: "m", slot: "chaosModule", chaosEffect: { effect: "UO_MODULE_OWN" } } as unknown as GearPiece];
    const chaos = async (kept: SolverFilters) => (await presetBaseFilters({ kept, noCrit: false, pieces, own, patch: async () => recoPatch })).chaos;
    const kept: SolverFilters = { ...base, priority: { atk: 2 } };
    expect(await chaos(kept)).toEqual({ reactor: [], module: ["UO_MODULE_OWN"] });
    expect(await chaos({ ...kept, priority: {} })).toEqual({ reactor: [], module: ["UO_MODULE_OWN"] });
    expect(await chaos({ ...kept, chaos: { reactor: [["critDmg"]], module: [] } })).toEqual({ reactor: [["critDmg"]], module: ["UO_MODULE_OWN"] });
    expect(await chaos({ ...kept, chaos: { reactor: [], module: ["UO_OTHER"] } })).toEqual({ reactor: [], module: ["UO_OTHER"] });
    expect(kept.chaos).toBeUndefined();
  });

  it("the hero's own with the outfit and the reco on a preset never tuned", async () => {
    expect(await run(undefined)).toMatchObject({ asked: 1, topPct: 40, spd: 3, weapon: { W: "required" } });
  });

  it("set without a priority: the reco's, the rest kept", async () => {
    expect(await run({ ...base, topPct: 11, priority: {} })).toMatchObject({ asked: 1, topPct: 11, spd: 3, weapon: {} });
  });
});
