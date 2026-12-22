// A regular preset and a Master League one can carry the same number
// (`lib/presets/presetId.ts`): each has its rank, its pieces and its stored
// entries, and what was stored under the number alone finds its preset.
import { describe, expect, it } from "vitest";
import type { GearPiece, Preset } from "@gear-solver/core";
import { presetId, presetIdNum, withTypedPresetKeys, withTypedPresetSeen } from "../src/lib/presets/presetId.js";
import { presetBlockedUids, presetHoldersOf, presetHolds } from "../src/lib/presets/presetHolds.js";

const preset = (num: number, presetType = 0, itemUids: string[] = []): Preset =>
  ({ num, name: `P${num}`, itemUids, favorite: false, presetType, sortOrder: 0 });
const ML3 = 1_000_003;

describe("presetId", () => {
  it("is the number for a regular or a local preset, apart for a typed one", () => {
    expect([presetId(preset(3)), presetId(preset(-1)), presetId(preset(3, 1))]).toEqual([3, -1, ML3]);
    expect([3, -1, ML3].map(presetIdNum)).toEqual([3, -1, 3]);
  });

  it("twins hold their own pieces, by their own rank", () => {
    const gear = [{ uid: "a", slot: "weapon" }, { uid: "b", slot: "weapon" }] as GearPiece[];
    const holds = presetHolds({ gear, presets: [preset(3, 0, ["a"]), preset(3, 1, ["b"])] }, { 3: 1, [ML3]: 2 });
    expect(holds.holders).toEqual({ a: [3], b: [ML3] });
    // The Master League twin can't take the regular one's piece, the other way round it can.
    expect([...presetBlockedUids(holds, ML3)]).toEqual(["a"]);
    expect([...presetBlockedUids(holds, 3)]).toEqual([]);
    expect(presetHoldersOf(holds, "b", 3)).toEqual([ML3]);
  });
});

describe("entries stored under the number alone", () => {
  const presets = [preset(1), preset(3), preset(3, 1), preset(5, 1)];

  it("a typed preset alone with its number takes its entry, a twin leaves it to the regular one", () => {
    expect(withTypedPresetKeys({ 1: "x", 3: "y", 5: "z", 9: "gone" }, presets)).toEqual({ 1: "x", 3: "y", 1000005: "z", 9: "gone" });
    expect([...withTypedPresetSeen(new Set(["1", "3", "5"]), presets)]).toEqual(["1", "3", "1000005"]);
  });

  it("nothing to move: the same object; an entry already under the id is kept", () => {
    const map = { 1: "x" };
    expect(withTypedPresetKeys(map, presets)).toBe(map);
    expect(withTypedPresetKeys({ 5: "old", 1000005: "new" }, presets)).toEqual({ 5: "old", 1000005: "new" });
  });
});
