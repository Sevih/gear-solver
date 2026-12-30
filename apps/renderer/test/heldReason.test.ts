/// <reference types="node" />
// R-601: a solve with no build because the presets ranked above hold what it
// asks for says which piece and which preset — and only then.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GameData, GearPiece, Inventory } from "@gear-solver/core";
import { heldReason } from "../src/lib/solver/heldReason.js";
import { runPresetsReoptimize } from "../src/lib/presets/reoptimize.js";
import { filterDefaults, buildSolveFilters } from "../src/lib/solver/builderFilters.js";
import type { AdmissionRequest } from "../src/lib/solver/poolAdmission.js";
import type { SetPlan, SolveFilters } from "../src/lib/solver/types.js";

const derived = (f: string): unknown => JSON.parse(readFileSync(new URL(`../../../data/derived/${f}`, import.meta.url), "utf8"));
const GAME = { equipment: {}, sets: { a: { name: "Attack" }, s: { name: "Speed" } }, enhance: derived("enhance.json") } as unknown as GameData;
const g = (uid: string, slot: string, main = "atkPct", set: string | null = null): GearPiece => ({
  uid, name: uid.toUpperCase(), slot, itemId: 1, armorSetId: set, setId: null, classLimit: null, equippedBy: null, star: 6, rarity: "unique", enhanceLevel: 0, reforgeCount: 0, main: [{ stat: main.replace("Pct", ""), value: 1, percent: main.endsWith("Pct") }], subs: [],
} as unknown as GearPiece);
const ARMOR = ["helmet", "armor", "gloves", "boots"];
const base = [g("w", "weapon"), g("t", "ooparts"), g("acc1", "accessory", "spd"), g("acc2", "accessory")];
const req = (gear: GearPiece[], filters: Partial<SolveFilters> = {}): AdmissionRequest => ({
  game: GAME, inventory: { gear, characters: [], presets: [] } as unknown as Inventory, heroUid: "H", heroPriority: {}, filters: { ...buildSolveFilters(filterDefaults("disable", false)), ...filters },
});
const armor = (set: string, tag: string) => ARMOR.map((s) => g(`${tag}-${s}`, s, "defPct", set));

describe("heldReason", () => {
  const speed = { mainPicks: { accessory: { spd: true } } };
  const gear = [...base, ...armor("s", "s"), ...armor("a", "a")];
  it("a slot the presets above emptied: the piece and the preset", () => {
    expect(heldReason(req(gear, speed), null, new Map([["acc1", "Tank Def"]]))).toBe("Accessory: ACC1 held by Tank Def");
  });
  it("nothing when they aren't why: another piece is free, none owned fits, or nothing is held", () => {
    expect(heldReason(req(gear), null, new Map([["acc1", "Tank Def"]]))).toBeNull();
    expect(heldReason(req(gear, { mainPicks: { accessory: { hpPct: true } } }), null, new Map([["acc1", "Tank Def"]]))).toBeNull();
    expect(heldReason(req(gear, speed), null, new Map())).toBeNull();
  });
  it("the sets required, short of the pieces they hold", () => {
    const plan = (...c: Array<[string, number]>): SetPlan => c.map(([setId, count]) => ({ setId, count } as SetPlan[number]));
    const held = new Map([["s-helmet", "Raid"], ["s-boots", "Boss"]]);
    expect(heldReason(req(gear, { setPlans: [plan(["s", 4])] }), null, held)).toBe("Speed 4pc: Helmet held by Raid, Boots held by Boss");
    expect(heldReason(req(gear, { setPlans: [plan(["s", 2], ["a", 2])] }), null, held)).toBeNull();
    expect(heldReason(req(gear, { setPlans: [plan(["s", 4]), plan(["a", 4])] }), null, held)).toBeNull();
  });
});

it("the pass gives it as the reason, with the presets decided before", async () => {
  const seen: Array<Array<[string, string | null]>> = [];
  const out = await runPresetsReoptimize({
    targets: [1, 2].map((n) => ({ presetNum: n, presetName: `P${n}`, heroUid: `H${n}`, rule: "dmg" as const })), excluded: new Set(), presetPieces: new Map([[1, [g("acc1", "accessory")]]]),
    heldAbove: () => ["above"], heldReason: (t, _f, heldBy) => { seen.push([...heldBy]); return t.presetNum === 2 ? "Accessory: ACC1 held by P1" : null; },
    filtersOf: async () => ({ filters: filterDefaults("disable", false) }), solve: async () => ({ build: null, reason: "x" }), decide: () => "skip", shouldStop: () => false,
  });
  expect(seen).toEqual([[["above", null]], [["above", null], ["acc1", "P1"]]]);
  expect(out.map((o) => o.reason)).toEqual(["x", "Other presets hold what it asks for — Accessory: ACC1 held by P1"]);
});
