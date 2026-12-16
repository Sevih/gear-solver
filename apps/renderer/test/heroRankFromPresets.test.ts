/**
 * Hero ranks taken from the preset ranks (`lib/presets/heroRankFromPresets.ts`,
 * sevih 16/12 17:22: « Référence seule »): each preset's reference hero at
 * their best preset's place, positional 1..N; everyone else unranked.
 */
import { describe, expect, it } from "vitest";
import type { Inventory, Preset } from "@gear-solver/core";
import type { PresetRow } from "../src/lib/presets/presetRows.js";
import { heroRankFromPresets, heroRanksOf } from "../src/lib/presets/heroRankFromPresets.js";
import { isLowerPriority } from "../src/lib/storage/rankPriority.js";

const row = (num: number, wearerUids: string[] = [], localId?: string): PresetRow =>
  ({ preset: { num, name: `P${num}` }, presentPieces: [], pieces: [], chaosPieces: [], wearerUids, missingCount: 0, sharedCount: 0, empty: true, ...(localId ? { localId } : {}) }) as unknown as PresetRow;
const ref = (uid: string) => ({ referenceUid: uid, associatedUids: ["assoc"] });
const roster = new Set(["a", "b", "c", "assoc", "free"]);

describe("heroRankFromPresets", () => {
  it("the reference of each ranked preset, by the preset's place; associated and unreferenced heroes unranked", () => {
    const r = heroRankFromPresets({
      rows: [row(1), row(2), row(3), row(4)],
      presetRank: { 3: 1, 1: 2, 2: 5, 4: 9 },
      presetHeroes: { 1: ref("a"), 2: ref("b"), 3: ref("c") },
      roster,
    });
    expect(r).toEqual({ c: 1, a: 2, b: 3 });
    expect(isLowerPriority(r, "free", "b")).toBe(true);
    expect(isLowerPriority(r, "free", "assoc")).toBe(false); // two unranked take nothing from each other
  });

  it("a hero who is the reference of several presets takes the best place", () => {
    const r = heroRankFromPresets({
      rows: [row(1), row(2), row(3)],
      presetRank: { 1: 3, 2: 1, 3: 2 },
      presetHeroes: { 1: ref("a"), 2: ref("b"), 3: ref("a") },
      roster,
    });
    expect(r).toEqual({ b: 1, a: 2 });
  });

  it("a card's reference without a stored one: its only current wearer (as the card shows)", () => {
    expect(heroRankFromPresets({ rows: [row(1, ["a"]), row(2, ["a", "b"])], presetRank: { 1: 1, 2: 2 }, presetHeroes: {}, roster })).toEqual({ a: 1 });
  });

  it("an unranked preset, a local preset or a reference out of the roster ranks nobody", () => {
    const r = heroRankFromPresets({
      rows: [row(1), row(2, [], "l1"), row(3)],
      presetRank: { 2: 1, 3: 2 },
      presetHeroes: { 1: ref("a"), 2: ref("b"), 3: ref("gone") },
      roster,
    });
    expect(r).toEqual({});
  });

  it("the class only filters the wearer fallback: a picked reference ranks, as the card shows it", () => {
    const striker = (wearers: string[]) => ({ ...row(1, wearers), presentPieces: [{ slot: "weapon", classLimit: "CCT_ATTACKER" }] }) as unknown as PresetRow;
    const classOf = () => "CCT_MAGE";
    expect(heroRankFromPresets({ rows: [striker(["a"])], presetRank: { 1: 1 }, presetHeroes: {}, roster, classOf })).toEqual({});
    expect(heroRankFromPresets({ rows: [striker([])], presetRank: { 1: 1 }, presetHeroes: { 1: ref("a") }, roster, classOf })).toEqual({ a: 1 });
  });
});

describe("heroRanksOf", () => {
  it("reads the inventory's presets and roster; nothing without an inventory", () => {
    const presets = [1, 2].map((num) => ({ num, name: `P${num}`, itemUids: [], favorite: false, presetType: 0, sortOrder: 0 })) as Preset[];
    const inventory = { characters: [{ uid: "a", charId: 1 }, { uid: "b", charId: 2 }], gear: [], presets } as unknown as Inventory;
    expect(heroRanksOf(inventory, null, { 1: 2, 2: 1 }, { 1: ref("a"), 2: ref("b") })).toEqual({ b: 1, a: 2 });
    expect(heroRanksOf(null, null, { 1: 1 }, { 1: ref("a") })).toEqual({});
  });
});
