/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GameData } from "@gear-solver/core";
import { talismanFamilyKeys, translateRecoBuild, type ResolveEffectKey, type StructuredRecoBuild } from "../src/lib/reco/translateReco.js";

const EQUIPMENT = JSON.parse(
  readFileSync(new URL("../../../data/derived/equipment.json", import.meta.url), "utf8"),
) as GameData["equipment"];
const realKey: ResolveEffectKey = (id) => (id != null ? EQUIPMENT[String(id)]?.setId ?? null : null);

// Stub resolver: maps an itemId to a synthetic effect key "eff<itemId>". A null
// id (or the sentinel 0) resolves to null to exercise the skip+warn path.
const resolve: ResolveEffectKey = (id) => (id != null && id !== 0 ? `eff${id}` : null);

describe("translateRecoBuild — mains", () => {
  it("unions main-stat keys across alternative pieces into the OR-list", () => {
    const build: StructuredRecoBuild = {
      Weapon: [{ name: "W", itemId: 1, effectIcon: "wi", mainStat: ["atkPct"] }],
      Amulet: [
        { name: "A1", itemId: 2, effectIcon: "ai1", mainStat: ["pen", "critDmg"] },
        { name: "A2", itemId: 3, effectIcon: "ai2", mainStat: ["spd"] },
      ],
    };
    const { patch } = translateRecoBuild(build, resolve);
    expect(patch.mainPicks.weapon).toEqual({ atkPct: true });
    expect(patch.mainPicks.accessory).toEqual({ pen: true, critDmg: true, spd: true });
  });

  it("skips and warns a main-stat key unknown to the stat registry", () => {
    const build: StructuredRecoBuild = {
      Weapon: [{ name: "W", itemId: 1, effectIcon: "wi", mainStat: ["atkPct", "atkPercent"] }],
      Amulet: [{ name: "A", itemId: 2, effectIcon: "ai", mainStat: ["bogus"] }],
    };
    const { patch, warnings } = translateRecoBuild(build, resolve);
    expect(patch.mainPicks.weapon).toEqual({ atkPct: true });
    // Only unknown keys → the slot is left open (any main), not narrowed to nothing.
    expect(patch.mainPicks.accessory).toBeUndefined();
    expect(warnings).toContain('Weapon: "W" — unknown main stat "atkPercent" — skipped.');
    expect(warnings).toContain('Amulet: "A" — unknown main stat "bogus" — skipped.');
  });

  it("omits a slot with no main recommendation", () => {
    const { patch } = translateRecoBuild({ Weapon: [] }, resolve);
    expect(patch.mainPicks.weapon).toBeUndefined();
  });
});

describe("translateRecoBuild — effects", () => {
  it("resolves each item to its effect key (setId), OR at slot level", () => {
    const build: StructuredRecoBuild = {
      Weapon: [{ name: "W", itemId: 1, effectIcon: "TI_W_11", mainStat: ["atkPct"] }],
      Amulet: [
        { name: "A1", itemId: 2, effectIcon: "TI_A_01", mainStat: ["pen"] },
        { name: "A2", itemId: 3, effectIcon: "TI_A_02", mainStat: ["spd"] },
      ],
    };
    const { patch } = translateRecoBuild(build, resolve);
    // Keyed on the resolved effect id, NOT the (shared) icon.
    expect(patch.weaponEffectPicks).toEqual({ eff1: "required" });
    expect(patch.accessoryEffectPicks).toEqual({ eff2: "required", eff3: "required" });
  });

  it("warns and skips a piece whose effect can't be resolved", () => {
    const { patch, warnings } = translateRecoBuild({
      Weapon: [{ name: "Mystery", itemId: 0, effectIcon: "TI_W_11", mainStat: ["atkPct"] }],
    }, resolve);
    expect(patch.weaponEffectPicks).toEqual({});
    expect(warnings.some((w) => /Mystery.*resolve/.test(w))).toBe(true);
    // Its main stat still lands (effect resolution and main are independent).
    expect(patch.mainPicks.weapon).toEqual({ atkPct: true });
  });
});

