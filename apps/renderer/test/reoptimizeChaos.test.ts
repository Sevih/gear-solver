// « Re-optimize presets » picks the Chaos reactor and module too (sevih, 29/12),
// under the same rules as the other pieces.
import { describe, expect, it } from "vitest";
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { filterDefaults } from "../src/lib/solver/builderFilters.js";
import type { SolveBuild } from "../src/lib/solver/types.js";
import { borrowedChaos, buildPiecesFor, evaluateBuildFor, heroBases, withGearIndex, type PresetEvalContext } from "../src/lib/presets/evaluate.js";
import { presetOutfit, type PresetRow } from "../src/lib/presets/presetRows.js";
import { presetOptimizePatch } from "../src/lib/presets/optimize.js";
import { presetWorklistFor } from "../src/lib/presets/presetWorklist.js";
import { lostNote, reoptimizeEntry, reoptimizeLine, runPresetsReoptimize, type ReoptimizeOutcome } from "../src/lib/presets/reoptimize.js";
import type { MemberSolveRequest } from "../src/lib/teams/buildTeam.js";
import type { StructuredCharacterReco } from "../src/lib/reco/translateReco.js";
import { GAME, INV, SLOTS } from "./abfInventory.js";

const chaos = (uid: string, slot: "chaosReactor" | "chaosModule", over: Partial<GearPiece> = {}) => ({
  ...INV.gear[0]!, uid, slot, itemId: 300000, setId: null, armorSetId: null, classLimit: null, name: null, subs: [], gemSlots: undefined, equippedBy: undefined,
  main: slot === "chaosReactor" ? [{ stat: "atkPct", value: uid === "rNew" ? 40 : 10, percent: true, source: "option" }] : [], ...over,
}) as unknown as GearPiece;
const OUTFIT = SLOTS.map((slot) => `${slot}-B`);
const gear = [
  ...INV.gear.map((g) => (OUTFIT.includes(g.uid) ? { ...g, equippedBy: "H" } : g)),
  chaos("rWorn", "chaosReactor", { equippedBy: "H" }), chaos("rNew", "chaosReactor"), chaos("mWorn", "chaosModule", { equippedBy: "H" }), chaos("mNew", "chaosModule"),
] as GearPiece[];
const inventory = { ...INV, gear } as Inventory;
const game = { ...GAME, items: { ...(GAME.items ?? {}), 300000: { name: "Chaos Reactor", icon: "x" } } } as unknown as GameData;
const ctx: PresetEvalContext = { inventory, game, heroes: heroBases(inventory, game, null, null, () => null), savedBuilds: {} };
const pieceOf = (uid: string) => gear.find((g) => g.uid === uid)!;
const row = (chaosUids: string[]): PresetRow => ({
  preset: { num: 1, name: "P" }, presentPieces: OUTFIT.map(pieceOf), pieces: [], chaosPieces: chaosUids.map((uid) => ({ uid, slot: pieceOf(uid).slot, piece: pieceOf(uid), missing: false, sharedWith: [] })),
  wearerUids: [], missingCount: 0, sharedCount: 0, empty: false,
}) as unknown as PresetRow;
const build = (chaosUids?: string[]): SolveBuild => ({
  pieceUids: OUTFIT, gemAllocation: { talisman: [], ee: [] }, finalStats: {} as SolveBuild["finalStats"], ratings: {} as SolveBuild["ratings"], score: 1, cp: null, upg: 0, ...(chaosUids ? { chaosUids } : {}),
});
const outcome = (chaosUids: string[]): ReoptimizeOutcome => ({ presetNum: 1, presetName: "P", heroUid: "H", rule: "dmg", priority: {}, build: build(chaosUids), reason: null, lost: [], sameHero: false });

