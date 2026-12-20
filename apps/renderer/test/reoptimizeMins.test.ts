// The minimums of « Re-optimize presets » (sevih, 20/12): one the preset
// doesn't reach goes down to what it has; with nothing better within them, the
// best outfit without them is shown with what it gives up, never recommended;
// only the Chaos pieces the hero wears count.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { resolveStat, type GearPiece, type Inventory } from "@gear-solver/core";
import { filterDefaults, type SolverFilters } from "../src/lib/solver/builderFilters.js";
import type { SolveBuild } from "../src/lib/solver/types.js";
import { heroBases, type PresetEval, type PresetEvalContext } from "../src/lib/presets/evaluate.js";
import type { PresetRow } from "../src/lib/presets/presetRows.js";
import type { MemberSolveRequest } from "../src/lib/teams/buildTeam.js";
import { checkedByDefault, chcFloorFilters, reoptimizeEntry, reoptimizeLine, runPresetsReoptimize, type OutfitVerdict, type ReoptimizeOutcome, type ReoptimizePass, type ReoptimizeTarget } from "../src/lib/presets/reoptimize.js";
import { lowerMins, missedMins, withoutMins } from "../src/lib/presets/reoptimizeMins.js";
import { GAME, INV, SLOTS } from "./abfInventory.js";
import { ReoptimizeWindow, type ReoptimizeHook } from "../src/screens/presets/ReoptimizeWindow.js";

const filters = (over: Partial<SolverFilters>): SolverFilters => ({ ...filterDefaults("disable", false), priority: { spd: 1 }, ...over });
const sheet = (stats: Record<string, number>, ratings: Record<string, number> = {}, cp = 50_000): PresetEval =>
  ({ finalStats: stats, ratings, score: 900, cp }) as unknown as PresetEval;
const piece = (uid: string, slot: string, owner?: string) => ({ uid, slot, itemId: 1, name: null, main: [], subs: [], equippedBy: owner }) as unknown as GearPiece;
const build = (uid: string): SolveBuild => ({
  pieceUids: [uid, "", "", "", "", "", "", ""], gemAllocation: { talisman: [], ee: [] },
  finalStats: {} as SolveBuild["finalStats"], ratings: {} as SolveBuild["ratings"], score: 1, cp: null, upg: 0,
});

describe("the minimums", () => {
  const f = filters({
    statFilters: { spd: { min: 260, max: 300 }, critRate: { min: 100 }, atk: { max: 5000 } },
    ratingFilters: { ehp: { min: 545_861 }, cp: { min: 40_000 }, upg: { min: 2 } },
  });

  it("one the outfit doesn't reach goes down to what it has, rounded so the outfit passes; the others and the maximums stay", () => {
    const today = sheet({ spd: 280, critRate: 90.27, atk: 4000 }, { ehp: 293_733.8 });
    const r = lowerMins(f, today);
    expect(r.filters.statFilters).toEqual({ spd: { min: 260, max: 300 }, critRate: { min: 90.2 }, atk: { max: 5000 } });
    expect(r.filters.ratingFilters).toEqual({ ehp: { min: 293_733 }, cp: { min: 40_000 }, upg: { min: 2 } });
    expect(r.lowered).toEqual([{ kind: "stat", key: "critRate", from: 100, to: 90.2 }, { kind: "rating", key: "ehp", from: 545_861, to: 293_733 }]);
    expect(missedMins(r.filters, today)).toEqual([]);
    expect(f.statFilters.critRate).toEqual({ min: 100 }); // the hero's own are not written to
    expect(lowerMins(f, null)).toEqual({ filters: f, lowered: [] });
  });

  it("removed, the maximums stay; null without any", () => {
    expect(withoutMins(f)!.statFilters).toEqual({ spd: { max: 300 }, critRate: {}, atk: { max: 5000 } });
    expect(withoutMins(filters({ statFilters: { spd: { max: 300 } } }))).toBeNull();
  });

  it("what an outfit gives up", () => {
    expect(missedMins(f, sheet({ spd: 183, critRate: 100, atk: 1 }, { ehp: 600_000 }))).toEqual([{ kind: "stat", key: "spd", min: 260, value: 183 }]);
  });
});