describe("translateRecoBuild — talisman (preferred)", () => {
  it("reads the advised talismans as preferred effect keys, OR at slot level", () => {
    const { patch, warnings } = translateRecoBuild({
      Talisman: [
        { name: "Tactician's Charm", itemId: 10207, effectIcon: "TI_Icon_UO_Talisman_07", mainStat: [] },
        { name: "Executioner's Charm", itemId: 10201, effectIcon: "TI_Icon_UO_Talisman_01", mainStat: [] },
      ],
    }, resolve);
    expect(patch.talismanEffectPicks).toEqual({ eff10207: "preferred", eff10201: "preferred" });
    expect(patch.mainPicks.talisman).toBeUndefined(); // the advice carries no main stat
    expect(warnings).toEqual([]);
  });

  it("warns and skips a talisman whose effect can't be resolved", () => {
    const { patch, warnings } = translateRecoBuild({
      Talisman: [{ name: "Mystery Charm", itemId: null, effectIcon: null, mainStat: [] }],
    }, resolve);
    expect(patch.talismanEffectPicks).toEqual({});
    expect(warnings.some((w) => /Talisman.*Mystery Charm.*resolve/.test(w))).toBe(true);
  });

  it("no advice → no talisman pick", () => {
    expect(translateRecoBuild({}, resolve).patch.talismanEffectPicks).toEqual({});
  });
});

describe("translateRecoBuild — talisman family (real equipment table)", () => {
  const tactician = { name: "Tactician's Charm", itemId: 10207, effectIcon: "TI_Icon_UO_Talisman_07", mainStat: [] };

  it("a 6★ Tactician's Charm advice prefers the three setIds of its family", () => {
    const { patch, warnings } = translateRecoBuild({ Talisman: [tactician] }, realKey, talismanFamilyKeys(EQUIPMENT));
    // 4★ 10007, 5★ 10107, 6★ 10207 (and its variants, same setId).
    expect(patch.talismanEffectPicks).toEqual({ "3007": "preferred", "3018": "preferred", "3029, 3129": "preferred" });
    expect(warnings).toEqual([]);
  });

  it("weapons and accessories keep their single setId", () => {
    const { patch } = translateRecoBuild({
      Weapon: [{ name: "W", itemId: 10207, effectIcon: null, mainStat: [] }],
    }, realKey, talismanFamilyKeys(EQUIPMENT));
    expect(patch.weaponEffectPicks).toEqual({ "3029, 3129": "required" });
  });

  it("an unresolvable talisman is still skipped + warned", () => {
    const { patch, warnings } = translateRecoBuild({
      Talisman: [{ name: "Mystery Charm", itemId: null, effectIcon: null, mainStat: [] }],
    }, realKey, talismanFamilyKeys(EQUIPMENT));
    expect(patch.talismanEffectPicks).toEqual({});
    expect(warnings).toHaveLength(1);
  });
});

describe("translateRecoBuild — sets", () => {
  it("maps each combo 1:1 to an OR plan", () => {
    const build: StructuredRecoBuild = {
      Set: [
        [{ name: "Speed", setId: "13", count: 4 }],
        [{ name: "Crit", setId: "2", count: 2 }, { name: "Destruction", setId: "5", count: 2 }],
      ],
    };
    const { patch, warnings } = translateRecoBuild(build, resolve);
    expect(patch.setPlans).toEqual([
      [{ setId: "13", count: 4 }],
      [{ setId: "2", count: 2 }, { setId: "5", count: 2 }],
    ]);
    expect(warnings).toEqual([]);
  });

  it("drops a whole combo (not just the cond) when a setId is unresolved", () => {
    const build: StructuredRecoBuild = {
      Set: [
        [{ name: "Crit", setId: "2", count: 2 }, { name: "Mystery", setId: null, count: 2 }],
        [{ name: "Speed", setId: "13", count: 4 }],
      ],
    };
    const { patch, warnings } = translateRecoBuild(build, resolve);
    // Partial plan would weaken the constraint — the whole alternative is dropped.
    expect(patch.setPlans).toEqual([[{ setId: "13", count: 4 }]]);
    expect(warnings.some((w) => /unresolved set/.test(w))).toBe(true);
  });
});