describe("reading a build", () => {
  it("counts the Chaos pieces it chose; one it couldn't fill stays empty, one saved without them takes the worn ones", () => {
    for (const c of [ctx, withGearIndex(ctx)]) {
      const chaosOf = (b: SolveBuild) => buildPiecesFor("H", b, c).filter((g) => g.itemId === 300000).map((g) => g.uid);
      expect(chaosOf(build(["rNew", "mNew"]))).toEqual(["rNew", "mNew"]);
      expect(chaosOf(build(["rNew"]))).toEqual(["rNew"]);
      expect(chaosOf(build())).toEqual(["rWorn", "mWorn"]);
      const atk = (b: SolveBuild) => evaluateBuildFor("H", b, c)!.finalStats.atk;
      expect(atk(build(["rNew"]))).toBeGreaterThan(atk(build(["rWorn"])));
      expect(atk(build(["rWorn"]))).toBeGreaterThan(atk(build([])));
    }
  });
});

describe("the line and its Worklist entry", () => {
  it("a new reactor is a change; the worn one isn't, on a preset without Chaos pieces", () => {
    expect(reoptimizeLine(outcome(["rNew", "mWorn"]), row([]), ctx).changed).toBe(1);
    expect(reoptimizeLine(outcome(["rWorn", "mWorn"]), row([]), ctx).changed).toBe(0);
    // It holds a reactor of its own: the worn one is the change.
    expect(reoptimizeLine(outcome(["rWorn", "mWorn"]), row(["rNew"]), ctx).changed).toBe(1);
  });

  it("the Chaos pieces to put on are queued, by name", () => {
    const entry = reoptimizeEntry(outcome(["rNew", "mWorn"]), inventory, game, () => "e", 0)!;
    expect(entry.upg).toBe(1);
    expect(entry.changes.map((c) => [c.slot, c.toUid, c.toName])).toEqual([["chaosReactor", "rNew", "Chaos Reactor"]]);
  });
});

describe("the preset's card", () => {
  it("reads the Chaos pieces the preset holds, as the window does (R-592)", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../src/screens/presets/PresetsScreen.tsx", import.meta.url), "utf8");
    expect(src.match(/evaluatePresetFor\(uid, outfit, ctx/g)).toHaveLength(2);
    expect(src).not.toContain("evaluatePresetFor(uid, row.presentPieces");
  });

  it("+ Worklist queues them too: what the score counts", () => {
    const slots = (chaosUids: string[]) => presetWorklistFor("H", row(chaosUids), null, inventory, game).changes.map((c) => ("toUid" in c ? c.toUid : null));
    expect(slots(["rNew", "mWorn"])).toEqual(["rNew"]);
    expect(slots([])).toEqual([]);
  });
});

describe("the pass", () => {
  const run = async (first: "apply" | "skip") => {
    const calls: MemberSolveRequest[] = [];
    const seen: ReoptimizeOutcome[] = [];
    const base = { reason: null, filters: filterDefaults("disable", false) };
    await runPresetsReoptimize({
      targets: [{ presetNum: 1, presetName: "First", heroUid: "H", rule: "dmg" }, { presetNum: 2, presetName: "Second", heroUid: "other", rule: "dmg" }],
      excluded: new Set(), presetPieces: new Map([[1, presetOutfit(row(["rWorn"]))], [2, [pieceOf("rNew")]]]),
      filtersOf: async () => ({ filters: base.filters }),
      solve: async (req) => { calls.push(req); return { build: build(["rNew", "mNew"]), reason: null }; },
      decide: (o) => { seen.push(o); return seen.length === 1 ? first : "skip"; }, shouldStop: () => false,
    });
    return { calls, seen };
  };

  it("applied, the reactor and module are held for the presets after it, and said lost", async () => {
    const { calls, seen } = await run("apply");
    expect(calls[1]!.exclusion.has("rNew") && calls[1]!.exclusion.has("mNew")).toBe(true);
    expect(calls[1]!.exclusion.has("rWorn")).toBe(false);
    expect(seen[1]!.lost).toEqual([{ uid: "rNew", by: "First" }]);
    const line = reoptimizeLine(seen[1]!, row(["rNew"]), ctx);
    expect(lostNote(seen[1]!.lost, line.currentLabels)).toBe("Lost its Reactor to First");
  });

  it("skipped, its own reactor is held", async () => {
    const { calls } = await run("skip");
    expect([calls[1]!.exclusion.has("rWorn"), calls[1]!.exclusion.has("rNew")]).toEqual([true, false]);
  });
});