describe("the pass", () => {
  const target: ReoptimizeTarget = { presetNum: 1, presetName: "Tank", heroUid: "h", rule: "ehp" };
  const strict = filters({ statFilters: { spd: { min: 260 } } });
  const missed = [{ kind: "stat" as const, key: "spd", min: 260, value: 183 }];
  const run = async (solve: (req: MemberSolveRequest) => SolveBuild | null, verdicts: Record<string, OutfitVerdict>, over: Partial<ReoptimizePass> = {}) => {
    const calls: MemberSolveRequest[] = [];
    const [record] = await runPresetsReoptimize({
      targets: [target], excluded: new Set(), presetPieces: new Map([[1, [piece("w1", "weapon")]]]),
      filtersOf: async () => ({ filters: strict }),
      judge: (_t, b) => verdicts[b.pieceUids[0]!]!,
      solve: async (req) => { calls.push(req); const b = solve(req); return { build: b, reason: b ? null : "No result" }; },
      decide: () => "skip", shouldStop: () => false, ...over,
    });
    return { record: record!, calls };
  };
  const hasMin = (req: MemberSolveRequest) => req.filters.statFilters.spd?.min != null;

  it("a better outfit within the minimums: one solve, nothing said", async () => {
    const { record, calls } = await run(() => build("good"), { good: { better: true, missed: [] } });
    expect(calls).toHaveLength(1);
    expect(record.missed).toBeUndefined();
  });

  it("none, or none better: solved without them, what is given up carried", async () => {
    for (const within of [null, build("same")]) {
      const { record, calls } = await run((r) => (hasMin(r) ? within : build("fast")), { same: { better: false, missed: [] }, fast: { better: true, missed } });
      expect(calls.map(hasMin)).toEqual([true, false]);
      expect(record.build!.pieceUids[0]).toBe("fast");
      expect(record).toMatchObject({ missed, reason: null });
    }
  });

  it("no better without them either: the outcome stays as it was", async () => {
    const none = await run((r) => (hasMin(r) ? null : build("worse")), { worse: { better: false, missed } });
    expect(none.record).toMatchObject({ build: null, reason: "No result" });
    const same = await run((r) => build(hasMin(r) ? "same" : "worse"), { same: { better: false, missed: [] }, worse: { better: false, missed } });
    expect(same.record.build!.pieceUids[0]).toBe("same");
    expect(same.record.missed).toBeUndefined();
  });

  it("no minimum to lift: no second solve", async () => {
    const { calls } = await run(() => null, {}, { filtersOf: async () => ({ filters: filters({}) }) });
    expect(calls).toHaveLength(1);
  });

  it("the CHC kept at 100 % stays without the minimums", async () => {
    const { calls } = await run((r) => (hasMin(r) ? null : build("fast")), { fast: { better: true, missed } },
      { filtersOf: async () => ({ filters: strict, floored: chcFloorFilters(strict, 100, false)! }) });
    expect(calls.map((c) => c.filters.statFilters.critRate?.min)).toEqual([100, 100]);
  });

  it("only the Chaos pieces the hero wears are open, even one set as never-use", async () => {
    const gear = [piece("mine", "chaosReactor", "h"), piece("free", "chaosModule"), piece("other", "chaosReactor", "x"), piece("w2", "weapon", "x")];
    const { calls } = await run(() => build("good"), { good: { better: true, missed: [] } }, { gear, excluded: new Set(["mine"]) });
    expect([...calls[0]!.exclusion].sort()).toEqual(["free", "other"]);
  });

  it("R-235: a piece the hero wears but the Worklist reserves for another is left out, Chaos or not; their own reservation isn't", async () => {
    const gear = [piece("mine", "chaosReactor", "h"), piece("module", "chaosModule", "h"), piece("w1", "weapon", "h")];
    const { calls } = await run(() => build("good"), { good: { better: true, missed: [] } }, { gear, claims: { mine: "x", w1: "x", module: "h" } });
    expect([...calls[0]!.exclusion].sort()).toEqual(["mine", "w1"]);
  });
});

