// The gems the app keeps for each preset (sevih, 29/12): chosen by
// « Re-optimize presets », shown, counted and queued for that preset after.
import { readFileSync } from "node:fs";
import { settlePresetGems } from "../src/lib/presets/presetGemHolds.js";
import { beforeEach, describe, expect, it } from "vitest";
import { resolveStat, type GearPiece, type Inventory } from "@gear-solver/core";
import type { SolveBuild } from "../src/lib/solver/types.js";
import { evaluatePresetFor, heroBases, type PresetEvalContext } from "../src/lib/presets/evaluate.js";
import type { PresetRow } from "../src/lib/presets/presetRows.js";
import { presetWorklistFor } from "../src/lib/presets/presetWorklist.js";
import { judgeOutfit, presetGemsOf, reoptimizeEntry, reoptimizeLine, type ReoptimizeOutcome } from "../src/lib/presets/reoptimize.js";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import { associatedGemsFor, withAppliedGems, withAssociatedGems, isReadablePresetGems, loadPresetGems, persistPresetGems, PRESET_GEMS_KEY, presetGemsFor, withPresetGems } from "../src/lib/storage/presetGems.js";
import { gemsText } from "../src/lib/worklist/changes.js";
import { GAME, INV, SLOTS } from "./abfInventory.js";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
  };
});

const [LOW, HIGH] = [15037, 15046]; // ATK% gems
const OUTFIT = [...SLOTS.map((s) => `${s}-B`), "ooparts-T"];
const gems = (ids: number[]) => ({ gemSlots: ids, subs: ids.filter((id) => id).map((id) => resolveStat(id, 1, GAME.options)!) });
const ee = { ...INV.gear.find((g) => g.uid === "ooparts-T")!, uid: "ee", slot: "exclusive", main: [], equippedBy: "H", ...gems([LOW, 0, 0, 0, 0]) } as GearPiece;
const gear = [
  ...INV.gear.map((g) => (g.uid === "ooparts-T" ? { ...g, ...gems([HIGH, LOW, LOW, 0, 0]), equippedBy: "H" } : OUTFIT.includes(g.uid) ? { ...g, equippedBy: "H" } : g)), ee,
] as GearPiece[];
const inventory = { ...INV, gear } as Inventory;
const ctx: PresetEvalContext = { inventory, game: GAME, heroes: heroBases(inventory, GAME, null, null, () => null), savedBuilds: {} };
const pieces = gear.filter((g) => OUTFIT.includes(g.uid));
const preset = { num: 4, presetType: 0, name: "Raid" };
const row = { preset, presentPieces: pieces, pieces: [], chaosPieces: [], wearerUids: [], missingCount: 0, sharedCount: 0, empty: false } as unknown as PresetRow;
const build = (talisman: number[], eeGems: number[]): SolveBuild => ({
  pieceUids: [...OUTFIT, "ee"], gemAllocation: { talisman, ee: eeGems }, finalStats: {} as SolveBuild["finalStats"], ratings: {} as SolveBuild["ratings"], score: 1, cp: null, upg: 0,
});
const outcome = (b: SolveBuild, over: Partial<ReoptimizeOutcome> = {}): ReoptimizeOutcome => ({ presetNum: 4, presetName: "Raid", heroUid: "H", rule: "dmg", priority: {}, build: b, reason: null, lost: [], sameHero: false, ...over });
const BEST = build([HIGH, HIGH, HIGH, 0, 0], [HIGH, 0, 0, 0, 0]);