describe("a preset without Chaos pieces, read with those its hero wears", () => {
  const run = async (heroes: [string, string], builds: string[][], first: "apply" | "skip") => {
    const calls: MemberSolveRequest[] = [];
    const seen: ReoptimizeOutcome[] = [];
    const rows = [row([]), row([])];
    await runPresetsReoptimize({
      targets: heroes.map((heroUid, i) => ({ presetNum: i + 1, presetName: `P${i + 1}`, heroUid, rule: "dmg" as const })),
      excluded: new Set(), presetPieces: new Map(rows.map((r, i) => [i + 1, i === 0 ? presetOutfit(r) : []])),
      borrowed: (t) => borrowedChaos(t.heroUid, presetOutfit(rows[t.presetNum - 1]!), ctx),
      filtersOf: async () => ({ filters: filterDefaults("disable", false) }),
      solve: async (req) => { const b = build(builds[calls.length]); calls.push(req); return { build: b, reason: null }; },
      decide: (o) => { seen.push(o); return seen.length === 1 ? first : "skip"; }, shouldStop: () => false,
    });
    return { calls, seen };
  };

  it("borrowed: its hero's, in the slots it leaves empty", () => {
    const of = (chaosUids: string[]) => borrowedChaos("H", presetOutfit(row(chaosUids)), ctx).map((g) => g.uid);
    expect([of([]), of(["rNew"]), of(["rNew", "mNew"])]).toEqual([["rWorn", "mWorn"], ["mWorn"], []]);
  });

  it("left as it is, they are kept from another hero, not from the same hero's next preset", async () => {
    const held = async (next: string) => { const x = (await run(["H", next], [["rNew"], ["rNew"]], "skip")).calls[1]!.exclusion; return [x.has("rWorn"), x.has("mWorn")]; };
    expect(await held("other")).toEqual([true, true]);
    expect(await held("H")).toEqual([false, false]);
  });

  it("taken by another hero's preset, they are lost, and said", async () => {
    const { seen } = await run(["other", "H"], [["rWorn", "mNew"], ["rNew", "mWorn"]], "apply");
    expect(seen[1]!.lost).toEqual([{ uid: "rWorn", by: "P1" }]);
    expect(lostNote(seen[1]!.lost, reoptimizeLine(seen[1]!, row([]), ctx).currentLabels)).toBe("Lost its Reactor to P1");
  });
});

describe("what a preset never tuned asks for", () => {
  const module = chaos("m", "chaosModule", { chaosEffect: { effect: "UO_MODULE_OWN", grade: 1, level: 1 } as never });
  const patch = (pieces: GearPiece[], reco: StructuredCharacterReco | null) => presetOptimizePatch({ pieces, reco, game, talismanFamily: () => [] }).patch.chaos;
  it("the reco's Chaos part first, then the effect of its own module; nothing without either", () => {
    const reco = { builds: { A: { Reactor: [[{ stat: "critDmg" }]], Module: [{ effect: "UO_MODULE_RECO" }] } } } as unknown as StructuredCharacterReco;
    expect(patch([module], null)).toEqual({ reactor: [], module: ["UO_MODULE_OWN"] });
    expect(patch([module], reco)?.module.at(-1)).toBe("UO_MODULE_OWN");
    expect(patch([module], reco)?.module[0]).toBe("UO_MODULE_RECO");
    expect(patch([], null)).toBeUndefined();
  });
});