describe("translateRecoBuild — substat priority", () => {
  it("maps tiers to decreasing weights via STAT_TO_PRIORITY", () => {
    const build: StructuredRecoBuild = {
      SubstatPrio: [["atk"], ["critRate"], ["critDmg"], ["spd"], ["dmgUp"]],
    };
    const { patch } = translateRecoBuild(build, resolve);
    expect(patch.priority).toEqual({
      atk: 3,    // tier 0
      critRate: 2,    // tier 1 (critRate → crc)
      critDmg: 1,    // tier 2 (critDmg → chd)
      spd: 1,    // tier 3, clamped to 1
      dmgUp: 1,  // tier 4, clamped to 1
    });
  });

  it("ties within a tier share that tier's weight", () => {
    const { patch } = translateRecoBuild({ SubstatPrio: [["atk", "critRate"], ["spd"]] }, resolve);
    expect(patch.priority).toEqual({ atk: 3, critRate: 3, spd: 2 });
  });

  it("keeps the best (earliest) tier when a priority bucket repeats", () => {
    // atk (tier 0 → 3) and atkPct (tier 2 → 1) both map to "atk".
    const { patch } = translateRecoBuild({ SubstatPrio: [["atk"], ["spd"], ["atkPct"]] }, resolve);
    expect(patch.priority.atk).toBe(3);
  });

  it("warns and skips an unknown stat key", () => {
    const { patch, warnings } = translateRecoBuild({ SubstatPrio: [["atk"], ["bogus"]] }, resolve);
    expect(patch.priority).toEqual({ atk: 3 });
    expect(warnings.some((w) => /unknown stat "bogus"/.test(w))).toBe(true);
  });
});

describe("translateRecoBuild — Chaos reactor and module", () => {
  it("reads the reactor tiers (ELEM lines tagged) and the module effects in order", () => {
    const build: StructuredRecoBuild = {
      Reactor: [
        [{ stat: "atkPct", element: false }, { stat: "critDmg", element: false }],
        [{ stat: "dmgUp", element: true }],
      ],
      Module: [{ effect: "UO_MODULE_ATTACKER_01", desc: null }, { effect: "UO_MODULE_ATTACKER_03", desc: "x" }],
    };
    const { patch, warnings } = translateRecoBuild(build, resolve);
    expect(patch.chaos).toEqual({
      reactor: [["atkPct", "critDmg"], ["dmgUp@elem"]],
      module: ["UO_MODULE_ATTACKER_01", "UO_MODULE_ATTACKER_03"],
    });
    expect(warnings).toEqual([]);
  });

  it("skips and warns an unknown line, an ELEM flag on a stat without one, an unknown effect", () => {
    const build: StructuredRecoBuild = {
      Reactor: [[{ stat: "spd", element: false }], [{ stat: "atkPct", element: true }, { stat: "defPct", element: false }]],
      Module: [{ effect: "UO_MODULE_NOPE", desc: null }, { effect: "UO_MODULE_DEFFENDER_02", desc: null }],
    };
    const { patch, warnings } = translateRecoBuild(build, resolve, undefined, new Set(["UO_MODULE_DEFFENDER_02"]));
    // The empty first tier is dropped: defPct is the best tier left.
    expect(patch.chaos).toEqual({ reactor: [["defPct"]], module: ["UO_MODULE_DEFFENDER_02"] });
    expect(warnings).toEqual([
      'Reactor: unknown line "spd" — skipped.',
      'Reactor: unknown line "atkPct (element)" — skipped.',
      'Module: unknown effect "UO_MODULE_NOPE" — skipped.',
    ]);
  });

  it("a reco without Reactor / Module carries no Chaos pick", () => {
    expect(translateRecoBuild({ SubstatPrio: [["atk"]] }, resolve).patch.chaos).toBeUndefined();
  });
});