describe("the window", () => {
  const inventory = { gear: [piece("w1", "weapon", "h"), piece("w2", "weapon")], characters: [{ uid: "h", charId: 1, fusionCharId: 0 }], presets: [] } as unknown as Inventory;
  const ctx = { inventory, game: null, heroes: new Map(), savedBuilds: {} } as PresetEvalContext;
  const row = { preset: { num: 1, name: "Tank" }, presentPieces: [inventory.gear[0]], pieces: [], chaosPieces: [], wearerUids: [], missingCount: 0, sharedCount: 0, empty: false } as unknown as PresetRow;
  const target: ReoptimizeTarget = { presetNum: 1, presetName: "Tank", heroUid: "h", rule: "ehp" };
  const outcome = (over: Partial<ReoptimizeOutcome>): ReoptimizeOutcome => ({ ...target, priority: {}, build: build("w2"), reason: null, lost: [], sameHero: false, ...over });
  const render = (o: ReoptimizeOutcome) => renderToStaticMarkup(createElement(ReoptimizeWindow, {
    game: null, hero: () => null,
    hook: {
      runId: 1, blocked: null, onStart: () => {}, onApply: () => {}, onSkip: () => {}, onStop: () => {}, onClose: () => {},
      pass: { targets: [target], index: 0, phase: "deciding", current: o, records: [], queued: [], stopping: false, rows: [row], ctx },
    } satisfies ReoptimizeHook,
  }));
  const RECOMMENDED = /bg-cyan-400[^"]*"[^>]*>Apply — to the Worklist/;

  it("an outfit under the minimums: what it gives up, and Skip recommended — with a lost piece too", () => {
    const missed = [{ kind: "stat" as const, key: "spd", min: 260, value: 183 }, { kind: "stat" as const, key: "critRate", min: 90, value: 72.4 }];
    const html = render(outcome({ missed }));
    expect(html).toContain("No better outfit within this preset&#x27;s minimums.");
    expect(html).toContain("but SPD 183 (minimum 260) and CHC 72.4% (minimum 90%).");
    expect(html).toContain(">Apply — to the Worklist<");
    expect(html).not.toMatch(RECOMMENDED);
    expect(render(outcome({}))).toMatch(RECOMMENDED);
    const lost = [{ uid: "w1", by: "Raid" }];
    expect(render(outcome({ missed, lost }))).not.toMatch(RECOMMENDED);
    expect(render(outcome({ lost }))).toMatch(RECOMMENDED);
    expect(checkedByDefault(reoptimizeLine(outcome({ missed }), row, ctx))).toBe(false);
  });

  it("gems alone: Apply is open and recommended, the gems alone are queued (sevih, 20/12)", () => {
    const [LOW, HIGH] = [15037, 15046]; // ATK% gems
    const worn = SLOTS.map((slot) => `${slot}-B`);
    // The hero wears another weapon: the preset's isn't queued for a gem.
    const gear = INV.gear.map((g) => ({
      ...g, ...(g.slot === "ooparts" ? { gemSlots: [HIGH, LOW, LOW, 0, 0], subs: [HIGH, LOW, LOW].map((id) => resolveStat(id, 1, GAME.options)!) } : {}), ...(g.uid === "weapon-A" || g.uid === "helmet-B" ? { equippedBy: "H" } : {}),
    })) as GearPiece[];
    const inv = { ...INV, gear } as Inventory;
    const pieces = gear.filter((g) => worn.includes(g.uid) || g.slot === "ooparts");
    const real = { inventory: inv, game: GAME, heroes: heroBases(inv, GAME, null, null, () => null), savedBuilds: {} } as PresetEvalContext;
    const presetRow = { ...row, presentPieces: pieces } as PresetRow;
    const of = (talisman: number[]): ReoptimizeOutcome => outcome({
      heroUid: "H", rule: "dmg", build: { ...build("x"), pieceUids: [...worn, "ooparts-T"], gemAllocation: { talisman, ee: [] } },
    });
    const show = (o: ReoptimizeOutcome) => renderToStaticMarkup(createElement(ReoptimizeWindow, {
      game: GAME, hero: () => null,
      hook: {
        runId: 1, blocked: null, onStart: () => {}, onApply: () => {}, onSkip: () => {}, onStop: () => {}, onClose: () => {},
        pass: { targets: [target], index: 0, phase: "deciding", current: o, records: [], queued: [], stopping: false, rows: [presetRow], ctx: real },
      } satisfies ReoptimizeHook,
    }));

    // The gem already there stays, wherever the solve put it: two to swap.
    const better = of([HIGH, HIGH, HIGH, 0, 0]);
    expect(reoptimizeLine(better, presetRow, real)).toMatchObject({ changed: 0, gems: 2 });
    expect(show(better)).toMatch(RECOMMENDED);
    expect(show(better)).toContain("No piece changes, 2 gems on the Talisman and the EE do");
    const entry = reoptimizeEntry(better, inv, GAME, () => "e", 0, true)!;
    expect(entry.upg).toBe(0);
    expect(entry.changes.map((c) => [c.kind, c.slot, c.toUid, c.kind === "gem" ? [c.gemIndex, c.toGem.id, c.toCount] : null])).toEqual([
      ["gem", "ooparts", "ooparts-T", [1, HIGH, 2]], ["gem", "ooparts", "ooparts-T", [2, HIGH, 3]],
    ]);

    // The same gems in another order, or worse ones: nothing changes.
    for (const gems of [[LOW, LOW, HIGH, 0, 0], [LOW, LOW, LOW, 0, 0]]) {
      expect(reoptimizeLine(of(gems), presetRow, real)).toMatchObject({ changed: 0, gems: 0 });
      expect(show(of(gems))).toContain("Nothing changes: it is already the best outfit");
      expect(show(of(gems))).not.toMatch(RECOMMENDED);
    }
  });

  it("says which minimums were lowered", () => {
    expect(render(outcome({ lowered: [{ kind: "rating", key: "ehp", from: 545_861, to: 293_733 }] }))).toMatch(/EHP minimum lowered from 545.861 to 293.733: what this preset has today/);
  });
});