describe("what is kept", () => {
  it("each slot's gems with its piece, those already there left in their socket", () => {
    expect(presetGemsOf(build([LOW, HIGH, HIGH, 0, 0], [HIGH, 0, 0, 0, 0]), inventory)).toEqual({
      talisman: { uid: "ooparts-T", gems: [HIGH, LOW, HIGH, 0, 0] }, ee: { uid: "ee", gems: [HIGH, 0, 0, 0, 0] },
    });
    expect(presetGemsOf(build([], [0, 0, 0, 0, 0]), inventory)).toBeNull();
  });

  it("an outfit applied forgets the preset's former gems, whichever hero they were for; another preset's stay", () => {
    const g = presetGemsOf(BEST, inventory)!;
    const map = { "4:H": g, "4:other": g, "44:H": g, "1/4:H": g };
    expect(withAppliedGems(map, preset, "H", null)).toEqual({ "44:H": g, "1/4:H": g });
    expect(Object.keys(withAppliedGems(map, preset, "new", g)).sort()).toEqual(["1/4:H", "44:H", "4:new"]);
  });

  it("a pass applied on another account's capture leaves the other presets' gems as they were (R-609)", () => {
    const g = presetGemsOf(BEST, inventory)!;
    const other = { ...inventory, gear: [], characters: [], presets: [], looseGems: {} } as unknown as Inventory;
    const kept = withAppliedGems({ "44:H": g }, preset, "new", null);
    // Read against that capture, they count for nothing; what is stored stays.
    expect(settlePresetGems({ inventory: other, rank: {}, presetHeroes: {}, references: new Map(), kept })["44:H"]).not.toEqual(g);
    expect(kept["44:H"]).toBe(g);
    // The write itself never settles.
    expect(readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8")).toContain("onKeepGems: (preset, heroUid, gems) => setPresetGems((m) => withAppliedGems(m, preset, heroUid, gems)),");
  });

  it("stored per preset and hero; read back for the same pieces only; forgotten on demand", () => {
    const map = withPresetGems({}, "4:H", presetGemsOf(BEST, inventory));
    persistPresetGems(map);
    expect(loadPresetGems()).toEqual(map);
    expect(presetGemsFor(map, preset, "H", [...pieces, ee])).toEqual({ talisman: [HIGH, HIGH, HIGH, 0, 0], ee: [HIGH, 0, 0, 0, 0] });
    expect(presetGemsFor(map, preset, "H", [...pieces, null])).toEqual({ talisman: [HIGH, HIGH, HIGH, 0, 0] });
    expect(presetGemsFor(map, preset, "H", [])).toBeNull();
    expect(presetGemsFor(map, preset, "other", [...pieces, ee])).toBeNull();
    expect(presetGemsFor(map, { num: 4, presetType: 1 }, "H", [...pieces, ee])).toBeNull();
    expect(withPresetGems(map, "4:H", null)).toEqual({});
  });

  it("unreadable storage or entries are left out", () => {
    store.set(PRESET_GEMS_KEY, JSON.stringify({ a: { talisman: { uid: "t", gems: ["x"] } }, b: null, c: { ee: { uid: "e", gems: [1] } } }));
    expect(loadPresetGems()).toEqual({ c: { ee: { uid: "e", gems: [1] } } });
    store.set(PRESET_GEMS_KEY, "{oops");
    expect(loadPresetGems()).toEqual({});
    expect([isReadablePresetGems({}), isReadablePresetGems({ ee: { uid: "e", gems: [] } })]).toEqual([false, true]);
  });
});

describe("what counts afterwards", () => {
  const saved = presetGemsFor(withPresetGems({}, "4:H", presetGemsOf(BEST, inventory)), preset, "H", [...pieces, ee])!;

  it("the preset is read with them, like the build they come from", () => {
    const atk = (g?: typeof saved) => evaluatePresetFor("H", pieces, ctx, g)!.finalStats.atk;
    expect(atk(saved)).toBeGreaterThan(atk());
    expect(atk({ talisman: saved.talisman! })).toBeGreaterThan(atk());
  });

  it("the next pass finds nothing left to change, though the game still has the old gems", () => {
    expect(reoptimizeLine(outcome(BEST), row, ctx)).toMatchObject({ changed: 0, gems: 3 });
    expect(reoptimizeLine(outcome(BEST, { savedGems: saved }), row, ctx)).toMatchObject({ changed: 0, gems: 0 });
    const better = (savedGems?: typeof saved) => judgeOutfit({ heroUid: "H", rule: "dmg", ...(savedGems ? { savedGems } : {}) }, pieces, BEST, filterDefaults("disable", false), ctx).better;
    expect([better(), better(saved)]).toEqual([true, false]);
  });

  it("the Worklist queues them, against what is socketed", () => {
    const lines = presetWorklistFor("H", row, saved, inventory, GAME).changes.map((c) => (c.kind === "gem" ? [c.slot, c.gemIndex, c.toGem.id] : c.slot));
    expect(lines).toEqual([["ooparts", 1, HIGH], ["ooparts", 2, HIGH], ["exclusive", 0, HIGH]]);
    expect(reoptimizeEntry(outcome(BEST), inventory, GAME, () => "e", 0, true)!.changes).toHaveLength(3);
  });

  it("said in words, each gem once", () => {
    expect(gemsText([HIGH, 0, HIGH, LOW], GAME)).toMatch(/^Lv \d Attack% ×2, Lv \d Attack%$/);
  });
});

describe("the associated heroes' EE gems", () => {
  const Z = { uid: "eeZ", gems: [HIGH, 0] };
  it("read back alone, an unreadable one left out by itself", () => {
    store.set(PRESET_GEMS_KEY, JSON.stringify({ "4:H": { associated: { Z, Y: { uid: 3 } } }, "5:H": { associated: { Y: 1 } } }));
    expect(loadPresetGems()).toEqual({ "4:H": { associated: { Z } } });
    expect(isReadablePresetGems({ associated: { Z } })).toBe(true);
  });
  it("applied alone: what is stored for the reference stays, not what is left of it today", () => {
    const g = { talisman: { uid: "t", gems: [HIGH, HIGH] }, associated: { Y: Z } };
    expect(withAssociatedGems({ "4:H": g, "5:H": g }, preset, "H", { Z })).toEqual({ "4:H": { talisman: g.talisman, associated: { Z } }, "5:H": g });
    expect(withAssociatedGems({}, preset, "H", { Z })).toEqual({ "4:H": { associated: { Z } } });
    // App's stored map, not the settled one the pass reads.
    expect(readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8")).toContain("onKeepAssociatedGems: (preset, heroUid, gems) => setPresetGems((m) => withAssociatedGems(m, preset, heroUid, gems)),");
  });
  it("under the reference's entry, for the EE they were chosen for", () => {
    const map = { "4:H": { associated: { Z } } };
    expect(associatedGemsFor(map, preset, "H", "Z", { uid: "eeZ", gemSlots: [LOW, LOW] })).toEqual([HIGH, LOW]);
    expect(associatedGemsFor(map, preset, "H", "Z", { uid: "other", gemSlots: [LOW, LOW] })).toBeNull();
    expect(associatedGemsFor(map, preset, "new", "Z", { uid: "eeZ", gemSlots: [] })).toBeNull();
  });
});
